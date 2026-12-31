import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INTRO_ZOOM_SEC,
  LANDING_HOLD_SEC,
  PathJoint,
  clampDurationSec,
  easeInOutCubic,
  formatDurationLabel,
  getMicroDrift,
  getPreviewZoomLevels,
  getShortestTargetLon,
  getTotalDurationSec,
  interpolateSegment,
  lerpLogZoom,
  samplePathAtProgress,
  smootherstep,
} from './pathMath';

test('getShortestTargetLon chooses shortest horizontal direction across antimeridian', () => {
  // India (79E) to Canada (-104W): delta is -183 -> shortest is +177 east
  assert.equal(getShortestTargetLon(79, -104), 256);
  // Tokyo (139E) to San Francisco (-122W): shortest crosses Pacific east (+99)
  assert.equal(getShortestTargetLon(139, -122), 238);
  // London (0) to New York (-74W): shortest goes west (-74)
  assert.equal(getShortestTargetLon(0, -74), -74);
});

test('interpolateSegment moves cleanly from India to Canada', () => {
  const india: PathJoint = { id: '1', lon: 79, lat: 22, countryName: 'India' };
  const canada: PathJoint = { id: '2', lon: -104, lat: 57, countryName: 'Canada' };

  const start = interpolateSegment(india, canada, 0);
  assert.ok(Math.abs(start.lon - 79) < 0.01);
  assert.ok(Math.abs(start.lat - 22) < 0.01);

  const end = interpolateSegment(india, canada, 1);
  assert.ok(Math.abs(end.lon - -104) < 0.01);
  assert.ok(Math.abs(end.lat - 57) < 0.01);

  const mid = interpolateSegment(india, canada, 0.5);
  assert.ok(mid.lon > 160 || mid.lon < -160, 'midpoint wraps cleanly over Pacific/antimeridian');
  assert.ok(mid.lat > 22 && mid.lat < 57, 'midpoint latitude lies between India and Canada');
});

test('samplePathAtProgress zooms in, holds exactly 3s on each landing, and zooms out mid-transit', () => {
  const joints: PathJoint[] = [
    { id: '1', lon: 79, lat: 22, countryName: 'India' },
    { id: '2', lon: 2, lat: 46, countryName: 'France' },
    { id: '3', lon: -52, lat: -12, countryName: 'Brazil' },
  ];

  const travelSec = 2.0; // Deliberately != 3s to prove hold stays locked at 3.0s
  const totalSec = getTotalDurationSec(joints.length, travelSec);
  // intro (1s) + hold0 (3s) + travel1 (2s) + hold1 (3s) + travel2 (2s) + hold2 (3s) = 14s
  assert.equal(totalSec, INTRO_ZOOM_SEC + LANDING_HOLD_SEC + 2 * (travelSec + LANDING_HOLD_SEC));

  const { destZoom, introZoom } = getPreviewZoomLevels(1.5);

  const atIntro = samplePathAtProgress(joints, 0, 1.5, travelSec)!;
  assert.equal(atIntro.phase, 'intro');
  assert.equal(atIntro.activeJointIndex, 0);
  assert.ok(Math.abs(atIntro.zoom - introZoom) < 0.01);

  // Start and end of 3s wait on Joint 0 (India)
  const hold0Start = samplePathAtProgress(joints, (INTRO_ZOOM_SEC + 0.05) / totalSec, 1.5, travelSec)!;
  const hold0End = samplePathAtProgress(joints, (INTRO_ZOOM_SEC + 2.95) / totalSec, 1.5, travelSec)!;
  assert.equal(hold0Start.phase, 'hold');
  assert.equal(hold0End.phase, 'hold');
  assert.equal(hold0Start.activeJointIndex, 0);
  assert.ok(Math.abs(hold0Start.zoom - destZoom) < 0.001);
  assert.ok(Math.abs(hold0End.zoom - destZoom) < 0.001);
  assert.ok(Math.abs(hold0Start.lon - 79) < 0.01);
  assert.ok(Math.abs(hold0End.lon - 79) < 0.01);
  assert.ok(hold0Start.holdRemainingSec > 2.8 && hold0End.holdRemainingSec < 0.2);

  // Mid-transit between India and France (subtle zoom-out, NOT full world zoom-out)
  const mid1 = samplePathAtProgress(joints, (INTRO_ZOOM_SEC + LANDING_HOLD_SEC + travelSec * 0.5) / totalSec, 1.5, travelSec)!;
  assert.equal(mid1.phase, 'travel');
  assert.equal(mid1.segmentIndex, 0);
  assert.ok(
    mid1.zoom < destZoom - 0.15 && mid1.zoom > destZoom - 0.45,
    `expected subtle zoom-out mid-transit (dest=${destZoom}, mid=${mid1.zoom})`
  );

  // Start and end of 3s wait on Joint 1 (France)
  const franceLandTime = INTRO_ZOOM_SEC + LANDING_HOLD_SEC + travelSec;
  const hold1Start = samplePathAtProgress(joints, (franceLandTime + 0.05) / totalSec, 1.5, travelSec)!;
  const hold1End = samplePathAtProgress(joints, (franceLandTime + 2.95) / totalSec, 1.5, travelSec)!;
  assert.equal(hold1Start.phase, 'hold');
  assert.equal(hold1End.phase, 'hold');
  assert.equal(hold1Start.activeJointIndex, 1);
  assert.ok(Math.abs(hold1Start.lon - 2) < 0.01);
  assert.ok(Math.abs(hold1End.lon - 2) < 0.01);
  assert.ok(Math.abs(hold1Start.zoom - destZoom) < 0.001);

  // Final destination (Brazil) zoomed IN cleanly
  const atEnd = samplePathAtProgress(joints, 1, 1.5, travelSec)!;
  assert.equal(atEnd.activeJointIndex, 2);
  assert.ok(Math.abs(atEnd.tipLon - -52) < 0.05);
  assert.ok(Math.abs(atEnd.tipLat - -12) < 0.05);
  assert.ok(Math.abs(atEnd.zoom - destZoom) < 0.001);
});

test('samplePathAtProgress has zero sudden jump in zoom across entire timeline including landings', () => {
  const joints: PathJoint[] = [
    { id: '1', lon: 79, lat: 22, countryName: 'India' },
    { id: '2', lon: -104, lat: 57, countryName: 'Canada' },
    { id: '3', lon: -52, lat: -12, countryName: 'Brazil' },
  ];

  const steps = 600;
  let prev = samplePathAtProgress(joints, 0, 1.5, 3.0)!;
  for (let i = 1; i <= steps; i++) {
    const cur = samplePathAtProgress(joints, i / steps, 1.5, 3.0)!;
    const dZoom = Math.abs(cur.zoom - prev.zoom);
    assert.ok(dZoom < 0.04, `zoom jump too large at step ${i}/${steps}: ${prev.zoom} -> ${cur.zoom}`);
    prev = cur;
  }
});

test('duration clamping and total duration calculation include 3s landing holds', () => {
  assert.equal(clampDurationSec(0.1), 0.5);
  assert.equal(clampDurationSec(25), 15);
  assert.equal(clampDurationSec(3.26), 3.5);
  assert.equal(getTotalDurationSec(0, 3), 0);
  assert.equal(getTotalDurationSec(1, 3), 0);
  // 2 joints: intro (1) + hold0 (3) + travel (3) + hold1 (3) = 10s
  assert.equal(getTotalDurationSec(2, 3), 10);
  // 4 joints: intro (1) + hold0 (3) + 3 * (2.5 + 3) = 20.5s
  assert.equal(getTotalDurationSec(4, 2.5), 20.5);
  assert.equal(formatDurationLabel(3), '3s');
  assert.equal(formatDurationLabel(3.5), '3.5s');
});

test('smootherstep, easeInOutCubic, and lerpLogZoom hit endpoints smoothly', () => {
  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.equal(easeInOutCubic(1), 1);

  assert.equal(smootherstep(0), 0);
  assert.equal(smootherstep(0.5), 0.5);
  assert.equal(smootherstep(1), 1);

  assert.ok(Math.abs(lerpLogZoom(1, 4, 0) - 1) < 1e-6);
  assert.ok(Math.abs(lerpLogZoom(1, 4, 0.5) - 2) < 1e-6, 'geometric midpoint of 1 and 4 is 2');
  assert.ok(Math.abs(lerpLogZoom(1, 4, 1) - 4) < 1e-6);
});

test('samplePathAtProgress returns null when fewer than 2 joints exist', () => {
  assert.equal(samplePathAtProgress([], 0.5, 1.5), null);
  assert.equal(
    samplePathAtProgress([{ id: '1', lon: 0, lat: 0 }], 0.5, 1.5),
    null
  );
});

test('custom per-country holdDurations govern total duration and exact hold windows', () => {
  const joints: PathJoint[] = [
    { id: '1', lon: 79, lat: 22, countryName: 'India' },
    { id: '2', lon: 2, lat: 46, countryName: 'France' },
    { id: '3', lon: -52, lat: -12, countryName: 'Brazil' },
  ];
  // holds: 2s, 3s, 6s (final); travel: 2s x 2; intro: 1s => 1 + 2 + 2 + 3 + 2 + 6 = 16s
  const total = getTotalDurationSec(joints.length, 2.0, 3.0, [2, 3, 6]);
  assert.equal(total, 16);

  // At t=13s we are 3s into Brazil's 6s final hold -> 3s remaining!
  const onFinal = samplePathAtProgress(joints, 13 / 16, 1.5, 2.0, 3.0, [2, 3, 6])!;
  assert.equal(onFinal.phase, 'hold');
  assert.equal(onFinal.activeJointIndex, 2);
  assert.ok(Math.abs(onFinal.holdRemainingSec - 3.0) < 0.05);
});

test('getMicroDrift returns zero when disabled and smooth tiny offsets when enabled', () => {
  assert.deepEqual(getMicroDrift(5.2, 2.0, false), { dLon: 0, dLat: 0, dZoom: 0 });
  const a = getMicroDrift(1.0, 2.0, true);
  const b = getMicroDrift(1.02, 2.0, true);
  assert.ok(Math.abs(a.dLon) < 1.0 && Math.abs(a.dLat) < 0.7);
  assert.ok(Math.abs(b.dLon - a.dLon) < 0.05, 'drift must change smoothly frame-to-frame');
});
