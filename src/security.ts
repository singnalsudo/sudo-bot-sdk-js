/** Redact bot tokens and bearer headers from strings before logging or surfacing. */
export function redactSecrets(value: string): string {
  return String(value || '')
    .replace(/\bsbot_[A-Za-z0-9_-]+/g, 'sbot_[REDACTED]')
    .replace(/(Bearer\s+)\S+/gi, '$1[REDACTED]');
}

/** Safe one-line error text for logs (never include tokens or raw API bodies). */
export function safeErrorMessage(err: unknown): string {
  if (err == null) return 'unknown_error';
  if (typeof err === 'string') return redactSecrets(err);
  const msg = err instanceof Error ? err.message : String(err);
  return redactSecrets(msg).slice(0, 240);
}

/**
 * Strip oversized / sensitive fields from API error payloads before attaching to errors.
 * Never keep raw response text — it can contain tokens or internal details.
 */
export function sanitizeErrorBody(body: unknown): unknown {
  if (body == null) return undefined;
  if (typeof body !== 'object') {
    return typeof body === 'string' ? redactSecrets(body).slice(0, 200) : body;
  }
  const src = body as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of ['error', 'code', 'message', 'ok', 'status']) {
    if (key in src) {
      const v = src[key];
      out[key] = typeof v === 'string' ? redactSecrets(v).slice(0, 200) : v;
    }
  }
  return out;
}
