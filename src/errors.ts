import { redactSecrets, sanitizeErrorBody } from './security.js';

export class SudoBotError extends Error {
  constructor(message: string) {
    super(redactSecrets(message));
    this.name = 'SudoBotError';
  }
}

export class SudoBotApiError extends SudoBotError {
  readonly status: number;
  readonly error: string;
  /** Sanitized subset of the API error payload (never raw response bodies). */
  readonly body: unknown;

  constructor(status: number, error: string, body: unknown) {
    const safeError = redactSecrets(String(error || status)).slice(0, 200);
    super(`${status}: ${safeError}`);
    this.name = 'SudoBotApiError';
    this.status = status;
    this.error = safeError;
    this.body = sanitizeErrorBody(body);
  }
}
