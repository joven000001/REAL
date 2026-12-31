import test from 'node:test';
import assert from 'node:assert/strict';
import {
  wrapLon,
  shortestLonDelta,
  lonLatToUV,
  uvToLonLat,
  clampCenterLat,
  clampZoom,
  lonLatToScreen,
  screenToLonLat,
  getHorizontalTileOffsets,
  getWorldDimensions,
  formatCoords,
  dampVelocity,
  MIN_LAT,
  MAX_LAT,
} from './geoMath';

test('wrapLon normalizes longitudes into [-180, 180)', () => {
  assert.equal(wrapLon(0), 0);
  assert.equal(wrapLon(180), -180);
  assert.equal(wrapLon(-180), -180);
  assert.equal(wrapLon(190), -170);
  assert.equal(wrapLon(-190), 170);
  assert.equal(wrapLon(540), -180);
  assert.equal(wrapLon(-365), -5);
});

test('shortestLonDelta wraps across antimeridian', () => {
  assert.equal(shortestLonDelta(170, -170), 20);
  assert.equal(shortestLonDelta(-170, 170), -20);
  assert.equal(shortestLonDelta(10, 40), 30);
  assert.equal(shortestLonDelta(40, 10), -30);
});

test('lonLatToUV and uvToLonLat round-trip accurately', () => {
  const samples = [
    { lon: 0, lat: 0 },
    { lon: -51.9, lat: -14.2 }, // Brazil
    { lon: 78.9, lat: 20.6 }, // India
    { lon: 65, lat: 56 }, // Eurasia
    { lon: 133.8, lat: -25.3 }, // Australia
    { lon: -175, lat: 60 },
  ];
  for (const s of samples) {
    const uv = lonLatToUV(s.lon, s.lat);
    const back = uvToLonLat(uv.u, uv.v);
    assert.ok(Math.abs(back.lon - s.lon) < 0.01, `lon mismatch for ${s.lon}: ${back.lon}`);
    assert.ok(Math.abs(back.lat - s.lat) < 0.01, `lat mismatch for ${s.lat}: ${back.lat}`);
  }
});

test('lonLatToScreen and screenToLonLat round-trip across antimeridian', () => {
  const cam = { lon: 175, lat: 15, zoom: 2.2 };
  const size = 720;
  const pt = { lon: -172, lat: -10 }; // 13 degrees east of camera
  const screen = lonLatToScreen(pt.lon, pt.lat, cam, size);
  assert.ok(screen.x > size / 2, 'point east across antimeridian renders right of center');
  const back = screenToLonLat(screen.x, screen.y, cam, size);
  assert.ok(Math.abs(shortestLonDelta(back.lon, pt.lon)) < 0.05);
  assert.ok(Math.abs(back.lat - pt.lat) < 0.05);
});

test('getHorizontalTileOffsets covers the full square viewport without gaps', () => {
  for (const lon of [-180, -179, -90, 0, 90, 179, 179.9]) {
    for (const zoom of [1, 1.5, 3]) {
      const size = 600;
      const { worldWidth } = getWorldDimensions(size, zoom);
      const { tileOrigins } = getHorizontalTileOffsets(lon, worldWidth, size);
      assert.ok(tileOrigins.length >= 1, 'at least one tile rendered');
      assert.ok(tileOrigins[0] <= 0, `first tile starts at or left of 0 (${tileOrigins[0]})`);
      const lastRight = tileOrigins[tileOrigins.length - 1] + worldWidth;
      assert.ok(lastRight >= size, `last tile covers right edge (${lastRight} >= ${size})`);
    }
  }
});

test('clampCenterLat keeps viewport within bounds and respects zoom', () => {
  const z1 = clampCenterLat(85, 1);
  const z1South = clampCenterLat(-85, 1);
  assert.equal(z1, z1South, 'at zoom 1 entire vertical world fits so lat is centered');

  const z3North = clampCenterLat(85, 3);
  assert.ok(z3North < MAX_LAT && z3North > 50);
  const z3South = clampCenterLat(-85, 3);
  assert.ok(z3South > MIN_LAT && z3South < -40);
});

test('clampZoom bounds zoom levels', () => {
  assert.equal(clampZoom(0.1), 1);
  assert.equal(clampZoom(20), 8);
  assert.equal(clampZoom(2.5), 2.5);
});

test('formatCoords prints readable hemisphere labels', () => {
  assert.deepEqual(formatCoords(-51.92, -14.23), {
    latText: '14.2° S',
    lonText: '51.9° W',
  });
  assert.deepEqual(formatCoords(190, 48.85), {
    latText: '48.9° N',
    lonText: '170.0° W',
  });
});

test('dampVelocity decays smoothly toward zero', () => {
  const step = dampVelocity(500, -300, 0.25);
  assert.ok(step.vx > 0 && step.vx < 500);
  assert.ok(step.vy < 0 && step.vy > -300);

  const settled = dampVelocity(2, -1.5, 1);
  assert.equal(settled.vx, 0);
  assert.equal(settled.vy, 0);
});
