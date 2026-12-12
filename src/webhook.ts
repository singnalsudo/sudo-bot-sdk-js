import { createHmac, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Bot, Update } from './bot.js';
import { safeErrorMessage } from './security.js';

export function verifyWebhookSignature(
  secretToken: string,
  rawBody: Buffer | Uint8Array | string,
  headerValue: string | null | undefined,
): boolean {
  if (!secretToken || !headerValue) return false;
  const body = typeof rawBody === 'string' ? Buffer.from(rawBody) : Buffer.from(rawBody);
  const expected = 'sha256=' + createHmac('sha256', secretToken).update(body).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(headerValue.trim(), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export type WebhookServerOptions = {
  bot: Bot;
  path?: string;
  secretToken?: string;
  host?: string;
  port?: number;
};

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/** Create an HTTP server that accepts Sudo webhook POSTs and runs `bot.processUpdate`. */
export function createWebhookHandler(opts: WebhookServerOptions): Server {
  const path = opts.path ?? '/sudo-bot';
  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST' || (req.url ?? '').split('?')[0] !== path) {
      res.writeHead(404).end();
      return;
    }
    try {
      const raw = await readBody(req);
      if (opts.secretToken) {
        const sig = req.headers['x-sudo-bot-signature'];
        const header = Array.isArray(sig) ? sig[0] : sig;
        if (!verifyWebhookSignature(opts.secretToken, raw, header)) {
          res.writeHead(401).end('invalid signature');
          return;
        }
      }
      const update = JSON.parse(raw.toString('utf8')) as Update;
      await opts.bot.processUpdate(update);
      res.writeHead(200).end('ok');
    } catch (err) {
      console.error('[sudo-bot-sdk] webhook error', safeErrorMessage(err));
      res.writeHead(500).end('error');
    }
  });
}

/** Listen for webhook updates (Promise resolves when the server is closed). */
export function startWebhook(opts: WebhookServerOptions): Promise<Server> {
  const server = createWebhookHandler(opts);
  const host = opts.host ?? '0.0.0.0';
  const port = opts.port ?? 8080;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}
