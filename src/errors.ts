export class SudoBotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SudoBotError';
  }
}

export class SudoBotApiError extends SudoBotError {
  readonly status: number;
  readonly error: string;
  readonly body: unknown;

  constructor(status: number, error: string, body: unknown) {
    super(`${status}: ${error}`);
    this.name = 'SudoBotApiError';
    this.status = status;
    this.error = error;
    this.body = body;
  }
}
