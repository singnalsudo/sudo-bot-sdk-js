export type HashmailErrorCode = 'invalid_launch' | 'consent_required' | 'rate_limited' | 'temporarily_unavailable';

export class HashmailError extends Error {
  constructor(code: HashmailErrorCode, message: string);
  readonly code: HashmailErrorCode;
}

export interface GetEmailOptions {
  initData?: string;
  signal?: AbortSignal;
}

export interface HashmailIdentity {
  readonly email: string;
}

export function getEmail(options?: GetEmailOptions): Promise<HashmailIdentity>;
export const Hashmail: Readonly<{getEmail: typeof getEmail}>;
export default Hashmail;
