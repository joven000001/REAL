import { feature, mesh } from 'topojson-client';
import { geoArea, geoBounds, geoCentroid, geoContains } from 'd3-geo';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, FeatureCollection, Geometry, MultiLineString } from 'geojson';
import countriesAtlas from 'world-atlas/countries-50m.json';

export interface CountryInfo {
  id: string;
  name: string;
  feature: Feature<Geometry, { name: string }>;
  bounds: [[number, number], [number, number]];
  centroid: [number, number];
  area: number; // spherical steradians
}

export interface WorldAtlasData {
  countries: CountryInfo[];
  countryCollection: FeatureCollection<Geometry, { name: string }>;
  landFeature: FeatureCollection<Geometry>;
  bordersMesh: MultiLineString;
  coastlineMesh: MultiLineString;
}

export interface OceanLabel {
  name: string;
  lon: number;
  lat: number;
  minZoom?: number;
}

export const OCEAN_LABELS: OceanLabel[] = [
  { name: 'ATLANTIC OCEAN', lon: -32, lat: 24 },
  { name: 'SOUTH ATLANTIC', lon: -16, lat: -28 },
  { name: 'PACIFIC OCEAN', lon: -145, lat: 12 },
  { name: 'SOUTH PACIFIC', lon: -128, lat: -30 },
  { name: 'INDIAN OCEAN', lon: 76, lat: -20 },
  { name: 'ARCTIC OCEAN', lon: 15, lat: 76 },
  { name: 'SOUTHERN OCEAN', lon: 25, lat: -58 },
  { name: 'MEDITERRANEAN SEA', lon: 18, lat: 35.5, minZoom: 1.5 },
  { name: 'ARABIAN SEA', lon: 64, lat: 14.5, minZoom: 1.5 },
  { name: 'BAY OF BENGAL', lon: 88, lat: 14.5, minZoom: 1.5 },
  { name: 'SOUTH CHINA SEA', lon: 114, lat: 13.5, minZoom: 1.5 },
  { name: 'CARIBBEAN SEA', lon: -75, lat: 14.8, minZoom: 1.6 },
  { name: 'GULF OF MEXICO', lon: -90, lat: 25, minZoom: 1.6 },
  { name: 'RED SEA', lon: 38.5, lat: 20, minZoom: 2.0 },
  { name: 'BLACK SEA', lon: 34.5, lat: 43.2, minZoom: 2.0 },
  { name: 'CASPIAN SEA', lon: 50.8, lat: 41.5, minZoom: 1.8 },
];

let cachedData: WorldAtlasData | null = null;

export function getWorldAtlasData(): WorldAtlasData {
  if (cachedData) return cachedData;

  const topo = countriesAtlas as unknown as Topology<{
    countries: GeometryCollection<{ name: string }>;
    land: GeometryCollection;
  }>;

  const countryCollection = feature(topo, topo.objects.countries);
  const landFeature = feature(topo, topo.objects.land) as FeatureCollection<Geometry>;

  // Internal borders between neighboring countries (a !== b).
  const bordersMesh = mesh(topo, topo.objects.countries, (a, b) => a !== b);
  // Coastlines / exterior edges of countries.
  const coastlineMesh = mesh(topo, topo.objects.land);

  const usedIds = new Set<string>();
  const countries: CountryInfo[] = countryCollection.features
    .filter((f) => f.geometry != null)
    .map((f, idx) => {
      const props = f.properties ?? { name: 'Unknown' };
      const bounds = geoBounds(f);
      const centroid = geoCentroid(f);
      const area = geoArea(f);
      const baseId = String(f.id ?? `geo-${idx}`);
      let id = baseId;
      if (usedIds.has(id)) {
        const slug = (props.name || String(idx))
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        id = `${baseId}-${slug}`;
      }
      usedIds.add(id);
      return {
        id,
        name: props.name || 'Unknown',
        feature: f,
        bounds,
        centroid,
        area,
      };
    })
    .sort((a, b) => b.area - a.area); // largest first for priority label drawing

  cachedData = {
    countries,
    countryCollection,
    landFeature,
    bordersMesh,
    coastlineMesh,
  };
  return cachedData;
}

/**
 * Finds the country containing (lon, lat), checking smaller islands/enclaves
 * first so clicking inside Vatican/Lesotho/small states works accurately.
 */
export function findCountryAtLonLat(
  lon: number,
  lat: number,
  data: WorldAtlasData
): CountryInfo | null {
  const list = data.countries;
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i];
    if (c.name === 'Antarctica') {
      if (lat < -62 && geoContains(c.feature, [lon, lat])) return c;
      continue;
    }
    const [[minLon, minLat], [maxLon, maxLat]] = c.bounds;
    if (lat < minLat - 0.5 || lat > maxLat + 0.5) continue;
    // Handle bounding boxes that don't wrap across antimeridian.
    if (maxLon - minLon < 180) {
      if (lon < minLon - 0.5 || lon > maxLon + 0.5) continue;
    }
    if (geoContains(c.feature, [lon, lat])) {
      return c;
    }
  }
  return null;
}

/** Helper to pull crisp centroid coordinates, nudging a few awkward shapes (e.g. USA, Russia, Norway, France). */
export function getDisplayLabelPoint(country: CountryInfo): [number, number] {
  switch (country.name) {
    case 'United States of America':
      return [-98.5, 39.5];
    case 'Russia':
      return [94, 62];
    case 'Canada':
      return [-104, 57];
    case 'France':
      return [2.4, 46.6];
    case 'Norway':
      return [10.5, 62.5];
    case 'Chile':
      return [-71, -34];
    case 'Indonesia':
      return [115, -2];
    case 'United Kingdom':
      return [-2.3, 54.0];
    case 'Japan':
      return [138.2, 36.2];
    case 'Brazil':
      return [-52.5, -11.5];
    case 'Australia':
      return [134, -25.5];
    case 'China':
      return [104, 35.5];
    case 'India':
      return [79, 22];
    case 'Greenland':
      return [-42, 72];
    case 'Antarctica':
      return [15, -70];
    default:
      return country.centroid;
  }
}
