import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

export function verifyWebAppInitData(
  botToken: string,
  initData: string,
  maxAgeSeconds = 86_400,
): Record<string, string> {
  const params = new URLSearchParams(initData);
  const received = params.get('hash');
  if (!received) {
    throw new Error('missing hash');
  }
  params.delete('hash');
  const pairs = [...params.entries()].sort(([a], [b]) => a.localeCompare(b));
  const dataCheck = pairs.map(([k, v]) => `${k}=${v}`).join('\n');
  const secretKey = createHmac('sha256', 'WebAppData')
    .update(createHash('sha256').update(botToken).digest())
    .digest();
  const expected = createHmac('sha256', secretKey).update(dataCheck).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(received, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error('bad signature');
  }
  const authDate = Number(params.get('auth_date') || '0');
  if (maxAgeSeconds > 0 && Math.abs(Math.floor(Date.now() / 1000) - authDate) > maxAgeSeconds) {
    throw new Error('expired');
  }
  return Object.fromEntries(pairs);
}
