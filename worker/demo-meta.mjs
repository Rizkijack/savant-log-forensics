// Corpus statistics for the demo panel. These describe data/korpus-final.txt
// (80,129 lines, 8,272,199 bytes, 3,200,437 cl100k tokens); the full corpus is
// not bundled into the Worker because the demo analysis is a recorded answer.
export const DEMO_META = {
  lines: 80129,
  bytes: 8272199,
  tokensEstimate: 3181431,
  tokensReference: 3200437,
  tokensReferenceNote: 'tiktoken cl100k_base count from README-BAHAN.md',
  sources: [
    { name: 'OpenSSH', host: 'LabSZ' },
    { name: 'Apache error log', host: 'web' },
    { name: 'Linux syslog', host: 'combo' },
  ],
  syntheticThread: true,
  syntheticNote: 'The three logs come from different systems and periods; the attack thread is synthetic and planted.',
};
