import { getCountryFlagCode } from '../map/countryFlags';
import {
  FLAG_ATLAS_COLS,
  FLAG_ATLAS_INDEX,
  FLAG_ATLAS_ROWS,
  FLAG_ATLAS_URL,
} from '../map/flagAtlas';
import type { CountryInfo } from '../map/worldData';

interface FlagThumbProps {
  country: Pick<CountryInfo, 'id' | 'name'>;
  className?: string;
}

/**
 * Renders a crisp 4:3 country flag thumbnail sliced from the single pre-baked
 * `world-flags-atlas.png` sprite sheet so listing all 241 countries triggers
 * zero per-flag SVG network requests or rasterization stalls.
 */
export function FlagThumb({ country, className = 'h-3 w-4 rounded-[1px] shrink-0 ring-1 ring-white/15' }: FlagThumbProps) {
  const code = getCountryFlagCode(country);
  const idx = code ? FLAG_ATLAS_INDEX[code] : undefined;
  if (idx === undefined) return null;

  const col = idx % FLAG_ATLAS_COLS;
  const row = Math.floor(idx / FLAG_ATLAS_COLS);
  const posX = FLAG_ATLAS_COLS > 1 ? (col / (FLAG_ATLAS_COLS - 1)) * 100 : 0;
  const posY = FLAG_ATLAS_ROWS > 1 ? (row / (FLAG_ATLAS_ROWS - 1)) * 100 : 0;

  return (
    <span
      aria-hidden="true"
      className={`inline-block bg-no-repeat ${className}`}
      style={{
        backgroundImage: `url(${FLAG_ATLAS_URL})`,
        backgroundSize: `${FLAG_ATLAS_COLS * 100}% ${FLAG_ATLAS_ROWS * 100}%`,
        backgroundPosition: `${posX}% ${posY}%`,
      }}
    />
  );
}
