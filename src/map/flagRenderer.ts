import { MERC_Y_NORTH, MERC_Y_SPAN, lonLatToUV } from './geoMath';
import { getCountryFlagCode, getFlagFocusBounds, getLoadedFlagImage } from './countryFlags';
import {
  FLAG_ATLAS_CELL_H,
  FLAG_ATLAS_CELL_W,
  FLAG_ATLAS_COLS,
  FLAG_ATLAS_INDEX,
  FLAG_ATLAS_URL,
} from './flagAtlas';
import type { CountryInfo } from './worldData';

const PATH_W = 1000;
const PATH_H_BASE = PATH_W / (360 / ((MERC_Y_SPAN * 180) / Math.PI));

/**
 * Countries whose primary flag emblem lives near the top-left hoist corner
 * (China's stars, USA's canton, Malaysia/Taiwan/Chile/Greece). We inset their
 * projection slightly inside the bounding box so emblems never get clipped by
 * narrow western panhandles — matching the Asia_all_countries reference video.
 */
const EMBLEM_SAFE_INSET: Readonly<Record<string, { dx: number; dy: number; scale: number }>> = {
  China: { dx: 0.13, dy: 0.16, scale: 0.8 },
  'United States of America': { dx: 0.04, dy: 0.04, scale: 0.96 },
  Kazakhstan: { dx: 0, dy: 0, scale: 1.0 },
  Russia: { dx: 0, dy: 0, scale: 1.0 },
};

/**
 * Builds a high-contrast grayscale terrain-relief luminosity canvas from the
 * main satellite relief raster ONCE at startup. When multiplied over a clipped
 * country flag, real mountain ridges (Himalayas, Alps, Rockies, Andes), deserts,
 * and coastal relief show directly through the flag — creating the embossed,
 * "map-like" flag aesthetic from the reference videos.
 */
export function buildReliefLumaCanvas(reliefCanvas: HTMLCanvasElement): HTMLCanvasElement {
  const w = reliefCanvas.width;
  const h = reliefCanvas.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(reliefCanvas, 0, 0);

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    // Rich relief dynamic range (138..255) so mountain ridges & desert texture
    // sculpt every flag vividly while preserving authentic flag colors.
    const norm = Math.max(0, Math.min(1, (luma - 22) / 150));
    const shaded = Math.round(138 + Math.pow(norm, 0.82) * 117);
    d[i] = shaded;
    d[i + 1] = shaded;
    d[i + 2] = shaded;
    d[i + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

interface CachedFlagSprite {
  canvas: HTMLCanvasElement;
  /** Bounds in normalized PATH_W x PATH_H coordinate space. */
  x: number;
  y: number;
  w: number;
  h: number;
}

// Per-country pre-baked embossed flag sprite cache.
// Eliminates per-frame ctx.clip() + full-map multiply compositing for rock-solid 60 FPS!
const spriteCache = new Map<string, CachedFlagSprite>();

export function getCountryPathBounds(
  country: CountryInfo,
  pathH: number
): { x: number; y: number; w: number; h: number } {
  const [[minLon, minLat], [maxLon, maxLat]] = country.bounds;
  if (maxLon < minLon || maxLon - minLon > 180) {
    const tl = lonLatToUV(-180, Math.min(80, maxLat));
    const br = lonLatToUV(180, Math.max(-72, minLat));
    return {
      x: 0,
      y: Math.max(0, tl.v * pathH),
      w: PATH_W,
      h: Math.max(2, Math.min(pathH, br.v * pathH) - Math.max(0, tl.v * pathH)),
    };
  }
  const tl = lonLatToUV(Math.max(-180, minLon), Math.min(80, maxLat));
  const br = lonLatToUV(Math.min(180, maxLon), Math.max(-72, minLat));
  return {
    x: tl.u * PATH_W,
    y: Math.max(0, tl.v * pathH),
    w: Math.max(2, (br.u - tl.u) * PATH_W),
    h: Math.max(2, (br.v - tl.v) * pathH),
  };
}

function getFlagRectInPathCoords(
  country: CountryInfo,
  pathH: number,
  imgAspect: number
): { x: number; y: number; w: number; h: number; fullX: number; fullY: number; fullW: number; fullH: number } {
  const [[minLon, minLat], [maxLon, maxLat]] = getFlagFocusBounds(country);
  const uvTL = lonLatToUV(minLon, Math.min(80, maxLat));
  const uvBR = lonLatToUV(maxLon, Math.max(-72, minLat));

  const boxX = uvTL.u * PATH_W;
  const boxY = uvTL.v * pathH;
  const boxW = Math.max(2, (uvBR.u - uvTL.u) * PATH_W);
  const boxH = Math.max(2, (uvBR.v - uvTL.v) * pathH);

  const full = getCountryPathBounds(country, pathH);

  const boxAspect = boxW / boxH;
  let w = boxW;
  let h = boxH;
  const inset = EMBLEM_SAFE_INSET[country.name];

  if (inset) {
    // Keep emblem-sensitive flags nicely framed inside the mainland silhouette.
    w = boxW;
    h = boxH;
  } else if (boxAspect > imgAspect) {
    const idealH = boxW / imgAspect;
    h = Math.min(idealH, boxH * 1.28);
    w = boxW;
  } else {
    const idealW = boxH * imgAspect;
    w = Math.min(idealW, boxW * 1.45);
    h = boxH;
  }

  let rx = boxX + (boxW - w) / 2;
  let ry = boxY + (boxH - h) / 2;

  if (inset) {
    rx += boxW * inset.dx;
    ry += boxH * inset.dy;
    w *= inset.scale;
    h *= inset.scale;
  }

  return {
    x: rx,
    y: ry,
    w,
    h,
    fullX: full.x,
    fullY: full.y,
    fullW: full.w,
    fullH: full.h,
  };
}

function buildEmbossedSprite(
  country: CountryInfo,
  countryPath: Path2D,
  reliefLumaCanvas: HTMLCanvasElement,
  flagImg: HTMLImageElement,
  featured: boolean,
  pathH: number
): CachedFlagSprite {
  const raw = getCountryPathBounds(country, pathH);
  // Generous margin in PATH coords so outer cutout drop shadow & white rim never clip
  const pad = featured ? 6 : 3.5;
  const sx = Math.max(0, raw.x - pad);
  const sy = Math.max(0, raw.y - pad);
  const sw = Math.min(PATH_W - sx, raw.w + pad * 2);
  const sh = Math.min(pathH - sy, raw.h + pad * 2);

  // Proportional sprite sizing: tiny territories stay compact, major countries stay razor sharp.
  const maxDim = Math.max(sw, sh);
  const targetMaxPx = featured ? 920 : maxDim > 140 ? 640 : maxDim > 45 ? 360 : 180;
  const pxScale = Math.min(6, Math.max(1.4, targetMaxPx / Math.max(1, maxDim)));
  const cw = Math.max(12, Math.round(sw * pxScale));
  const ch = Math.max(12, Math.round(sh * pxScale));

  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d')!;
  ctx.scale(pxScale, pxScale);
  ctx.translate(-sx, -sy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Approximate visual border width scale tuned for zoomed-in showcase shots
  const bw = Math.max(0.4, Math.min(1.6, 1.0 / (pxScale * 0.25)));

  // 1. Soft outer drop-shadow halo (gives crisp raised cutout depth)
  ctx.strokeStyle = featured ? 'rgba(0, 0, 0, 0.56)' : 'rgba(0, 0, 0, 0.44)';
  ctx.lineWidth = (featured ? 4.4 : 2.8) * bw;
  ctx.stroke(countryPath);

  // 2. Clipped high-res SVG flag + terrain relief shading
  ctx.save();
  ctx.clip(countryPath);

  const imgAspect =
    flagImg.naturalWidth && flagImg.naturalHeight
      ? flagImg.naturalWidth / flagImg.naturalHeight
      : 4 / 3;
  const rect = getFlagRectInPathCoords(country, pathH, imgAspect);

  // Fill base area cleanly so overseas parts or inset margins never expose bare terrain
  // AND emblem-sensitive flags (China) never show a ghosted duplicate star.
  if (country.name === 'China') {
    ctx.fillStyle = '#ee1c25';
    ctx.fillRect(rect.fullX, rect.fullY, rect.fullW, rect.fullH);
  } else {
    ctx.drawImage(flagImg, rect.fullX, rect.fullY, rect.fullW, rect.fullH);
  }

  // Crisp vector flag centered cleanly on mainland silhouette
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(flagImg, rect.x, rect.y, rect.w, rect.h);

  // Russia wraps across ±180° slightly on far-east Chukotka
  if (country.name === 'Russia') {
    ctx.drawImage(flagImg, rect.x - PATH_W, rect.y, rect.w, rect.h);
    ctx.drawImage(flagImg, rect.x + PATH_W, rect.y, rect.w, rect.h);
  }

  // Multiply ONLY the cropped slice of the grayscale terrain relief canvas over the flag
  // so mountains (Himalayas, Alps, Rockies, Andes) & steppes sculpt right through it!
  const lumaScaleX = reliefLumaCanvas.width / PATH_W;
  const lumaScaleY = reliefLumaCanvas.height / pathH;
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.64;
  ctx.drawImage(
    reliefLumaCanvas,
    sx * lumaScaleX,
    sy * lumaScaleY,
    sw * lumaScaleX,
    sh * lumaScaleY,
    sx,
    sy,
    sw,
    sh
  );
  ctx.restore();

  // Delicate NW -> SE tactile sheen bevel
  const grad = ctx.createLinearGradient(sx, sy, sx + sw * 0.4, sy + sh);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
  grad.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.18)');
  ctx.fillStyle = grad;
  ctx.fill(countryPath);

  // Subtle dark inner contour edge
  ctx.strokeStyle = 'rgba(8, 12, 16, 0.62)';
  ctx.lineWidth = (featured ? 1.0 : 0.85) * bw;
  ctx.stroke(countryPath);
  ctx.restore();

  // 3. Outer border rim: crisp GTA-style white cutout rim when featured,
  //    sharp embossed border contour when companion flagged!
  if (featured) {
    ctx.strokeStyle = 'rgba(6, 10, 14, 0.88)';
    ctx.lineWidth = 2.6 * bw;
    ctx.stroke(countryPath);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.25 * bw;
    ctx.stroke(countryPath);
  } else {
    ctx.strokeStyle = 'rgba(6, 10, 14, 0.84)';
    ctx.lineWidth = 1.4 * bw;
    ctx.stroke(countryPath);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.lineWidth = 0.4 * bw;
    ctx.stroke(countryPath);
  }

  return { canvas: c, x: sx, y: sy, w: sw, h: sh };
}

export interface DrawFlagOptions {
  /** Emphasize with crisp white GTA-style outer cutout outline (used for active/final country). */
  featured?: boolean;
  /** Subtle fade-in opacity [0..1]. */
  opacity?: number;
  /** Path vertical height matching `PATH_W / WORLD_ASPECT`. */
  pathH: number;
  /** Optional per-frame bake budget to keep UI responsive when enabling all 241 countries. */
  bakeBudget?: { remaining: number };
  /** Callback fired once an uncached SVG flag finishes decoding. */
  onFlagReady?: () => void;
}

/**
 * Draws a pre-baked, high-resolution, terrain-blended embossed country flag sprite
 * in ONE fast GPU/Canvas2D `drawImage()` call per frame for buttery 60 FPS performance.
 * Returns `false` if baking was deferred to the next frame because `bakeBudget` ran out.
 */
export function drawEmbossedCountryFlag(
  ctx: CanvasRenderingContext2D,
  country: CountryInfo,
  countryPath: Path2D,
  reliefLumaCanvas: HTMLCanvasElement,
  _avgScale: number,
  options: DrawFlagOptions
): boolean {
  const { featured = false, opacity = 1, pathH, bakeBudget, onFlagReady } = options;
  if (opacity <= 0.01) return true;

  const flagImg = getLoadedFlagImage(country, onFlagReady);
  if (!flagImg) return true;

  const cacheKey = `${country.id}:${featured ? 1 : 0}`;
  let sprite = spriteCache.get(cacheKey);
  if (!sprite) {
    if (bakeBudget && bakeBudget.remaining <= 0) {
      return false;
    }
    if (bakeBudget) bakeBudget.remaining -= 1;
    sprite = buildEmbossedSprite(country, countryPath, reliefLumaCanvas, flagImg, featured, pathH);
    spriteCache.set(cacheKey, sprite);
  }

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sprite.canvas, sprite.x, sprite.y, sprite.w, sprite.h);
  ctx.restore();
  return true;
}

// ---------------------------------------------------------------------------
// Single-canvas world composite for high country counts (e.g. "Show all flags")
// Composites ALL 241 terrain-embossed SVG flags into ONE cached bitmap so every
// animation frame draws the entire world of flags in ONE drawImage() call/tile!
// ---------------------------------------------------------------------------

interface CompositeState {
  key: string;
  canvas: HTMLCanvasElement;
  mask: HTMLCanvasElement;
  scratch: HTMLCanvasElement;
  loadedCount: number;
  dirty: boolean;
}

const COMPOSITE_W = 1536;
let compositeState: CompositeState | null = null;
const keyByArray = new WeakMap<readonly { id: string }[], string>();

let atlasImg: HTMLImageElement | null = null;
let atlasStatus: 'idle' | 'loading' | 'ready' | 'error' = 'idle';

function getLoadedFlagAtlas(onLoaded: () => void): HTMLImageElement | null {
  if (atlasStatus === 'ready' && atlasImg) return atlasImg;
  if (atlasStatus === 'error') return null;
  if (atlasStatus === 'idle' && typeof Image !== 'undefined') {
    atlasStatus = 'loading';
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      atlasImg = img;
      atlasStatus = 'ready';
      if (compositeState) compositeState.dirty = true;
      onLoaded();
    };
    img.onerror = () => {
      atlasStatus = 'error';
    };
    img.src = FLAG_ATLAS_URL;
  }
  return null;
}

function getGroupKey(entries: readonly { id: string }[]): string {
  const cached = keyByArray.get(entries);
  if (cached !== undefined) return cached;
  const key = entries
    .map((e) => e.id)
    .sort()
    .join(',');
  keyByArray.set(entries, key);
  return key;
}

function buildCompositeBitmap(
  countries: CountryInfo[],
  countryPaths: Map<string, Path2D>,
  reliefLumaCanvas: HTMLCanvasElement,
  atlas: HTMLImageElement,
  pathH: number,
  state: CompositeState
): number {
  const cw = state.canvas.width;
  const ch = state.canvas.height;
  const sx = cw / PATH_W;
  const sy = ch / pathH;

  const outCtx = state.canvas.getContext('2d')!;
  const maskCtx = state.mask.getContext('2d')!;
  const scratch = state.scratch;
  const sCtx = scratch.getContext('2d')!;

  outCtx.globalCompositeOperation = 'source-over';
  outCtx.globalAlpha = 1;
  outCtx.clearRect(0, 0, cw, ch);

  // Draw largest countries first so enclaves (Vatican, San Marino, Lesotho, etc.) sit cleanly on top.
  const ordered = [...countries].sort((a, b) => b.area - a.area);
  let drawn = 0;

  for (const country of ordered) {
    const path = countryPaths.get(country.id);
    if (!path) continue;
    const code = getCountryFlagCode(country);
    const atlasIdx = code ? FLAG_ATLAS_INDEX[code] : undefined;
    if (atlasIdx === undefined) continue;

    const aCol = atlasIdx % FLAG_ATLAS_COLS;
    const aRow = Math.floor(atlasIdx / FLAG_ATLAS_COLS);
    const srcX = aCol * FLAG_ATLAS_CELL_W;
    const srcY = aRow * FLAG_ATLAS_CELL_H;

    const raw = getCountryPathBounds(country, pathH);
    const pad = 1.0;
    const rx = Math.max(0, raw.x - pad);
    const ry = Math.max(0, raw.y - pad);
    const rw = Math.min(PATH_W - rx, raw.w + pad * 2);
    const rh = Math.min(pathH - ry, raw.h + pad * 2);

    const pxX = Math.floor(rx * sx);
    const pxY = Math.floor(ry * sy);
    const pxW = Math.max(2, Math.ceil((rx + rw) * sx) - pxX);
    const pxH = Math.max(2, Math.ceil((ry + rh) * sy) - pxY);

    // Grow-only scratch canvas: zero per-country GPU texture reallocations!
    if (scratch.width < pxW) scratch.width = pxW;
    if (scratch.height < pxH) scratch.height = pxH;

    sCtx.setTransform(1, 0, 0, 1, 0, 0);
    sCtx.globalCompositeOperation = 'source-over';
    sCtx.globalAlpha = 1;
    sCtx.clearRect(0, 0, pxW, pxH);

    // 1. Fill crisp silhouette alpha (1 inside country, 0 in ocean) — no slow clip()/stroke()!
    sCtx.setTransform(sx, 0, 0, sy, -pxX, -pxY);
    sCtx.fillStyle = '#000';
    sCtx.fill(path);

    const rect = getFlagRectInPathCoords(country, pathH, FLAG_ATLAS_CELL_W / FLAG_ATLAS_CELL_H);
    const needsBackgroundFill =
      rect.fullX < rect.x - 1 ||
      rect.fullY < rect.y - 1 ||
      rect.fullX + rect.fullW > rect.x + rect.w + 1 ||
      rect.fullY + rect.fullH > rect.y + rect.h + 1;

    // 2. Paint flag pixels ONLY where country alpha = 1 ('source-in')
    sCtx.globalCompositeOperation = 'source-in';
    if (country.name === 'China') {
      sCtx.fillStyle = '#ee1c25';
      sCtx.fillRect(rect.fullX, rect.fullY, rect.fullW, rect.fullH);
      sCtx.globalCompositeOperation = 'source-atop';
      sCtx.drawImage(
        atlas,
        srcX,
        srcY,
        FLAG_ATLAS_CELL_W,
        FLAG_ATLAS_CELL_H,
        rect.x,
        rect.y,
        rect.w,
        rect.h
      );
    } else if (needsBackgroundFill) {
      sCtx.drawImage(
        atlas,
        srcX,
        srcY,
        FLAG_ATLAS_CELL_W,
        FLAG_ATLAS_CELL_H,
        rect.fullX,
        rect.fullY,
        rect.fullW,
        rect.fullH
      );
      sCtx.globalCompositeOperation = 'source-atop';
      sCtx.drawImage(
        atlas,
        srcX,
        srcY,
        FLAG_ATLAS_CELL_W,
        FLAG_ATLAS_CELL_H,
        rect.x,
        rect.y,
        rect.w,
        rect.h
      );
    } else {
      sCtx.drawImage(
        atlas,
        srcX,
        srcY,
        FLAG_ATLAS_CELL_W,
        FLAG_ATLAS_CELL_H,
        rect.x,
        rect.y,
        rect.w,
        rect.h
      );
    }

    if (country.name === 'Russia') {
      sCtx.globalCompositeOperation = 'source-atop';
      sCtx.drawImage(
        atlas,
        srcX,
        srcY,
        FLAG_ATLAS_CELL_W,
        FLAG_ATLAS_CELL_H,
        rect.x - PATH_W,
        rect.y,
        rect.w,
        rect.h
      );
      sCtx.drawImage(
        atlas,
        srcX,
        srcY,
        FLAG_ATLAS_CELL_W,
        FLAG_ATLAS_CELL_H,
        rect.x + PATH_W,
        rect.y,
        rect.w,
        rect.h
      );
    }

    outCtx.drawImage(scratch, 0, 0, pxW, pxH, pxX, pxY, pxW, pxH);
    drawn += 1;
  }

  // Snapshot exact combined country alpha mask in ONE blit,
  // multiply terrain relief ONCE over ALL 241 countries simultaneously,
  // then restore razor-sharp ocean transparency in ONE destination-in blit!
  maskCtx.globalCompositeOperation = 'copy';
  maskCtx.drawImage(state.canvas, 0, 0);

  outCtx.save();
  outCtx.globalCompositeOperation = 'multiply';
  outCtx.globalAlpha = 0.62;
  outCtx.drawImage(reliefLumaCanvas, 0, 0, cw, ch);
  outCtx.globalCompositeOperation = 'destination-in';
  outCtx.globalAlpha = 1;
  outCtx.drawImage(state.mask, 0, 0);
  outCtx.restore();

  return drawn;
}

/**
 * Renders a large set of flagged countries (e.g. all 241 countries) from a SINGLE
 * cached world-space canvas (`1536px` wide) backed by the pre-baked PNG flag atlas
 * for instantaneous load and buttery 60 FPS panning & zooming.
 */
export function getOrBuildFlagsCompositeCanvas(
  entries: readonly { id: string }[],
  countryById: Map<string, CountryInfo>,
  countryPaths: Map<string, Path2D>,
  reliefLumaCanvas: HTMLCanvasElement,
  pathH: number,
  onCompositeReady: () => void
): HTMLCanvasElement | null {
  const atlas = getLoadedFlagAtlas(onCompositeReady);
  if (!atlas) return null;

  const key = getGroupKey(entries);
  const ch = Math.round(COMPOSITE_W / (PATH_W / pathH));

  if (!compositeState) {
    const canvas = document.createElement('canvas');
    canvas.width = COMPOSITE_W;
    canvas.height = ch;
    const mask = document.createElement('canvas');
    mask.width = COMPOSITE_W;
    mask.height = ch;
    const scratch = document.createElement('canvas');
    scratch.width = 256;
    scratch.height = 256;
    compositeState = {
      key: '',
      canvas,
      mask,
      scratch,
      loadedCount: 0,
      dirty: true,
    };
  } else if (compositeState.canvas.height !== ch) {
    compositeState.canvas.height = ch;
    compositeState.mask.height = ch;
    compositeState.dirty = true;
  }

  const state = compositeState;
  if (state.key !== key || state.dirty) {
    const countries: CountryInfo[] = [];
    for (const e of entries) {
      const c = countryById.get(e.id);
      if (c) countries.push(c);
    }
    state.key = key;
    state.dirty = false;
    state.loadedCount = buildCompositeBitmap(
      countries,
      countryPaths,
      reliefLumaCanvas,
      atlas,
      pathH,
      state
    );
  }

  return state.loadedCount > 0 ? state.canvas : null;
}

export const FLAG_RENDER_PATH_H_REF = PATH_H_BASE;
export const FLAG_RENDER_MERC_NORTH = MERC_Y_NORTH;
