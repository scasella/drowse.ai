import type { StabilityEnvelopeJSON } from "./types";

export interface StabilityZones {
  safeMax?: number;
  cautionMax?: number;
  collapseAt?: number;
  min?: number;
  max?: number;
}

export function positiveZones(scan: StabilityEnvelopeJSON): StabilityZones {
  return {
    min: 0, max: Math.max(...scan.points.map(point => point.alpha)),
    safeMax: scan.safe_max_alpha ?? undefined, cautionMax: scan.caution_max_alpha ?? undefined,
    collapseAt: scan.collapse_alpha ?? undefined,
  };
}

/** Show only the scanned part of a signed dial. Gaps before collapse stay unclassified. */
export function stabilityTrack(zones: StabilityZones | undefined, min: number, max: number, thumb = 14): string | undefined {
  if (!zones || !(max > min)) return;
  const start = Math.max(min, zones.min ?? min);
  const end = Math.min(max, zones.max ?? max);
  if (!(end > start)) return;
  const at = (value: number) => {
    const fraction = (Math.min(end, Math.max(start, value)) - min) / (max - min);
    return `calc(${thumb / 2}px + (100% - ${thumb}px) * ${fraction})`;
  };
  const safe = zones.safeMax ?? start;
  const caution = zones.cautionMax ?? safe;
  const stops = [`var(--way) 0 ${at(start)}`, `var(--deep) ${at(start)} ${at(safe)}`,
    `var(--ink3) ${at(safe)} ${at(caution)}`];
  if (zones.collapseAt !== undefined) {
    stops.push(`var(--way) ${at(caution)} ${at(zones.collapseAt)}`, `var(--late) ${at(zones.collapseAt)} ${at(end)}`);
  } else {
    stops.push(`var(--way) ${at(caution)} ${at(end)}`);
  }
  return `linear-gradient(90deg, ${stops.join(", ")}, var(--way) ${at(end)} 100%)`;
}
