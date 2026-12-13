export interface PlayerRankInfo {
  label: string;
  icon: string;
  badgeClass: string;
  points: number;
  nextLabel: string | null;
  nextPoints: number | null;
  progressPct: number;
}

const RANK_TIERS = [
  { minPoints: 0, label: "Rookie", icon: "🌱", badgeClass: "border-white/15 bg-white/[0.06] text-white/75" },
  { minPoints: 150, label: "Wordsmith", icon: "✍️", badgeClass: "border-emerald-400/35 bg-emerald-500/15 text-emerald-200" },
  { minPoints: 450, label: "Linguist", icon: "📖", badgeClass: "border-sky-400/35 bg-sky-500/15 text-sky-200" },
  { minPoints: 1000, label: "Tactician", icon: "⚡", badgeClass: "border-violet-400/40 bg-violet-500/15 text-violet-200" },
  { minPoints: 2200, label: "Champion", icon: "🏆", badgeClass: "border-amber-400/45 bg-amber-400/15 text-amber-200" },
  { minPoints: 4500, label: "Grandmaster", icon: "👑", badgeClass: "border-rose-400/50 bg-rose-500/20 text-rose-200" },
] as const;

export function getPlayerRank(stats: {
  totalScore?: number;
  wins?: number;
}): PlayerRankInfo {
  // Combine cumulative word score + win bonus for progression
  const points = (stats.totalScore || 0) + (stats.wins || 0) * 30;

  let currentIdx = 0;
  for (let i = 0; i < RANK_TIERS.length; i++) {
    if (points >= RANK_TIERS[i]!.minPoints) {
      currentIdx = i;
    }
  }

  const tier = RANK_TIERS[currentIdx]!;
  const next = RANK_TIERS[currentIdx + 1] ?? null;

  const progressPct = next
    ? Math.min(
        100,
        Math.max(
          0,
          Math.round(((points - tier.minPoints) / Math.max(1, next.minPoints - tier.minPoints)) * 100)
        )
      )
    : 100;

  return {
    label: tier.label,
    icon: tier.icon,
    badgeClass: tier.badgeClass,
    points,
    nextLabel: next?.label ?? null,
    nextPoints: next?.minPoints ?? null,
    progressPct,
  };
}
