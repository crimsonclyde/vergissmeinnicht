import { describe, expect, it } from 'vitest';
import { nextTarget } from './navigation.ts';
const rect = (x: number, y: number) => ({ x, y, width: 100, height: 50 }) as DOMRect;
describe('TV remote focus', () => {
  it('moves in the requested direction and prefers the same row', () => {
    expect(nextTarget(rect(0, 0), [rect(0, 100), rect(120, 0), rect(-120, 0)], 'ArrowRight')).toBe(1);
    expect(nextTarget(rect(0, 0), [rect(0, 100), rect(120, 0)], 'ArrowDown')).toBe(0);
  });
  it('does not wrap onto a control behind the user', () => {
    expect(nextTarget(rect(0, 0), [rect(-120, 0)], 'ArrowRight')).toBe(-1);
  });
});
