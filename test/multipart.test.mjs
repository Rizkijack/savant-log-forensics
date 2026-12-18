import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMultipart } from '../lib/multipart.mjs';

const BOUNDARY = '----docintelboundary';

function buildBody() {
  return Buffer.from(
    `--${BOUNDARY}\r\n` +
      'Content-Disposition: form-data; name="turnstileToken"\r\n\r\n' +
      'tok-123\r\n' +
      `--${BOUNDARY}\r\n` +
      'Content-Disposition: form-data; name="file"; filename="host.log"\r\n' +
      'Content-Type: text/plain\r\n\r\n' +
      'Dec 11 02:14:07 host sshd[1]: Invalid user admin from 1.2.3.4\r\nDec 11 02:14:09 second line\r\n' +
      `--${BOUNDARY}--\r\n`,
    'utf8',
  );
}

test('parses a text field and a file field', () => {
  const { fields, files } = parseMultipart(buildBody(), BOUNDARY);
  assert.equal(fields.get('turnstileToken'), 'tok-123');
  assert.equal(files.length, 1);
  assert.equal(files[0].filename, 'host.log');
  const text = files[0].data.toString('utf8');
  assert.match(text, /Invalid user admin/);
  assert.match(text, /second line/);
  assert.ok(!text.endsWith('\r\n'), 'trailing CRLF before the boundary is stripped');
});

test('rejects a body without the boundary', () => {
  assert.throws(() => parseMultipart(Buffer.from('nope'), BOUNDARY), /boundary not found/);
});
