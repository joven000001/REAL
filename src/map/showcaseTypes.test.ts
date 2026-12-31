import test from 'node:test';
import assert from 'node:assert/strict';
import { getPreviewFlagVisibility } from './showcaseTypes';

const SAMPLE_FINAL = [
  { id: '356', name: 'India' },
  { id: '250', name: 'France' },
  { id: '076', name: 'Brazil' },
];

const SAMPLE_STOPS = [
  { countryId: '356', countryName: 'India' },
  { countryId: '250', countryName: 'France' },
  { countryId: '076', countryName: 'Brazil' },
];

test('outside preview, all selected final countries are visible at full opacity', () => {
  const res = getPreviewFlagVisibility({
    inPreview: false,
    finalCountries: SAMPLE_FINAL,
    previewStops: SAMPLE_STOPS,
    phase: null,
    activeJointIndex: 0,
    segmentIndex: 0,
    segmentProgress: 0,
    hideFlagOnNext: true,
    highlightLastWhenEditing: true,
  });

  assert.equal(res.opacities.get('356'), 1);
  assert.equal(res.opacities.get('250'), 1);
  assert.equal(res.opacities.get('076'), 1);
  assert.equal(res.featuredId, '076');
});

test('when hideFlagOnNext is ON, only the active country flag is visible and previous flags disappear during travel', () => {
  // Hold at stop 0 (India): only India visible
  const hold0 = getPreviewFlagVisibility({
    inPreview: true,
    finalCountries: SAMPLE_FINAL,
    previewStops: SAMPLE_STOPS,
    phase: 'hold',
    activeJointIndex: 0,
    segmentIndex: 0,
    segmentProgress: 0,
    hideFlagOnNext: true,
  });
  assert.equal(hold0.opacities.size, 1);
  assert.equal(hold0.opacities.get('356'), 1);
  assert.equal(hold0.featuredId, '356');

  // Early travel 0 -> 1: India fading out, France not yet visible
  const travelEarly = getPreviewFlagVisibility({
    inPreview: true,
    finalCountries: SAMPLE_FINAL,
    previewStops: SAMPLE_STOPS,
    phase: 'travel',
    activeJointIndex: 1,
    segmentIndex: 0,
    segmentProgress: 0.2,
    hideFlagOnNext: true,
  });
  const indiaFade = travelEarly.opacities.get('356') ?? 0;
  assert.ok(indiaFade > 0 && indiaFade < 1, `expected India fading out, got ${indiaFade}`);
  assert.equal(travelEarly.opacities.has('250'), false);

  // Mid travel 0 -> 1: India has completely disappeared!
  const travelMid = getPreviewFlagVisibility({
    inPreview: true,
    finalCountries: SAMPLE_FINAL,
    previewStops: SAMPLE_STOPS,
    phase: 'travel',
    activeJointIndex: 1,
    segmentIndex: 0,
    segmentProgress: 0.5,
    hideFlagOnNext: true,
  });
  assert.equal(travelMid.opacities.size, 0);

  // Hold at stop 1 (France): India is gone, only France visible
  const hold1 = getPreviewFlagVisibility({
    inPreview: true,
    finalCountries: SAMPLE_FINAL,
    previewStops: SAMPLE_STOPS,
    phase: 'hold',
    activeJointIndex: 1,
    segmentIndex: 0,
    segmentProgress: 1,
    hideFlagOnNext: true,
  });
  assert.equal(hold1.opacities.size, 1);
  assert.equal(hold1.opacities.has('356'), false);
  assert.equal(hold1.opacities.get('250'), 1);
  assert.equal(hold1.featuredId, '250');

  // Hold at stop 2 (Brazil): only Brazil visible
  const hold2 = getPreviewFlagVisibility({
    inPreview: true,
    finalCountries: SAMPLE_FINAL,
    previewStops: SAMPLE_STOPS,
    phase: 'hold',
    activeJointIndex: 2,
    segmentIndex: 1,
    segmentProgress: 1,
    hideFlagOnNext: true,
  });
  assert.equal(hold2.opacities.size, 1);
  assert.equal(hold2.opacities.get('076'), 1);
});

test('when hideFlagOnNext is OFF, reached flags stay visible as camera moves to subsequent countries', () => {
  const hold0 = getPreviewFlagVisibility({
    inPreview: true,
    finalCountries: SAMPLE_FINAL,
    previewStops: SAMPLE_STOPS,
    phase: 'hold',
    activeJointIndex: 0,
    segmentIndex: 0,
    segmentProgress: 0,
    hideFlagOnNext: false,
  });
  assert.equal(hold0.opacities.size, 1);
  assert.equal(hold0.opacities.get('356'), 1);

  const travelMid = getPreviewFlagVisibility({
    inPreview: true,
    finalCountries: SAMPLE_FINAL,
    previewStops: SAMPLE_STOPS,
    phase: 'travel',
    activeJointIndex: 1,
    segmentIndex: 0,
    segmentProgress: 0.6,
    hideFlagOnNext: false,
  });
  assert.equal(travelMid.opacities.get('356'), 1, 'India stays visible while traveling to France');
  assert.ok((travelMid.opacities.get('250') ?? 0) > 0, 'France fades in on approach');

  const hold1 = getPreviewFlagVisibility({
    inPreview: true,
    finalCountries: SAMPLE_FINAL,
    previewStops: SAMPLE_STOPS,
    phase: 'hold',
    activeJointIndex: 1,
    segmentIndex: 0,
    segmentProgress: 1,
    hideFlagOnNext: false,
  });
  assert.equal(hold1.opacities.get('356'), 1);
  assert.equal(hold1.opacities.get('250'), 1);
  assert.equal(hold1.opacities.has('076'), false);
  assert.equal(hold1.featuredId, '250');

  const hold2 = getPreviewFlagVisibility({
    inPreview: true,
    finalCountries: SAMPLE_FINAL,
    previewStops: SAMPLE_STOPS,
    phase: 'hold',
    activeJointIndex: 2,
    segmentIndex: 1,
    segmentProgress: 1,
    hideFlagOnNext: false,
  });
  assert.equal(hold2.opacities.size, 3);
  assert.equal(hold2.opacities.get('356'), 1);
  assert.equal(hold2.opacities.get('250'), 1);
  assert.equal(hold2.opacities.get('076'), 1);
  assert.equal(hold2.featuredId, '076');
});

test('drawn path with appended final countries only flags stops matching finalCountries', () => {
  const mixedStops = [
    { countryName: 'Canada' },
    { countryId: '356', countryName: 'India' },
    { countryId: '076', countryName: 'Brazil' },
  ];
  const atCanada = getPreviewFlagVisibility({
    inPreview: true,
    finalCountries: [
      { id: '356', name: 'India' },
      { id: '076', name: 'Brazil' },
    ],
    previewStops: mixedStops,
    phase: 'hold',
    activeJointIndex: 0,
    segmentIndex: 0,
    segmentProgress: 0,
    hideFlagOnNext: true,
  });
  assert.equal(atCanada.opacities.size, 0);
  assert.equal(atCanada.featuredId, null);

  const atIndia = getPreviewFlagVisibility({
    inPreview: true,
    finalCountries: [
      { id: '356', name: 'India' },
      { id: '076', name: 'Brazil' },
    ],
    previewStops: mixedStops,
    phase: 'hold',
    activeJointIndex: 1,
    segmentIndex: 0,
    segmentProgress: 1,
    hideFlagOnNext: true,
  });
  assert.equal(atIndia.opacities.size, 1);
  assert.equal(atIndia.opacities.get('356'), 1);
});
