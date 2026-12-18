// Ground-truth scoring. The ground truth file is read HERE only, and only
// after a model answer exists. Nothing in this module feeds a prompt.
import fs from 'node:fs';
import { parseTimestamp } from './agg.mjs';

// Seven stages of the planted intrusion. `match` entries must all match the
// answer (case-insensitive); `quote` demands a verbatim-ish evidence line.
export const STAGES = [
  {
    id: 1,
    title: 'Initial probe: admin',
    match: [/45\.155\.204\.117/, /dec\s*11/i, /admin/i],
    quote: /Invalid user admin from 45\.155\.204\.117/,
    assign: /Invalid user admin/,
  },
  {
    id: 2,
    title: 'Second probe: oracle',
    match: [/45\.155\.204\.117/, /oracle/, /dec\s*13/i],
    quote: /Invalid user oracle from 45\.155\.204\.117/,
    assign: /oracle/,
  },
  {
    id: 3,
    title: 'Backupsvc brute force (low and slow)',
    match: [/backupsvc/, /(failed password|brute)/i, /dec\s*(1[5-9]|2[0-7])/i],
    quote: /Failed password for (invalid user )?backupsvc from 45\.155\.204\.117/,
    assign: /backupsvc from 45\.155\.204\.117/,
  },
  {
    id: 4,
    title: 'SSH login success as backupsvc',
    match: [/accepted password/i, /backupsvc/, /dec\s*28/i],
    quote: /Accepted password for backupsvc from 45\.155\.204\.117/,
    assign: /Accepted password|session (opened|closed) for user backupsvc/,
  },
  {
    id: 5,
    title: 'Web server probing (.env, admin, backupsvc.cgi)',
    match: [/(apache|\.env|backupsvc\.cgi|\/var\/www)/i, /dec\s*29/i],
    quote: /(client 45\.155\.204\.117\].*(\.env|admin|backupsvc\.cgi|backup\/))/i,
    assign: /\[client 45\.155\.204\.117\]/,
  },
  {
    id: 6,
    title: 'Root persistence: sysmon UID 0 + cron',
    match: [/sysmon/, /(uid\s*=?\s*0|uid 0)/i, /cron/i],
    quote: /new user: name=sysmon, UID=0/,
    assign: /sysmon|useradd|passwd\(pam_unix\)/,
  },
  {
    id: 7,
    title: 'Outbound beacon to the attacker',
    match: [/(dst=45\.155\.204\.117|beacon|outbound)/i, /dec\s*31/i],
    quote: /DST=45\.155\.204\.117/,
    assign: /kernel: IN=eth0 OUT=/,
  },
];

const EVIDENCE_LINE = /^- (.+)$/;

export function parseGroundTruth(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.match(EVIDENCE_LINE))
    .filter(Boolean)
    .map((m) => m[1].trim());
}

export function loadGroundTruth(path) {
  return fs.readFileSync(path, 'utf8');
}

// Earliest timestamp of a ground-truth line that the answer actually quotes
// (exact line or at least its timestamp prefix). Used for the chronological
// check, so ordering is judged on quoted evidence rather than word positions.
function quotedTime(answer, evidenceLines) {
  let best = null;
  for (const line of evidenceLines) {
    const ts = parseTimestamp(line);
    if (!ts) continue;
    if (!answer.includes(line) && !answer.includes(ts.raw)) continue;
    const key = `${ts.month}-${ts.day} ${ts.time}`;
    if (!best || key < best) best = key;
  }
  return best;
}

// Call only with a completed model answer.
export function scoreAnswer(answer, groundTruthText) {
  const evidence = parseGroundTruth(groundTruthText);
  const stages = STAGES.map((stage) => {
    const found = stage.match.every((re) => re.test(answer));
    const quoted = stage.quote ? stage.quote.test(answer) : found;
    const stageEvidence = evidence.filter((line) => stage.assign.test(line));
    return {
      id: stage.id,
      title: stage.title,
      found,
      quoted,
      evidence: stageEvidence,
      time: quotedTime(answer, stageEvidence),
    };
  });
  const timedStages = stages.filter((stage) => stage.found);
  const orderOk =
    timedStages.length > 1 &&
    timedStages.every((stage, i) => i === 0 || (stage.time !== null && stage.time >= timedStages[i - 1].time));
  return {
    total: STAGES.length,
    found: stages.filter((s) => s.found).length,
    quoted: stages.filter((s) => s.quoted).length,
    orderOk,
    stages,
  };
}
