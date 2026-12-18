import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './lib/config.mjs';
import { compact } from './lib/agg.mjs';
import { estimateTokens } from './lib/tokens.mjs';
import { createLimiter } from './lib/limits.mjs';
import { createTurnstile } from './lib/turnstile.mjs';
import { chatCompletion } from './lib/subq.mjs';
import { buildMessages, FORENSIC_QUESTION, SUPPORTING_QUESTIONS } from './lib/prompt.mjs';
import { loadGroundTruth, scoreAnswer } from './lib/score.mjs';
import { parseMultipart } from './lib/multipart.mjs';

const config = loadConfig();
const limiter = createLimiter({
  stateDir: config.stateDir,
  perIpDailyLimit: config.perIpDailyLimit,
  globalDailyLimit: config.globalDailyLimit,
  dailyTokenBudget: config.dailyTokenBudget,
});
const turnstile = createTurnstile({
  secret: config.turnstileSecret,
  siteKey: config.turnstileSiteKey,
});

const demoCorpus = fs.readFileSync(config.demoCorpusPath, 'utf8');
// Recorded from a real Savant run over the demo corpus. The demo button shows
// this instead of spending 3.2M prompt tokens on every click.
const demoRecord = JSON.parse(fs.readFileSync(config.demoAnswerPath, 'utf8'));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function clientIp(req) {
  if (config.trustProxy) {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.length) return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('Request body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function demoStats() {
  const lines = demoCorpus.split(/\r?\n/).length - (demoCorpus.endsWith('\n') ? 1 : 0);
  return {
    lines,
    bytes: Buffer.byteLength(demoCorpus),
    tokensEstimate: estimateTokens(demoCorpus),
    tokensReference: 3_200_437,
    tokensReferenceNote: 'tiktoken cl100k_base count from README-BAHAN.md',
    sources: [
      { name: 'OpenSSH', host: 'LabSZ' },
      { name: 'Apache error log', host: 'web' },
      { name: 'Linux syslog', host: 'combo' },
    ],
    syntheticThread: true,
    syntheticNote: 'The three logs come from different systems and periods; the attack thread is synthetic and planted.',
  };
}

async function gate(req, token) {
  if (turnstile.enabled) {
    const result = await turnstile.verify(token, clientIp(req));
    if (!result.ok) {
      return {
        ok: false,
        status: 403,
        error: 'Bot check failed or expired. Reload the page and try again.',
        detail: result.reason,
      };
    }
  } else if (!config.devAllowAnalyze) {
    return {
      ok: false,
      status: 503,
      error: 'Analysis is temporarily unavailable: the bot check is not configured on this deployment.',
    };
  }
  if (!config.subq.apiKey) {
    return { ok: false, status: 503, error: 'Analysis is temporarily unavailable: the server has no API key configured.' };
  }
  return { ok: true };
}

// Shared analysis path. Ground truth is loaded strictly after the model answer.
async function analyzeText({ text, label }) {
  let corpus = text;
  let compaction = null;
  const rawTokens = estimateTokens(corpus);
  if (rawTokens > config.maxAnalysisTokens) {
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
  if (corpusTokens + config.subq.maxOutputTokens > config.contextLimitTokens) {
    const err = new Error(
      `Corpus is too large even after compaction: ~${corpusTokens} tokens, context limit is ${config.contextLimitTokens}.`,
    );
    err.status = 413;
    throw err;
  }

  const started = Date.now();
  const { content, usage } = await chatCompletion({
    apiKey: config.subq.apiKey,
    baseUrl: config.subq.baseUrl,
    model: config.subq.model,
    messages: buildMessages(corpus),
    maxTokens: config.subq.maxOutputTokens,
    reasoningEffort: config.subq.reasoningEffort,
    timeoutMs: config.subq.timeoutMs,
  });
  const elapsedMs = Date.now() - started;

  const totalTokens =
    usage.total_tokens ?? (usage.prompt_tokens ?? corpusTokens) + (usage.completion_tokens ?? 0);
  await limiter.recordTokens(totalTokens);

  // Ground truth is read only here, after the answer exists.
  const score = scoreAnswer(content, loadGroundTruth(config.groundTruthPath));

  return {
    label,
    answer: content,
    usage,
    elapsedMs,
    model: config.subq.model,
    corpusTokens,
    compaction,
    score,
  };
}

async function handleAnalyze(req, res, isUpload) {
  const ip = clientIp(req);
  let text;
  let token;
  let label = 'demo corpus';
  try {
    const raw = await readBody(req, isUpload ? config.maxUploadBytes : 64 * 1024);
    if (isUpload) {
      const contentType = req.headers['content-type'] ?? '';
      const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/);
      if (!boundaryMatch) return sendJson(res, 400, { error: 'Expected multipart/form-data upload.' });
      const { fields, files } = parseMultipart(raw, boundaryMatch[1] ?? boundaryMatch[2]);
      const file = files.find((f) => f.field === 'file') ?? files[0];
      if (!file) return sendJson(res, 400, { error: 'No log file in the upload.' });
      text = file.data.toString('utf8');
      token = fields.get('turnstileToken') ?? '';
      label = file.filename || 'uploaded log';
    } else {
      const body = raw.length ? JSON.parse(raw.toString('utf8')) : {};
      if (body.mode !== 'demo') return sendJson(res, 400, { error: 'Only mode "demo" is accepted on this endpoint.' });
      // Recorded demo result: no gate, no reservation, no API call.
      return sendJson(res, 200, { ...demoRecord, recorded: true });
    }
    if (!text.trim()) return sendJson(res, 400, { error: 'The log file is empty.' });
  } catch (error) {
    return sendJson(res, error.status ?? 400, { error: error.message });
  }

  const gated = await gate(req, token);
  if (!gated.ok) return sendJson(res, gated.status, { error: gated.error, detail: gated.detail });

  const reserved = await limiter.reserve(ip);
  if (!reserved.ok) {
    const messages = {
      ip_limit: `Daily limit reached for your IP (${config.perIpDailyLimit} analyses per day). Try again tomorrow.`,
      global_limit: 'The shared daily analysis limit for this app has been reached. Try again tomorrow.',
      token_budget: 'The daily token budget has been used up. Try again tomorrow.',
    };
    return sendJson(res, 429, { error: messages[reserved.reason] ?? 'Rate limit reached.', reason: reserved.reason }, { 'retry-after': '3600' });
  }

  try {
    const result = await analyzeText({ text, label });
    return sendJson(res, 200, result);
  } catch (error) {
    await limiter.release(ip);
    const status = error.status && error.status >= 400 && error.status < 600 ? error.status : 502;
    return sendJson(res, status, {
      error: status === 502 ? 'The analysis service failed. No charge was counted against your limit.' : error.message,
      detail: status === 502 ? error.message.slice(0, 500) : undefined,
    });
  }
}

function serveStatic(req, res, pathname) {
  const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
  const filePath = path.resolve(config.publicDir, relative);
  if (!filePath.startsWith(config.publicDir + path.sep) && filePath !== path.join(config.publicDir, 'index.html')) {
    return sendJson(res, 404, { error: 'Not found' });
  }
  fs.readFile(filePath, (error, data) => {
    if (error) return sendJson(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'content-type': MIME[path.extname(filePath)] ?? 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
  const pathname = url.pathname;
  try {
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, model: config.subq.model });
    }
    if (req.method === 'GET' && pathname === '/api/config') {
      return sendJson(res, 200, {
        turnstileSiteKey: turnstile.enabled ? config.turnstileSiteKey : null,
        model: config.subq.model,
        contextLimitTokens: config.contextLimitTokens,
        maxAnalysisTokens: config.maxAnalysisTokens,
        maxUploadBytes: config.maxUploadBytes,
        limits: {
          perIpDailyLimit: config.perIpDailyLimit,
          globalDailyLimit: config.globalDailyLimit,
          dailyTokenBudget: config.dailyTokenBudget,
        },
      });
    }
    if (req.method === 'GET' && pathname === '/api/demo') {
      return sendJson(res, 200, { ...demoStats(), question: FORENSIC_QUESTION, supporting: SUPPORTING_QUESTIONS });
    }
    if (req.method === 'POST' && pathname === '/api/analyze') {
      return await handleAnalyze(req, res, false);
    }
    if (req.method === 'POST' && pathname === '/api/analyze-upload') {
      return await handleAnalyze(req, res, true);
    }
    if (req.method === 'GET') return serveStatic(req, res, pathname);
    return sendJson(res, 404, { error: 'Not found' });
  } catch (error) {
    return sendJson(res, error.status ?? 500, { error: 'Unexpected server error', detail: error.message });
  }
});

// A full-corpus analysis can take minutes; do not cut the connection.
server.requestTimeout = 0;
server.headersTimeout = 120_000;
server.timeout = 0;

server.listen(config.port, config.host, () => {
  console.log(`docintel listening on http://${config.host}:${config.port}`);
  console.log(`model=${config.subq.model} turnstile=${turnstile.enabled ? 'on' : 'off'} devAllow=${config.devAllowAnalyze}`);
});

export { server, config };
