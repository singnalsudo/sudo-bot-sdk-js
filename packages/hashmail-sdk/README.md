# Hashmail SDK

Resolve the primary Hashmail email address associated with the current Sudo Mini App user.

## Browser Mini Apps

```js
import { Hashmail } from 'https://hashmail.ai/auth/sdk/v1/hashmail.mjs';

const { email } = await Hashmail.getEmail();
```

Open the Sudo Mini App from its registered HTTPS origin. The SDK reads the Sudo launch credential automatically and resolves the address. It makes no mailbox login request and stores no credentials.

Address discovery is enabled by default for linked primary Hashmail accounts. The user can opt out in their private @hashmailbot chat using `/emailshare off`, check the setting with `/emailshare status`, or re-enable sharing with `/emailshare on`. Previously disabled or ambiguous legacy preferences are preserved. A primary Hashmail account must already exist.

## Package

The package includes an ES module and TypeScript definitions. To build an installable package from this GitHub repository:

```sh
git clone https://github.com/singnalsudo/sudo-bot-sdk-js.git
cd sudo-bot-sdk-js/packages/hashmail-sdk
npm pack
```

Install the resulting archive in your Mini App project:

```sh
npm install /path/to/sudo-bot-sdk-js/packages/hashmail-sdk/hashmail-sdk-1.0.1.tgz
```

```ts
import { Hashmail, HashmailError } from '@hashmail/sdk';

try {
  const { email } = await Hashmail.getEmail();
  // Use email in the Mini App.
} catch (error) {
  if (error instanceof HashmailError && error.code === 'consent_required') {
    // The address is unavailable or sharing is disabled; respect the user's preference.
  }
}
```

Error codes are `consent_required`, `invalid_launch` (reopen the Mini App in Sudo), `rate_limited`, and `temporarily_unavailable`.

The Sudo platform separately signs the launch proof for address discovery. Hashmail verifies its signature, expiry, user, scope and registered origin. The proof does not authorize reading, sending or verifying emails for account authentication. If a Sudo deployment has not enabled the new proof issuer, the SDK reports `invalid_launch`.

Demo: https://hashmail.ai/auth/sdk/v1/demo

## License

MIT
