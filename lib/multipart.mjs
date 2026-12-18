// Minimal multipart/form-data parser (stdlib only), enough for one file
// field plus small text fields.
export function parseMultipart(buffer, boundary) {
  const delimiter = Buffer.from(`--${boundary}`);
  const fields = new Map();
  const files = [];
  let position = buffer.indexOf(delimiter);
  if (position < 0) throw new Error('multipart boundary not found');
  position += delimiter.length;

  while (position < buffer.length) {
    if (buffer.slice(position, position + 2).toString() === '--') break; // closing delimiter
    if (buffer.slice(position, position + 2).toString() === '\r\n') position += 2;
    const headerEnd = buffer.indexOf('\r\n\r\n', position);
    if (headerEnd < 0) break;
    const headerText = buffer.slice(position, headerEnd).toString('utf8');
    const next = buffer.indexOf(delimiter, headerEnd + 4);
    const bodyEnd = next < 0 ? buffer.length : next - 2; // strip CRLF before delimiter
    const body = buffer.slice(headerEnd + 4, bodyEnd);

    const nameMatch = headerText.match(/name="([^"]*)"/);
    const fileMatch = headerText.match(/filename="([^"]*)"/);
    const typeMatch = headerText.match(/content-type:\s*([^\r\n]+)/i);
    const name = nameMatch ? nameMatch[1] : '';
    if (fileMatch) {
      files.push({ field: name, filename: fileMatch[1], contentType: typeMatch ? typeMatch[1].trim() : 'application/octet-stream', data: body });
    } else if (name) {
      fields.set(name, body.toString('utf8'));
    }
    if (next < 0) break;
    position = next + delimiter.length;
  }
  return { fields, files };
}
