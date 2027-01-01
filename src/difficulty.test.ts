import { describe, it, expect } from 'vitest';
import { BLOCK_PATTERNS, DIFFICULTY_TIERS, dealCategories, dealPatterns, difficultyAt } from './difficulty';

describe('difficulty configuration', () => {
  it.each([
    [0, 20, 25, 65, 30, 5], [999, 20, 25, 65, 30, 5],
    [1000, 18, 22, 55, 35, 10], [1999, 18, 22, 55, 35, 10],
    [2000, 16, 19, 45, 40, 15], [2999, 16, 19, 45, 40, 15],
    [3000, 14, 16, 35, 45, 20], [3999, 14, 16, 35, 45, 20],
    [4000, 12, 13, 25, 50, 25], [4999, 12, 13, 25, 50, 25],
    [5000, 10, 10, 20, 45, 35], [50000, 10, 10, 20, 45, 35],
  ])('at score %i uses the agreed item and block settings', (score, seconds, chance, easy, normal, hard) => {
    const tier = difficultyAt(score);
    expect([tier.itemSeconds, tier.itemChance]).toEqual([seconds, chance]);
    expect(tier.blockWeights).toEqual({easy, normal, hard});
  });

  it('retains all 25 unique original block patterns in valid categories', () => {
    const patterns = Object.values(BLOCK_PATTERNS).flat();
    expect(patterns).toHaveLength(25);
    expect(new Set(patterns).size).toBe(25);
    for (const p of patterns) expect(p).toMatch(/^[#.]+(?:\/[#.]+)*$/);
    for (const tier of DIFFICULTY_TIERS) {
      expect(Object.values(tier.blockWeights).reduce((a,b) => a+b,0)).toBe(100);
    }
  });

  it('guarantees two easy blocks in a three-piece hand below 1,000, even with hard-only initial rolls', () => {
    expect(dealCategories(999, () => .999).sort()).toEqual(['easy','easy','hard']);
  });

  it.each([1000, 2000, 3000, 4000, 4999])('allows at most two hard blocks per deal at %i', score => {
    const hand = dealCategories(score, () => .999);
    expect(hand.filter(c => c === 'hard')).toHaveLength(2);
    expect(hand).toHaveLength(3);
  });

  it('allows unrestricted three-hard hands after 5,000 and applies candidate weight boundaries', () => {
    expect(dealCategories(5000, () => .199)).toEqual(['easy','easy','easy']);
    expect(dealCategories(5000, () => .20)).toEqual(['normal','normal','normal']);
    expect(dealCategories(5000, () => .649)).toEqual(['normal','normal','normal']);
    expect(dealCategories(5000, () => .65)).toEqual(['hard','hard','hard']);
  });

  it('draws actual patterns from their configured category pools', () => {
    const easy = dealPatterns(5000, () => .1);
    const hard = dealPatterns(5000, () => .99);
    expect(easy.every(p => BLOCK_PATTERNS.easy.includes(p))).toBe(true);
    expect(hard.every(p => BLOCK_PATTERNS.hard.includes(p))).toBe(true);
  });
});
