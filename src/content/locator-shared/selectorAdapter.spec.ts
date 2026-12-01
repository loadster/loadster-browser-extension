import { describe, expect, it } from 'vitest';
import { adaptSelector } from './selectorAdapter';
import selectors from '../../../fixtures/playwright-selectors.json';

describe('adaptSelector', () => {
  it.each([
    ['internal:role=button[name="Save"i]', [{ method: 'getByRole', role: 'button', options: { attrs: [], exact: false, name: 'Save' } }]],
    ['internal:text="Sign in"s', [{ method: 'getByText', text: 'Sign in', options: { exact: true } }]],
    ['internal:testid=[data-testid="submit"s]', [{ method: 'getByTestId', testId: 'submit' }]],
    ['#main >> nth=0', [{ method: 'locator', selector: '#main' }, { method: 'first' }]],
    ['div >> internal:has-not-text="Sold"i', [{ method: 'locator', selector: 'div' }, { method: 'filter', options: { hasNotText: 'Sold', exact: false } }]],
    ['div >> internal:has-text="Save"s', [{ method: 'locator', selector: 'div' }, { method: 'locator', selector: 'internal:has-text="Save"s' }]],
    ['iframe >> internal:control=enter-frame >> internal:role=button', [{ method: 'locator', selector: 'iframe' }, { method: 'getByRole', role: 'button', options: { attrs: [] } }]],
  ])('converts the flat selector %s', (selector, locators) => {
    expect(adaptSelector(selector)).toEqual(locators);
  });

  it('keeps a text filter between a CSS selector and a further locator', () => {
    expect(adaptSelector('div >> internal:has-text="Save"i >> span')).toEqual([
      { method: 'locator', selector: 'div' },
      { method: 'filter', options: { hasText: 'Save', exact: false } },
      { method: 'locator', selector: 'span' },
    ]);
  });

  it.each(Object.entries(selectors))('sends the nested part %s verbatim as one locator entry', (_name, nested) => {
    expect(adaptSelector(`li >> ${nested} >> nth=1`)).toEqual([
      { method: 'locator', selector: 'li' },
      { method: 'locator', selector: nested },
      { method: 'nth', index: 1 },
    ]);
  });
});
