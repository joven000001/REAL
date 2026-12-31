import type { CountryInfo } from './worldData';

/**
 * Complete ISO 3166-1 numeric ID -> ISO 3166-1 alpha-2 flag code table
 * matching all 235 numeric entries in `world-atlas/countries-50m.json` against
 * bundled high-resolution SVGs in `/flags/4x3/<code>.svg` (from `flag-icons`).
 */
export const ISO_NUMERIC_TO_ALPHA2: Readonly<Record<string, string>> = {
  '004': 'af', '008': 'al', '010': 'aq', '012': 'dz', '016': 'as', '020': 'ad',
  '024': 'ao', '028': 'ag', '031': 'az', '032': 'ar', '036': 'au', '040': 'at',
  '044': 'bs', '048': 'bh', '050': 'bd', '051': 'am', '052': 'bb', '056': 'be',
  '060': 'bm', '064': 'bt', '068': 'bo', '070': 'ba', '072': 'bw', '076': 'br',
  '084': 'bz', '086': 'io', '090': 'sb', '092': 'vg', '096': 'bn', '100': 'bg',
  '104': 'mm', '108': 'bi', '112': 'by', '116': 'kh', '120': 'cm', '124': 'ca',
  '132': 'cv', '136': 'ky', '140': 'cf', '144': 'lk', '148': 'td', '152': 'cl',
  '156': 'cn', '158': 'tw', '170': 'co', '174': 'km', '178': 'cg', '180': 'cd',
  '184': 'ck', '188': 'cr', '191': 'hr', '192': 'cu', '196': 'cy', '203': 'cz',
  '204': 'bj', '208': 'dk', '212': 'dm', '214': 'do', '218': 'ec', '222': 'sv',
  '226': 'gq', '231': 'et', '232': 'er', '233': 'ee', '234': 'fo', '238': 'fk',
  '239': 'gs', '242': 'fj', '246': 'fi', '248': 'ax', '250': 'fr', '258': 'pf',
  '260': 'tf', '262': 'dj', '266': 'ga', '268': 'ge', '270': 'gm', '275': 'ps',
  '276': 'de', '288': 'gh', '296': 'ki', '300': 'gr', '304': 'gl', '308': 'gd',
  '316': 'gu', '320': 'gt', '324': 'gn', '328': 'gy', '332': 'ht', '334': 'hm',
  '336': 'va', '340': 'hn', '344': 'hk', '348': 'hu', '352': 'is', '356': 'in',
  '360': 'id', '364': 'ir', '368': 'iq', '372': 'ie', '376': 'il', '380': 'it',
  '384': 'ci', '388': 'jm', '392': 'jp', '398': 'kz', '400': 'jo', '404': 'ke',
  '408': 'kp', '410': 'kr', '414': 'kw', '417': 'kg', '418': 'la', '422': 'lb',
  '426': 'ls', '428': 'lv', '430': 'lr', '434': 'ly', '438': 'li', '440': 'lt',
  '442': 'lu', '446': 'mo', '450': 'mg', '454': 'mw', '458': 'my', '462': 'mv',
  '466': 'ml', '470': 'mt', '478': 'mr', '480': 'mu', '484': 'mx', '492': 'mc',
  '496': 'mn', '498': 'md', '499': 'me', '500': 'ms', '504': 'ma', '508': 'mz',
  '512': 'om', '516': 'na', '520': 'nr', '524': 'np', '528': 'nl', '531': 'cw',
  '533': 'aw', '534': 'sx', '540': 'nc', '548': 'vu', '554': 'nz', '558': 'ni',
  '562': 'ne', '566': 'ng', '570': 'nu', '574': 'nf', '578': 'no', '580': 'mp',
  '583': 'fm', '584': 'mh', '585': 'pw', '586': 'pk', '591': 'pa', '598': 'pg',
  '600': 'py', '604': 'pe', '608': 'ph', '612': 'pn', '616': 'pl', '620': 'pt',
  '624': 'gw', '626': 'tl', '630': 'pr', '634': 'qa', '642': 'ro', '643': 'ru',
  '646': 'rw', '652': 'bl', '654': 'sh', '659': 'kn', '660': 'ai', '662': 'lc',
  '663': 'mf', '666': 'pm', '670': 'vc', '674': 'sm', '678': 'st', '682': 'sa',
  '686': 'sn', '688': 'rs', '690': 'sc', '694': 'sl', '702': 'sg', '703': 'sk',
  '704': 'vn', '705': 'si', '706': 'so', '710': 'za', '716': 'zw', '724': 'es',
  '728': 'ss', '729': 'sd', '732': 'eh', '740': 'sr', '748': 'sz', '752': 'se',
  '756': 'ch', '760': 'sy', '762': 'tj', '764': 'th', '768': 'tg', '776': 'to',
  '780': 'tt', '784': 'ae', '788': 'tn', '792': 'tr', '795': 'tm', '796': 'tc',
  '800': 'ug', '804': 'ua', '807': 'mk', '818': 'eg', '826': 'gb', '831': 'gg',
  '832': 'je', '833': 'im', '834': 'tz', '840': 'us', '850': 'vi', '854': 'bf',
  '858': 'uy', '860': 'uz', '862': 've', '876': 'wf', '882': 'ws', '887': 'ye',
  '894': 'zm',
};

/** Fallback codes for the 5 non-ISO polygons in `world-atlas/countries-50m.json`. */
const NAME_TO_ALPHA2_FALLBACK: Readonly<Record<string, string>> = {
  Kosovo: 'xk',
  Somaliland: 'so',
  'N. Cyprus': 'cy',
  'Indian Ocean Ter.': 'au',
  'Siachen Glacier': 'in',
};

/**
 * Returns the ISO alpha-2 flag code for a country from `world-atlas`.
 */
export function getCountryFlagCode(country: Pick<CountryInfo, 'id' | 'name'>): string | null {
  const baseId = country.id.split('-')[0];
  const padded = baseId.padStart(3, '0');
  if (ISO_NUMERIC_TO_ALPHA2[padded]) return ISO_NUMERIC_TO_ALPHA2[padded];
  if (ISO_NUMERIC_TO_ALPHA2[baseId]) return ISO_NUMERIC_TO_ALPHA2[baseId];
  return NAME_TO_ALPHA2_FALLBACK[country.name] ?? null;
}

/**
 * Public URL for the high-resolution bundled vector SVG flag.
 */
export function getCountryFlagUrl(country: Pick<CountryInfo, 'id' | 'name'>): string | null {
  const code = getCountryFlagCode(country);
  return code ? `/flags/4x3/${code}.svg` : null;
}

/**
 * Mainland geographic focus bounds `[[minLon, minLat], [maxLon, maxLat]]` for
 * countries with distant overseas territories or antimeridian wraps so flag
 * emblems (stars, maple leaf, Ashoka Chakra, tricolors, sun & eagle) stay
 * centered cleanly inside the primary country shape.
 */
const MAINLAND_BOUNDS: Readonly<Record<string, [[number, number], [number, number]]>> = {
  'United States of America': [[-125.0, 24.4], [-66.9, 49.4]],
  France: [[-5.2, 41.3], [9.6, 51.1]],
  Netherlands: [[3.3, 50.7], [7.25, 53.6]],
  Norway: [[4.5, 57.9], [31.2, 71.2]],
  Denmark: [[8.0, 54.5], [15.2, 57.8]],
  Spain: [[-9.4, 36.0], [4.4, 43.8]],
  Portugal: [[-9.6, 36.9], [-6.1, 42.2]],
  Russia: [[27.0, 41.2], [179.0, 77.7]],
  Canada: [[-141.0, 41.7], [-52.6, 74.0]],
  'United Kingdom': [[-8.6, 49.9], [1.8, 60.9]],
  'New Zealand': [[166.4, -47.3], [178.6, -34.4]],
  Fiji: [[176.8, -19.5], [179.9, -16.0]],
  Chile: [[-75.7, -55.9], [-66.4, -17.5]],
  Ecuador: [[-81.1, -5.0], [-75.2, 1.5]],
  Australia: [[113.0, -43.7], [153.7, -10.6]],
  China: [[73.5, 18.1], [134.8, 53.6]],
  India: [[68.1, 6.7], [97.4, 35.6]],
  Japan: [[129.4, 30.9], [145.8, 45.6]],
  'South Africa': [[16.4, -34.9], [32.9, -22.1]],
};

export function getFlagFocusBounds(
  country: Pick<CountryInfo, 'name' | 'bounds'>
): [[number, number], [number, number]] {
  const override = MAINLAND_BOUNDS[country.name];
  if (override) return override;
  const [[minLon, minLat], [maxLon, maxLat]] = country.bounds;
  // Prevent antimeridian-crossing nations from stretching across the entire globe.
  if (maxLon < minLon || maxLon - minLon > 180) {
    return [[Math.max(-180, minLon), Math.max(-72, minLat)], [Math.min(180, minLon + 20), Math.min(80, maxLat)]];
  }
  return [
    [Math.max(-180, minLon), Math.max(-72, minLat)],
    [Math.min(180, maxLon), Math.min(80, maxLat)],
  ];
}

// In-memory decoded SVG image cache for fast 60fps Canvas2D flag compositing.
const flagImageCache = new Map<string, HTMLImageElement | 'error'>();
const pendingLoads = new Set<string>();

export function getLoadedFlagImage(
  country: Pick<CountryInfo, 'id' | 'name'>,
  onLoaded?: () => void
): HTMLImageElement | null {
  const code = getCountryFlagCode(country);
  if (!code) return null;
  const existing = flagImageCache.get(code);
  if (existing === 'error') return null;
  if (existing) return existing;

  if (!pendingLoads.has(code) && typeof Image !== 'undefined') {
    pendingLoads.add(code);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      pendingLoads.delete(code);
      flagImageCache.set(code, img);
      onLoaded?.();
    };
    img.onerror = () => {
      pendingLoads.delete(code);
      flagImageCache.set(code, 'error');
    };
    img.src = `/flags/4x3/${code}.svg`;
  }
  return null;
}

/**
 * Returns a convenient camera center + zoom framing for a country's mainland
 * so selecting/playing through countries centers nicely on the flag plaque.
 */
export function getCountryCameraFocusBounds(
  country: Pick<CountryInfo, 'name' | 'bounds'>
): [[number, number], [number, number]] {
  return getFlagFocusBounds(country);
}
