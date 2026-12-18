const $ = (id) => document.getElementById(id);

const state = { turnstileToken: '', turnstileSiteKey: null, busy: false };

function fmt(n) {
  return typeof n === 'number' ? n.toLocaleString('en-US') : n;
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value);
  }
  for (const child of children) {
    if (child !== null && child !== undefined) node.append(child);
  }
  return node;
}

async function getJson(url, options) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function renderStats(demo) {
  const dl = $('stats');
  dl.replaceChildren();
  const rows = [
    ['Lines', fmt(demo.lines)],
    ['Tokens', `~${fmt(demo.tokensEstimate)}`, `reference ${fmt(demo.tokensReference)} (cl100k)`],
    ['Size', `${(demo.bytes / 1e6).toFixed(1)} MB`],
    ['Sources', demo.sources.map((s) => s.name).join(' + ')],
  ];
  for (const [label, value, extra] of rows) {
    const dd = el('dd', { text: value });
    if (extra) dd.append(' ', el('small', { text: extra }));
    dl.append(el('div', {}, el('dt', { text: label }), dd));
  }
  $('corpus-note').textContent = `${demo.syntheticNote} Token figure: ${demo.tokensReferenceNote}.`;
  $('question').textContent = demo.question;
  $('supporting').replaceChildren(...demo.supporting.map((q) => el('li', { text: q })));
  $('supporting-wrap').hidden = false;
}

function setBusy(busy) {
  state.busy = busy;
  $('analyze-demo').disabled = busy;
  $('analyze-upload').disabled = busy;
  $('progress').hidden = !busy;
}

function showError(message) {
  const box = $('error');
  box.hidden = !message;
  box.textContent = message || '';
}

function renderScore(score) {
  $('score-panel').hidden = false;
  $('score-meta').textContent =
    `${score.found}/${score.total} stages found, ${score.quoted} with a verbatim quote, ` +
    `chronological order ${score.orderOk ? 'correct' : 'not proven'}`;
  const body = $('score-body');
  body.replaceChildren();
  for (const stage of score.stages) {
    const badge = (ok, yes, no) => el('span', { class: `badge ${ok ? 'ok' : 'bad'}`, text: ok ? yes : no });
    const evidence = el('ul', { class: 'evidence' });
    for (const line of stage.evidence) evidence.append(el('li', { text: line }));
    body.append(
      el('tr', {},
        el('td', { text: String(stage.id) }),
        el('td', { text: stage.title }),
        el('td', {}, badge(stage.found, 'found', 'missed')),
        el('td', {}, badge(stage.quoted, 'quoted', 'no quote')),
        el('td', {}, evidence),
      ),
    );
  }
}

function renderResult(result) {
  $('answer-panel').hidden = false;
  const usage = result.usage || {};
  const parts = [`model ${result.model}`];
  if (result.elapsedMs) parts.push(`elapsed ${(result.elapsedMs / 1000).toFixed(1)}s`);
  else parts.push('recorded demo answer');
  if (usage.prompt_tokens) parts.push(`prompt ${fmt(usage.prompt_tokens)} tokens`);
  if (usage.completion_tokens) parts.push(`completion ${fmt(usage.completion_tokens)} tokens`);
  if (result.compaction?.applied) {
    parts.push(`AGG compaction ~${fmt(result.compaction.beforeTokens)} -> ~${fmt(result.compaction.afterTokens)} tokens (${result.compaction.groups} groups)`);
  }
  $('answer-meta').textContent = parts.join(' | ');
  $('answer').textContent = result.answer;
  renderScore(result.score);
  $('score-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function runAnalysis(requestFactory) {
  if (state.busy) return;
  showError('');
  $('answer-panel').hidden = true;
  $('score-panel').hidden = true;
  setBusy(true);
  try {
    const result = await getJson('/api/analyze', requestFactory());
    renderResult(result);
  } catch (error) {
    showError(error.message);
  } finally {
    setBusy(false);
  }
}

async function runUpload() {
  const file = $('logfile').files?.[0];
  if (!file) return showError('Choose a log file first.');
  if (state.busy) return;
  showError('');
  $('answer-panel').hidden = true;
  $('score-panel').hidden = true;
  setBusy(true);
  try {
    const form = new FormData();
    form.append('file', file);
    form.append('turnstileToken', state.turnstileToken);
    const result = await getJson('/api/analyze-upload', { method: 'POST', body: form });
    renderResult(result);
  } catch (error) {
    showError(error.message);
  } finally {
    setBusy(false);
  }
}

function setupTurnstile(siteKey) {
  if (!siteKey) return;
  state.turnstileSiteKey = siteKey;
  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.async = true;
  script.onload = () => {
    window.turnstile.render('#turnstile', {
      sitekey: siteKey,
      theme: 'dark',
      callback: (token) => { state.turnstileToken = token; },
      'expired-callback': () => { state.turnstileToken = ''; },
    });
  };
  document.head.appendChild(script);
}

async function init() {
  try {
    const [config, demo] = await Promise.all([getJson('/api/config'), getJson('/api/demo')]);
    renderStats(demo);
    setupTurnstile(config.turnstileSiteKey);
    $('status').textContent = `${config.model} | ${config.contextLimitTokens.toLocaleString('en-US')} token context`;
    $('status').classList.add('live');
    $('analyze-demo').disabled = false;
    $('analyze-upload').disabled = false;
    $('analyze-demo').addEventListener('click', () =>
      runAnalysis(() => ({
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'demo', turnstileToken: state.turnstileToken }),
      })));
    $('analyze-upload').addEventListener('click', runUpload);
  } catch (error) {
    $('status').textContent = 'offline';
    showError(`Could not load the app: ${error.message}`);
  }
}

init();
