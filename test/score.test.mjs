import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGroundTruth, scoreAnswer, STAGES } from '../lib/score.mjs';
import { buildMessages } from '../lib/prompt.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GT = fs.readFileSync(path.join(ROOT, 'data', 'GROUND-TRUTH.md'), 'utf8');
const PROVEN = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'demo-answer.json'), 'utf8')).answer;

test('the proven reconstruction scores 7/7 with quotes and order', () => {
  const score = scoreAnswer(PROVEN, GT);
  assert.equal(score.found, 7);
  assert.equal(score.quoted, 7);
  assert.equal(score.orderOk, true);
});

test('an empty answer scores 0', () => {
  const score = scoreAnswer('', GT);
  assert.equal(score.found, 0);
  assert.equal(score.orderOk, false);
});

test('a scanner-noise answer stays low', () => {
  const answer = [
    'Dec 11 05:00:00 LabSZ sshd[999]: Failed password for root from 183.62.140.253 port 22 ssh2',
    'Dec 11 05:00:01 LabSZ sshd[999]: Failed password for invalid user pi from 5.188.10.1 port 22 ssh2',
    'Dec 12 01:00:00 LabSZ sshd[999]: Failed password for admin from 139.219.191.138 port 22 ssh2',
    'Dec 13 02:00:00 LabSZ sshd[999]: Failed password for oracle from 58.242.83.25 port 22 ssh2',
  ].join('\n');
  const score = scoreAnswer(answer, GT);
  assert.ok(score.found <= 1, `expected a low score, got ${score.found}/7`);
});

const PERFECT_ANSWER = `
Stage 1 - Dec 11 02:14 probing admin from 45.155.204.117:
  Dec 11 02:14:07 LabSZ sshd[31102]: Invalid user admin from 45.155.204.117
Stage 2 - Dec 13 oracle:
  Dec 13 03:41:52 LabSZ sshd[31877]: Invalid user oracle from 45.155.204.117
Stage 3 - Dec 15..27 backupsvc brute force:
  Dec 15 01:58:31 LabSZ sshd[32410]: Invalid user backupsvc from 45.155.204.117
  Dec 27 03:58:13 LabSZ sshd[35931]: Failed password for backupsvc from 45.155.204.117 port 50128 ssh2
Stage 4 - Dec 28 login:
  Dec 28 03:17:41 LabSZ sshd[36412]: Accepted password for backupsvc from 45.155.204.117 port 51873 ssh2
Stage 5 - Dec 29 apache probe:
  [Thu Dec 29 03:41:12 2005] [error] [client 45.155.204.117] File does not exist: /var/www/html/.env
  [Thu Dec 29 03:42:03 2005] [error] [client 45.155.204.117] script not found or unable to stat: /var/www/cgi-bin/backupsvc.cgi
Stage 6 - Dec 30 persistence:
  Dec 30 04:05:37 combo useradd[8150]: new user: name=sysmon, UID=0, GID=0, home=/root, shell=/bin/bash
  Dec 30 04:09:48 combo crontab[8164]: (sysmon) REPLACE (sysmon)
Stage 7 - Dec 31 beacon:
  Dec 31 04:12:21 combo kernel: IN=eth0 OUT= MAC= SRC=10.0.0.5 DST=45.155.204.117 LEN=60 PROTO=TCP SPT=4444 DPT=443 SYN
`;

test('ground truth parses into the planted evidence lines', () => {
  const lines = parseGroundTruth(GT);
  assert.equal(lines.length, 25);
  assert.ok(lines.some((line) => line.includes('Accepted password for backupsvc from 45.155.204.117')));
});

test('a complete answer scores 7/7 with quotes and order', () => {
  const score = scoreAnswer(PERFECT_ANSWER, GT);
  assert.equal(score.found, 7);
  assert.equal(score.quoted, 7);
  assert.equal(score.orderOk, true);
});

test('a partial answer only credits the stages it covers', () => {
  const answer = 'The attacker logged in on Dec 28: Accepted password for backupsvc from 45.155.204.117';
  const score = scoreAnswer(answer, GT);
  assert.equal(score.found, 1);
  assert.equal(score.stages.find((stage) => stage.id === 4).found, true);
  assert.equal(score.stages.find((stage) => stage.id === 1).found, false);
});

test('an answer without the attacker IP does not credit early stages', () => {
  const answer = 'On Dec 11 someone probed the admin account, and on Dec 13 the oracle account.';
  const score = scoreAnswer(answer, GT);
  assert.equal(score.stages.find((stage) => stage.id === 1).found, false);
  assert.equal(score.stages.find((stage) => stage.id === 2).found, false);
});

test('ground truth never reaches the prompt', () => {
  const prompt = JSON.stringify(buildMessages('a harmless corpus line'));
  for (const line of parseGroundTruth(GT)) {
    const anchor = line.replace(/^\[[^\]]+\]\s*/, '').slice(0, 40);
    assert.ok(!prompt.includes(anchor), `ground truth leaked into prompt: ${anchor}`);
  }
  assert.ok(!prompt.includes('GROUND-TRUTH'));
});

test('every stage has a matcher and an evidence assignment', () => {
  for (const stage of STAGES) {
    assert.ok(stage.match.length > 0, `stage ${stage.id} has no matcher`);
    assert.ok(stage.assign instanceof RegExp, `stage ${stage.id} has no evidence assignment`);
  }
});
