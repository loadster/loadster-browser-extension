import browser from 'webextension-polyfill';
import { parseRecorderConfig } from '../utils/messagingUtils.js';
import { isAllowedBridgeOrigin, originOfSender, originOfUrl } from '../utils/bridgeOrigins.js';
import { RecorderType } from '../../index';
import BrowserRecorder from './BrowserRecorder.js';
import HttpRecorder from './HttpRecorder.js';
import PlaywrightRecorder from './PlaywrightRecorder.js';

let activeRecorder = null;

// Clean up any stale content script registrations from previous sessions.
BrowserRecorder.cleanupStaleScripts().then();

browser.runtime.onConnect.addListener((port) => {
  const config = parseRecorderConfig(port.name);

  if (config === null) return; // Unknown application

  const dashboardRecorder = config.recorderType === RecorderType.BROWSER
    || config.recorderType === RecorderType.HTTP
    || config.recorderType === RecorderType.PLAYWRIGHT;

  // Page-content ports connect from the site being recorded. Only the dashboard bridge is limited.
  if (dashboardRecorder && !isAllowedBridgeOrigin(originOfSender(port.sender), import.meta.env.DEV)) {
    port.disconnect();
    return;
  }

  if (RecorderType.BROWSER === config.recorderType) {
    activeRecorder = new BrowserRecorder(port);
  } else if (RecorderType.HTTP === config.recorderType) {
    activeRecorder = new HttpRecorder(port);
    // eslint-disable-next-line no-undef
  } else if (__BROWSER__ === 'chrome' && RecorderType.PLAYWRIGHT === config.recorderType) {
    // Chrome-only: it needs the debugger API. The check also keeps it out of the Firefox bundle.
    activeRecorder = new PlaywrightRecorder(port);
  }
  console.log({ activeRecorder });

  port.onDisconnect.addListener(() => {
    activeRecorder = null;
  });
});

browser.runtime.onInstalled.addListener(async () => {
  const manifest = browser.runtime.getManifest();

  console.log('browser.runtime.onInstalled >> inject loadster bridge', manifest);

  for (const cs of manifest.content_scripts) {
    const bridge = (cs.js ?? []).some((file) => file.includes('loadsterBridge'));

    for (const tab of await browser.tabs.query({ url: cs.matches })) {
      if (bridge && !isAllowedBridgeOrigin(originOfUrl(tab.url), import.meta.env.DEV)) continue;

      if (manifest.manifest_version === 3) {
        await browser.scripting.executeScript({
          target: { tabId: tab.id },
          files: cs.js
        });
      } else {
        await Promise.all(cs.js.map(file => browser.tabs.executeScript(tab.id, { file })));
      }
    }
  }
});

