import { geoMercator, geoPath } from 'd3-geo';
import type { WorldAtlasData } from './worldData';
import {
  MERC_Y_NORTH,
  MERC_Y_SPAN,
  WORLD_ASPECT,
  uvToLonLat,
} from './geoMath';
import {
  fbm3D,
  ridged3D,
  sampleDesert,
  sampleIce,
  sampleMountain,
  sampleRainforest,
} from './biomeData';

export interface ReliefRasterResult {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

const DEG_TO_RAD = Math.PI / 180;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function mixRGB(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  t: number
): [number, number, number] {
  return [lerp(r1, r2, t), lerp(g1, g2, t), lerp(b1, b2, t)];
}

/**
 * Two-pass chamfer distance transform wrapping horizontally across column 0 <-> w-1
 * so coastal shelves & bathymetry flow continuously around +/-180 deg.
 */
function computeWrappedDistanceField(
  seedMask: Uint8Array,
  targetIsOne: boolean,
  width: number,
  height: number,
  maxDist: number
): Float32Array {
  const dist = new Float32Array(width * height);
  const INF = maxDist + 5;
  for (let i = 0; i < dist.length; i++) {
    const hit = targetIsOne ? seedMask[i] === 1 : seedMask[i] === 0;
    dist[i] = hit ? 0 : INF;
  }

  const d1 = 1.0;
  const d2 = 1.4142;

  // Forward pass (top-left -> bottom-right)
  for (let y = 0; y < height; y++) {
    const row = y * width;
    const prevRow = y > 0 ? (y - 1) * width : -1;
    for (let x = 0; x < width; x++) {
      let cur = dist[row + x];
      if (cur === 0) continue;
      const xl = x === 0 ? width - 1 : x - 1;
      const xr = x === width - 1 ? 0 : x + 1;
      const left = dist[row + xl] + d1;
      if (left < cur) cur = left;
      if (prevRow >= 0) {
        const up = dist[prevRow + x] + d1;
        const upL = dist[prevRow + xl] + d2;
        const upR = dist[prevRow + xr] + d2;
        if (up < cur) cur = up;
        if (upL < cur) cur = upL;
        if (upR < cur) cur = upR;
      }
      dist[row + x] = cur;
    }
  }

  // Backward pass (bottom-right -> top-left)
  for (let y = height - 1; y >= 0; y--) {
    const row = y * width;
    const nextRow = y < height - 1 ? (y + 1) * width : -1;
    for (let x = width - 1; x >= 0; x--) {
      let cur = dist[row + x];
      if (cur === 0) continue;
      const xl = x === 0 ? width - 1 : x - 1;
      const xr = x === width - 1 ? 0 : x + 1;
      const right = dist[row + xr] + d1;
      if (right < cur) cur = right;
      if (nextRow >= 0) {
        const dn = dist[nextRow + x] + d1;
        const dnL = dist[nextRow + xl] + d2;
        const dnR = dist[nextRow + xr] + d2;
        if (dn < cur) cur = dn;
        if (dnL < cur) cur = dnL;
        if (dnR < cur) cur = dnR;
      }
      dist[row + x] = cur > maxDist ? maxDist : cur;
    }
  }

  return dist;
}

/**
 * Generates the high-resolution seamless satellite-relief & bathymetric world
 * raster matching the reference video's dark petrol-teal oceans, glowing
 * coastal shelves, earthy forest/desert/mountain relief, and polar snowcaps.
 */
export function buildReliefRaster(
  data: WorldAtlasData,
  width = 1536
): ReliefRasterResult {
  const height = Math.round(width / WORLD_ASPECT);

  // 1. Render sharp binary land mask using d3-geo spherical Mercator clipping
  //    so antimeridian-crossing polygons (Russia, Fiji, Antarctica) split cleanly.
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = width;
  maskCanvas.height = height;
  const maskCtx = maskCanvas.getContext('2d')!;
  maskCtx.fillStyle = '#000';
  maskCtx.fillRect(0, 0, width, height);

  const proj = geoMercator()
    .scale(width / (Math.PI * 2))
    .translate([width / 2, (MERC_Y_NORTH / MERC_Y_SPAN) * height])
    .clipExtent([
      [0, 0],
      [width, height],
    ]);
  const pathGen = geoPath(proj, maskCtx);

  maskCtx.fillStyle = '#fff';
  maskCtx.beginPath();
  pathGen(data.landFeature);
  maskCtx.fill();

  const maskImg = maskCtx.getImageData(0, 0, width, height);
  const maskData = maskImg.data;
  const landAlpha = new Float32Array(width * height);
  const isLand = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const a = maskData[i * 4] / 255;
    landAlpha[i] = a;
    isLand[i] = a >= 0.45 ? 1 : 0;
  }

  // 2. Wrap-aware distance transforms for bathymetric shelf glow (ocean) & subtle bevel (land).
  const oceanDist = computeWrappedDistanceField(isLand, true, width, height, 68);
  const landDist = computeWrappedDistanceField(isLand, false, width, height, 18);

  // 3. Precompute row latitudes & trig values for fast 3D spherical sampling.
  const rowLat = new Float32Array(height);
  const rowCosLat = new Float32Array(height);
  const rowSinLat = new Float32Array(height);
  for (let y = 0; y < height; y++) {
    const lat = uvToLonLat(0.5, (y + 0.5) / height).lat;
    rowLat[y] = lat;
    const rad = lat * DEG_TO_RAD;
    rowCosLat[y] = Math.cos(rad);
    rowSinLat[y] = Math.sin(rad);
  }

  const colLon = new Float32Array(width);
  const colCosLon = new Float32Array(width);
  const colSinLon = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const lon = ((x + 0.5) / width) * 360 - 180;
    colLon[x] = lon;
    const rad = lon * DEG_TO_RAD;
    colCosLon[x] = Math.cos(rad);
    colSinLon[x] = Math.sin(rad);
  }

  // 4. First pass: compute elevation field on land for true directional NW->SE hillshading.
  const elevField = new Float32Array(width * height);
  const baseNoiseA = new Float32Array(width * height);
  const baseNoiseB = new Float32Array(width * height);

  for (let y = 0; y < height; y++) {
    const lat = rowLat[y];
    const cosLat = rowCosLat[y];
    const sinLat = rowSinLat[y];
    const row = y * width;

    for (let x = 0; x < width; x++) {
      const idx = row + x;
      const sx = cosLat * colCosLon[x];
      const sy = sinLat;
      const sz = cosLat * colSinLon[x];

      if (isLand[idx] === 1) {
        const lon = colLon[x];
        const mnt = sampleMountain(lon, lat);
        const macro = fbm3D(sx * 5.2 + 3.1, sy * 5.2 - 1.7, sz * 5.2 + 2.3, 3);
        const ridge = ridged3D(sx * 14.5 + 1.4, sy * 14.5 + 2.8, sz * 14.5 - 0.9, 4);
        const fine = fbm3D(sx * 36 - 2.1, sy * 36 + 1.9, sz * 36 + 4.2, 2);
        const coastRamp = smoothstep(0, 5.5, landDist[idx]);
        const h = (macro * 0.22 + ridge * (0.28 + mnt * 0.85) + fine * 0.12) * (0.45 + 0.55 * coastRamp);
        elevField[idx] = h;
        baseNoiseA[idx] = macro;
        baseNoiseB[idx] = fine;
      } else {
        // Bathymetric ocean texture (mid-ocean ridges, deep basins, faint shelf undulations).
        const ridge = ridged3D(sx * 6.5 - 4.2, sy * 6.5 + 1.3, sz * 6.5 - 2.7, 3);
        const basin = fbm3D(sx * 15.0 + 2.5, sy * 15.0 - 3.1, sz * 15.0 + 0.7, 2);
        baseNoiseA[idx] = ridge;
        baseNoiseB[idx] = basin;
      }
    }
  }

  // 5. Render final RGBA relief + bathymetry pixels.
  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(width, height);
  const px = outImg.data;

  // Normalized sun vector (NW top-left illumination for tactile relief).
  const sunX = -0.62;
  const sunY = -0.58;
  const sunZ = 0.53;

  for (let y = 0; y < height; y++) {
    const lat = rowLat[y];
    const absLat = Math.abs(lat);
    const row = y * width;
    const upRow = y > 0 ? (y - 1) * width : row;
    const dnRow = y < height - 1 ? (y + 1) * width : row;

    for (let x = 0; x < width; x++) {
      const idx = row + x;
      const pIdx = idx * 4;
      const alpha = landAlpha[idx];

      // --- Compute Ocean Color ---
      const oDist = oceanDist[idx];
      const oRidge = baseNoiseA[idx];
      const oFine = baseNoiseB[idx];

      // Modulate shelf width slightly with organic bathymetric noise.
      const effDist = oDist * (0.78 + oFine * 0.44);
      const shelfT = Math.exp(-effDist / 11.5); // bright coastal teal shelf
      const midT = Math.exp(-effDist / 38.0); // mid continental slope

      // Deep abyssal petrol blue-teal matching the reference video.
      let oR = 3 + oRidge * 6 + oFine * 3;
      let oG = 19 + oRidge * 18 + oFine * 8;
      let oB = 27 + oRidge * 21 + oFine * 9;

      // Blend mid-ocean slope
      [oR, oG, oB] = mixRGB(oR, oG, oB, 14, 58, 70, midT * 0.72);
      // Blend luminous turquoise-teal continental shelf halo
      [oR, oG, oB] = mixRGB(oR, oG, oB, 38, 128, 138, shelfT * 0.76);
      // Subtle crisp dark shadow right next to shoreline (depth drop).
      if (oDist < 2.2) {
        const edgeShade = 0.72 + (oDist / 2.2) * 0.28;
        oR *= edgeShade;
        oG *= edgeShade;
        oB *= edgeShade;
      }

      // Slight darkening toward extreme north/south latitudes for moody framing.
      const polarOceanShade = 1 - smoothstep(64, 80, absLat) * 0.26;
      oR *= polarOceanShade;
      oG *= polarOceanShade;
      oB *= polarOceanShade;

      // Add very subtle faint ice floe tint near Antarctica edge (bottom of video frame 00:03).
      if (lat < -64) {
        const iceSea = smoothstep(-64, -71, lat) * (oFine > 0.54 ? 0.22 : 0.05);
        [oR, oG, oB] = mixRGB(oR, oG, oB, 140, 168, 178, iceSea);
      }

      if (alpha < 0.01) {
        px[pIdx] = oR;
        px[pIdx + 1] = oG;
        px[pIdx + 2] = oB;
        px[pIdx + 3] = 255;
        continue;
      }

      // --- Compute Land Color ---
      const lon = colLon[x];
      const macro = baseNoiseA[idx];
      const fine = baseNoiseB[idx];
      const elev = elevField[idx];
      const desert = clamp01(sampleDesert(lon, lat) + (macro - 0.5) * 0.28);
      const rain = clamp01(sampleRainforest(lon, lat) + (macro - 0.5) * 0.22);
      const mnt = sampleMountain(lon, lat);
      const iceZone = sampleIce(lon, lat);

      // Base vegetation gradient by latitude: tropical green -> temperate olive -> boreal taiga -> tundra.
      let lR: number;
      let lG: number;
      let lB: number;

      if (absLat < 24) {
        // Lush tropical green / savanna olive
        const t = smoothstep(4, 24, absLat);
        [lR, lG, lB] = mixRGB(42, 76, 36, 102, 108, 60, t);
      } else if (absLat < 52) {
        // Temperate forest -> steppe olive-brown
        const t = smoothstep(24, 52, absLat);
        [lR, lG, lB] = mixRGB(86, 98, 56, 56, 80, 44, t);
      } else {
        // Boreal forest -> Arctic tundra brown-olive
        const t = smoothstep(52, 72, absLat);
        [lR, lG, lB] = mixRGB(52, 76, 42, 92, 94, 68, t);
      }

      // Subtle organic micro-variation across plains & forests.
      const vegShift = (macro - 0.5) * 28 + (fine - 0.5) * 18;
      lR += vegShift * 0.85;
      lG += vegShift * 0.95;
      lB += vegShift * 0.55;

      // Dense tropical rainforest (deep rich emerald-olive like Amazon / Congo / Borneo).
      if (rain > 0.05) {
        [lR, lG, lB] = mixRGB(lR, lG, lB, 28, 62, 29, rain * 0.82);
      }

      // Arid deserts (golden ochre/sand tan like Sahara, Arabia, Gobi, Outback).
      if (desert > 0.08) {
        const dMix = smoothstep(0.08, 0.72, desert);
        const duneTone = fine * 0.5 + macro * 0.5;
        const sandR = lerp(164, 198, duneTone);
        const sandG = lerp(132, 166, duneTone);
        const sandB = lerp(88, 118, duneTone);
        [lR, lG, lB] = mixRGB(lR, lG, lB, sandR, sandG, sandB, dMix * 0.92);
      }

      // Mountain rock shading (Himalayas, Andes, Rockies, Alps, Ural, Caucasus).
      if (mnt > 0.14) {
        const rockMix = smoothstep(0.14, 0.78, mnt + (elev - 0.35) * 0.36);
        const rockR = lerp(84, 122, fine * 0.7 + macro * 0.3);
        const rockG = lerp(74, 104, fine * 0.7 + macro * 0.3);
        const rockB = lerp(52, 76, fine * 0.7 + macro * 0.3);
        [lR, lG, lB] = mixRGB(lR, lG, lB, rockR, rockG, rockB, rockMix * 0.8);
      }

      // High-altitude snow crests + Polar ice sheets (Antarctica, Greenland, Novaya Zemlya, Svalbard).
      const isAntarctica = lat < -60.5;
      const mountainSnow =
        mnt > 0.72 && elev > 0.62
          ? smoothstep(0.62, 0.94, elev + (mnt - 0.6) * 0.45) * 0.72
          : 0;
      const arcticTundraFrost =
        smoothstep(71, 79, lat) * smoothstep(0.42, 0.78, macro + 0.08) * 0.35;
      const snowAmount = clamp01(
        Math.max(
          isAntarctica ? smoothstep(-60.5, -66, lat) * (0.86 + fine * 0.14) : 0,
          smoothstep(0.32, 0.82, iceZone),
          mountainSnow * (absLat > 26 ? 0.82 : 0.48),
          arcticTundraFrost
        )
      );

      if (snowAmount > 0.02) {
        const snowR = lerp(196, 232, fine);
        const snowG = lerp(210, 238, fine);
        const snowB = lerp(218, 242, fine);
        [lR, lG, lB] = mixRGB(lR, lG, lB, snowR, snowG, snowB, snowAmount);
      }

      // Compute NW->SE directional hillshade from elevation gradient (wrapped horizontally!).
      const xl = x === 0 ? width - 1 : x - 1;
      const xr = x === width - 1 ? 0 : x + 1;
      const dzdx = (elevField[row + xr] - elevField[row + xl]) * 5.8;
      const dzdy = (elevField[dnRow + x] - elevField[upRow + x]) * 5.8;
      const nx = -dzdx;
      const ny = -dzdy;
      const nz = 1.0;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      const dot = (nx * sunX + ny * sunY + nz * sunZ) * invLen;
      const shade = lerp(0.58, 1.24, clamp01(dot * 0.9 + 0.18));

      // Apply subtle relief darkening in valleys and highlight on ridges.
      lR = lR * shade + (snowAmount > 0.4 ? (shade - 1) * 28 : 0);
      lG = lG * shade + (snowAmount > 0.4 ? (shade - 1) * 24 : 0);
      lB = lB * shade + (snowAmount > 0.4 ? (shade - 1) * 20 : 0);

      // Slight crisp rim light right along the land coastline so continents pop off the teal ocean.
      const coastEdge = 1 - smoothstep(0, 2.5, landDist[idx]);
      if (coastEdge > 0 && snowAmount < 0.5) {
        lR += coastEdge * 12;
        lG += coastEdge * 14;
        lB += coastEdge * 10;
      }

      // Blend land cleanly with anti-aliased ocean alpha.
      px[pIdx] = Math.max(0, Math.min(255, lerp(oR, lR, alpha)));
      px[pIdx + 1] = Math.max(0, Math.min(255, lerp(oG, lG, alpha)));
      px[pIdx + 2] = Math.max(0, Math.min(255, lerp(oB, lB, alpha)));
      px[pIdx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return { canvas: outCanvas, width, height };
}
