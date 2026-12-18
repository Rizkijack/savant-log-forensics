// Cloudflare Workers entry: API routes plus static assets.
// State for the limits lives in KV (persistent across deploys and restarts).
// The ground truth is bundled here as a private module (never served as an
// asset) and is only read for scoring after the model answer arrives.
import { compact } from '../lib/agg.mjs';
import { estimateTokens } from '../lib/tokens.mjs';
import { buildMessages, FORENSIC_QUESTION, SUPPORTING_QUESTIONS } from '../lib/prompt.mjs';
import { scoreAnswer } from '../lib/score.mjs';
import { createTurnstile } from '../lib/turnstile.mjs';
import { chatCompletion } from '../lib/subq.mjs';
import demoRecord from '../data/demo-answer.json';
import groundTruth from './ground-truth.json';
import { DEMO_META } from './demo-meta.mjs';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

const num = (value, fallback) => {
  const n = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(n) ? n : fallback;
};

const LIMIT_MESSAGES = {
  ip_limit: 'Daily limit reached for your IP. Try again tomorrow.',
  global_limit: 'The shared daily analysis limit for this app has been reached. Try again tomorrow.',
  token_budget: 'The daily token budget has been used up. Try again tomorrow.',
};

function limitsConfig(env) {
  return {
    perIp: num(env.PER_IP_DAILY_LIMIT, 3),
    global: num(env.GLOBAL_DAILY_LIMIT, 20),
    budget: num(env.DAILY_TOKEN_BUDGET, 8_000_000),
    maxUpload: num(env.MAX_UPLOAD_BYTES, 24 * 1024 * 1024),
    maxAnalysis: num(env.MAX_ANALYSIS_TOKENS, 3_600_000),
    context: num(env.CONTEXT_LIMIT_TOKENS, 4_000_000),
  };
}

const dayKey = () => new Date().toISOString().slice(0, 10);

async function readState(env) {
  const day = dayKey();
  return (await env.LIMITS.get(`limits:${day}`, 'json')) ?? { day, perIp: {}, total: 0, tokensUsed: 0 };
}

async function writeState(env, state) {
  await env.LIMITS.put(`limits:${state.day}`, JSON.stringify(state));
}

async function checkAndReserve(env, ip) {
  const cfg = limitsConfig(env);
  const state = await readState(env);
  if ((state.perIp[ip] ?? 0) >= cfg.perIp) return { ok: false, reason: 'ip_limit' };
  if (state.total >= cfg.global) return { ok: false, reason: 'global_limit' };
  if (state.tokensUsed >= cfg.budget) return { ok: false, reason: 'token_budget' };
  state.perIp[ip] = (state.perIp[ip] ?? 0) + 1;
  state.total += 1;
  await writeState(env, state);
  return {
    ok: true,
    remaining: {
      ip: cfg.perIp - state.perIp[ip],
      global: cfg.global - state.total,
      tokens: cfg.budget - state.tokensUsed,
    },
  };
}

async function releaseSlot(env, ip) {
  const state = await readState(env);
  if ((state.perIp[ip] ?? 0) > 0) state.perIp[ip] -= 1;
  if (state.total > 0) state.total -= 1;
  await writeState(env, state);
}

async function addTokens(env, tokens) {
  if (!Number.isFinite(tokens) || tokens <= 0) return;
  const state = await readState(env);
  state.tokensUsed += Math.round(tokens);
  await writeState(env, state);
}

function clientIp(request) {
  return request.headers.get('CF-Connecting-IP') ?? request.headers.get('x-forwarded-for') ?? 'unknown';
}

async function handleUpload(request, env) {
  const cfg = limitsConfig(env);
  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ error: 'Expected multipart/form-data upload.' }, 400);
  }
  const file = form.get('file');
  const token = String(form.get('turnstileToken') ?? '');
  if (!file || typeof file === 'string') return json({ error: 'No log file in the upload.' }, 400);
  if (file.size > cfg.maxUpload) return json({ error: `Upload too large (max ${cfg.maxUpload} bytes).` }, 413);

  const ip = clientIp(request);
  const turnstile = createTurnstile({ secret: env.TURNSTILE_SECRET_KEY, siteKey: env.TURNSTILE_SITE_KEY });
  const verdict = await turnstile.verify(token, ip);
  if (!verdict.ok) {
    return json({ error: 'Bot check failed or unavailable. Reload the page and try again.', detail: verdict.reason }, 403);
  }
  if (!env.SUBQ_API_KEY) {
    return json({ error: 'Analysis is temporarily unavailable: the server has no API key configured.' }, 503);
  }

  const text = await file.text();
  if (!text.trim()) return json({ error: 'The log file is empty.' }, 400);

  let corpus = text;
  let compaction = null;
  const rawTokens = estimateTokens(corpus);
  if (rawTokens > cfg.maxAnalysis) {
    const result = compact(corpus);
    corpus = result.text;
    compaction = {
      applied: true,
      beforeTokens: rawTokens,
      afterTokens: estimateTokens(corpus),
      groups: result.groups,
      method: 'AGG (hour, normalised pattern, IP, user), threshold 8',
    };
  }
  const corpusTokens = estimateTokens(corpus);
  const maxOut = num(env.SUBQ_MAX_OUTPUT_TOKENS, 16000);
  if (corpusTokens + maxOut > cfg.context) {
    return json({ error: `Corpus is too large even after compaction: ~${corpusTokens} tokens, context limit is ${cfg.context}.` }, 413);
  }

  const slot = await checkAndReserve(env, ip);
  if (!slot.ok) {
    return json({ error: LIMIT_MESSAGES[slot.reason] ?? 'Rate limit reached.', reason: slot.reason }, 429);
  }

  try {
    const { content, usage } = await chatCompletion({
      apiKey: env.SUBQ_API_KEY,
      baseUrl: env.SUBQ_BASE_URL ?? 'https://api.subq.ai/v1',
      model: env.SUBQ_MODEL ?? 'subq-savant-1.4',
      messages: buildMessages(corpus),
      maxTokens: maxOut,
      reasoningEffort: env.SUBQ_REASONING_EFFORT ?? 'low',
      timeoutMs: num(env.SUBQ_TIMEOUT_MS, 900000),
    });
    const totalTokens =
      usage.total_tokens ?? (usage.prompt_tokens ?? corpusTokens) + (usage.completion_tokens ?? 0);
    await addTokens(env, totalTokens);
    const score = scoreAnswer(content, groundTruth.text);
    return json({
      label: file.name || 'uploaded log',
      answer: content,
      usage,
      model: env.SUBQ_MODEL ?? 'subq-savant-1.4',
      corpusTokens,
      compaction,
      score,
      limits: slot.remaining,
    });
  } catch (error) {
    await releaseSlot(env, ip);
    return json(
      { error: 'The analysis service failed. No charge was counted against your limit.', detail: String(error.message).slice(0, 500) },
      502,
    );
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/api/health') return json({ ok: true, model: env.SUBQ_MODEL ?? 'subq-savant-1.4' });

    if (path === '/api/config') {
      const cfg = limitsConfig(env);
      return json({
        turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? null,
        model: env.SUBQ_MODEL ?? 'subq-savant-1.4',
        contextLimitTokens: cfg.context,
        maxAnalysisTokens: cfg.maxAnalysis,
        maxUploadBytes: cfg.maxUpload,
        limits: { perIpDailyLimit: cfg.perIp, globalDailyLimit: cfg.global, dailyTokenBudget: cfg.budget },
      });
    }

    if (path === '/api/demo') {
      return json({ ...DEMO_META, question: FORENSIC_QUESTION, supporting: SUPPORTING_QUESTIONS });
    }

    if (path === '/api/analyze' && request.method === 'POST') {
      let body = {};
      try {
        body = await request.json();
      } catch {
        return json({ error: 'Expected a JSON body.' }, 400);
      }
      if (body.mode !== 'demo') return json({ error: 'Only mode "demo" is accepted on this endpoint.' }, 400);
      // Recorded demo: no gate, no reservation, no API call.
      return json({ ...demoRecord, recorded: true });
    }

    if (path === '/api/analyze-upload' && request.method === 'POST') {
      return handleUpload(request, env);
    }

    if (path.startsWith('/api/')) return json({ error: 'Not found' }, 404);
    return env.ASSETS.fetch(request);
  },
};
