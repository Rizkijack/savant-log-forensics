import fs from 'node:fs';
import path from 'node:path';

// Daily counters for the public app: per-IP analyses, global analyses and
// tokens spent. State lives in a JSON file so a restart does not reset the
// day's budget. All mutations run through one promise chain (single writer).
export function createLimiter({
  stateDir,
  perIpDailyLimit,
  globalDailyLimit,
  dailyTokenBudget,
  now = () => new Date(),
}) {
  const file = path.join(stateDir, 'limits.json');
  let state = load();
  let chain = Promise.resolve();

  function dayKey(date = now()) {
    return date.toISOString().slice(0, 10);
  }

  function fresh() {
    return { day: dayKey(), perIp: {}, total: 0, tokensUsed: 0 };
  }

  function ensureCurrentDay() {
    const key = dayKey();
    if (state.day !== key) state = { ...fresh(), day: key };
  }

  function load() {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return fresh();
    }
  }

  function save() {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state));
  }

  function check(ip) {
    ensureCurrentDay();
    if ((state.perIp[ip] ?? 0) >= perIpDailyLimit) return { ok: false, reason: 'ip_limit' };
    if (state.total >= globalDailyLimit) return { ok: false, reason: 'global_limit' };
    if (state.tokensUsed >= dailyTokenBudget) return { ok: false, reason: 'token_budget' };
    return {
      ok: true,
      remaining: {
        ip: perIpDailyLimit - (state.perIp[ip] ?? 0),
        global: globalDailyLimit - state.total,
        tokens: dailyTokenBudget - state.tokensUsed,
      },
    };
  }

  function enqueue(fn) {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  }

  // Reserve one analysis slot atomically; returns the check result.
  function reserve(ip) {
    return enqueue(() => {
      const result = check(ip);
      if (result.ok) {
        state.perIp[ip] = (state.perIp[ip] ?? 0) + 1;
        state.total += 1;
        save();
      }
      return result;
    });
  }

  // Give the slot back when the upstream call failed before any tokens were
  // produced (network error, 4xx from the API, ...).
  function release(ip) {
    return enqueue(() => {
      ensureCurrentDay();
      if ((state.perIp[ip] ?? 0) > 0) state.perIp[ip] -= 1;
      if (state.total > 0) state.total -= 1;
      save();
    });
  }

  function recordTokens(tokens) {
    if (!Number.isFinite(tokens) || tokens <= 0) return Promise.resolve();
    return enqueue(() => {
      ensureCurrentDay();
      state.tokensUsed += Math.round(tokens);
      save();
    });
  }

  function snapshot() {
    ensureCurrentDay();
    return JSON.parse(JSON.stringify(state));
  }

  return { check, reserve, release, recordTokens, snapshot };
}
