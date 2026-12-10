import { randomBytes } from 'node:crypto';
import { SudoBotApiError, SudoBotError } from './errors.js';

export type Update = {
  updateId: number;
  message?: {
    messageId: string;
    date: number;
    chat: { id: string; type: string };
    from?: { id: string; isBot?: boolean };
    text?: string;
  };
};

export type UpdateHandler = (update: Update) => void | Promise<void>;

export type BotOptions = {
  token: string;
  apiBaseUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

export class Bot {
  readonly token: string;
  readonly apiBaseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly handlers: UpdateHandler[] = [];
  private readonly commands = new Map<string, UpdateHandler>();
  private running = false;

  constructor(opts: BotOptions) {
    if (!opts.token.startsWith('sbot_')) {
      throw new SudoBotError('token must start with sbot_');
    }
    let base = opts.apiBaseUrl.replace(/\/$/, '');
    if (!base.endsWith('/v1/sudo/bots')) {
      base = `${base}/v1/sudo/bots`;
    }
    this.token = opts.token;
    this.apiBaseUrl = base;
    this.fetchImpl = opts.fetchImpl ?? fetch.bind(globalThis);
    this.timeoutMs = opts.timeoutMs ?? 60_000;
  }

  onMessage(handler: UpdateHandler): void {
    this.handlers.push(handler);
  }

  onCommand(name: string, handler: UpdateHandler): void {
    this.commands.set(name.replace(/^\//, '').toLowerCase(), handler);
  }

  async getMe(): Promise<Record<string, unknown>> {
    return this.request('GET', '/me');
  }

  async sendMessage(
    chatId: string,
    text: string,
    opts: { idempotencyKey?: string; parseMode?: string } = {},
  ): Promise<Record<string, unknown>> {
    const body: Record<string, string> = { chatId, text };
    if (opts.parseMode) body.parseMode = opts.parseMode;
    return this.request('POST', '/me/sendMessage', {
      body,
      headers: {
        'Idempotency-Key': opts.idempotencyKey ?? randomBytes(12).toString('base64url'),
      },
    });
  }

  async getUpdates(opts: { offset?: number; limit?: number; timeout?: number } = {}): Promise<Update[]> {
    const q = new URLSearchParams({
      offset: String(opts.offset ?? 0),
      limit: String(opts.limit ?? 100),
      timeout: String(opts.timeout ?? 0),
    });
    const data = await this.request('GET', `/me/getUpdates?${q}`);
    return (data.result as Update[]) || [];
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

  async processUpdate(update: Update): Promise<void> {
    const text = update.message?.text?.trim() ?? '';
    if (text.startsWith('/')) {
      const cmd = text.slice(1).split(/\s+/)[0]?.split('@')[0]?.toLowerCase();
      const handler = cmd ? this.commands.get(cmd) : undefined;
      if (handler) {
        await handler(update);
        return;
      }
    }
    for (const handler of this.handlers) {
      await handler(update);
    }
  }

  async startPolling(opts: { timeout?: number; dropPending?: boolean } = {}): Promise<void> {
    this.running = true;
    let offset = 0;
    if (opts.dropPending) {
      const pending = await this.getUpdates({ offset: 0, limit: 100, timeout: 0 });
      if (pending.length) offset = pending[pending.length - 1]!.updateId + 1;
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
        console.error('[sudo-bot-sdk] poll error', err);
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
          Authorization: `Bearer ${this.token}`,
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
        json = { error: 'invalid_json', raw: text };
      }
      if (!res.ok) {
        throw new SudoBotApiError(res.status, String(json.error ?? res.status), json);
      }
      return json;
    } finally {
      clearTimeout(timer);
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
