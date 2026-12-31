import type { CameraState } from './geoMath';

export interface MapPreset {
  id: string;
  label: string;
  camera: CameraState;
}

/**
 * Curated camera views matching the regions shown in the reference video.
 * Default initial view frames Eurasia / Europe / Middle East / Novaya Zemlya
 * just like the opening frame (00:00).
 */
export const MAP_PRESETS: MapPreset[] = [
  {
    id: 'eurasia',
    label: 'Eurasia',
    camera: { lon: 62, lat: 46, zoom: 1.4 },
  },
  {
    id: 'south-america',
    label: 'South America',
    camera: { lon: -56, lat: -15, zoom: 1.85 },
  },
  {
    id: 'atlantic',
    label: 'Atlantic',
    camera: { lon: -18, lat: 42, zoom: 1.4 },
  },
  {
    id: 'indian-ocean',
    label: 'Indian Ocean',
    camera: { lon: 78, lat: -8, zoom: 1.25 },
  },
  {
    id: 'africa',
    label: 'Africa',
    camera: { lon: 20, lat: 6, zoom: 1.45 },
  },
  {
    id: 'australia',
    label: 'Australia',
    camera: { lon: 134, lat: -24, zoom: 1.9 },
  },
  {
    id: 'north-america',
    label: 'North America',
    camera: { lon: -98, lat: 42, zoom: 1.4 },
  },
  {
    id: 'east-asia',
    label: 'East Asia',
    camera: { lon: 112, lat: 30, zoom: 1.75 },
  },
];

export const DEFAULT_CAMERA: CameraState = MAP_PRESETS[0].camera;
