// Minimal SubQ API client (OpenAI-compatible chat completions).
export async function chatCompletion({
  apiKey,
  baseUrl,
  model,
  messages,
  maxTokens,
  reasoningEffort,
  timeoutMs,
  fetchImpl = fetch,
}) {
  if (!apiKey) throw Object.assign(new Error('SUBQ_API_KEY is not configured'), { status: 503 });
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: maxTokens,
      ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
      stream: false,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const raw = await res.text();
  if (!res.ok) {
    const err = new Error(`SubQ API error ${res.status}: ${raw.slice(0, 400)}`);
    err.status = res.status;
    err.upstreamBody = raw.slice(0, 2000);
    throw err;
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('SubQ API returned non-JSON output');
  }
  const content = data.choices?.[0]?.message?.content ?? '';
  return { content, usage: data.usage ?? {} };
}
