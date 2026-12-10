import { Bot } from '../dist/index.js';

const token = process.env.SUDO_BOT_TOKEN;
const apiBaseUrl = process.env.SUDO_BOTS_URL || 'https://chat.sudo-i.xyz';
if (!token) {
  console.error('SUDO_BOT_TOKEN required');
  process.exit(1);
}

const bot = new Bot({ token, apiBaseUrl });

bot.onCommand('start', async (update) => {
  const chatId = update.message?.chat.id;
  if (chatId) {
    await bot.sendMessage(chatId, 'Hello from Sudo Bot SDK (JS). Send any text to echo.');
  }
});

bot.onMessage(async (update) => {
  const text = update.message?.text;
  const chatId = update.message?.chat.id;
  if (!text || !chatId || text.startsWith('/')) return;
  await bot.sendMessage(chatId, text);
});

const me = await bot.getMe();
console.log('running as', me.handle || me.botId);
await bot.startPolling();
