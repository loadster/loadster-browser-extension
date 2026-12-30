import browser, { type WebRequest } from 'webextension-polyfill';
import Recorder from './Recorder';
import { toBase64 } from './utils.js';
import { type LoadsterPortMessage, type HttpRecorderEvent, RecorderMessageType } from '../../index';

const { NAVIGATE_URL, RECORDING_EVENTS } = RecorderMessageType;


// eslint-disable-next-line no-undef
const isFirefox = __BROWSER__ === 'firefox';

// The browser reuses the request ID for the follow-up request after any of these.
const REDIRECT_STATUS_CODES = [301, 302, 303, 307, 308];

export default class HttpRecorder extends Recorder {
  requests: Record<string, Record<string, unknown>> = {};  // Requests are stored here until they are uploaded

  constructor(contentScriptPort: browser.Runtime.Port) {
    super(contentScriptPort);

    contentScriptPort.onMessage.addListener(async (message: LoadsterPortMessage) => {
      if (message.type === NAVIGATE_URL) {
        this.recording = true;

        await this.createFirstTab(message.data.value);
      }
    });

    this.addWebRequestListeners();
  }

  addWebRequestListeners() {
    const filter: WebRequest.RequestFilter = {
      urls: ['*://*/*'],
      types: ['main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'object', 'xmlhttprequest', 'other']
    };
    const reqHeaders = [...(isFirefox ? [] : ['extraHeaders']), 'requestHeaders'] as unknown as WebRequest.OnSendHeadersOptions;

    // @ts-ignore
    browser.webRequest.onBeforeRequest.addListener(this.requestUpdated, filter, ['requestBody']);
    // @ts-ignore
    browser.webRequest.onBeforeSendHeaders.addListener(this.requestUpdated, filter, reqHeaders);
    // @ts-ignore
    browser.webRequest.onSendHeaders.addListener(this.requestUpdated, filter, reqHeaders);
    // @ts-ignore
    browser.webRequest.onHeadersReceived.addListener(this.headersReceived, filter, ['responseHeaders']);
    browser.webRequest.onResponseStarted.addListener(this.requestUpdated, filter, ['responseHeaders']);
    browser.webRequest.onCompleted.addListener(this.finishRequest, filter, ['responseHeaders']);
  }

  removeWebRequestListeners = () => {
    // @ts-ignore
    browser.webRequest.onBeforeRequest.removeListener(this.requestUpdated);
    // @ts-ignore
    browser.webRequest.onBeforeSendHeaders.removeListener(this.requestUpdated);
    // @ts-ignore
    browser.webRequest.onSendHeaders.removeListener(this.requestUpdated);
    // @ts-ignore
    browser.webRequest.onHeadersReceived.removeListener(this.headersReceived);
    browser.webRequest.onResponseStarted.removeListener(this.requestUpdated);
    browser.webRequest.onCompleted.removeListener(this.finishRequest);
  };

  stopAndCleanup() {
    super.stopAndCleanup();

    this.removeWebRequestListeners();
  }

  /**
   * Stores a request if we haven't seen it before; otherwise updates it.
   */
  requestUpdated = async (info: WebRequest.OnBeforeRequestDetailsType) => {
    const IGNORED_PREFIXES = [
      'http://localhost',
      'https://loadster.com',
      'https://loadster.app'
    ];
    if (Math.sign(info.tabId) >= 0) {
      try {
        const tab = await browser.tabs.get(info.tabId);
        if (tab.url) {
          for (let i = 0; i < IGNORED_PREFIXES.length; i++) {
            if (tab.url.indexOf(IGNORED_PREFIXES[i]) === 0) {
              return;
            }
          }
        }

        // Track the request start time if it's a new request
        if (!this.requests[info.requestId]) {
          this.requests[info.requestId] = {
            timeStarted: new Date().getTime()
          };
        }

        // Base64 encode the body parts if necessary
        // TODO recording file uploads. consider to use FileReader here
        if (info.requestBody && info.requestBody.raw) {
          for (let i = 0; i < info.requestBody.raw.length; i++) {
            const part = info.requestBody.raw[i];

            if (part.bytes) {
              (part as WebRequest.UploadData & { base64?: string }).base64 = toBase64(part.bytes as unknown as Uint8Array);
            }
          }
        }

        // Copy properties
        for (const prop in info) {
          if (Object.prototype.hasOwnProperty.call(info, prop)) {
            this.requests[info.requestId][prop] = (info as unknown as Record<string, unknown>)[prop];
          }
        }
      } catch (err) {
        console.warn(err);
      }
    }
  };
  //
  // Updates a request and checks if it's being redirected.
  //
  headersReceived = async (info: WebRequest.OnHeadersReceivedDetailsType) => {
    await this.requestUpdated(info);

    if (REDIRECT_STATUS_CODES.includes(info.statusCode)) {
      await this.requestRedirected(info);
    }
  };
  //
  // Clones a request when it is redirected, marking the redirected one as complete and
  // keeping the original for further updates.
  //
  requestRedirected = async (info: WebRequest.OnHeadersReceivedDetailsType) => {
    const request = this.requests[info.requestId];

    if (request) {
      const redirected: Record<string, unknown> = {};

      for (let prop in request) {
        if (Object.prototype.hasOwnProperty.call(request, prop)) {
          redirected[prop] = request[prop];
        }
      }

      request.timeStarted = new Date().getTime();

      const newRequestId = `${String(request.requestId)}_${Math.round(Math.random() * 1000000)}`;
      redirected.requestId = newRequestId;
      redirected.completed = true;
      redirected.timeCompleted = new Date().getTime();

      this.requests[newRequestId] = redirected;

      this.uploadRequest(this.requests[newRequestId] as HttpRecorderEvent, newRequestId);
    }
  };
  //
  // Finishes a normal request, marking it completed.
  //
  finishRequest = async (info: WebRequest.OnCompletedDetailsType) => {
    await this.requestUpdated(info);

    if (info.requestId && this.requests[info.requestId]) {
      this.requests[info.requestId].completed = true;
      this.requests[info.requestId].timeCompleted = new Date().getTime();

      this.uploadRequest(this.requests[info.requestId] as HttpRecorderEvent, info.requestId);
    }
  };

  uploadRequest(request: HttpRecorderEvent, id: string) {
    if (request.tabId !== undefined && this.tabIds.has(request.tabId)) {
      this.port.postMessage({
        type: RECORDING_EVENTS,
        data: {
          http: { [id]: request },
          browser: {}
        }
      });
    }
    delete this.requests[id];
  }
}
