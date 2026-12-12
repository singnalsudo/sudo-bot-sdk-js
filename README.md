# @singnalsudo/bot-sdk

Official JavaScript/TypeScript SDK for the **Sudo Messenger Bot API**.

## Install

```bash
npm install @singnalsudo/bot-sdk
```

## Quickstart

```ts
import { Bot } from '@singnalsudo/bot-sdk';

// Like Telegram: token only — production API is the default.
const bot = new Bot({ token: process.env.SUDO_BOT_TOKEN! });

bot.onCommand('start', async (update) => {
  await bot.sendMessage(update.message!.chat.id, 'Welcome!');
});

bot.onMessage(async (update) => {
  const text = update.message?.text;
  if (text) await bot.sendMessage(update.message!.chat.id, text);
});

await bot.startPolling();
```

Optional: `apiBaseUrl` only when pointing at local/staging (defaults to `https://chat.sudo-i.xyz`).

## Features

- Long-poll (`startPolling`) with backoff
- `sendMessage` with automatic idempotency keys
- Media: `sendPhoto`, `sendDocument`, `sendAudio`, `sendVideo`, `sendVoice`, `sendAnimation`, `sendSticker`
- `sendChatAction` (typing / upload indicators)
- Public user fields on `message.from` + `getChat(chatId)`
- Webhook client (`setWebhook`, `deleteWebhook`, `getWebhookInfo`)
- Webhook server (`startWebhook`, `verifyWebhookSignature`)
- Command menu (`setMyCommands` / `getMyCommands`)
- Mini App `verifyWebAppInitData`

Keep-alive is handled by the platform `fetch` / undici connection pool. Prefer a stable Node 20+ runtime close to your Sudo chat region for lowest latency.

## License

MIT
