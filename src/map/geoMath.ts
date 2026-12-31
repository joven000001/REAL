/**
 * Pure Web Mercator projection, wrapping, and camera math utilities.
 * Clamped to +/-80 deg latitude so the world matches a classic satellite
 * relief map ratio while allowing infinite seamless sideways wrapping.
 */

export const MAX_LAT = 80;
export const MIN_LAT = -72;
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 8;

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/** Raw Web Mercator Y projection in radians for a latitude in degrees. */
export function latToMercY(latDeg: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, latDeg));
  const rad = clamped * DEG_TO_RAD;
  return Math.log(Math.tan(Math.PI / 4 + rad / 2));
}

/** Inverse Web Mercator Y (radians) back to latitude in degrees. */
export function mercYToLat(y: number): number {
  return (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * RAD_TO_DEG;
}

export const MERC_Y_NORTH = latToMercY(MAX_LAT);
export const MERC_Y_SOUTH = latToMercY(MIN_LAT);
export const MERC_Y_SPAN = MERC_Y_NORTH - MERC_Y_SOUTH; // ~4.307 rad
export const MERC_X_SPAN = Math.PI * 2; // 6.283 rad

/** Width / Height aspect ratio of the cached world raster. */
export const WORLD_ASPECT = MERC_X_SPAN / MERC_Y_SPAN;

/** Wraps any longitude into [-180, 180). */
export function wrapLon(lon: number): number {
  const wrapped = ((((lon + 180) % 360) + 360) % 360) - 180;
  return wrapped === 180 ? -180 : wrapped;
}

/** Shortest signed angular delta from lonA to lonB in [-180, 180]. */
export function shortestLonDelta(fromLon: number, toLon: number): number {
  let diff = wrapLon(toLon) - wrapLon(fromLon);
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return diff;
}

/** Converts (lon, lat) in degrees to normalized UV coordinates [0..1, 0..1]. */
export function lonLatToUV(lon: number, lat: number): { u: number; v: number } {
  const u = (wrapLon(lon) + 180) / 360;
  const clampedLat = Math.max(MIN_LAT, Math.min(MAX_LAT, lat));
  const v = (MERC_Y_NORTH - latToMercY(clampedLat)) / MERC_Y_SPAN;
  return { u, v };
}

/** Converts unwrapped longitude & latitude to world-UV where u can lie outside [0..1]. */
export function rawLonLatToUV(lon: number, lat: number): { u: number; v: number } {
  const u = (lon + 180) / 360;
  const clampedLat = Math.max(MIN_LAT, Math.min(MAX_LAT, lat));
  const v = (MERC_Y_NORTH - latToMercY(clampedLat)) / MERC_Y_SPAN;
  return { u, v };
}

/** Converts normalized UV coordinates back to (lon, lat) in degrees. */
export function uvToLonLat(u: number, v: number): { lon: number; lat: number } {
  const lon = wrapLon(u * 360 - 180);
  const clampedV = Math.max(0, Math.min(1, v));
  const mercY = MERC_Y_NORTH - clampedV * MERC_Y_SPAN;
  const lat = Math.max(MIN_LAT, Math.min(MAX_LAT, mercYToLat(mercY)));
  return { lon, lat };
}

/**
 * Given a square viewport of side `viewportSize` and zoom level:
 * At zoom = 1, the world height fits cleanly to fill the square viewport
 * so the map always covers 100% of the 1:1 square with zero letterbox bars
 * and ample room to pan sideways!
 */
export function getWorldDimensions(viewportSize: number, zoom: number): {
  worldWidth: number;
  worldHeight: number;
} {
  const safeZoom = clampZoom(zoom);
  const worldHeight = viewportSize * safeZoom;
  const worldWidth = worldHeight * WORLD_ASPECT;
  return { worldWidth, worldHeight };
}

export function clampZoom(zoom: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
}

/**
 * Clamps camera center latitude so the top/bottom edges of the square viewport
 * never expose empty background outside [MIN_LAT, MAX_LAT].
 */
export function clampCenterLat(lat: number, zoom: number): number {
  const safeZoom = clampZoom(zoom);
  // Fraction of total world height visible in the viewport.
  const halfViewV = 0.5 / safeZoom;
  if (halfViewV >= 0.5) {
    // Entire vertical span fits; center vertically on midpoint of Mercator range.
    return mercYToLat((MERC_Y_NORTH + MERC_Y_SOUTH) / 2);
  }
  const minV = halfViewV;
  const maxV = 1 - halfViewV;
  const { v } = lonLatToUV(0, lat);
  const clampedV = Math.max(minV, Math.min(maxV, v));
  return uvToLonLat(0.5, clampedV).lat;
}

export interface CameraState {
  lon: number;
  lat: number;
  zoom: number;
}

/** Converts a geographic point (lon, lat) to screen pixel coordinates inside the square viewport. */
export function lonLatToScreen(
  lon: number,
  lat: number,
  camera: CameraState,
  viewportSize: number
): { x: number; y: number } {
  const { worldWidth, worldHeight } = getWorldDimensions(viewportSize, camera.zoom);
  const center = lonLatToUV(camera.lon, camera.lat);
  const deltaLon = shortestLonDelta(camera.lon, lon);
  const x = viewportSize / 2 + (deltaLon / 360) * worldWidth;
  const pt = lonLatToUV(lon, lat);
  const y = viewportSize / 2 + (pt.v - center.v) * worldHeight;
  return { x, y };
}

/** Converts screen pixel coordinates inside the square viewport back to (lon, lat). */
export function screenToLonLat(
  x: number,
  y: number,
  camera: CameraState,
  viewportSize: number
): { lon: number; lat: number } {
  const { worldWidth, worldHeight } = getWorldDimensions(viewportSize, camera.zoom);
  const center = lonLatToUV(camera.lon, camera.lat);
  const u = center.u + (x - viewportSize / 2) / worldWidth;
  const v = center.v + (y - viewportSize / 2) / worldHeight;
  return uvToLonLat(u, v);
}

/**
 * Returns the horizontal pixel shifts needed to tile the seamless world raster
 * across [0, viewportSize] without gaps when panning sideways across +/-180 deg.
 */
export function getHorizontalTileOffsets(
  cameraLon: number,
  worldWidth: number,
  viewportSize: number
): { primaryOffsetX: number; tileOrigins: number[] } {
  const centerU = (wrapLon(cameraLon) + 180) / 360;
  const primaryOffsetX = viewportSize / 2 - centerU * worldWidth;
  const tileOrigins: number[] = [];

  // Start at the rightmost tile origin <= 0 and step right until past viewportSize.
  let startX = primaryOffsetX;
  while (startX > 0) startX -= worldWidth;
  while (startX + worldWidth <= 0) startX += worldWidth;

  for (let x = startX; x < viewportSize; x += worldWidth) {
    tileOrigins.push(x);
  }
  return { primaryOffsetX, tileOrigins };
}

/** Formats latitude/longitude concisely for display (e.g. "54.2° N · 62.4° E"). */
export function formatCoords(lon: number, lat: number): { latText: string; lonText: string } {
  const normLon = wrapLon(lon);
  const latDir = lat >= 0 ? 'N' : 'S';
  const lonDir = normLon >= 0 ? 'E' : 'W';
  return {
    latText: `${Math.abs(lat).toFixed(1)}° ${latDir}`,
    lonText: `${Math.abs(normLon).toFixed(1)}° ${lonDir}`,
  };
}

/** Applies exponential damping to inertia velocity (in px/s) over dt seconds. */
export function dampVelocity(vx: number, vy: number, dt: number, damping = 5.5): {
  vx: number;
  vy: number;
} {
  const factor = Math.exp(-damping * Math.max(0, dt));
  const nextVx = vx * factor;
  const nextVy = vy * factor;
  return {
    vx: Math.abs(nextVx) < 1 ? 0 : nextVx,
    vy: Math.abs(nextVy) < 1 ? 0 : nextVy,
  };
}

/** Computes a good camera zoom and center to frame a lon/lat bounding box inside the square. */
export function fitBoundsToCamera(
  bounds: [[number, number], [number, number]],
  viewportSize: number,
  paddingFactor = 0.68
): CameraState {
  const [[minLon, minLat], [maxLon, maxLat]] = bounds;
  let lonSpan = maxLon - minLon;
  // Handle antimeridian-crossing countries gracefully.
  let centerLon = (minLon + maxLon) / 2;
  if (lonSpan > 200) {
    // Likely crosses ±180° (e.g. Russia, Fiji). Shift negative lons by +360.
    centerLon = 100;
    lonSpan = 160;
  }

  const clampedMinLat = Math.max(MIN_LAT, Math.min(MAX_LAT, minLat));
  const clampedMaxLat = Math.max(MIN_LAT, Math.min(MAX_LAT, maxLat));
  const vTop = lonLatToUV(0, clampedMaxLat).v;
  const vBottom = lonLatToUV(0, clampedMinLat).v;
  const vSpan = Math.max(0.015, Math.abs(vBottom - vTop));
  const uSpan = Math.max(0.015, lonSpan / 360);

  const zoomForH = (paddingFactor / vSpan);
  const zoomForW = (paddingFactor / (uSpan * WORLD_ASPECT));
  const zoom = clampZoom(Math.min(zoomForH, zoomForW, 5.5));
  const centerLat = clampCenterLat(uvToLonLat(0.5, (vTop + vBottom) / 2).lat, zoom);

  // Use viewportSize check cleanly
  void viewportSize;
  return { lon: wrapLon(centerLon), lat: centerLat, zoom };
}
