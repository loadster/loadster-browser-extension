import browser from 'webextension-polyfill';
import Recorder from './Recorder';
import { generateId } from './utils.js';
import { type BrowserEvent, type LoadsterPortMessage, RecorderMessageType, type RecordingTrackingData } from '../../index';
import { parseRecorderConfig } from '../utils/messagingUtils';
import { mergeOverlayState, type PersistedOverlayState } from '../content/overlay-shared/persistence';

const { ENDPOINT_PAGE_CONNECT, NAVIGATE_URL, RECORDING_STATUS, RECORDING_EVENTS, USER_ACTION, OVERLAY_STATE, RECORDING_TRACKING } = RecorderMessageType;

export default class BrowserRecorder extends Recorder {
  pageContentScriptId = 'loadster-locator-recorder';
  private overlayState: PersistedOverlayState = {};
  private boundSubFrameLoaded = this.subFrameLoaded.bind(this);

  static async cleanupStaleScripts() {
    if (browser.runtime.getManifest().manifest_version === 3) {
      try {
        await browser.scripting.unregisterContentScripts();
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
      } catch (e: any) {
        // Scripts weren't registered, that's fine
      }
    }
  }

  constructor(port: browser.Runtime.Port) {
    super(port);

    port.onMessage.addListener(async (message: LoadsterPortMessage) => {
      if (message.type === NAVIGATE_URL) {
        this.recording = true;

        await this.createFirstTab(message.data.value);
        this.uploadBrowserEvent({
          action: 'navigate',
          tabId: this.tabIds.values().next().value,
          data: {
            timestamp: Date.now(),
            url: message.data.value,
            transitionType: 'generated'
          }
        });
      }
    });

    browser.webNavigation.onCommitted.addListener(this.navigationCommitted.bind(this));
    // In Firefox a frame whose navigation has just committed does not get the overlay yet.
    // eslint-disable-next-line no-undef
    if (__BROWSER__ === 'firefox') {
      browser.webNavigation.onDOMContentLoaded.addListener(this.boundSubFrameLoaded);
    }
    this.registerPageContentScripts().then(() => {});

    browser.runtime.onConnect.addListener(async (port) => {
      const config = parseRecorderConfig(port.name);

      if (config.endpointName === ENDPOINT_PAGE_CONNECT) {
        this.setupPageContentPort(port);
      }
    });
  }

  onCreatedTab(tab: browser.Tabs.Tab) {
    if (this.tabIds.has(tab.openerTabId) && tab.openerTabId !== tab.id) {
      this.stopBlinkingTitle();
      this.tabIds.clear();
      this.tabIds.add(tab.id);
    }
  }

  setupPageContentPort(pagePort: browser.Runtime.Port) {
    this.pagePort = pagePort;

    pagePort.onMessage.addListener((msg: LoadsterPortMessage) => {
      if (msg.type === USER_ACTION) {
        this.uploadBrowserEvent(msg.data as unknown as BrowserEvent);
      } else if (msg.type === OVERLAY_STATE) {
        this.overlayState = mergeOverlayState(this.overlayState, msg.data as unknown as Partial<PersistedOverlayState>);
      }
    });

    // Ensure the page script receives recording status after the port is ready.
    this.updateWindowsRecordingStatus();
  }

  sendMessageToLoadster(type: string, data: unknown) {
    try {
      this.port.postMessage({ type, data });
    } catch (err) {
      console.warn(err);
    }
  }

  sendMessageToPage(type: string, data: unknown) {
    try {
      this.pagePort?.postMessage({ type, data });
    } catch (err) {
      // Attempting to use a disconnected port object
      console.warn(err);
    }
  }

  async registerPageContentScripts() {
    const { manifest_version } = browser.runtime.getManifest();

    const excludeMatches = ['*://localhost/*', 'https://loadster.com/*', 'https://loadster.app/*'];

    if (manifest_version === 3) {
      await BrowserRecorder.cleanupStaleScripts();

      await browser.scripting.registerContentScripts([
        {
          matches: ['*://*/*'],
          excludeMatches,
          js: ['src/content/locatorRecorder.js'],
          id: this.pageContentScriptId,
          allFrames: true,
          matchOriginAsFallback: true,
          runAt: 'document_end',
          world: 'MAIN',
        },
      ]);
    } else {
      const recorderScript = await browser.contentScripts.register({
        matches: ['*://*/*'],
        excludeMatches,
        js: [{
          file: 'src/content/locatorRecorder.js'
        }],
        allFrames: true,
        matchAboutBlank: true,
        runAt: 'document_end',
        // Firefox MV2 contentScripts.register does not support world:'MAIN';
        // omitting it runs in isolated world which is sufficient for event capture.
      });

      // @ts-ignore
      this.registeredScripts.push(recorderScript);
    }
  }

  stopAndCleanup() {
    super.stopAndCleanup();

    browser.webNavigation.onCommitted.removeListener(this.navigationCommitted);
    browser.webNavigation.onDOMContentLoaded.removeListener(this.boundSubFrameLoaded);

    this.tabIds.forEach(() => this.updateWindowsRecordingStatus());

    this.unregisterAllDynamicContentScripts().then();
  }

  async unregisterAllDynamicContentScripts() {
    const { manifest_version } = browser.runtime.getManifest();

    if (manifest_version === 3) {
      await browser.scripting.unregisterContentScripts({ ids: [this.pageContentScriptId] });
    } else {
      this.registeredScripts.forEach(script => script.unregister());
    }
  }

  async injectForegroundScripts(tabId: number) {
    const { manifest_version } = browser.runtime.getManifest();

    if (manifest_version === 3) {
      try {
        await browser.scripting.executeScript({
          target: { tabId, allFrames: true },
          files: ['src/content/locator-overlay/index.js']
        });
      } catch (err) {
        console.error(err);
        return;
      }
    } else {
      try {
        await browser.tabs.executeScript(tabId, {
          file: 'src/content/locator-overlay/index.js',
          allFrames: true,
          runAt: 'document_start'
        });
      } catch {
        // Firefox rejects the allFrames promise when any frame (about:blank, srcdoc,
        // sandboxed, or cross-origin restricted) can't be injected. Injectable frames —
        // including the top frame — are still injected. This is expected on cross-origin
        // pages; swallow it silently so injection doesn't block the status update below.
      }
    }

    this.recording = true;
    this.updateWindowsRecordingStatus();
    this.sendMessageToLoadster(RECORDING_TRACKING, { tabId, type: 'inject-content-script' } as RecordingTrackingData);
  }

  async injectSubFrameScript(tabId: number, frameId: number) {
    try {
      const { manifest_version } = browser.runtime.getManifest();

      if (manifest_version === 3) {
        await browser.scripting.executeScript({
          target: { tabId, frameIds: [frameId] },
          files: ['src/content/locator-overlay/index.js']
        });
      } else {
        await browser.tabs.executeScript(tabId, {
          file: 'src/content/locator-overlay/index.js',
          frameId,
          runAt: 'document_start'
        });
      }
    } catch (err) {
      console.error(err);
    }
  }

  uploadBrowserEvent(event: BrowserEvent) {
    this.sendMessageToLoadster(RECORDING_EVENTS, {
      browser: {
        [generateId(event.action)]: event
      }
    });
  }

  async subFrameLoaded({ tabId, frameId }: browser.WebNavigation.OnDOMContentLoadedDetailsType) {
    if (frameId !== 0 && this.tabIds.has(tabId)) {
      await this.injectSubFrameScript(tabId, frameId);
    }
  }

  async navigationCommitted(details: browser.WebNavigation.OnCommittedDetailsType & { frameType?: string }) {
    const { tabId, frameId, frameType, transitionType, transitionQualifiers, timeStamp: timestamp, url } = details;

    if (this.tabIds.has(tabId)) {
      // eslint-disable-next-line no-undef
      if (__BROWSER__ === 'firefox' || frameType === 'outermost_frame') {
        this.sendMessageToLoadster(RECORDING_TRACKING, { tabId, frameId, frameType, transitionType, type: 'navigation' } as RecordingTrackingData);
        await this.injectForegroundScripts(tabId);
      } else if (frameType === 'sub_frame') {
        await this.injectSubFrameScript(tabId, frameId);
      }
      if (['typed'].includes(transitionType)) {
        this.uploadBrowserEvent({ action: 'navigate', data: { url, timestamp, transitionType } });
      } else if (['link'].includes(transitionType) && transitionQualifiers.includes('forward_back')) {
        this.uploadBrowserEvent({ action: 'navigate', data: { url, timestamp, transitionType } });
      }
    }
  }

  updateWindowsRecordingStatus() {
    this.sendMessageToPage(RECORDING_STATUS, {
      enabled: this.recording,
      options: this.recordingOptions,
      overlayState: this.overlayState,
    });
  }
}
