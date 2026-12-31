/**
 * Real-world biome, desert, rainforest, mountain range, and ice-cap zones
 * paired with seamless 3D spherical value noise so there is zero seam at
 * the +/-180 deg antimeridian when panning sideways forever.
 */

export interface GeoGaussian {
  lon: number;
  lat: number;
  rx: number; // longitude radius in degrees
  ry: number; // latitude radius in degrees
  weight: number;
  angleDeg?: number; // optional rotation
}

/** Fast deterministic 3D hash returning [0, 1]. */
function hash3(x: number, y: number, z: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smooth 3D value noise. */
export function noise3D(x: number, y: number, z: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = x - xi;
  const yf = y - yi;
  const zf = z - zi;
  const u = fade(xf);
  const v = fade(yf);
  const w = fade(zf);

  const c000 = hash3(xi, yi, zi);
  const c100 = hash3(xi + 1, yi, zi);
  const c010 = hash3(xi, yi + 1, zi);
  const c110 = hash3(xi + 1, yi + 1, zi);
  const c001 = hash3(xi, yi, zi + 1);
  const c101 = hash3(xi + 1, yi, zi + 1);
  const c011 = hash3(xi, yi + 1, zi + 1);
  const c111 = hash3(xi + 1, yi + 1, zi + 1);

  const x00 = lerp(c000, c100, u);
  const x10 = lerp(c010, c110, u);
  const x01 = lerp(c001, c101, u);
  const x11 = lerp(c011, c111, u);

  return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
}

/** Multi-octave fractional Brownian motion on 3D coords. Returns [0, 1]. */
export function fbm3D(x: number, y: number, z: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amp * noise3D(x * freq, y * freq, z * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return value / norm;
}

/** Ridged multifractal noise for sharp mountain chains & ocean ridges. Returns [0, 1]. */
export function ridged3D(x: number, y: number, z: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise3D(x * freq, y * freq, z * freq) * 2 - 1);
    value += amp * n * n;
    norm += amp;
    amp *= 0.5;
    freq *= 2.15;
  }
  return value / norm;
}

/** Evaluates a rotated elliptical Gaussian centered at (lon, lat). */
function evalField(lon: number, lat: number, g: GeoGaussian): number {
  let dx = lon - g.lon;
  if (dx > 180) dx -= 360;
  if (dx < -180) dx += 360;
  const dy = lat - g.lat;

  let tx = dx;
  let ty = dy;
  if (g.angleDeg) {
    const rad = (g.angleDeg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    tx = dx * c + dy * s;
    ty = -dx * s + dy * c;
  }

  const nx = tx / g.rx;
  const ny = ty / g.ry;
  const d2 = nx * nx + ny * ny;
  if (d2 > 4.2) return 0;
  return g.weight * Math.exp(-d2 * 1.15);
}

/** Major desert & arid regions matching satellite color grading. */
export const DESERT_ZONES: GeoGaussian[] = [
  // Sahara (West, Central, East)
  { lon: -2, lat: 23.5, rx: 16, ry: 8.5, weight: 1.05 },
  { lon: 22, lat: 22.5, rx: 16, ry: 8, weight: 1.05 },
  { lon: 11, lat: 28, rx: 14, ry: 6, weight: 0.78 },
  // Arabian Peninsula & Rub' al Khali
  { lon: 46, lat: 23, rx: 12, ry: 8, weight: 1.05 },
  { lon: 56, lat: 27, rx: 11, ry: 7, weight: 0.8 },
  // Iraq / Syria / Iran / Central Asia
  { lon: 39, lat: 33, rx: 10, ry: 5, weight: 0.8 },
  { lon: 62, lat: 39, rx: 15, ry: 6.5, weight: 0.75 },
  { lon: 66, lat: 44, rx: 12, ry: 5.5, weight: 0.62 },
  // Thar Desert (India/Pakistan)
  { lon: 70, lat: 27.5, rx: 5.5, ry: 5, weight: 0.85 },
  // Taklamakan & Gobi
  { lon: 83, lat: 39, rx: 9.5, ry: 4.5, weight: 0.95 },
  { lon: 102, lat: 42, rx: 15, ry: 5.5, weight: 0.88 },
  // Tibetan Plateau dry rock
  { lon: 88, lat: 33, rx: 12, ry: 5, weight: 0.68 },
  // Australian Outback
  { lon: 132, lat: -25.5, rx: 17, ry: 8.5, weight: 0.95 },
  { lon: 123, lat: -22, rx: 9, ry: 6, weight: 0.82 },
  // Kalahari & Namib
  { lon: 19, lat: -24, rx: 7.5, ry: 6.5, weight: 0.75 },
  { lon: 15, lat: -22, rx: 3.5, ry: 6, weight: 0.85 },
  // Horn of Africa arid
  { lon: 45, lat: 6, rx: 6, ry: 5, weight: 0.62 },
  // Atacama & Argentine Patagonia / Monte
  { lon: -69.5, lat: -24, rx: 3.5, ry: 7.5, weight: 0.92, angleDeg: -10 },
  { lon: -68, lat: -41, rx: 5.5, ry: 9, weight: 0.68, angleDeg: -12 },
  // Sonoran / Mojave / Great Basin / SW US & N Mexico
  { lon: -112, lat: 33, rx: 9, ry: 7, weight: 0.82 },
  { lon: -105, lat: 27, rx: 6, ry: 5.5, weight: 0.65 },
  // Anatolia interior
  { lon: 34, lat: 39, rx: 7, ry: 3, weight: 0.55 },
];

/** Dense tropical rainforest regions (rich dark emerald-olive). */
export const RAINFOREST_ZONES: GeoGaussian[] = [
  // Amazon Basin
  { lon: -62, lat: -4, rx: 15, ry: 9.5, weight: 1.05 },
  { lon: -53, lat: -2, rx: 9, ry: 7, weight: 0.88 },
  // Atlantic Forest (Brazil coast)
  { lon: -42, lat: -17, rx: 4, ry: 8, weight: 0.7, angleDeg: -22 },
  // Congo Basin
  { lon: 21, lat: 0, rx: 11, ry: 7.5, weight: 1.0 },
  // West Africa coast
  { lon: -5, lat: 6.5, rx: 7, ry: 3.5, weight: 0.85 },
  // Madagascar East
  { lon: 48.5, lat: -19, rx: 2.2, ry: 6, weight: 0.8, angleDeg: -18 },
  // SE Asia, Borneo, Sumatra, Papua New Guinea
  { lon: 102, lat: 14, rx: 8, ry: 9, weight: 0.85 },
  { lon: 114, lat: 1, rx: 11, ry: 6, weight: 1.0 },
  { lon: 141, lat: -5, rx: 9, ry: 4.5, weight: 0.95 },
  // Western Ghats & NE India
  { lon: 75, lat: 13, rx: 2.8, ry: 6, weight: 0.8 },
  { lon: 93, lat: 25, rx: 5, ry: 4, weight: 0.85 },
  // Central America
  { lon: -85, lat: 11, rx: 7, ry: 4.5, weight: 0.82, angleDeg: 35 },
];

/** Major mountain chains driving hillshade relief height & snow peaks. */
export const MOUNTAIN_ZONES: GeoGaussian[] = [
  // Himalayas / Karakoram / Hindu Kush / Pamirs / Tibet
  { lon: 84, lat: 30, rx: 13, ry: 4, weight: 1.15, angleDeg: 14 },
  { lon: 74, lat: 36, rx: 7, ry: 3.5, weight: 1.0, angleDeg: -15 },
  { lon: 87, lat: 34, rx: 13, ry: 5.5, weight: 0.72 },
  // Hengduan / SE Tibet
  { lon: 99, lat: 29, rx: 4.5, ry: 6, weight: 0.85 },
  // Tian Shan / Altai
  { lon: 80, lat: 43, rx: 12, ry: 2.8, weight: 0.75, angleDeg: 10 },
  { lon: 90, lat: 49, rx: 9, ry: 3, weight: 0.65, angleDeg: 12 },
  // Andes spine
  { lon: -75, lat: -8, rx: 2.8, ry: 11, weight: 0.95, angleDeg: 22 },
  { lon: -68.5, lat: -22, rx: 3.2, ry: 11, weight: 1.05, angleDeg: -10 },
  { lon: -71.5, lat: -41, rx: 2.6, ry: 12, weight: 0.95, angleDeg: -8 },
  // Rockies / Sierra Nevada / Coastal Ranges
  { lon: -112, lat: 42, rx: 5.5, ry: 12, weight: 0.82, angleDeg: 15 },
  { lon: -124, lat: 55, rx: 6, ry: 9, weight: 0.85, angleDeg: 30 },
  { lon: -149, lat: 63, rx: 8, ry: 3.2, weight: 0.88, angleDeg: 8 },
  // Alps / Pyrenees / Carpathians
  { lon: 10, lat: 46.5, rx: 5.5, ry: 2.1, weight: 0.85, angleDeg: 10 },
  { lon: 0.5, lat: 42.8, rx: 3, ry: 1.2, weight: 0.55 },
  { lon: 25, lat: 46, rx: 4, ry: 2.3, weight: 0.52 },
  // Caucasus & Zagros & Elburz
  { lon: 44, lat: 42.5, rx: 5, ry: 2, weight: 0.85, angleDeg: -15 },
  { lon: 49, lat: 33, rx: 6, ry: 3, weight: 0.65, angleDeg: -35 },
  // Ural Mountains
  { lon: 59, lat: 60, rx: 2.2, ry: 11, weight: 0.62, angleDeg: -6 },
  // Ethiopian Highlands & East African Rift
  { lon: 39, lat: 9.5, rx: 4.5, ry: 4.5, weight: 0.78 },
  { lon: 36, lat: -2, rx: 3.5, ry: 7, weight: 0.55 },
  // Atlas Mountains
  { lon: -4, lat: 32.5, rx: 7, ry: 2, weight: 0.68, angleDeg: 18 },
  // Scandinavian Mountains
  { lon: 14, lat: 64, rx: 3.2, ry: 8.5, weight: 0.65, angleDeg: -26 },
  // East Siberia / Verkhoyansk / Kamchatka
  { lon: 136, lat: 65, rx: 10, ry: 5, weight: 0.72 },
  { lon: 160, lat: 56, rx: 3, ry: 6, weight: 0.75, angleDeg: -20 },
  // Southern Alps (NZ)
  { lon: 170.5, lat: -43.5, rx: 2.2, ry: 4, weight: 0.75, angleDeg: -35 },
  // Appalachian
  { lon: -80, lat: 37, rx: 2.5, ry: 8, weight: 0.4, angleDeg: -35 },
  // Brazilian Highlands
  { lon: -46, lat: -15, rx: 6, ry: 6, weight: 0.35 },
  // Drakensberg
  { lon: 29, lat: -29, rx: 2.8, ry: 4, weight: 0.52 },
];

/** Persistent ice sheets & polar snowcaps (Greenland, Novaya Zemlya, Antarctica). */
export const ICE_ZONES: GeoGaussian[] = [
  { lon: -41, lat: 72, rx: 15, ry: 11, weight: 1.35 },
  { lon: 59, lat: 74, rx: 7, ry: 4.2, weight: 1.15, angleDeg: -42 }, // Novaya Zemlya
  { lon: 18, lat: 78, rx: 10, ry: 3.5, weight: 1.15 }, // Svalbard
  { lon: -82, lat: 76, rx: 14, ry: 5.5, weight: 1.0 }, // Ellesmere / Baffin
  { lon: -14, lat: 65, rx: 4, ry: 2, weight: 0.55 }, // Iceland glaciers
];

export function sampleDesert(lon: number, lat: number): number {
  let maxVal = 0;
  for (let i = 0; i < DESERT_ZONES.length; i++) {
    const v = evalField(lon, lat, DESERT_ZONES[i]);
    if (v > maxVal) maxVal = v;
  }
  return Math.min(1, maxVal);
}

export function sampleRainforest(lon: number, lat: number): number {
  let maxVal = 0;
  for (let i = 0; i < RAINFOREST_ZONES.length; i++) {
    const v = evalField(lon, lat, RAINFOREST_ZONES[i]);
    if (v > maxVal) maxVal = v;
  }
  return Math.min(1, maxVal);
}

export function sampleMountain(lon: number, lat: number): number {
  let sum = 0;
  for (let i = 0; i < MOUNTAIN_ZONES.length; i++) {
    sum += evalField(lon, lat, MOUNTAIN_ZONES[i]);
  }
  return Math.min(1.25, sum);
}

export function sampleIce(lon: number, lat: number): number {
  let maxVal = 0;
  for (let i = 0; i < ICE_ZONES.length; i++) {
    const v = evalField(lon, lat, ICE_ZONES[i]);
    if (v > maxVal) maxVal = v;
  }
  return Math.min(1.3, maxVal);
}
