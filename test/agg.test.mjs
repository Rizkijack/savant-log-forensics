import test from 'node:test';
import assert from 'node:assert/strict';
import { compact, parseTimestamp, normalizeLine, extractIp, extractUser } from '../lib/agg.mjs';

test('timestamp parsing for syslog and apache formats', () => {
  assert.deepEqual(parseTimestamp('Dec 11 02:14:07 LabSZ sshd[31102]: Invalid user admin from 1.2.3.4'), {
    month: '12', day: '11', time: '02:14:07', raw: 'Dec 11 02:14:07',
  });
  const apache = parseTimestamp('[Thu Dec 29 03:41:12 2005] [error] [client 1.2.3.4] File does not exist: /var/www/html/.env');
  assert.equal(apache.month, '12');
  assert.equal(apache.day, '29');
  assert.equal(parseTimestamp('no timestamp here'), null);
});

test('normalisation masks volatile parts', () => {
  const a = normalizeLine('Dec 11 02:14:07 host sshd[123]: Failed password for root from 1.2.3.4 port 51244 ssh2');
  const b = normalizeLine('Dec 12 03:15:09 host sshd[999]: Failed password for root from 9.8.7.6 port 2222 ssh2');
  assert.equal(a, b);
  assert.match(a, /<TS>/);
  assert.match(a, /<IP>/);
  assert.match(a, /\[PID\]/);
});

test('IP and user extraction', () => {
  assert.equal(extractIp('from 45.155.204.117 port 1 ssh2'), '45.155.204.117');
  assert.equal(extractUser('Failed password for invalid user backupsvc from 1.2.3.4'), 'backupsvc');
  assert.equal(extractUser('Accepted password for backupsvc from 1.2.3.4'), 'backupsvc');
  assert.equal(extractUser('new user: name=sysmon, UID=0, GID=0'), 'sysmon');
});

test('groups of >= 8 collapse to one AGG line with a full example', () => {
  const lines = Array.from({ length: 9 }, (_, i) =>
    `Dec 11 02:0${i}:00 host sshd[${100 + i}]: Failed password for root from 1.2.3.4 port ${2000 + i} ssh2`);
  const result = compact(lines.join('\n'));
  assert.equal(result.groups, 1);
  assert.equal(result.text.split('\n').length, 1);
  assert.match(result.text, /^\[AGG x9 \| Dec 11 02:00:00 \.\. Dec 11 02:08:00\] Dec 11 02:00:00 host sshd\[100\]: Failed password for root from 1\.2\.3\.4 port 2000 ssh2$/);
});

test('small groups stay verbatim and in order', () => {
  const text = 'Dec 11 02:00:00 h sshd[1]: one\nDec 11 02:00:01 h sshd[2]: two';
  const result = compact(text);
  assert.equal(result.text, text);
  assert.equal(result.groups, 0);
});

test('different users or IPs are not merged', () => {
  const make = (user, ip, i) => `Dec 11 02:0${i}:00 h sshd[${i}]: Failed password for ${user} from ${ip} port 1 ssh2`;
  const lines = [];
  for (let i = 0; i < 4; i += 1) lines.push(make('root', '1.1.1.1', i));
  for (let i = 0; i < 4; i += 1) lines.push(make('admin', '2.2.2.2', i));
  const result = compact(lines.join('\n'));
  assert.equal(result.groups, 0, 'two groups of 4 stay below the threshold');
});

test('lines spanning hours are separate groups', () => {
  const lines = Array.from({ length: 8 }, (_, i) =>
    `Dec 11 ${String(i).padStart(2, '0')}:00:00 h sshd[1]: Failed password for root from 1.2.3.4 port 1 ssh2`);
  const result = compact(lines.join('\n'));
  assert.equal(result.groups, 0, '8 lines but one per hour');
});
