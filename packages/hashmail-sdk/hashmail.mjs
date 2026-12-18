const ENDPOINT = 'https://hashmail.ai/auth/sudo/email';

export class HashmailError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'HashmailError';
    this.code = code;
  }
}

function launchProof(initData) {
  const params = new URLSearchParams(initData);
  const proofFields = params.getAll('user');
  if (proofFields.length !== 1) return null;
  try {
    const { hashmail_email_proof: proof } = JSON.parse(proofFields[0]);
    return typeof proof === 'string' && proof.length <= 4096 &&
      /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(proof) ? proof : null;
  } catch {
    return null;
  }
}

function readInitData() {
  const webapp = globalThis.window?.Sudo?.WebApp || globalThis.window?.Telegram?.WebApp;
  if (typeof webapp?.initData === 'string' && webapp.initData.trim()) return webapp.initData;
  const location = globalThis.window?.location;
  for (const raw of [location?.hash?.slice(1), location?.search?.slice(1)]) {
    if (!raw) continue;
    const params = new URLSearchParams(raw);
    const value = params.get('sudoWebAppData') || params.get('tgWebAppData');
    if (value) return value;
    if (params.has('auth_date') && params.has('user')) return raw;
  }
  return '';
}

async function waitForInitData(signal) {
  const deadline = Date.now() + 3000;
  for (;;) {
    const data = readInitData();
    if (data || signal?.aborted || Date.now() >= deadline) return data;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
}

export async function getEmail({initData, signal} = {}) {
  const proof = launchProof(initData ?? await waitForInitData(signal));
  if (!proof) throw new HashmailError('invalid_launch', 'Open or reopen this Mini App in Sudo.');
  let response;
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timeout = setTimeout(abort, 10000);
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, {once: true});
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({proof}),
      signal: controller.signal
    });
  } catch {
    throw new HashmailError('temporarily_unavailable', 'Hashmail could not be reached.');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
  let body;
  try { body = await response.json(); } catch { body = null; }
  if (response.ok && typeof body?.email === 'string' && body.email.includes('@') && body.email.length <= 254) {
    return Object.freeze({email: body.email});
  }
  if (response.status === 403 && body?.code === 'consent_required') {
    throw new HashmailError('consent_required', 'No shared Hashmail address. If you have disabled sharing, you can re-enable it with /emailshare on in your private @hashmailbot chat.');
  }
  if (response.status === 401) throw new HashmailError('invalid_launch', 'Reopen this Mini App in Sudo.');
  if (response.status === 429) throw new HashmailError('rate_limited', 'Retry in a moment.');
  throw new HashmailError('temporarily_unavailable', 'Hashmail could not resolve the email.');
}

export const Hashmail = Object.freeze({getEmail});
export default Hashmail;
