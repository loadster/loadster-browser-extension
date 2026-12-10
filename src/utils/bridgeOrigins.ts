/**
 * Dashboard origins the bridge may trust.
 *
 * Production hosts are the exact origins already named by the extension
 * (https://loadster.com and https://loadster.app). Subdomain wildcards are
 * not allowed. Localhost is only for development builds: Vite sets
 * `import.meta.env.DEV` during `vite dev` and leaves it false for `vite build`.
 */

export const PRODUCTION_BRIDGE_ORIGINS = [
  'https://loadster.com',
  'https://loadster.app',
] as const;

const LOCALHOST_MATCH = '*://localhost/*';

export function bridgeMatchPatterns(includeLocalhost: boolean): string[] {
  const matches = PRODUCTION_BRIDGE_ORIGINS.map((origin) => `${origin}/*`);
  return includeLocalhost ? [LOCALHOST_MATCH, ...matches] : matches;
}

export function isLocalhostOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname === 'localhost';
  } catch {
    return false;
  }
}

export function isAllowedBridgeOrigin(origin: string, includeLocalhost: boolean): boolean {
  if ((PRODUCTION_BRIDGE_ORIGINS as readonly string[]).includes(origin)) return true;
  return includeLocalhost && isLocalhostOrigin(origin);
}

export function originOfUrl(url: string | undefined | null): string {
  if (!url) return '';
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

/** Page origin of an extension message sender. Prefers sender.origin, then sender.url. */
export function originOfSender(sender: { origin?: string; url?: string } | null | undefined): string {
  if (sender && typeof sender.origin === 'string' && sender.origin.length > 0) {
    return sender.origin;
  }
  return originOfUrl(sender?.url);
}

/**
 * Origin to authorize a bridge event against.
 * MessageEvent.origin is set by the browser. CustomEvents have no such field,
 * so the document origin is the sender.
 */
export function bridgeEventOrigin(event: Event, pageOrigin: string): string {
  if (event instanceof MessageEvent && typeof event.origin === 'string') {
    return event.origin;
  }
  return pageOrigin;
}
