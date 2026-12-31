export interface FlaggedCountryEntry {
  id: string;
  name: string;
  holdSec: number;
  headline?: string;
  subtitle?: string;
}

export type OverlayPosition = 'top' | 'center' | 'bottom';
export type OverlaySize = 'sm' | 'md' | 'lg';

export interface PreviewOverlayConfig {
  enabled: boolean;
  headline: string;
  headlineColor: string;
  subtitle: string;
  subtitleColor: string;
  position: OverlayPosition;
  size: OverlaySize;
  driftEnabled: boolean;
}

export type EditMode =
  | 'explore'
  | 'draw'
  | 'edit-preview'
  | 'final-country';

export interface PreviewStopRef {
  countryId?: string;
  countryName?: string;
}

export interface FlagVisibilityResult {
  /** Map from country ID to opacity (0..1) for flags to render. */
  opacities: Map<string, number>;
  /** Country ID that should be rendered with the featured white cutout rim. */
  featuredId: string | null;
}

function smoothUnit(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

/**
 * Computes which selected final-country flags are visible (and at what opacity)
 * at a given moment in Preview.
 * - When `hideFlagOnNext` is ON (true): each country's flag disappears when moving
 *   to the next country (fades out as travel begins, only the active destination remains).
 * - When `hideFlagOnNext` is OFF (false): once reached, flags stay visible on the map.
 */
export function getPreviewFlagVisibility(params: {
  inPreview: boolean;
  finalCountries: ReadonlyArray<Pick<FlaggedCountryEntry, 'id' | 'name'>>;
  previewStops: ReadonlyArray<PreviewStopRef>;
  phase: 'intro' | 'hold' | 'travel' | null;
  activeJointIndex: number;
  segmentIndex: number;
  segmentProgress: number;
  hideFlagOnNext: boolean;
  highlightLastWhenEditing?: boolean;
}): FlagVisibilityResult {
  const {
    inPreview,
    finalCountries,
    previewStops,
    phase,
    activeJointIndex,
    segmentIndex,
    segmentProgress,
    hideFlagOnNext,
    highlightLastWhenEditing = false,
  } = params;

  const opacities = new Map<string, number>();
  if (finalCountries.length === 0) {
    return { opacities, featuredId: null };
  }

  // Outside Preview: show all selected countries on the map.
  if (!inPreview || phase === null) {
    for (const entry of finalCountries) {
      opacities.set(entry.id, 1);
    }
    const featuredId = highlightLastWhenEditing
      ? finalCountries[finalCountries.length - 1].id
      : null;
    return { opacities, featuredId };
  }

  const finalIdSet = new Set(finalCountries.map((c) => c.id));
  const idByName = new Map<string, string>();
  for (const c of finalCountries) {
    idByName.set(c.name, c.id);
  }

  const resolveStopCountryId = (stop: PreviewStopRef | undefined): string | null => {
    if (!stop) return null;
    if (stop.countryId && finalIdSet.has(stop.countryId)) return stop.countryId;
    if (stop.countryName) return idByName.get(stop.countryName) ?? null;
    return null;
  };

  if (hideFlagOnNext) {
    if (phase === 'intro' || phase === 'hold') {
      const activeId = resolveStopCountryId(previewStops[activeJointIndex]);
      if (activeId) {
        opacities.set(activeId, 1);
        return { opacities, featuredId: activeId };
      }
      return { opacities, featuredId: null };
    }

    // phase === 'travel': departing flag disappears cleanly over first 45%,
    // next destination flag fades in smoothly over last 45%.
    const fromId = resolveStopCountryId(previewStops[segmentIndex]);
    const toId = resolveStopCountryId(previewStops[segmentIndex + 1]);
    const p = Math.max(0, Math.min(1, segmentProgress));

    if (fromId && toId && fromId === toId) {
      opacities.set(fromId, 1);
      return { opacities, featuredId: fromId };
    }

    if (fromId && p < 0.45) {
      const fadeOut = 1 - smoothUnit(p / 0.45);
      if (fadeOut > 0.01) {
        opacities.set(fromId, fadeOut);
      }
    }

    let featuredId: string | null = null;
    if (toId && p > 0.55) {
      const fadeIn = smoothUnit((p - 0.55) / 0.45);
      if (fadeIn > 0.01) {
        opacities.set(toId, fadeIn);
        featuredId = toId;
      }
    } else if (fromId && p <= 0.45) {
      featuredId = fromId;
    }

    return { opacities, featuredId };
  }

  // hideFlagOnNext === false: keep every reached country's flag visible!
  const lastReachedIndex =
    phase === 'travel' ? segmentIndex : activeJointIndex;

  for (let i = 0; i <= lastReachedIndex && i < previewStops.length; i++) {
    const id = resolveStopCountryId(previewStops[i]);
    if (id) opacities.set(id, 1);
  }

  if (phase === 'travel') {
    const toId = resolveStopCountryId(previewStops[segmentIndex + 1]);
    const p = Math.max(0, Math.min(1, segmentProgress));
    if (toId && !opacities.has(toId) && p > 0.35) {
      const fadeIn = smoothUnit((p - 0.35) / 0.5);
      if (fadeIn > 0.01) opacities.set(toId, fadeIn);
    }
    const currentId =
      toId && p > 0.5 ? toId : resolveStopCountryId(previewStops[segmentIndex]);
    return { opacities, featuredId: currentId };
  }

  const activeId = resolveStopCountryId(previewStops[activeJointIndex]);
  return { opacities, featuredId: activeId };
}

export const DEFAULT_OVERLAY_CONFIG: PreviewOverlayConfig = {
  enabled: true,
  headline: '',
  headlineColor: '#ffffff',
  subtitle: '',
  subtitleColor: '#fde047',
  position: 'top',
  size: 'md',
  driftEnabled: true,
};

export const TEXT_COLOR_SWATCHES = [
  { label: 'White', value: '#ffffff' },
  { label: 'Yellow', value: '#fde047' },
  { label: 'Red', value: '#f87171' },
  { label: 'Cyan', value: '#67e8f9' },
  { label: 'Green', value: '#4ade80' },
  { label: 'Orange', value: '#fb923c' },
  { label: 'Gold', value: '#facc15' },
  { label: 'Pink', value: '#f472b6' },
] as const;
