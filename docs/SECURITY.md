# Security

- Treat `sbot_` tokens as passwords. Rotate via BotFather or the owner token rotate API if leaked.
- Prefer HTTPS webhooks with a `secretToken` and verify `X-Sudo-Bot-Signature`.
- Point the SDK only at chat hosts you control or trust.
- Do not put tokens in URLs, client-side web apps, or public logs.

## SDK protections

- The bot token is a private field — it is not enumerable and is omitted from `JSON.stringify` / `util.inspect`.
- API / poll / webhook logs use redacted messages (`sbot_[REDACTED]`); raw response bodies are never attached to errors.
- Text fallbacks for keyboards show button **labels only** — never callback data or `/tap` protocol hints.
- `deleteMessage` / `editMessageText` never announce internal message ids or edit/delete shims into the chat.
