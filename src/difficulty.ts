/** Game balance only. Probabilities are percentages; item duration is seconds.
 * The last tier applies to every higher score. Tune these tables independently
 * of the renderer and the engine's placement and scoring rules.
 */
export type DifficultyCategory = 'easy' | 'normal' | 'hard';
export type DifficultyTier = {
  minScore: number;
  itemSeconds: number;
  itemChance: number;
  blockWeights: Readonly<Record<DifficultyCategory, number>>;
  minEasy: number;
  maxHard: number;
};

export const DIFFICULTY_TIERS: readonly DifficultyTier[] = [
  { minScore: 0,    itemSeconds: 20, itemChance: 25, blockWeights: { easy: 65, normal: 30, hard: 5  }, minEasy: 2, maxHard: 3 },
  { minScore: 1000, itemSeconds: 18, itemChance: 22, blockWeights: { easy: 55, normal: 35, hard: 10 }, minEasy: 0, maxHard: 2 },
  { minScore: 2000, itemSeconds: 16, itemChance: 19, blockWeights: { easy: 45, normal: 40, hard: 15 }, minEasy: 0, maxHard: 2 },
  { minScore: 3000, itemSeconds: 14, itemChance: 16, blockWeights: { easy: 35, normal: 45, hard: 20 }, minEasy: 0, maxHard: 2 },
  { minScore: 4000, itemSeconds: 12, itemChance: 13, blockWeights: { easy: 25, normal: 50, hard: 25 }, minEasy: 0, maxHard: 2 },
  { minScore: 5000, itemSeconds: 10, itemChance: 10, blockWeights: { easy: 20, normal: 45, hard: 35 }, minEasy: 0, maxHard: 3 },
];

export const MAX_ACTIVE_ITEMS = 2;
export const BOMB_RADIUS = 2; // 5 × 5, clipped to the board edges
export const ITEM_WEIGHTS = { bomb: 35, gravity: 25, lightning: 15, keep: 15, rotate: 10 } as const;

// Every original shape is retained, with its original orientation.
export const BLOCK_PATTERNS: Readonly<Record<DifficultyCategory, readonly string[]>> = {
  easy: ['#','##','#/#','##/#.','##/.#','#./##','.#/##'],
  normal: ['###','####','#/#/#','#/#/#/#','##/##','###/.#.','.#/##/.#','.#./###','##/#./#.','##/.#/.#','###/#..','###/..#'],
  hard: ['#####','###/###','##/##/##','###/###/###','#./##/.#','.##/##.'],
};

export function difficultyAt(score: number): DifficultyTier {
  for (let i=DIFFICULTY_TIERS.length-1; i>=0; i--) {
    if (score >= DIFFICULTY_TIERS[i].minScore) return DIFFICULTY_TIERS[i];
  }
  return DIFFICULTY_TIERS[0];
}

function pick<T>(values: readonly T[], random: () => number): T {
  return values[Math.min(values.length - 1, Math.floor(random() * values.length))];
}

function weightedCategory(tier: DifficultyTier, random: () => number, allowHard = true): DifficultyCategory {
  const weights = tier.blockWeights;
  const total = weights.easy + weights.normal + (allowHard ? weights.hard : 0);
  const roll = random() * total;
  if (roll < weights.easy) return 'easy';
  if (!allowHard || roll < weights.easy + weights.normal) return 'normal';
  return 'hard';
}

/** Roll three independent candidates, then enforce only the tier's hand-level
 * constraints. Random replacement positions avoid always favoring a tray slot.
 * Therefore early effective proportions may differ from the base weights.
 */
export function dealCategories(score: number, random: () => number): DifficultyCategory[] {
  const tier = difficultyAt(score);
  const hand = Array.from({length:3}, () => weightedCategory(tier, random));
  while (hand.filter(c => c === 'easy').length < tier.minEasy) {
    const candidates = hand.flatMap((c,i) => c !== 'easy' ? [i] : []);
    hand[pick(candidates, random)] = 'easy';
  }
  while (hand.filter(c => c === 'hard').length > tier.maxHard) {
    const candidates = hand.flatMap((c,i) => c === 'hard' ? [i] : []);
    hand[pick(candidates, random)] = weightedCategory(tier, random, false);
  }
  return hand;
}

export function dealPatterns(score: number, random: () => number): string[] {
  return dealCategories(score, random).map(category => pick(BLOCK_PATTERNS[category], random));
}
