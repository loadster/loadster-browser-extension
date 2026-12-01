import OverlayApp from './OverlayApp.vue';
import { mountShadowOverlay } from '../overlay-shared/shadowMount';
import type { OverlayStateStore } from '../overlay-shared/persistence';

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
  const overlayStoreRestored = new Promise<void>((resolve) => {
    if (window !== window.top || !window.__pw_overlay_restore__) {
      resolve();
      return;
    }
    window.__pw_restoreOverlayState = (state) => {
      store.initial = state;
      resolve();
    };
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
