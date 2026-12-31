import {
  CameraState,
  clampCenterLat,
  lonLatToUV,
  shortestLonDelta,
  uvToLonLat,
  wrapLon,
} from './geoMath';

export interface PathJoint {
  id: string;
  lon: number;
  lat: number;
  countryName?: string;
  countryId?: string;
}

export type PreviewPhase = 'intro' | 'hold' | 'travel';

export interface PathSample {
  /** Interpolated camera center longitude (wrapped to [-180, 180)). */
  lon: number;
  /** Interpolated camera center latitude (clamped to viewport bounds). */
  lat: number;
  /** Interpolated zoom level for smooth cinematic motion. */
  zoom: number;
  /** Current preview phase: intro zoom-in, 3s landing hold, or sideways travel. */
  phase: PreviewPhase;
  /** Index of the destination joint currently focused (or departing from). */
  activeJointIndex: number;
  /** Index of the active segment (0 = joint[0] -> joint[1]). */
  segmentIndex: number;
  /** Progress within the active travel segment [0..1]. */
  segmentProgress: number;
  /** Overall normalized progress across the entire path [0..1]. */
  overallProgress: number;
  /** Seconds remaining in the current landing hold (0 when traveling/intro). */
  holdRemainingSec: number;
  /** Unwrapped joint coordinates up to the current traveling tip for drawing. */
  tracedSegments: Array<{
    fromLon: number;
    fromLat: number;
    toLon: number;
    toLat: number;
  }>;
  /** Active traveling tip position in geographic degrees. */
  tipLon: number;
  /** Active traveling tip position in geographic degrees. */
  tipLat: number;
}

export const DEFAULT_SEGMENT_DURATION_SEC = 3.0;
export const MIN_SEGMENT_DURATION_SEC = 0.5;
export const MAX_SEGMENT_DURATION_SEC = 15.0;
export const INTRO_ZOOM_SEC = 1.0;
export const LANDING_HOLD_SEC = 3.0;
export const DEFAULT_FINAL_HOLD_SEC = 4.0;

export function clampDurationSec(sec: number): number {
  if (!Number.isFinite(sec)) return DEFAULT_SEGMENT_DURATION_SEC;
  return Math.max(
    MIN_SEGMENT_DURATION_SEC,
    Math.min(MAX_SEGMENT_DURATION_SEC, Math.round(sec * 2) / 2)
  );
}

/**
 * Resolves the exact hold duration array of length `jointCount`.
 * Uses `holdDurations[i]` when provided, otherwise falls back to `defaultHoldSec`.
 */
export function resolveHoldDurations(
  jointCount: number,
  defaultHoldSec: number = LANDING_HOLD_SEC,
  holdDurations?: number[]
): number[] {
  const safeDefault = Math.max(0, defaultHoldSec);
  const out: number[] = [];
  for (let i = 0; i < jointCount; i++) {
    const custom = holdDurations?.[i];
    out.push(
      typeof custom === 'number' && Number.isFinite(custom)
        ? Math.max(0, Math.min(MAX_SEGMENT_DURATION_SEC, custom))
        : safeDefault
    );
  }
  return out;
}

/**
 * Total preview duration in seconds for a sequence of joints:
 * intro zoom-in + hold[0] + sum(travelSec + hold[i+1]).
 */
export function getTotalDurationSec(
  jointCount: number,
  segmentDurationSec: number,
  holdSec: number = LANDING_HOLD_SEC,
  holdDurations?: number[]
): number {
  if (jointCount < 2) return 0;
  const travelSec = clampDurationSec(segmentDurationSec);
  const holds = resolveHoldDurations(jointCount, holdSec, holdDurations);
  const holdSum = holds.reduce((a, b) => a + b, 0);
  return INTRO_ZOOM_SEC + (jointCount - 1) * travelSec + holdSum;
}

/**
 * Subtle organic handheld camera micro-movement (layered prime-ratio sine waves)
 * matching the gentle alive motion seen in map showcase videos without jitter.
 */
export function getMicroDrift(
  timeSec: number,
  zoom: number,
  enabled: boolean
): { dLon: number; dLat: number; dZoom: number } {
  if (!enabled || !Number.isFinite(timeSec)) {
    return { dLon: 0, dLat: 0, dZoom: 0 };
  }
  const scale = 1 / Math.max(1, zoom * 0.78);
  const dLon =
    (Math.sin(timeSec * 0.71) * 0.55 + Math.sin(timeSec * 1.19 + 1.3) * 0.25) * scale;
  const dLat =
    (Math.sin(timeSec * 0.53 + 0.7) * 0.34 + Math.cos(timeSec * 0.97) * 0.16) * scale;
  const dZoom =
    (Math.sin(timeSec * 0.61 + 0.4) * 0.022 + Math.sin(timeSec * 1.07) * 0.01) * zoom;
  return { dLon, dLat, dZoom };
}

/** Smooth cubic ease-in-out helper. */
export function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/**
 * Quintic smootherstep (Perlin) with C2 continuity: zero velocity AND zero
 * acceleration at both start and finish for ultra-smooth camera movement.
 */
export function smootherstep(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/**
 * Logarithmic (perceptually uniform) interpolation between two zoom levels so
 * zooming out and zooming back in feels constant and silky rather than snapping.
 */
export function lerpLogZoom(fromZoom: number, toZoom: number, t: number): number {
  const a = Math.max(0.1, fromZoom);
  const b = Math.max(0.1, toZoom);
  const k = Math.max(0, Math.min(1, t));
  return a * Math.pow(b / a, k);
}

/**
 * Computes unwrapped longitude of `toLon` relative to `fromLon` so the line
 * segment always takes the shortest sideways path across the globe.
 */
export function getShortestTargetLon(fromLon: number, toLon: number): number {
  return fromLon + shortestLonDelta(fromLon, toLon);
}

/**
 * Interpolates a position along a single segment between two joints in
 * Web Mercator space so the camera center tracks the straight visual slanted
 * line connecting the two dots on screen with zero drift.
 */
export function interpolateSegment(
  from: PathJoint,
  to: PathJoint,
  t: number
): { lon: number; lat: number; rawToLon: number } {
  const clampedT = Math.max(0, Math.min(1, t));
  const rawToLon = getShortestTargetLon(from.lon, to.lon);
  const lon = wrapLon(from.lon + (rawToLon - from.lon) * clampedT);

  // Interpolate latitude in Mercator V so the camera tracks the straight screen line.
  const vFrom = lonLatToUV(from.lon, from.lat).v;
  const vTo = lonLatToUV(to.lon, to.lat).v;
  const lat = uvToLonLat(0.5, vFrom + (vTo - vFrom) * clampedT).lat;

  return { lon, lat, rawToLon };
}

/**
 * Computes destination & mid-travel zoom levels so Preview zooms IN on each
 * destination, zooms OUT smoothly while moving sideways to the next joint,
 * and zooms IN again when arriving at the next destination.
 */
export function getPreviewZoomLevels(baseZoom: number): {
  destZoom: number;
  travelZoom: number;
  introZoom: number;
} {
  const destZoom = Math.max(2.05, Math.min(2.85, baseZoom + 0.65));
  // Subtle pull-back so the camera glides right across countries instead of zooming far out.
  const travelZoom = Math.max(1.55, destZoom - 0.3);
  const introZoom = Math.max(1.6, destZoom - 0.28);
  return { destZoom, travelZoom, introZoom };
}

/**
 * Samples the entire multi-joint path at normalized overall progress [0..1]
 * using real elapsed seconds:
 * - Intro: smoothly zooms IN onto joint 0 (`INTRO_ZOOM_SEC`).
 * - First hold: waits `LANDING_HOLD_SEC` (3s) steady on joint 0.
 * - Each leg: travels flat sideways with C2 smootherstep + logarithmic zoom
 *   bell curve (`sin²(πt)`), landing seamlessly at `destZoom` with zero jump,
 *   then waits `LANDING_HOLD_SEC` (3s) before moving to the next destination.
 */
export function samplePathAtProgress(
  joints: PathJoint[],
  overallProgress: number,
  previewZoom: number,
  segmentDurationSec: number = DEFAULT_SEGMENT_DURATION_SEC,
  holdSec: number = LANDING_HOLD_SEC,
  holdDurations?: number[]
): PathSample | null {
  if (joints.length < 2) return null;

  const numSegments = joints.length - 1;
  const travelSec = clampDurationSec(segmentDurationSec);
  const holds = resolveHoldDurations(joints.length, holdSec, holdDurations);
  const totalSec = getTotalDurationSec(joints.length, travelSec, holdSec, holds);
  const clampedOverall = Math.max(0, Math.min(1, overallProgress));
  const elapsedSec = clampedOverall * totalSec;

  const { destZoom, travelZoom, introZoom } = getPreviewZoomLevels(previewZoom);

  let phase: PreviewPhase = 'travel';
  let activeJointIndex = 0;
  let segmentIndex = 0;
  let travelT = 0;
  let zoom = destZoom;
  let holdRemainingSec = 0;

  if (elapsedSec < INTRO_ZOOM_SEC) {
    phase = 'intro';
    activeJointIndex = 0;
    segmentIndex = 0;
    travelT = 0;
    const k = smootherstep(elapsedSec / INTRO_ZOOM_SEC);
    zoom = lerpLogZoom(introZoom, destZoom, k);
  } else {
    let cursor = INTRO_ZOOM_SEC;
    let found = false;

    for (let i = 0; i < joints.length; i++) {
      const h = holds[i];
      if (elapsedSec < cursor + h) {
        phase = 'hold';
        activeJointIndex = i;
        segmentIndex = Math.max(0, i - 1);
        travelT = i === 0 ? 0 : 1;
        zoom = destZoom;
        holdRemainingSec = Math.max(0, cursor + h - elapsedSec);
        found = true;
        break;
      }
      cursor += h;

      if (i < numSegments) {
        if (elapsedSec < cursor + travelSec) {
          phase = 'travel';
          segmentIndex = i;
          activeJointIndex = i + 1;
          const midNorm = (elapsedSec - cursor) / travelSec;
          travelT = smootherstep(midNorm);
          // C2 bell curve: zero slope & zero acceleration kink at takeoff and landing.
          const s = Math.sin(midNorm * Math.PI);
          const outWeight = s * s;
          zoom = lerpLogZoom(destZoom, travelZoom, outWeight);
          found = true;
          break;
        }
        cursor += travelSec;
      }
    }

    if (!found) {
      phase = 'hold';
      segmentIndex = numSegments - 1;
      activeJointIndex = numSegments;
      travelT = 1;
      zoom = destZoom;
      holdRemainingSec = 0;
    }
  }

  const tracedSegments: PathSample['tracedSegments'] = [];
  for (let i = 0; i < segmentIndex; i++) {
    const a = joints[i];
    const b = joints[i + 1];
    tracedSegments.push({
      fromLon: a.lon,
      fromLat: a.lat,
      toLon: getShortestTargetLon(a.lon, b.lon),
      toLat: b.lat,
    });
  }

  const activeFrom = joints[segmentIndex];
  const activeTo = joints[segmentIndex + 1];
  const interp = interpolateSegment(activeFrom, activeTo, travelT);

  if (travelT > 0) {
    tracedSegments.push({
      fromLon: activeFrom.lon,
      fromLat: activeFrom.lat,
      toLon: activeFrom.lon + shortestLonDelta(activeFrom.lon, activeTo.lon) * travelT,
      toLat: interp.lat,
    });
  }

  return {
    lon: interp.lon,
    lat: clampCenterLat(interp.lat, zoom),
    zoom,
    phase,
    activeJointIndex,
    segmentIndex,
    segmentProgress: travelT,
    overallProgress: clampedOverall,
    holdRemainingSec,
    tracedSegments,
    tipLon: interp.lon,
    tipLat: interp.lat,
  };
}

/**
 * Returns a comfortable base zoom for previewing a path so destinations zoom
 * clearly in while transits pull back to show surrounding continents.
 */
export function getPreviewBaseZoom(camera: CameraState): number {
  return Math.max(1.3, Math.min(2.2, camera.zoom));
}

export function formatDurationLabel(sec: number): string {
  const safe = clampDurationSec(sec);
  return Number.isInteger(safe) ? `${safe}s` : `${safe.toFixed(1)}s`;
}
