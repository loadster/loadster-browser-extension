import { getInjectedScriptClass } from '../../generated/playwright-injected-ctor.js';
import { withHasLocator } from './hasLocator';

export interface SelectorGeneratorOptions {
  testIdAttributeName?: string;
  isUnderTest?: boolean;
  browserName?: string;
  stableRafCount?: number;
}

// Cached class constructor — loaded once per content-script context.
let InjectedScriptCtor: any = null;

export function createSelectorGenerator(
  win: Window & typeof globalThis,
  opts: SelectorGeneratorOptions = {},
) {
  if (!InjectedScriptCtor) {
    InjectedScriptCtor = getInjectedScriptClass();
  }
  const injected = new InjectedScriptCtor(win, {
    sdkLanguage: 'javascript',
    testIdAttributeName: opts.testIdAttributeName ?? 'data-testid',
    isUnderTest: opts.isUnderTest ?? false,
    browserName: opts.browserName ?? 'chromium',
    stableRafCount: opts.stableRafCount ?? 1,
    isUtilityWorld: false,
    customEngines: [],
  });
  return (el: Element, options: { testIdAttributeName: string }) => {
    const generated = injected.generateSelector(el, options);
    const selector = withHasLocator(el, generated.selector, {
      generate: child => injected.generateSelector(child, options).selector,
      query: sel => injected.querySelectorAll(injected.parseSelector(sel), el.ownerDocument),
      role: container => injected.utils.getAriaRole(container),
      testIdAttributeName: options.testIdAttributeName,
    });
    return { ...generated, selector };
  };
}
