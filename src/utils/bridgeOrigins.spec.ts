import { describe, expect, it } from 'vitest';
import chromeManifest from '../manifest.chrome.json';
import firefoxManifest from '../manifest.firefox.json';
import {
  PRODUCTION_BRIDGE_ORIGINS,
  bridgeEventOrigin,
  bridgeMatchPatterns,
  isAllowedBridgeOrigin,
  originOfSender,
  originOfUrl,
} from './bridgeOrigins';

const productionMatches = [
  'https://loadster.com/*',
  'https://loadster.app/*',
];

describe('bridge origins', () => {
  it('allows only the exact production dashboard origins', () => {
    for (const origin of PRODUCTION_BRIDGE_ORIGINS) {
      expect(isAllowedBridgeOrigin(origin, false)).toBe(true);
    }

    expect(isAllowedBridgeOrigin('https://loadster.com', false)).toBe(true);
    expect(isAllowedBridgeOrigin('https://loadster.app', false)).toBe(true);
  });

  it('rejects other hosts, schemes, and subdomain wildcards', () => {
    const rejected = [
      '',
      'null',
      'http://loadster.com',
      'https://www.loadster.com',
      'https://staging.loadster.com',
      'https://app.loadster.com',
      'https://evil.loadster.com',
      'https://loadster.com.evil.com',
      'https://notloadster.com',
      'https://www.loadster.app',
      'https://staging.loadster.app',
      'https://speedway.app',
      'http://localhost:8082',
      'https://localhost',
      'http://127.0.0.1:8082',
      'http://localhost.evil.com',
      'https://loadster.com/dashboard',
      'chrome-extension://abcdefghijklmnop',
    ];

    for (const origin of rejected) {
      expect(isAllowedBridgeOrigin(origin, false), origin).toBe(false);
    }
  });

  it('allows localhost on any port only when development builds ask for it', () => {
    expect(isAllowedBridgeOrigin('http://localhost', true)).toBe(true);
    expect(isAllowedBridgeOrigin('http://localhost:8082', true)).toBe(true);
    expect(isAllowedBridgeOrigin('https://localhost:8443', true)).toBe(true);
    expect(isAllowedBridgeOrigin('http://127.0.0.1:8082', true)).toBe(false);
    expect(isAllowedBridgeOrigin('http://localhost.evil.com', true)).toBe(false);
    expect(isAllowedBridgeOrigin('https://evil.loadster.com', true)).toBe(false);
    expect(isAllowedBridgeOrigin('http://localhost:8082', false)).toBe(false);
  });

  it('builds manifest matches without host wildcards', () => {
    expect(bridgeMatchPatterns(false)).toEqual(productionMatches);
    expect(bridgeMatchPatterns(true)).toEqual(['*://localhost/*', ...productionMatches]);
    expect(bridgeMatchPatterns(false).some((match) => match.includes('*.'))).toBe(false);
  });

  it('reads an origin from a sender url', () => {
    expect(originOfUrl('https://loadster.com/dashboard/projects')).toBe('https://loadster.com');
    expect(originOfUrl('http://localhost:8082/dashboard')).toBe('http://localhost:8082');
    expect(originOfUrl('about:blank')).toBe('null');
    expect(originOfUrl(undefined)).toBe('');
    expect(originOfSender({ origin: 'https://loadster.app', url: 'https://evil.example/' })).toBe('https://loadster.app');
    expect(originOfSender({ url: 'https://loadster.com/dashboard' })).toBe('https://loadster.com');
    expect(originOfSender(undefined)).toBe('');
  });

  it('uses MessageEvent.origin and otherwise the page origin', () => {
    const message = new MessageEvent('message', { origin: 'https://evil.example' });
    expect(bridgeEventOrigin(message, 'https://loadster.com')).toBe('https://evil.example');

    const custom = new CustomEvent('loadster_connect_extension');
    expect(bridgeEventOrigin(custom, 'https://loadster.com')).toBe('https://loadster.com');
    expect(bridgeEventOrigin(custom, 'https://evil.loadster.com')).toBe('https://evil.loadster.com');
  });

  it('keeps both manifests on the production match list', () => {
    for (const manifest of [chromeManifest, firefoxManifest]) {
      const scripts = manifest.content_scripts;
      const bridge = scripts.find((script) => (script.js ?? []).some((file) => file.includes('loadsterBridge')));
      expect(bridge?.matches).toEqual(productionMatches);
    }
  });
});
