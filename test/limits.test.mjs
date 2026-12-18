import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLimiter } from '../lib/limits.mjs';

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'docintel-limits-'));
}

function makeLimiter(overrides = {}) {
  return createLimiter({
    stateDir: tempDir(),
    perIpDailyLimit: 2,
    globalDailyLimit: 3,
    dailyTokenBudget: 100,
    now: () => new Date('2026-12-18T10:00:00Z'),
    ...overrides,
  });
}

test('per-IP limit blocks the third analysis', async () => {
  const limiter = makeLimiter();
  assert.equal((await limiter.reserve('1.1.1.1')).ok, true);
  assert.equal((await limiter.reserve('1.1.1.1')).ok, true);
  const third = await limiter.reserve('1.1.1.1');
  assert.equal(third.ok, false);
  assert.equal(third.reason, 'ip_limit');
});

test('global limit applies across IPs', async () => {
  const limiter = makeLimiter();
  await limiter.reserve('1.1.1.1');
  await limiter.reserve('1.1.1.1');
  await limiter.reserve('2.2.2.2');
  const other = await limiter.reserve('3.3.3.3');
  assert.equal(other.ok, false);
  assert.equal(other.reason, 'global_limit');
});

test('token budget stops further analyses', async () => {
  const limiter = makeLimiter();
  await limiter.reserve('1.1.1.1');
  await limiter.recordTokens(120);
  const next = await limiter.reserve('1.1.1.1');
  assert.equal(next.ok, false);
  assert.equal(next.reason, 'token_budget');
});

test('release returns the slot after a failed call', async () => {
  const limiter = makeLimiter();
  await limiter.reserve('1.1.1.1');
  await limiter.release('1.1.1.1');
  assert.equal(limiter.snapshot().total, 0);
  assert.equal((await limiter.reserve('1.1.1.1')).ok, true);
});

test('counters reset on a new day', async () => {
  const dir = tempDir();
  let today = new Date('2026-12-18T10:00:00Z');
  const limiter = createLimiter({
    stateDir: dir,
    perIpDailyLimit: 1,
    globalDailyLimit: 1,
    dailyTokenBudget: 10,
    now: () => today,
  });
  await limiter.reserve('1.1.1.1');
  assert.equal((await limiter.reserve('1.1.1.1')).ok, false);
  today = new Date('2026-12-19T00:01:00Z');
  assert.equal((await limiter.reserve('1.1.1.1')).ok, true);
});

test('state survives a restart', async () => {
  const dir = tempDir();
  const opts = { stateDir: dir, perIpDailyLimit: 1, globalDailyLimit: 5, dailyTokenBudget: 100, now: () => new Date('2026-12-18T10:00:00Z') };
  const first = createLimiter(opts);
  await first.reserve('1.1.1.1');
  const second = createLimiter(opts);
  const result = await second.reserve('1.1.1.1');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'ip_limit');
});
