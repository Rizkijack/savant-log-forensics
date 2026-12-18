import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function num(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function str(name, fallback = '') {
  const raw = process.env[name];
  return raw === undefined ? fallback : raw;
}

export function loadConfig(env = process.env) {
  return {
    port: num('PORT', 8789),
    host: str('HOST', '127.0.0.1'),
    trustProxy: str('TRUST_PROXY') === '1',
    subq: {
      apiKey: str('SUBQ_API_KEY'),
      baseUrl: str('SUBQ_BASE_URL', 'https://api.subq.ai/v1'),
      model: str('SUBQ_MODEL', 'subq-savant-1.4'),
      maxOutputTokens: num('SUBQ_MAX_OUTPUT_TOKENS', 16000),
      reasoningEffort: str('SUBQ_REASONING_EFFORT', 'low'),
      timeoutMs: num('SUBQ_TIMEOUT_MS', 15 * 60 * 1000),
    },
    contextLimitTokens: num('CONTEXT_LIMIT_TOKENS', 4_000_000),
    maxAnalysisTokens: num('MAX_ANALYSIS_TOKENS', 3_600_000),
    maxUploadBytes: num('MAX_UPLOAD_BYTES', 24 * 1024 * 1024),
    dailyTokenBudget: num('DAILY_TOKEN_BUDGET', 8_000_000),
    perIpDailyLimit: num('PER_IP_DAILY_LIMIT', 3),
    globalDailyLimit: num('GLOBAL_DAILY_LIMIT', 20),
    turnstileSiteKey: str('TURNSTILE_SITE_KEY'),
    turnstileSecret: str('TURNSTILE_SECRET_KEY'),
    devAllowAnalyze: str('DEV_ALLOW_ANALYZE') === '1',
    stateDir: path.resolve(ROOT, str('STATE_DIR', 'var')),
    demoCorpusPath: path.resolve(ROOT, str('DEMO_CORPUS_PATH', 'data/korpus-final.txt')),
    demoAnswerPath: path.resolve(ROOT, str('DEMO_ANSWER_PATH', 'data/demo-answer.json')),
    groundTruthPath: path.resolve(ROOT, str('GROUND_TRUTH_PATH', 'data/GROUND-TRUTH.md')),
    publicDir: path.resolve(ROOT, 'public'),
  };
}
