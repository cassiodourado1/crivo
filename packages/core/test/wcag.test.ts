import { describe, expect, it } from 'vitest';
import {
  criterionFromAxeTag,
  isRemovedWcagCriterion,
  lookupWcagCriterion,
  WCAG22_SOURCE,
} from '@validador/core';

describe('tabela WCAG 2.2 (texto oficial)', () => {
  it('86 critérios: 31 A, 24 AA, 31 AAA, com hash da fonte', () => {
    expect(WCAG22_SOURCE.counts).toEqual({ A: 31, AA: 24, AAA: 31 });
    expect(WCAG22_SOURCE.recommendation).toBe('12 December 2024');
    expect(WCAG22_SOURCE.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('níveis conferidos e 4.1.1 removido', () => {
    expect(lookupWcagCriterion('1.4.4')?.level).toBe('AA');
    expect(lookupWcagCriterion('2.5.8')?.level).toBe('AA');
    expect(lookupWcagCriterion('2.1.3')?.level).toBe('AAA');
    expect(lookupWcagCriterion('4.1.2')?.level).toBe('A');
    expect(lookupWcagCriterion('4.1.1')).toBeUndefined();
    expect(isRemovedWcagCriterion('4.1.1')).toBe(true);
  });

  it('converte tags de critério do axe', () => {
    expect(criterionFromAxeTag('wcag111')).toBe('1.1.1');
    expect(criterionFromAxeTag('wcag1411')).toBe('1.4.11');
    expect(criterionFromAxeTag('wcag2411')).toBe('2.4.11');
    expect(criterionFromAxeTag('wcag2aa')).toBeUndefined();
    expect(criterionFromAxeTag('wcag21a')).toBeUndefined();
  });
});
