import test from 'node:test';
import assert from 'node:assert/strict';
import { createTurnstile } from '../lib/turnstile.mjs';

function fakeFetch(response) {
  const calls = [];
  const impl = async (url, options) => {
    calls.push({ url, options });
    return { json: async () => response };
  };
  impl.calls = calls;
  return impl;
}

test('a valid token passes and the secret stays server-side in the form body', async () => {
  const fetchImpl = fakeFetch({ success: true });
  const turnstile = createTurnstile({ secret: 'server-secret', siteKey: 'site-key', fetchImpl });
  assert.equal(turnstile.enabled, true);
  const result = await turnstile.verify('user-token', '1.2.3.4');
  assert.equal(result.ok, true);
  const body = fetchImpl.calls[0].options.body;
  assert.equal(body.get('secret'), 'server-secret');
  assert.equal(body.get('response'), 'user-token');
  assert.equal(body.get('remoteip'), '1.2.3.4');
});

test('a rejected token fails with the upstream error codes', async () => {
  const fetchImpl = fakeFetch({ success: false, 'error-codes': ['invalid-input-response'] });
  const turnstile = createTurnstile({ secret: 's', siteKey: 'k', fetchImpl });
  const result = await turnstile.verify('bad', '1.2.3.4');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'invalid-input-response');
});

test('missing token never calls upstream', async () => {
  const fetchImpl = fakeFetch({ success: true });
  const turnstile = createTurnstile({ secret: 's', siteKey: 'k', fetchImpl });
  const result = await turnstile.verify('', '1.2.3.4');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'missing_token');
  assert.equal(fetchImpl.calls.length, 0);
});

test('without a secret the gate reports not_configured', async () => {
  const turnstile = createTurnstile({ secret: '', siteKey: '', fetchImpl: fakeFetch({ success: true }) });
  assert.equal(turnstile.enabled, false);
  const result = await turnstile.verify('token', '1.2.3.4');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'not_configured');
});
