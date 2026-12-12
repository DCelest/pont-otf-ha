import { describe, expect, it } from 'vitest';
import { nomDuPont } from '../src/index.ts';

describe('squelette', () => {
  it('se charge', () => {
    expect(nomDuPont()).toBe('pont-otf-ha');
  });
});
