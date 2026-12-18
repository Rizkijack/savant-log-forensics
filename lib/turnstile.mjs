// Cloudflare Turnstile server-side verification.
// When no secret/site key is configured the gate reports 'not_configured'
// and the server refuses analyses unless DEV_ALLOW_ANALYZE=1 (local only).
export function createTurnstile({ secret, siteKey, fetchImpl = fetch }) {
  return {
    enabled: Boolean(secret && siteKey),
    async verify(token, ip) {
      if (!secret) return { ok: false, reason: 'not_configured' };
      if (!token) return { ok: false, reason: 'missing_token' };
      const body = new URLSearchParams({ secret, response: token });
      if (ip) body.set('remoteip', ip);
      let data;
      try {
        const res = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST',
          body,
        });
        data = await res.json();
      } catch (error) {
        return { ok: false, reason: `verification_failed: ${error.message}` };
      }
      if (data.success) return { ok: true };
      return { ok: false, reason: (data['error-codes'] ?? []).join(',') || 'invalid_token' };
    },
  };
}
