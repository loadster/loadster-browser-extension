import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecorderMessageType, type HttpRecorderEvent } from '../../index';

const event = () => ({ addListener: vi.fn(), removeListener: vi.fn() });

vi.mock('webextension-polyfill', () => ({
  default: {
    extension: { isAllowedIncognitoAccess: async () => false },
    runtime: { getManifest: () => ({ manifest_version: 3 }), onMessage: event() },
    tabs: { get: async () => ({ url: 'https://shop.test/login' }), onCreated: event(), onRemoved: event() },
    webRequest: {
      onBeforeRequest: event(),
      onBeforeSendHeaders: event(),
      onSendHeaders: event(),
      onHeadersReceived: event(),
      onResponseStarted: event(),
      onCompleted: event(),
    },
  },
}));

describe('HttpRecorder', () => {
  const postMessage = vi.fn();
  let HttpRecorder: typeof import('./HttpRecorder').default;

  beforeAll(async () => {
    vi.stubGlobal('__BROWSER__', 'chrome');
    HttpRecorder = (await import('./HttpRecorder')).default;
  });

  beforeEach(() => postMessage.mockClear());

  // Plays the webRequest events of a form post whose response has the given status code.
  async function recordPost(statusCode: number, next?: { method: string, url: string }) {
    const recorder = new HttpRecorder({ postMessage, onMessage: event(), onDisconnect: event() } as any);
    const info = (details: object) => ({ requestId: '7', tabId: 1, ...details }) as any;
    const post = { method: 'POST', url: 'https://shop.test/login' };

    recorder.tabIds.add(1);

    await recorder.requestUpdated(info({ ...post, requestBody: { formData: { user: ['ann'] } } }));
    await recorder.headersReceived(info({ ...post, statusCode }));

    if (next) {
      await recorder.requestUpdated(info(next));
      await recorder.headersReceived(info({ ...next, statusCode: 200 }));
    }

    await recorder.finishRequest(info({ ...(next ?? post), statusCode: next ? 200 : statusCode }));

    return postMessage.mock.calls
      .filter(([message]) => message.type === RecorderMessageType.RECORDING_EVENTS)
      .flatMap(([message]) => Object.values(message.data.http) as HttpRecorderEvent[])
      .map(({ method, url, statusCode }) => `${method} ${url} ${statusCode}`);
  }

  it.each([
    [301, 'GET'],
    [302, 'GET'],
    [303, 'GET'],
    [307, 'POST'],
    [308, 'POST'],
  ])('records both the request and its follow-up on a %i redirect', async (statusCode, method) => {
    expect(await recordPost(statusCode, { method, url: 'https://shop.test/account' })).toEqual([
      `POST https://shop.test/login ${statusCode}`,
      `${method} https://shop.test/account 200`,
    ]);
  });

  it.each([200, 304, 422])('records a request with status %i once', async (statusCode) => {
    expect(await recordPost(statusCode)).toEqual([`POST https://shop.test/login ${statusCode}`]);
  });
});
