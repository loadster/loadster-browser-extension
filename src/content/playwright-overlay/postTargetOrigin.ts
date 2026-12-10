/**
 * Target origin for window.postMessage.
 * A frame whose location is readable can still be opaque (sandboxed iframe,
 * about:blank, data:). location.origin is then the string 'null', and
 * postMessage rejects that string with a SyntaxError.
 */
export function postMessageTargetOrigin(origin: string): string {
  if (origin === 'null') return '*';
  return origin;
}
