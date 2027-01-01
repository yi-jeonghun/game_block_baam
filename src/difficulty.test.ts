import { describe, it, expect } from 'vitest';
import { BLOCK_PATTERNS, DIFFICULTY_TIERS, dealCategories, dealPatterns, difficultyAt } from './difficulty';

describe('difficulty configuration', () => {
  it.each([
    [0, 20, 30, 80, 19, 1], [999, 20, 30, 80, 19, 1],
    [1000, 18, 27, 75, 23, 2], [1999, 18, 27, 75, 23, 2],
    [2000, 16, 24, 70, 27, 3], [2999, 16, 24, 70, 27, 3],
    [3000, 14, 20, 65, 31, 4], [3999, 14, 20, 65, 31, 4],
    [4000, 12, 16, 60, 34, 6], [4999, 12, 16, 60, 34, 6],
    [5000, 10, 12, 55, 37, 8], [50000, 10, 12, 55, 37, 8],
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

  it.each([0, 999, 1000, 1999, 2000, 2999])('guarantees two easy blocks below 3,000 at %i', score => {
    expect(dealCategories(score, () => .999).sort()).toEqual(['easy','easy','hard']);
    expect(dealCategories(score, () => .95).sort()).toEqual(['easy','easy','normal']);
  });

  it.each([3000, 4000, 4999, 5000, 50000])('guarantees an easy block and caps hard blocks at one at %i', score => {
    expect(dealCategories(score, () => .999).sort()).toEqual(['easy','hard','normal']);
    expect(dealCategories(score, () => .9).sort()).toEqual(['easy','normal','normal']);
  });

  it('applies high-score candidate weight boundaries before hand constraints', () => {
    expect(dealCategories(5000, () => .549)).toEqual(['easy','easy','easy']);
    expect(dealCategories(5000, () => .55).sort()).toEqual(['easy','normal','normal']);
    expect(dealCategories(5000, () => .919).sort()).toEqual(['easy','normal','normal']);
    expect(dealCategories(5000, () => .92).sort()).toEqual(['easy','hard','normal']);
  });

  it('never deals a difficult cluster even over thousands of randomized hands', () => {
    let state = 123456789;
    const random = () => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296);
    let previousHardRate = 0;
    for (const tier of DIFFICULTY_TIERS) {
      let hardCount = 0;
      const deals = 10000;
      for (let i = 0; i < deals; i++) {
        const hand = dealCategories(tier.minScore, random);
        const hard = hand.filter(c => c === 'hard').length;
        const easy = hand.filter(c => c === 'easy').length;
        if (hand.length !== 3 || hard > 1 || easy < tier.minEasy) {
          throw new Error('Invalid deal at score ' + tier.minScore + ': ' + hand.join(','));
        }
        hardCount += hard;
      }
      const hardRate = hardCount / (deals * 3);
      expect(hardRate).toBeGreaterThan(previousHardRate);
      expect(hardRate).toBeLessThan(tier.blockWeights.hard / 100 + .005);
      previousHardRate = hardRate;
    }
  });

  it('draws actual patterns from all configured category pools', () => {
    const easy = dealPatterns(5000, () => .1);
    const mixed = dealPatterns(5000, () => .99);
    expect(easy.every(p => BLOCK_PATTERNS.easy.includes(p))).toBe(true);
    for (const category of ['easy','normal','hard'] as const) {
      expect(mixed.filter(p => BLOCK_PATTERNS[category].includes(p))).toHaveLength(1);
    }
  });
});
