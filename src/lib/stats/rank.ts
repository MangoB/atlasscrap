/**
 * Fun "passport rank" for the progress card. Ratio-based so one ladder fits
 * 195 countries, 77 Thai provinces and 31 Chinese provinces alike.
 * Each step is the smallest share of `total` that earns it; rank 0 is "nothing yet".
 */
const STEPS = {
  world: [0, 1 / 195, 2 / 195, 6 / 195, 16 / 195, 36 / 195, 76 / 195, 1],
  country: [0, 1 / 77, 6 / 77, 16 / 77, 31 / 77, 51 / 77, 1],
} as const;

export type RankScale = keyof typeof STEPS;

export interface Rank {
  /** index into the ladder: i18n key `rank.<scale>.<level>` */
  level: number;
  /** places still needed for the next level, or 0 at the top */
  toNext: number;
}

export function rankOf(scale: RankScale, x: number, total: number): Rank {
  const steps = STEPS[scale];
  // the count each step needs; at least one more than the step below, so no level is skipped on small totals
  const need: number[] = [];
  steps.forEach((r, i) =>
    need.push(i === 0 ? 0 : Math.min(Math.max(Math.ceil(r * total), need[i - 1] + 1), total)),
  );
  need[need.length - 1] = total; // the top is "all of them"
  let level = 0;
  while (level + 1 < need.length && x >= need[level + 1]) level++;
  return { level, toNext: level + 1 < need.length ? need[level + 1] - x : 0 };
}
