import { randomBytes } from 'node:crypto';
import { SudoBotApiError, SudoBotError } from './errors.js';
import { redactSecrets, safeErrorMessage, sanitizeErrorBody } from './security.js';

export type InlineKeyboardButton = {
  text: string;
  callbackData?: string;
  url?: string;
};

export type ReplyKeyboardButton = { text: string };

export type InlineKeyboardMarkup = {
  inlineKeyboard: InlineKeyboardButton[][];
};

export type ReplyKeyboardMarkup = {
  keyboard: ReplyKeyboardButton[][];
  resizeKeyboard?: boolean;
  oneTimeKeyboard?: boolean;
};

export type ReplyKeyboardRemove = { removeKeyboard: true };

export type ReplyMarkup =
  | InlineKeyboardMarkup
  | ReplyKeyboardMarkup
  | ReplyKeyboardRemove;

export type Message = {
  messageId: string;
  date: number;
  chat: { id: string; type: string };
  from?: {
    id: string;
    isBot?: boolean;
    firstName?: string;
    lastName?: string;
    username?: string;
    languageCode?: string;
    about?: string;
  };
  text?: string;
  photo?: { fileId: string; url?: string }[];
  document?: { fileId: string; fileName?: string; url?: string };
  replyMarkup?: ReplyMarkup;
};

export type CallbackQuery = {
  id: string;
  from: { id: string; isBot?: boolean; firstName?: string; username?: string };
  message?: Message;
  data?: string;
  chatInstance?: string;
};

export type Update = {
  updateId: number;
  message?: Message;
  callbackQuery?: CallbackQuery;
  editedMessage?: Message;
};

export type UpdateHandler = (update: Update) => void | Promise<void>;
export type CallbackQueryHandler = (query: CallbackQuery, update: Update) => void | Promise<void>;

export type SendMessageOptions = {
  idempotencyKey?: string;
  parseMode?: string;
  replyMarkup?: ReplyMarkup;
  /** When true, previous tracked message for this chat is treated as replaced (edit). */
  editMessageId?: string;
};

export type SendPhotoOptions = {
  caption?: string;
  parseMode?: string;
  replyMarkup?: ReplyMarkup;
  idempotencyKey?: string;
};

export type SendDocumentOptions = {
  caption?: string;
  parseMode?: string;
  replyMarkup?: ReplyMarkup;
  idempotencyKey?: string;
  fileName?: string;
};

/** Production Bot API host (same role as api.telegram.org). Override only for local/staging. */
export const DEFAULT_API_BASE_URL = 'https://chat.sudo-i.xyz';

export type BotOptions = {
  token: string;
  /** Defaults to production `https://chat.sudo-i.xyz`. Set only for local/staging. */
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

/** Prefix users type (or clients emit) to trigger callback_query handling. */
export const TAP_PREFIX = '/tap ';

/**
 * Text-backend keyboard hint — labels only.
 * Never embeds callbackData, /tap protocol, or other control-plane details in chat text.
 */
function formatReplyMarkup(markup?: ReplyMarkup): string {
  if (!markup) return '';
  if ('removeKeyboard' in markup && markup.removeKeyboard) {
    return '';
  }
  if ('inlineKeyboard' in markup && markup.inlineKeyboard) {
    const lines = markup.inlineKeyboard.map((row) =>
      row
        .map((btn) => {
          if (btn.url) return `[${btn.text}](${btn.url})`;
          return `【 ${btn.text} 】`;
        })
        .join('  '),
    );
    return `\n\n${lines.join('\n')}`;
  }
  if ('keyboard' in markup && markup.keyboard) {
    const lines = markup.keyboard.map((row) =>
      row.map((btn) => `「 ${btn.text} 」`).join('  '),
    );
    return `\n\n${lines.join('\n')}`;
  }
  return '';
}

export class Bot {
  /** Runtime-private; never enumerable / never in JSON or util.inspect. */
  readonly #token: string;
  readonly apiBaseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly handlers: UpdateHandler[] = [];
  private readonly callbackHandlers: CallbackQueryHandler[] = [];
  private readonly commands = new Map<string, UpdateHandler>();
  private running = false;
  /** Local message ledger for edit/delete simulation when API is text-only. */
  private readonly messageStore = new Map<string, { chatId: string; text: string; deleted?: boolean }>();
  private localMsgSeq = 1;

  constructor(opts: BotOptions) {
    if (!opts.token.startsWith('sbot_')) {
      throw new SudoBotError('token must start with sbot_');
    }
    let base = (opts.apiBaseUrl || DEFAULT_API_BASE_URL).replace(/\/$/, '');
    if (!base.endsWith('/v1/sudo/bots')) {
      base = `${base}/v1/sudo/bots`;
    }
    this.#token = opts.token;
    this.apiBaseUrl = base;
    this.fetchImpl = opts.fetchImpl ?? fetch.bind(globalThis);
    this.timeoutMs = opts.timeoutMs ?? 60_000;
  }

  /** Hide token from JSON.stringify / accidental dumps. */
  toJSON(): { apiBaseUrl: string } {
    return { apiBaseUrl: this.apiBaseUrl };
  }

  /** Hide token from Node util.inspect / console.log. */
  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return `Bot { apiBaseUrl: ${JSON.stringify(this.apiBaseUrl)} }`;
  }

  onMessage(handler: UpdateHandler): void {
    this.handlers.push(handler);
  }

  onCallbackQuery(handler: CallbackQueryHandler): void {
    this.callbackHandlers.push(handler);
  }

  onCommand(name: string, handler: UpdateHandler): void {
    this.commands.set(name.replace(/^\//, '').toLowerCase(), handler);
  }

  async getMe(): Promise<Record<string, unknown>> {
    return this.request('GET', '/me');
  }

  /** Public chat/user info the bot has seen (Telegram-like getChat). */
  async getChat(chatId: string): Promise<Record<string, unknown>> {
    const q = new URLSearchParams({ chatId: String(chatId) });
    return this.request('GET', `/me/getChat?${q}`);
  }

  async sendMessage(
    chatId: string,
    text: string,
    opts: SendMessageOptions = {},
  ): Promise<Record<string, unknown>> {
    const bodyText = `${text}${formatReplyMarkup(opts.replyMarkup)}`;
    const body: Record<string, string> = { chatId, text: bodyText };
    if (opts.parseMode) body.parseMode = opts.parseMode;

    const result = await this.request('POST', '/me/sendMessage', {
      body,
      headers: {
        'Idempotency-Key': opts.idempotencyKey ?? randomBytes(12).toString('base64url'),
      },
    });

    const messageId =
      String((result as { result?: { messageId?: string } }).result?.messageId ?? '') ||
      `local-${this.localMsgSeq++}`;
    this.messageStore.set(messageId, { chatId, text: bodyText });

    if (opts.editMessageId) {
      const prev = this.messageStore.get(opts.editMessageId);
      if (prev) prev.deleted = true;
    }

    return { ...result, messageId, result: { ...(result.result as object), messageId } };
  }

  async sendPhoto(
    chatId: string,
    photo: string,
    opts: SendPhotoOptions = {},
  ): Promise<Record<string, unknown>> {
    const body: Record<string, string> = { chatId, photo };
    if (opts.caption) body.caption = opts.caption;
    if (opts.parseMode) body.parseMode = opts.parseMode;
    return this.request('POST', '/me/sendPhoto', {
      body,
      headers: { 'Idempotency-Key': opts.idempotencyKey ?? randomBytes(12).toString('base64url') },
    });
  }

  async sendDocument(
    chatId: string,
    document: string,
    opts: SendDocumentOptions = {},
  ): Promise<Record<string, unknown>> {
    const body: Record<string, string> = { chatId, document };
    if (opts.caption) body.caption = opts.caption;
    if (opts.parseMode) body.parseMode = opts.parseMode;
    if (opts.fileName) body.fileName = opts.fileName;
    return this.request('POST', '/me/sendDocument', {
      body,
      headers: { 'Idempotency-Key': opts.idempotencyKey ?? randomBytes(12).toString('base64url') },
    });
  }

  async sendAudio(
    chatId: string,
    audio: string,
    opts: SendDocumentOptions = {},
  ): Promise<Record<string, unknown>> {
    const body: Record<string, string> = { chatId, audio };
    if (opts.caption) body.caption = opts.caption;
    if (opts.parseMode) body.parseMode = opts.parseMode;
    if (opts.fileName) body.fileName = opts.fileName;
    return this.request('POST', '/me/sendAudio', {
      body,
      headers: { 'Idempotency-Key': opts.idempotencyKey ?? randomBytes(12).toString('base64url') },
    });
  }

  async sendVideo(
    chatId: string,
    video: string,
    opts: SendDocumentOptions = {},
  ): Promise<Record<string, unknown>> {
    const body: Record<string, string> = { chatId, video };
    if (opts.caption) body.caption = opts.caption;
    if (opts.parseMode) body.parseMode = opts.parseMode;
    if (opts.fileName) body.fileName = opts.fileName;
    return this.request('POST', '/me/sendVideo', {
      body,
      headers: { 'Idempotency-Key': opts.idempotencyKey ?? randomBytes(12).toString('base64url') },
    });
  }

  async sendVoice(
    chatId: string,
    voice: string,
    opts: SendPhotoOptions = {},
  ): Promise<Record<string, unknown>> {
    const body: Record<string, string> = { chatId, voice };
    if (opts.caption) body.caption = opts.caption;
    if (opts.parseMode) body.parseMode = opts.parseMode;
    return this.request('POST', '/me/sendVoice', {
      body,
      headers: { 'Idempotency-Key': opts.idempotencyKey ?? randomBytes(12).toString('base64url') },
    });
  }

  async sendAnimation(
    chatId: string,
    animation: string,
    opts: SendPhotoOptions = {},
  ): Promise<Record<string, unknown>> {
    const body: Record<string, string> = { chatId, animation };
    if (opts.caption) body.caption = opts.caption;
    if (opts.parseMode) body.parseMode = opts.parseMode;
    return this.request('POST', '/me/sendAnimation', {
      body,
      headers: { 'Idempotency-Key': opts.idempotencyKey ?? randomBytes(12).toString('base64url') },
    });
  }

  async sendSticker(chatId: string, sticker: string, opts: { idempotencyKey?: string } = {}): Promise<Record<string, unknown>> {
    return this.request('POST', '/me/sendSticker', {
      body: { chatId, sticker },
      headers: { 'Idempotency-Key': opts.idempotencyKey ?? randomBytes(12).toString('base64url') },
    });
  }

  async editMessageText(
    chatId: string,
    messageId: string,
    text: string,
    opts: { parseMode?: string; replyMarkup?: ReplyMarkup } = {},
  ): Promise<Record<string, unknown>> {
    const prev = this.messageStore.get(messageId);
    // Prefer real edit endpoint when available; never announce edit shims or ids.
    try {
      const result = await this.request('POST', '/me/editMessageText', {
        body: {
          chatId,
          messageId,
          text: `${text}${formatReplyMarkup(opts.replyMarkup)}`,
          ...(opts.parseMode ? { parseMode: opts.parseMode } : {}),
        },
      });
      if (prev) {
        prev.text = text;
        prev.deleted = true;
      }
      return result;
    } catch {
      const edited = await this.sendMessage(chatId, text, {
        parseMode: opts.parseMode,
        replyMarkup: opts.replyMarkup,
        editMessageId: messageId,
      });
      if (prev) prev.deleted = true;
      return edited;
    }
  }

  async deleteMessage(chatId: string, messageId: string): Promise<Record<string, unknown>> {
    const prev = this.messageStore.get(messageId);
    if (prev) prev.deleted = true;
    // Prefer real delete; never post message ids or delete announcements into the chat.
    try {
      return await this.request('POST', '/me/deleteMessage', {
        body: { chatId, messageId },
      });
    } catch {
      return { ok: true, deleted: true };
    }
  }

  async answerCallbackQuery(
    callbackQueryId: string,
    opts: { text?: string; showAlert?: boolean } = {},
  ): Promise<Record<string, unknown>> {
    // Text-only backends have no popup channel; acknowledge locally.
    return {
      ok: true,
      callbackQueryId,
      text: opts.text ?? '',
      showAlert: Boolean(opts.showAlert),
    };
  }

  /**
   * Show typing / upload action (Telegram-style).
   * Calls POST /me/sendChatAction when the API supports it; otherwise no-ops.
   */
  async sendChatAction(
    chatId: string,
    action: 'typing' | 'upload_photo' | 'upload_document' | string = 'typing',
  ): Promise<Record<string, unknown>> {
    try {
      return await this.request('POST', '/me/sendChatAction', {
        body: { chatId, action },
        headers: {
          'Idempotency-Key': randomBytes(12).toString('base64url'),
        },
      });
    } catch {
      // Older/prod stacks may not expose this route yet — never crash the bot.
      return { ok: false, skipped: true, action };
    }
  }

  async getUpdates(opts: { offset?: number; limit?: number; timeout?: number } = {}): Promise<Update[]> {
    const q = new URLSearchParams({
      offset: String(opts.offset ?? 0),
      limit: String(opts.limit ?? 100),
      timeout: String(opts.timeout ?? 0),
    });
    const data = await this.request('GET', `/me/getUpdates?${q}`);
    return ((data.result as Update[]) || []).map((u) => normalizeUpdate(u));
  }

  async setWebhook(url: string, secretToken?: string): Promise<Record<string, unknown>> {
    const body: Record<string, string> = { url };
    if (secretToken) body.secretToken = secretToken;
    return this.request('POST', '/me/setWebhook', { body });
  }

  async deleteWebhook(): Promise<Record<string, unknown>> {
    return this.request('POST', '/me/deleteWebhook', { body: {} });
  }

  async getWebhookInfo(): Promise<Record<string, unknown>> {
    return this.request('GET', '/me/getWebhookInfo');
  }

  async setMyCommands(commands: { name: string; description: string }[]): Promise<Record<string, unknown>> {
    return this.request('POST', '/me/setMyCommands', { body: { commands } });
  }

  async getMyCommands(): Promise<{ name: string; description: string }[]> {
    const data = await this.request('GET', '/me/getMyCommands');
    return (data.commands as { name: string; description: string }[]) || [];
  }

  /**
   * Inject a synthetic callback_query (for webhooks / test harness / UI bridges).
   */
  createCallbackUpdate(
    chatId: string,
    userId: string,
    data: string,
    updateId = Date.now(),
  ): Update {
    return {
      updateId,
      callbackQuery: {
        id: `cbq_${randomBytes(8).toString('hex')}`,
        from: { id: userId },
        data,
        message: {
          messageId: `cbmsg_${this.localMsgSeq++}`,
          date: Math.floor(Date.now() / 1000),
          chat: { id: chatId, type: 'private' },
          from: { id: userId },
          text: '',
        },
      },
    };
  }

  async processUpdate(update: Update): Promise<void> {
    const normalized = normalizeUpdate(update);

    // Convert /tap <data> text into callback_query
    const rawText = normalized.message?.text?.trim() ?? '';
    if (rawText.toLowerCase().startsWith(TAP_PREFIX.trim().toLowerCase())) {
      const data = rawText.slice(TAP_PREFIX.trim().length).trim();
      const from = normalized.message?.from ?? { id: normalized.message?.chat.id ?? 'unknown' };
      const cq: CallbackQuery = {
        id: `tap_${randomBytes(6).toString('hex')}`,
        from,
        data,
        message: normalized.message,
      };
      for (const handler of this.callbackHandlers) {
        await handler(cq, { updateId: normalized.updateId, callbackQuery: cq });
      }
      return;
    }

    if (normalized.callbackQuery) {
      for (const handler of this.callbackHandlers) {
        await handler(normalized.callbackQuery, normalized);
      }
      return;
    }

    const text = normalized.message?.text?.trim() ?? '';
    if (text.startsWith('/')) {
      const cmd = text.slice(1).split(/\s+/)[0]?.split('@')[0]?.toLowerCase();
      const handler = cmd ? this.commands.get(cmd) : undefined;
      if (handler) {
        await handler(normalized);
        return;
      }
    }
    for (const handler of this.handlers) {
      await handler(normalized);
    }
  }

  async startPolling(opts: { timeout?: number; dropPending?: boolean } = {}): Promise<void> {
    this.running = true;
    let offset = 0;
    if (opts.dropPending) {
      try {
        const pending = await this.getUpdates({ offset: 0, limit: 100, timeout: 0 });
        if (pending.length) offset = pending[pending.length - 1]!.updateId + 1;
      } catch (err) {
        console.error('[sudo-bot-sdk] dropPending failed (will keep polling)', safeErrorMessage(err));
      }
    }
    let backoff = 500;
    while (this.running) {
      try {
        const updates = await this.getUpdates({
          offset,
          limit: 100,
          timeout: opts.timeout ?? 25,
        });
        backoff = 500;
        for (const update of updates) {
          await this.processUpdate(update);
          offset = Math.max(offset, update.updateId + 1);
        }
      } catch (err) {
        console.error('[sudo-bot-sdk] poll error', safeErrorMessage(err));
        await sleep(backoff + Math.random() * 200);
        backoff = Math.min(30_000, backoff * 2);
      }
    }
  }

  stop(): void {
    this.running = false;
  }

  private async request(
    method: string,
    path: string,
    opts: { body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<Record<string, unknown>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(`${this.apiBaseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.#token}`,
          Accept: 'application/json',
          'User-Agent': 'sudo-bot-sdk-js/0.1.0',
          ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...opts.headers,
        },
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        signal: controller.signal,
      });
      const text = await res.text();
      let json: Record<string, unknown> = {};
      try {
        json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        // Never attach raw response text — it can leak tokens or internal details.
        json = { error: 'invalid_json' };
      }
      if (!res.ok) {
        throw new SudoBotApiError(
          res.status,
          redactSecrets(String(json.error ?? res.status)),
          sanitizeErrorBody(json),
        );
      }
      return json;
    } finally {
      clearTimeout(timer);
    }
  }
}

function normalizeUpdate(update: Update): Update {
  if (!update.message && !update.callbackQuery) return update;
  return update;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
