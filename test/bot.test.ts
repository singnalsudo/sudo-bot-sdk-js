import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { Bot, SudoBotApiError, verifyWebhookSignature } from '../src/index.ts';

test('getMe and sendMessage', async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const bot = new Bot({
    token: 'sbot_testtokenvalue1234567890',
    apiBaseUrl: 'https://chat.example',
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith('/me')) {
        return new Response(JSON.stringify({ handle: 'echo_bot' }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, messageId: 'm1' }), { status: 200 });
    },
  });
  const me = await bot.getMe();
  assert.equal(me.handle, 'echo_bot');
  await bot.sendMessage('11111111-1111-1111-1111-111111111111', 'hi');
  assert.equal(calls.length, 2);
  assert.match(String(calls[1]!.init?.headers && (calls[1]!.init!.headers as Record<string, string>)['Idempotency-Key']), /.+/);
});

test('api error', async () => {
  const bot = new Bot({
    token: 'sbot_testtokenvalue1234567890',
    apiBaseUrl: 'https://chat.example',
    fetchImpl: async () => new Response(JSON.stringify({ error: 'feature_disabled' }), { status: 403 }),
  });
  await assert.rejects(() => bot.getMe(), (err: unknown) => {
    assert.ok(err instanceof SudoBotApiError);
    assert.equal(err.error, 'feature_disabled');
    return true;
  });
});

test('webhook signature', () => {
  const secret = '0123456789abcdef';
  const body = Buffer.from('{"updateId":1}');
  const good = 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');
  assert.equal(verifyWebhookSignature(secret, body, good), true);
  assert.equal(verifyWebhookSignature(secret, body, 'sha256=deadbeef'), false);
});
