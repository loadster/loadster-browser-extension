import { describe, expect, it } from 'vitest';
import { postMessageTargetOrigin } from './postTargetOrigin';

describe('postMessageTargetOrigin', () => {
  it('keeps a concrete origin', () => {
    expect(postMessageTargetOrigin('https://example.com')).toBe('https://example.com');
    expect(postMessageTargetOrigin('http://localhost:8082')).toBe('http://localhost:8082');
  });

  it('uses * for an opaque origin so postMessage does not throw', () => {
    expect(postMessageTargetOrigin('null')).toBe('*');
  });
});
