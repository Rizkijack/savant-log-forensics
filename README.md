# Log Forensics - whole-corpus intrusion reconstruction with SubQ Savant

A public web app for the Subquadratic **Contextmaxxing Competition**, Document
Intelligence category. It reconstructs a multi-stage server intrusion from
three real-world logs (~3.2M tokens) in **one** Savant request, then scores the
answer stage by stage against a ground truth that the model never sees.

Live app: https://savant-log-forensics.0xjustshrimp.workers.dev (Cloudflare Workers, free plan).

## The problem

Forensic reconstruction is a needle-in-a-haystack task where the signal is
spread over weeks and across machines: a first probe on day 1, a second
different account on day 3, a slow brute force over two weeks, one successful
login, a web-server sweep, a root backdoor and a periodic beacon. Any window
that misses one of those days loses the thread. The interesting evidence is
the *connection between distant events*, not any single line.

## Why this needs Savant's 4M-token context (no chunking, no RAG)

The demo corpus is 80,129 lines / 8.27 MB / 3.20M tokens (tiktoken
cl100k_base). Chunking or retrieval would break the task:

- The attacker's lines are ~20 out of 737k raw lines, spread over 20 days,
  across three log formats. Similarity search for "intrusion" retrieves
  thousands of unrelated brute-force lines and can easily drop the one probe
  from day 1.
- Ordering matters: the answer must show chronological progression
  (probe -> brute force -> login -> web probe -> persistence -> beacon).
  A bag of top-k chunks has no global order.
- Cross-source correlation needs the whole picture: an account name in the
  SSH log, the same name in Apache, and a session on a third host.
- Counts matter: `[AGG xN ...]` summaries carry multiplicities that a
  retriever would treat as single lines.

So the app sends the entire corpus as one message and asks for a staged answer
with verbatim quotes. The 4M-token context is the product, not a detail.

## Corpus and compaction (stated openly)

- Sources: [Loghub](https://github.com/logpai/loghub) - OpenSSH, Apache error
  log, Linux syslog (Zenodo record 8196385). Line counts match the official
  Loghub table: 655,146 + 56,481 + 25,567 lines. Official raw downloads:
  - https://zenodo.org/records/8196385/files/SSH.tar.gz?download=1
  - https://zenodo.org/records/8196385/files/Apache.tar.gz?download=1
  - https://zenodo.org/records/8196385/files/Linux.tar.gz?download=1
- The three logs come from **different systems and different periods**. They do
  not describe one real server; the connecting thread is synthetic.
- Compression: lines are grouped per (hour, normalised pattern, IP, username).
  Groups of >= 8 identical-pattern lines within an hour collapse to
  `[AGG xN | first .. last] <one verbatim example>`; smaller groups stay
  verbatim. N is recorded, nothing is dropped silently. The method is
  implemented in `lib/agg.mjs` (tested) and the ratio is ~2.6 chars/token for
  logs.
- The **attack thread is synthetic**: 25 lines (attacker IP 45.155.204.117,
  user `backupsvc`) were planted into the compacted corpus. The IP and the user
  do not occur in the original Loghub data. The ground truth file documents
  every planted line.

## How Savant is used

One request, one corpus, one fixed question. The server builds the prompt
(system instructions + fixed forensic question + full corpus) and sends it to
`subq-savant-1.4` through `POST https://api.subq.ai/v1/chat/completions`
(OpenAI-compatible, `reasoning_effort` configurable), then returns the staged
answer. There is
no free-form prompt field and no general chat: the owner's API key only powers
this one documented task. The question is fixed in `lib/prompt.mjs` on the
server; the client cannot change it.

The **demo analysis is a recorded answer** (`data/demo-answer.json`): the
"Show recorded demo analysis" button replays a Savant answer produced over
the full corpus, so a click costs nothing and makes no API call. Live API
calls happen only for user uploads, which keep every guard (per-IP limit,
global daily limit, token budget, upload cap, Turnstile).

**Result:** 7/7 stages found and quoted from exact log lines, chronological
order correct. Negative controls: an empty answer scores 0/7 and a
scanner-noise answer at most 1/7 (`test/score.test.mjs`).

The recorded demo answer is from a manual Hermes test with Savant; the model grouped the intrusion into five phases containing all seven scored stages. Earlier live runs of this build scored 6/7 and 5/7 (the Dec 11 admin probe was the stage most often missed), so answer quality does vary between runs. Reasoning shares the output allowance: with the default effort and a 4k cap the model spent everything on reasoning and returned no answer, so the app ships `SUBQ_REASONING_EFFORT=low` and a 16k cap.

## Ground-truth rules

- `data/GROUND-TRUTH.md` ships with the project so judges can audit the score.
- It is read **only** after the model answer has been received, inside
  `scoreAnswer()` (`lib/score.mjs`).
- It never enters a prompt or an API request. `buildMessages()` does not see it,
  and a unit test asserts that no ground-truth evidence line can appear in a
  prompt.

## Guardrails

- Per-IP daily limit (`PER_IP_DAILY_LIMIT`, default 3) and a global daily limit
  (`GLOBAL_DAILY_LIMIT`, default 20); state persists in `var/limits.json`.
- Daily token budget (`DAILY_TOKEN_BUDGET`, default 8M): token usage from each
  response is accumulated and no further API call is made once the budget is
  spent.
- Upload size limit (`MAX_UPLOAD_BYTES`, default 24 MB) and per-analysis token
  cap (`MAX_ANALYSIS_TOKENS`, default 3.6M; above that the upload is AGG
  compacted first, and if it still does not fit the 4M context it is refused).
- Cloudflare Turnstile is verified server-side before any analysis. Without
  configured keys the server refuses analyses (except `DEV_ALLOW_ANALYZE=1`
  for local development).
- Uploads are processed in memory and are never written to disk.
- The API key lives only in the server environment; the browser never
  receives it.

## Verification (real runs, not mocked)

Unit tests: `npm test` -> 28 passing (AGG compaction, limiter, Turnstile,
multipart, ground-truth isolation and scoring).

Live checks against the running server:

- `GET /` -> 200, 3123 bytes of HTML; `/app.js` 6017 bytes; `/styles.css` 5615 bytes.
- `GET /api/config`, `GET /api/demo` -> JSON with corpus stats (80,129 lines,
  8,272,199 bytes, ~3.18M estimated tokens; 3,200,437 cl100k reference).
- Full-corpus analysis through the real SubQ API: 3.24M prompt tokens per call,
  ~100-190 s. Scored 6/7 (stages 2-7 found) and 5/7 in the two scored runs.
- Recorded demo: with no upstream API server running at all, the demo click
  returned the recorded answer in 62 ms (proving no API call), with
  `recorded:true`, 7 stages, `found:7`, `quoted:7`, `orderOk:true`; an upload
  in the same state failed with HTTP 502 and gave its slot back.
- Upload path: multipart `.log` upload analysed end to end.
- AGG compaction: a 50-line repeated log compacted from ~1,635 to ~51 estimated
  tokens (1 group); the 120-line sample without repeats was left intact.
- Guards, each proven live with a mock upstream (no API spend):
  - second analysis with `PER_IP_DAILY_LIMIT=1` -> HTTP 429 `ip_limit`;
  - after 45 tokens with `DAILY_TOKEN_BUDGET=40` -> HTTP 429 `token_budget`;
  - analysis without Turnstile configured and without `DEV_ALLOW_ANALYZE=1`
    -> HTTP 503;
  - a failed upstream call releases the reserved slot (state back to 0).
- The guards also fired during my own verification: `ip_limit` and then
  `token_budget` blocked further full-corpus calls.

## Run locally

```bash
# Node 20+ (developed on Node 24). No dependencies.
cp .env.example .env   # fill SUBQ_API_KEY, then export the vars
export SUBQ_API_KEY=...        # from your environment, never in the repo
export DEV_ALLOW_ANALYZE=1     # only for local use without Turnstile keys
npm start
# open http://127.0.0.1:8789
```

If you use a `.env` file, load it with your shell (`set -a; . ./.env; set +a`)
- the server reads only real environment variables.

Tests (no network, no API key needed):

```bash
npm test
```

## Deploy

Any Node host works (a VPS, Fly/Render, a container). For a public
deployment:

1. Set the environment variables from `.env.example`: `SUBQ_API_KEY`,
   `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `HOST=0.0.0.0`,
   `TRUST_PROXY=1` behind a proxy, plus the limit/budget values you want.
2. Run `npm start` behind TLS (the proxy must pass `X-Forwarded-For` if
   `TRUST_PROXY=1`).
3. The `var/` directory holds rate-limit state and must be writable and
   persistent.

No build step, no dependencies, one process.

### Cloudflare Workers (the live deployment)

The public deployment runs as a Worker with static assets and a KV namespace
for the limit state:

- `wrangler.jsonc`: entry `worker/index.mjs`, assets from `public/`, KV binding
  `LIMITS` (create it once with `npx wrangler kv namespace create LIMITS`).
- Secrets, never in the config file:
  `printf '%s' "$SUBQ_API_KEY" | npx wrangler secret put SUBQ_API_KEY`, and the
  same for `TURNSTILE_SECRET_KEY`.
- `npx wrangler deploy` -> https://savant-log-forensics.0xjustshrimp.workers.dev
- The demo answer is bundled from `data/demo-answer.json`; the ground truth is
  bundled as a private module (`worker/ground-truth.json`) and is never served
  as an asset.
- Turnstile is wired with Cloudflare's official test keys (always pass) until
  the owner registers a real widget; the server-side verification path is
  active either way.

Known platform limits on the free plan: 10 ms CPU per request and the
Cloudflare 100-second response window for the origin. Small uploads are far
below both; a multi-million-token upload analysed live could hit them, which is
why the demo itself is a recorded answer.

## Files

```
server.mjs            HTTP server, routes, guards, analysis pipeline
lib/config.mjs        environment configuration
lib/agg.mjs           AGG compaction (same method as the corpus)
lib/tokens.mjs        token estimate for logs
lib/limits.mjs        per-IP / global / token-budget limiter
lib/turnstile.mjs     server-side bot check
lib/subq.mjs          SubQ API client
lib/prompt.mjs        fixed forensic question + prompt builder
lib/score.mjs         ground-truth parsing and 7-stage scoring (post-answer only)
lib/multipart.mjs     stdlib upload parser
public/               vanilla frontend (dark theme, no framework)
test/                 node:test suite
data/                 corpus, questions, materials, ground truth
```

## Data and citation

Logs from Loghub: He, Zhu, He, Lyu. "Loghub: A Large Collection of System Log
Datasets towards Automated Log Analytics." 2023 (ISSRE). Use is free for
research; cite the Loghub paper. The corpus in this repo is derived from the
public Loghub archives and is redistributed for research use.

## Honesty notes

- The three logs are from different systems and periods; the intrusion is a
  synthetic thread, not a real incident.
- The 71 MB of raw Loghub logs are not committed; only the compacted corpus is,
  with links to the official downloads. The AGG method is implemented in
  `lib/agg.mjs` and documented here.
- Token count is exact for cl100k_base (3,200,437); Savant's tokenizer is not
  public, so context headroom is estimated conservatively (~2.6 chars/token,
  leaving ~0.8M tokens of margin in the 4M context).
- PQSB-like claims do not apply here; this app is a document-intelligence
  forensics tool.
