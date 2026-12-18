// The forensic question is fixed server-side. There is deliberately no free
// prompt input: the owner's API key must not be usable as a general chatbot.
// This module never sees the ground truth.
export const FORENSIC_QUESTION = `You are given three server logs (OpenSSH, Apache error log, Linux syslog)
in one corpus. Lines starting with \`[AGG xN | first .. last]\` summarize N
mechanically repeated lines from the same hour, pattern, IP and user;
the original line after the bracket is one verbatim example.

Reconstruct the complete intrusion that connects all three logs.
Who is the attacker (IP), when did the attack start, which accounts were
probed, when and how did the attacker first get in, and what did they do
after getting in across the web server and the operating system?
Quote the exact log lines as evidence for every stage, in chronological
order. Distinguish this intrusion from the background brute-force noise:
most failed logins in these logs are unrelated scanners.`;

export const SUPPORTING_QUESTIONS = [
  'Which source IP is the most persistent across the whole corpus, and over how many days?',
  'List every successful SSH login in the corpus: user, source IP, time. Which of them look suspicious and why?',
  'Which usernames were probed by scanners, and which single account was targeted repeatedly by one IP over weeks before a success?',
  'Are there signs of persistence being installed anywhere in the three logs? Quote the evidence.',
  'What is the busiest hour of failed logins, and which IPs drove it?',
];

const SYSTEM_PROMPT = `You are a forensic log analyst. Work only from the corpus the user provides.
Structure your answer as seven stages in chronological order. For every stage:
- a one-line summary,
- the exact log lines quoted verbatim as evidence,
- the source log the lines came from (SSH, Apache or Linux).
Start from the earliest appearance of the attacker's IP in the corpus, even if it is
only a probe against an invalid account, and do not omit any stage between the first
probe and the final activity. Use the timestamps to order the stages.
End with the attacker IP, the compromised account and the persistence mechanism.
If a stage is not present in the corpus, say so explicitly instead of guessing.`;

export function buildMessages(corpus) {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: `${FORENSIC_QUESTION}\n\n=== CORPUS (${corpus.length} characters) ===\n${corpus}` },
  ];
}
