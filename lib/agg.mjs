// AGG compaction: the exact method documented in README-BAHAN.md.
// Lines are grouped per (hour, normalised pattern, IP, username). Groups of
// >= threshold lines within one hour collapse to one summary line:
//   [AGG xN | first .. last] <one verbatim example line>
// Small groups and lines without a timestamp are kept verbatim. Nothing is
// dropped silently: N is recorded in the summary.

const MONTH_NAMES = {
  Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
  Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12',
};

const SYSLOG_TS = /^([A-Z][a-z]{2})\s+(\d{1,2})\s+(\d{2}:\d{2}:\d{2})/;
const APACHE_TS = /^\[([A-Z][a-z]{2}) ([A-Z][a-z]{2})\s+(\d{1,2}) (\d{2}:\d{2}:\d{2}) (\d{4})\]/;
const ISO_TS = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2}:\d{2})/;

export function parseTimestamp(line) {
  const iso = line.match(ISO_TS);
  if (iso) return { month: iso[2], day: iso[3], time: iso[4], raw: iso[0] };
  const apache = line.match(APACHE_TS);
  if (apache) {
    const month = MONTH_NAMES[apache[2]] ?? '00';
    return { month, day: apache[3].padStart(2, '0'), time: apache[4], raw: apache[0] };
  }
  const syslog = line.match(SYSLOG_TS);
  if (syslog) {
    const month = MONTH_NAMES[syslog[1]] ?? '00';
    return { month, day: syslog[2].padStart(2, '0'), time: syslog[3], raw: syslog[0] };
  }
  return null;
}

export function extractIp(line) {
  const match = line.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/);
  return match ? match[1] : '';
}

export function extractUser(line) {
  const patterns = [
    /(?:Invalid user|invalid user) (\S+)/,
    /Failed password for (?:invalid user )?(\S+)/,
    /Accepted password for (\S+)/,
    /session (?:opened|closed) for user (\S+)/,
    /new user: name=([^,\s]+)/,
    /password changed for (\S+)/,
    /\((\S+)\) REPLACE/,
    /user=(\S+)/,
  ];
  for (const pattern of patterns) {
    const match = line.match(pattern);
    if (match) return match[1].replace(/[,;]+$/, '');
  }
  return '';
}

// Normalise a line into a pattern: timestamps, IPs, PIDs, ports, numbers,
// hex blobs and usernames are masked so mechanically repeated lines collide.
export function normalizeLine(line) {
  let out = line;
  out = out.replace(APACHE_TS, '<TS>');
  out = out.replace(ISO_TS, '<TS>');
  out = out.replace(SYSLOG_TS, '<TS>');
  out = out.replace(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/g, '<IP>');
  out = out.replace(/\[\d+\]/g, '[PID]');
  out = out.replace(/\bport \d+\b/g, 'port <PORT>');
  out = out.replace(/\b0x[0-9a-fA-F]+\b/g, '<HEX>');
  out = out.replace(/\b[A-Fa-f0-9]{16,}\b/g, '<HEX>');
  const user = extractUser(line);
  if (user) out = out.split(user).join('<USER>');
  out = out.replace(/\b\d+\b/g, '<N>');
  return out.trim();
}

export function groupKey(line) {
  const ts = parseTimestamp(line);
  const hour = ts ? `hour-${ts.month}-${ts.day}-${ts.time.slice(0, 2)}` : 'hour-unknown';
  return [hour, normalizeLine(line), extractIp(line), extractUser(line)].join('\u0000');
}

// Compact `text`; returns {text, groups, keptLines, inputLines}.
export function compact(text, { threshold = 8 } = {}) {
  const lines = text.split(/\r?\n/);
  const groups = new Map();
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === '') continue;
    const key = groupKey(line);
    const group = groups.get(key);
    if (group) {
      group.count += 1;
      group.last = line;
      group.indices.push(i);
    } else {
      groups.set(key, { count: 1, firstIndex: i, first: line, last: line, indices: [i] });
    }
  }

  const out = [];
  let groupsEmitted = 0;
  let keptLines = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === '') continue;
    const group = groups.get(groupKey(line));
    if (!group || group.firstIndex !== i) continue;
    if (group.count >= threshold) {
      const firstTs = parseTimestamp(group.first);
      const lastTs = parseTimestamp(group.last);
      const span = `${firstTs ? firstTs.raw : '?'} .. ${lastTs ? lastTs.raw : '?'}`;
      out.push(`[AGG x${group.count} | ${span}] ${group.first}`);
      groupsEmitted += 1;
    } else {
      // Re-emit small groups verbatim, in original order.
      for (const index of group.indices) {
        out.push(lines[index]);
        keptLines += 1;
      }
    }
  }
  return { text: out.join('\n'), groups: groupsEmitted, keptLines, inputLines: lines.length };
}
