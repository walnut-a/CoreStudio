export type Pressure = "normal" | "warning" | "critical" | "unknown";
export type Policy = "auto" | "all" | "adaptive";

export function decodePressure(level: unknown): Pressure {
  switch (level) {
    case 1:
      return "normal";
    case 2:
      return "warning";
    case 4:
      return "critical";
    default:
      return "unknown";
  }
}

// Only offscreen, untouched, unselected pages enter this budget.
// Limits are counts of extra pages, not an estimate of available bytes.
const limits = {
  normal: { grace: 8000, keep: 8, batch: 4 },
  warning: { grace: 1000, keep: 2, batch: 4 },
  critical: { grace: 0, keep: 0, batch: 8 },
  unknown: { grace: 2200, keep: 0, batch: 4 },
};

type Candidate = { id: number; since: number; distance: number };
export function chooseReleases(
  entries: readonly Candidate[],
  level: Pressure,
  now: number,
  lastMove: number,
) {
  const { grace, keep, batch } = limits[level];
  if (entries.length <= keep || (level !== "critical" && now - lastMove < 160))
    return [];
  // Pages that left during the same quarter-second are equally recent.
  return entries
    .filter((entry) => now - entry.since >= grace)
    .sort(
      (a, b) =>
        Math.floor(a.since / 250) - Math.floor(b.since / 250) ||
        b.distance - a.distance,
    )
    .slice(0, Math.min(batch, entries.length - keep))
    .map((e) => e.id);
}

export type WaitingPages = Map<
  number,
  { since: number; eligible: () => boolean; release: () => void }
>;
