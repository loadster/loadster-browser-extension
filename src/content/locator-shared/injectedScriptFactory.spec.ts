import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import esbuild from 'esbuild';
import { chromium, type Browser, type Page } from 'playwright-core';

let browser: Browser;
let page: Page;
let generatorBundle: string;

beforeAll(async () => {
  const built = await esbuild.build({
    stdin: {
      contents: `import { createSelectorGenerator } from './injectedScriptFactory';
        const generate = createSelectorGenerator(window);
        window.recordedSelector = (el) => generate(el, { testIdAttributeName: 'data-testid' }).selector;`,
      resolveDir: import.meta.dirname,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
  });
  generatorBundle = built.outputFiles[0].text;
  browser = await chromium.launch({ channel: 'chrome' });
  page = await browser.newPage();
}, 60_000);

afterAll(() => browser?.close());

async function record(html: string, target = 'button'): Promise<string> {
  await page.setContent(html);
  await page.evaluate(generatorBundle);
  const selector = await page.evaluate((css) => {
    const all = document.querySelectorAll(css);
    const el = all[all.length - 1];
    (window as any).clicked = el;
    return (window as any).recordedSelector(el);
  }, target);
  const matches = await page.locator(selector).evaluateAll(els => els.map(el => el === (window as any).clicked));
  expect(matches).toEqual([true]);
  return selector;
}

function items(names: string[], item: (name: string) => string): string {
  return names.map(item).join('');
}

describe('recorded selector among identical elements', () => {
  it('names the container by a test id it holds, where Playwright records a position', async () => {
    const html = `<div class="list">${items(['a', 'b', 'c'], name =>
      `<div class="card"><i data-testid="card-${name}"></i><button>Delete</button></div>`)}</div>`;

    expect(await record(html)).toBe(
      'div.card >> internal:has="internal:testid=[data-testid=\\"card-c\\"s]" >> internal:role=button[name="Delete"i]');
  });

  it('names the container by its heading, where the heading is not the whole text', async () => {
    const html = `<div class="list">${items(['Alpha', 'Beta', 'Gamma'], name =>
      `<div class="card"><h3>${name}</h3><p>In stock</p><button>Delete</button></div>`)}</div>`;

    expect(await record(html)).toBe(
      'div.card >> internal:has="internal:role=heading[name=\\"Gamma\\"i]" >> internal:role=button[name="Delete"i]');
  });

  it('records a frame as Playwright does', async () => {
    const html = items(['a', 'b'], name => `<section><i data-testid="frame-${name}"></i><iframe></iframe></section>`);

    expect(await record(html, 'iframe')).toBe('iframe >> nth=1');
  });

  it('names a container that has a role by that role', async () => {
    const html = `<ul>${items(['Cat', 'Dog', 'Fox'], name =>
      `<li><img alt="${name}" src="x.png"><button>Buy</button></li>`)}</ul>`;

    expect(await record(html)).toBe(
      'internal:role=listitem >> internal:has="internal:role=img[name=\\"Fox\\"i]" >> internal:role=button[name="Buy"i]');
  });

  it('keeps the position where no container holds a child that can be named', async () => {
    const html = `<ul>${items(['', '', ''], () => '<li><button>Delete</button></li>')}</ul>`;

    expect(await record(html)).toBe('internal:role=button[name="Delete"i] >> nth=2');
  });

  it('keeps the position where the child is not the only one with its name', async () => {
    const html = `<ul>${items(['Same', 'Same', 'Same'], name =>
      `<li><h3>${name}</h3><button>Delete</button></li>`)}</ul>`;

    expect(await record(html)).toBe('internal:role=button[name="Delete"i] >> nth=2');
  });

  it('names the container by its heading, where Playwright records the glued text of the container', async () => {
    const html = `<ul>${items(['Alpha', 'Beta', 'Gamma'], name =>
      `<li><h3>${name}</h3><button>Delete</button></li>`)}</ul>`;

    expect(await record(html)).toBe(
      'internal:role=listitem >> internal:has="internal:role=heading[name=\\"Gamma\\"i]" >> internal:role=button');
  });

  it('names the container by a label in it', async () => {
    const html = `<form>${items(['Home', 'Work', 'Other'], name =>
      `<fieldset><label>${name} phone <input></label><button type="button">Clear</button></fieldset>`)}</form>`;

    expect(await record(html)).toBe(
      'internal:role=group >> internal:has="internal:text=\\"Other phone\\"i" >> internal:role=button');
  });

  it('keeps the glued text where it belongs to no child that can be named', async () => {
    const html = `<ul>${items(['Alpha', 'Beta', 'Gamma'], name =>
      `<li><span>${name}</span><button>Delete</button></li>`)}</ul>`;

    expect(await record(html)).toBe('internal:role=listitem >> internal:has-text="GammaDelete"i >> internal:role=button');
  });
});
