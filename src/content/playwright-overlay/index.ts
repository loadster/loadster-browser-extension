import OverlayApp from './OverlayApp.vue';
import { mountShadowOverlay } from '../overlay-shared/shadowMount';
import type { OverlayStateStore, PersistedOverlayState } from '../overlay-shared/persistence';

const RESTORE_TIMEOUT_MS = 1000;

window.__pw_initOverlay = function (injectedScript: any) {
  if (window.__pw_overlay_loaded) return;
  window.__pw_overlay_loaded = true;

  console.log('playwright-overlay loaded');

  const store: OverlayStateStore = {
    initial: {},
    patch(partial) {
      try {
        // window.__pw_overlay_persist__ is the CDP binding registered by RecorderController.
        window.__pw_overlay_persist__?.(JSON.stringify(partial));
      } catch {
        // CDP binding not yet available or overlay is being torn down — ignore.
      }
    },
  };

  // Only the top frame shows the panel, so only it asks the background for the persisted
  // state. Without the binding there is nobody to answer; the overlay starts from defaults.
  // An answer lost with a torn-down context would hold the panel back for good, so after
  // RESTORE_TIMEOUT_MS the overlay starts from defaults and a late answer is ignored.
  const overlayStoreRestored = new Promise<void>((resolve) => {
    if (window !== window.top || !window.__pw_overlay_restore__) {
      resolve();
      return;
    }
    let settled = false;
    const settle = (state: PersistedOverlayState) => {
      if (settled) return;
      settled = true;
      store.initial = state;
      resolve();
    };
    window.__pw_restoreOverlayState = settle;
    setTimeout(() => settle({}), RESTORE_TIMEOUT_MS);
    // CDP bindings take exactly one string argument.
    window.__pw_overlay_restore__('');
  });

  const { destroy } = mountShadowOverlay({
    rootComponent: OverlayApp,
    provides: { injectedScript, overlayStore: store, overlayStoreRestored },
  });

  window.__pw_destroyOverlay = () => {
    destroy();
    window.__pw_overlay_loaded = false;
  };
};
