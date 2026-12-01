import { parseSelector, stringifySelector } from '../../generated/playwright-codegen.js';

interface SelectorTools {
  generate(el: Element): string;
  query(selector: string): Element[];
  role(el: Element): string | null;
  testIdAttributeName: string;
}

type SelectorPart = { name: string };
type NameableChild = { element: Element; selector: string };

const ROLES_THAT_NAME_NOTHING = new Set(['generic', 'none', 'presentation']);

// Each candidate costs a full selector generation, and this runs on every hover in pick mode.
const MAX_CHILDREN_TRIED = 5;
const MAX_CLASSES_TRIED = 3;

// Among identical elements Playwright records a position, or a container text glued from
// several children. Where a container around the element holds a child that can be named on
// its own, the container is recorded by that child instead.
export function withHasLocator(element: Element, selector: string, tools: SelectorTools): string {
  // A frame's selector goes into frameLocator as one string, where a nested part cannot be edited.
  if (element.localName === 'iframe' || element.localName === 'frame') return selector;

  try {
    const parts = parseSelector(selector).parts;
    return replaceGluedText(element, parts, tools) ?? replacePosition(element, parts, tools) ?? selector;
  } catch {
    return selector;
  }
}

function replaceGluedText(element: Element, parts: SelectorPart[], tools: SelectorTools): string | undefined {
  const textAt = parts.findIndex(part => part.name === 'internal:has-text');
  if (textAt < 1) return;

  const containers = tools.query(stringifySelector({ parts: parts.slice(0, textAt + 1) }));
  if (containers.length !== 1) return;

  const [container] = containers;
  const containerText = textOf(container);
  const containerSelector = stringifySelector({ parts: parts.slice(0, textAt) });
  const rest = parts.length > textAt + 1 ? [stringifySelector({ parts: parts.slice(textAt + 1) })] : [];

  for (const child of nameableChildren(container, element, tools)) {
    const childText = textOf(child.element);
    if (!childText || childText === containerText || !containerText.includes(childText)) continue;

    const refined = [containerSelector, hasPart(child), ...rest].join(' >> ');
    if (matchesOnly(refined, element, tools)) return refined;
  }
}

function replacePosition(element: Element, parts: SelectorPart[], tools: SelectorTools): string | undefined {
  if (parts.length < 2 || parts[parts.length - 1].name !== 'nth') return;

  const withoutPosition = stringifySelector({ parts: parts.slice(0, -1) });
  const lookalikes = tools.query(withoutPosition);
  const holdsOnlyThisOne = (container: Element) => lookalikes.filter(el => container.contains(el)).length === 1;
  const tried = new Set<Element>();

  for (
    let container = element.parentElement;
    container && container !== element.ownerDocument.body && holdsOnlyThisOne(container);
    container = container.parentElement
  ) {
    const children = nameableChildren(container, element, tools, tried);

    for (const containerSelector of containerSelectors(container, tools)) {
      for (const child of children) {
        const refined = [containerSelector, hasPart(child), withoutPosition].join(' >> ');
        if (matchesOnly(refined, element, tools)) return refined;
      }
    }
  }
}

// An ancestor with the same role or tag often holds the child too, and then the chain matches
// every lookalike. A class tells the container from its ancestors.
function containerSelectors(container: Element, tools: SelectorTools): string[] {
  const role = tools.role(container);
  const tag = container.localName;
  const classes = [...container.classList].slice(0, MAX_CLASSES_TRIED);

  return [
    ...(role && !ROLES_THAT_NAME_NOTHING.has(role) ? [`internal:role=${role}`] : []),
    tag,
    ...classes.map(name => `${tag}.${CSS.escape(name)}`),
  ];
}

function nameableChildren(container: Element, element: Element, tools: SelectorTools, tried = new Set<Element>()): NameableChild[] {
  const css = `h1, h2, h3, h4, h5, h6, [role="heading"], label, [${tools.testIdAttributeName}], img[alt]:not([alt=""])`;
  const result: NameableChild[] = [];

  for (const child of container.querySelectorAll(css)) {
    if (tried.size >= MAX_CHILDREN_TRIED) break;
    if (tried.has(child) || child.contains(element) || element.contains(child)) continue;
    tried.add(child);

    const selector = tools.generate(child);
    const parts = parseSelector(selector).parts;
    // One finder: a child that needs a position or a container of its own cannot name anything.
    if (parts.length === 1 && parts[0].name.startsWith('internal:')) result.push({ element: child, selector });
  }
  return result;
}

// Playwright's own Locator builds `has` the same way.
function hasPart(child: NameableChild): string {
  return 'internal:has=' + JSON.stringify(child.selector);
}

function matchesOnly(selector: string, element: Element, tools: SelectorTools): boolean {
  const matches = tools.query(selector);
  return matches.length === 1 && matches[0] === element;
}

function textOf(el: Element): string {
  return (el.textContent ?? '').replace(/\s+/g, '');
}
