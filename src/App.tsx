import { useCallback, useMemo, useRef, useState } from 'react';
import {
  CameraTargetRequest,
  MapLayerOptions,
  PanImpulseRequest,
  SquareMapCanvas,
  ZoomStepRequest,
} from './components/SquareMapCanvas';
import { MapControls } from './components/MapControls';
import { DEFAULT_CAMERA, MAP_PRESETS, MapPreset } from './map/mapPresets';
import { CameraState, fitBoundsToCamera } from './map/geoMath';
import {
  DEFAULT_FINAL_HOLD_SEC,
  DEFAULT_SEGMENT_DURATION_SEC,
  LANDING_HOLD_SEC,
  PathJoint,
  clampDurationSec,
  getTotalDurationSec,
} from './map/pathMath';
import {
  DEFAULT_OVERLAY_CONFIG,
  EditMode,
  FlaggedCountryEntry,
  PreviewOverlayConfig,
} from './map/showcaseTypes';
import { CountryInfo, getDisplayLabelPoint } from './map/worldData';

export default function App() {
  const [camera, setCamera] = useState<CameraState>(DEFAULT_CAMERA);
  const [autoPan, setAutoPan] = useState(false);
  const [activePresetId, setActivePresetId] = useState<string | null>(MAP_PRESETS[0].id);
  const [selectedCountry, setSelectedCountry] = useState<CountryInfo | null>(null);
  const [allCountries, setAllCountries] = useState<CountryInfo[]>([]);
  const [layers, setLayers] = useState<MapLayerOptions>({
    showBorders: true,
    showLabels: false,
    showGraticule: false,
    showVignette: true,
  });

  // Edit tool mode (Explore, Draw path, Edit preview, Final country)
  const [editMode, setEditMode] = useState<EditMode>('explore');

  // Path joints state
  const jointIdRef = useRef(1);
  const [joints, setJoints] = useState<PathJoint[]>([]);

  // Final country multi-selection (ordered list of countries with embossed flags + stay duration)
  const [finalCountries, setFinalCountries] = useState<FlaggedCountryEntry[]>([]);
  const [finalHoldSec, setFinalHoldSec] = useState<number>(DEFAULT_FINAL_HOLD_SEC);
  // When ON: each country's flag disappears when moving to the next country.
  // When OFF: reached country flags stay visible on the map.
  const [hideFlagOnNext, setHideFlagOnNext] = useState<boolean>(false);

  // Edit preview overlay config (bold video text, colors, size, position, micro-drift)
  const [overlayConfig, setOverlayConfig] = useState<PreviewOverlayConfig>(
    DEFAULT_OVERLAY_CONFIG
  );

  // Preview playback state
  const [segmentDurationSec, setSegmentDurationSec] = useState(
    DEFAULT_SEGMENT_DURATION_SEC
  );
  const [previewSource, setPreviewSource] = useState<'path' | 'final'>('path');
  const [previewActive, setPreviewActive] = useState(false);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewProgress, setPreviewProgress] = useState(0);
  const [previewSeekVersion, setPreviewSeekVersion] = useState(0);

  const reqIdRef = useRef(1);
  const [targetRequest, setTargetRequest] = useState<CameraTargetRequest | null>(null);
  const [panRequest, setPanRequest] = useState<PanImpulseRequest | null>(null);
  const [zoomRequest, setZoomRequest] = useState<ZoomStepRequest | null>(null);

  const countryById = useMemo(() => {
    const map = new Map<string, CountryInfo>();
    for (const c of allCountries) map.set(c.id, c);
    return map;
  }, [allCountries]);

  // Build the active preview joint sequence + per-stop hold durations cleanly.
  const previewPlan = useMemo(() => {
    const activeSource =
      previewSource === 'final' && finalCountries.length > 0
        ? 'final'
        : joints.length >= 2
        ? 'path'
        : finalCountries.length > 0
        ? 'final'
        : 'path';

    const seqJoints: PathJoint[] = [];
    const seqHolds: number[] = [];

    if (activeSource === 'final') {
      finalCountries.forEach((entry, i) => {
        const c = countryById.get(entry.id);
        if (!c) return;
        const [lon, lat] = getDisplayLabelPoint(c);
        seqJoints.push({
          id: `final-${entry.id}-${i}`,
          lon,
          lat,
          countryName: entry.name,
          countryId: entry.id,
        });
        seqHolds.push(entry.holdSec);
      });
    } else {
      joints.forEach((j) => {
        const matchedFinal = finalCountries.find((f) => f.name === j.countryName);
        seqJoints.push(
          matchedFinal ? { ...j, countryId: matchedFinal.id } : j
        );
        seqHolds.push(matchedFinal ? matchedFinal.holdSec : LANDING_HOLD_SEC);
      });

      // Append selected final countries at the end (avoiding consecutive duplicate stop).
      finalCountries.forEach((entry, i) => {
        const c = countryById.get(entry.id);
        if (!c) return;
        const last = seqJoints[seqJoints.length - 1];
        if (last && (last.countryId === entry.id || last.countryName === entry.name)) {
          last.countryId = entry.id;
          seqHolds[seqHolds.length - 1] = entry.holdSec;
          return;
        }
        const [lon, lat] = getDisplayLabelPoint(c);
        seqJoints.push({
          id: `final-${entry.id}-${i}`,
          lon,
          lat,
          countryName: entry.name,
          countryId: entry.id,
        });
        seqHolds.push(entry.holdSec);
      });
    }

    const totalSec = getTotalDurationSec(
      seqJoints.length,
      segmentDurationSec,
      LANDING_HOLD_SEC,
      seqHolds
    );
    const summary =
      seqJoints.length === 0
        ? 'No stops'
        : seqJoints.map((j, i) => j.countryName || `Joint ${i + 1}`).join(' → ');

    return {
      joints: seqJoints,
      holdDurations: seqHolds,
      totalSec,
      summary,
      source: activeSource,
    };
  }, [
    previewSource,
    finalCountries,
    joints,
    countryById,
    segmentDurationSec,
  ]);

  const handleStopAutoPan = useCallback(() => {
    setAutoPan(false);
  }, []);

  const handleToggleAutoPan = useCallback(() => {
    setPreviewActive(false);
    setPreviewPlaying(false);
    setAutoPan((prev) => !prev);
    setActivePresetId(null);
  }, []);

  const handlePanSideways = useCallback((deltaLon: number) => {
    setAutoPan(false);
    setPreviewActive(false);
    setPreviewPlaying(false);
    setActivePresetId(null);
    setPanRequest({ id: reqIdRef.current++, deltaLon, deltaLat: 0 });
  }, []);

  const handleZoomStep = useCallback((factor: number) => {
    setPreviewActive(false);
    setPreviewPlaying(false);
    setActivePresetId(null);
    setZoomRequest({ id: reqIdRef.current++, factor });
  }, []);

  const handleSelectPreset = useCallback((preset: MapPreset) => {
    setAutoPan(false);
    setPreviewActive(false);
    setPreviewPlaying(false);
    setActivePresetId(preset.id);
    setTargetRequest({ id: reqIdRef.current++, camera: preset.camera });
  }, []);

  const handleResetView = useCallback(() => {
    setAutoPan(false);
    setPreviewActive(false);
    setPreviewPlaying(false);
    setSelectedCountry(null);
    setActivePresetId(MAP_PRESETS[0].id);
    setTargetRequest({ id: reqIdRef.current++, camera: DEFAULT_CAMERA });
  }, []);

  const handleToggleLayer = useCallback((key: keyof MapLayerOptions) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleFocusSelected = useCallback(() => {
    if (!selectedCountry) return;
    setAutoPan(false);
    setPreviewActive(false);
    setPreviewPlaying(false);
    setActivePresetId(null);
    const cam = fitBoundsToCamera(selectedCountry.bounds, 680, 0.72);
    setTargetRequest({ id: reqIdRef.current++, camera: cam });
  }, [selectedCountry]);

  const handleSetEditMode = useCallback((mode: EditMode) => {
    setAutoPan(false);
    setPreviewActive(false);
    setPreviewPlaying(false);
    if (mode !== 'explore') {
      setSelectedCountry(null);
    }
    setEditMode(mode);
  }, []);

  const handleAddJoint = useCallback((joint: Omit<PathJoint, 'id'>) => {
    const id = `joint-${jointIdRef.current++}`;
    setJoints((prev) => [...prev, { id, ...joint }]);
  }, []);

  const handleUndoJoint = useCallback(() => {
    setJoints((prev) => prev.slice(0, -1));
  }, []);

  const handleClearPath = useCallback(() => {
    setJoints([]);
    setPreviewActive(false);
    setPreviewPlaying(false);
    setPreviewProgress(0);
  }, []);

  const handleToggleFinalCountry = useCallback(
    (country: CountryInfo) => {
      setFinalCountries((prev) => {
        const exists = prev.some((e) => e.id === country.id);
        if (exists) return prev.filter((e) => e.id !== country.id);
        return [...prev, { id: country.id, name: country.name, holdSec: finalHoldSec }];
      });
    },
    [finalHoldSec]
  );

  const handleUpdateFinalCountryHold = useCallback((id: string, holdSec: number) => {
    const clamped = Math.max(0.5, Math.min(15, Math.round(holdSec * 2) / 2));
    setFinalCountries((prev) =>
      prev.map((e) => (e.id === id ? { ...e, holdSec: clamped } : e))
    );
  }, []);

  const handleRemoveFinalCountry = useCallback((id: string) => {
    setFinalCountries((prev) => prev.filter((e) => e.id !== id));
  }, []);

  const handleClearFinalCountries = useCallback(() => {
    setFinalCountries([]);
  }, []);

  const handleSelectAllFinalCountries = useCallback(() => {
    setFinalCountries(
      allCountries.map((c) => ({ id: c.id, name: c.name, holdSec: finalHoldSec }))
    );
  }, [allCountries, finalHoldSec]);

  const handleChangeFinalHoldSec = useCallback((sec: number) => {
    const clamped = Math.max(1, Math.min(15, Math.round(sec * 2) / 2));
    setFinalHoldSec(clamped);
    setFinalCountries((prev) => prev.map((e) => ({ ...e, holdSec: clamped })));
  }, []);

  const handleToggleHideFlagOnNext = useCallback(() => {
    setHideFlagOnNext((prev) => !prev);
  }, []);

  const handleUpdateOverlay = useCallback((patch: Partial<PreviewOverlayConfig>) => {
    setOverlayConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleChangeDuration = useCallback((sec: number) => {
    setSegmentDurationSec(clampDurationSec(sec));
  }, []);

  const handleStartPreview = useCallback(
    (source: 'auto' | 'path' | 'final' = 'auto') => {
      const chosenSource =
        source === 'auto'
          ? joints.length >= 2
            ? 'path'
            : finalCountries.length > 0
            ? 'final'
            : 'path'
          : source;

      const estimatedStops =
        chosenSource === 'final'
          ? finalCountries.length
          : joints.length + finalCountries.length;
      if (estimatedStops < 2) return;

      setPreviewSource(chosenSource);
      setAutoPan(false);
      setEditMode('explore');
      setSelectedCountry(null);
      setActivePresetId(null);
      setPreviewProgress(0);
      setPreviewSeekVersion((v) => v + 1);
      setPreviewActive(true);
      setPreviewPlaying(true);
    },
    [joints.length, finalCountries.length]
  );

  const handleTogglePreviewPlay = useCallback(() => {
    setPreviewPlaying((playing) => {
      if (!playing && previewProgress >= 1) {
        setPreviewProgress(0);
        setPreviewSeekVersion((v) => v + 1);
      }
      return !playing;
    });
  }, [previewProgress]);

  const handleRestartPreview = useCallback(() => {
    setPreviewProgress(0);
    setPreviewSeekVersion((v) => v + 1);
    setPreviewPlaying(true);
  }, []);

  const handleSeekPreview = useCallback((progress: number) => {
    setPreviewPlaying(false);
    setPreviewProgress(progress);
    setPreviewSeekVersion((v) => v + 1);
  }, []);

  const handlePreviewComplete = useCallback(() => {
    setPreviewPlaying(false);
    setPreviewProgress(1);
  }, []);

  const handleStopPreview = useCallback(() => {
    setPreviewPlaying(false);
    setPreviewActive(false);
  }, []);

  const handleExitPreview = useCallback(() => {
    setPreviewPlaying(false);
    setPreviewActive(false);
  }, []);

  const canvasJoints = previewActive ? previewPlan.joints : joints;
  const canvasHolds = previewActive ? previewPlan.holdDurations : undefined;

  return (
    <div className="min-h-screen bg-[#070b0e] text-slate-100 flex flex-col">
      {/* Main centered workspace showcasing the 1:1 square map */}
      <main className="flex-1 flex flex-col items-center justify-center px-4 py-3 sm:px-6 sm:py-4">
        <div className="w-full max-w-[min(92vw,66vh,760px)] flex flex-col items-center gap-2.5">
          {/* Compact header directly aligned to the square stage */}
          <header className="w-full flex items-baseline justify-between gap-4">
            <h1 className="font-display text-lg sm:text-xl font-semibold tracking-tight text-white whitespace-nowrap shrink-0">
              Square World Map
            </h1>
            <p className="hidden sm:block text-xs text-slate-400">
              Drag or press ← → keys to pan sideways · Scroll to zoom
            </p>
          </header>

          {/* Exact 1:1 Square Relief Map Viewport */}
          <SquareMapCanvas
            initialCamera={DEFAULT_CAMERA}
            layers={layers}
            autoPan={autoPan}
            onStopAutoPan={handleStopAutoPan}
            selectedCountry={selectedCountry}
            onSelectCountry={setSelectedCountry}
            onCameraReadout={setCamera}
            targetRequest={targetRequest}
            panRequest={panRequest}
            zoomRequest={zoomRequest}
            joints={canvasJoints}
            isDrawingPath={editMode === 'draw'}
            editMode={editMode}
            onAddJoint={handleAddJoint}
            finalCountries={finalCountries}
            onToggleFinalCountry={handleToggleFinalCountry}
            hideFlagOnNext={hideFlagOnNext}
            onAtlasReady={setAllCountries}
            holdDurations={canvasHolds}
            overlayConfig={overlayConfig}
            previewActive={previewActive}
            previewPlaying={previewPlaying}
            previewProgress={previewProgress}
            segmentDurationSec={segmentDurationSec}
            previewSeekVersion={previewSeekVersion}
            onPreviewProgress={(p) => setPreviewProgress(p)}
            onPreviewComplete={handlePreviewComplete}
            onStopPreview={handleStopPreview}
          />

          {/* Sideways panning, Edit dropdown (Draw path, Preview, Edit preview, Final country), presets & layer toggles */}
          <MapControls
            camera={camera}
            autoPan={autoPan}
            onToggleAutoPan={handleToggleAutoPan}
            onPanSideways={handlePanSideways}
            onZoomStep={handleZoomStep}
            onResetView={handleResetView}
            onSelectPreset={handleSelectPreset}
            activePresetId={activePresetId}
            layers={layers}
            onToggleLayer={handleToggleLayer}
            selectedCountry={selectedCountry}
            onFocusSelected={handleFocusSelected}
            onClearSelected={() => setSelectedCountry(null)}
            editMode={editMode}
            onSetEditMode={handleSetEditMode}
            joints={joints}
            onUndoJoint={handleUndoJoint}
            onClearPath={handleClearPath}
            allCountries={allCountries}
            finalCountries={finalCountries}
            finalHoldSec={finalHoldSec}
            hideFlagOnNext={hideFlagOnNext}
            onToggleFinalCountry={handleToggleFinalCountry}
            onSelectAllFinalCountries={handleSelectAllFinalCountries}
            onUpdateFinalCountryHold={handleUpdateFinalCountryHold}
            onRemoveFinalCountry={handleRemoveFinalCountry}
            onClearFinalCountries={handleClearFinalCountries}
            onChangeFinalHoldSec={handleChangeFinalHoldSec}
            onToggleHideFlagOnNext={handleToggleHideFlagOnNext}
            overlayConfig={overlayConfig}
            onUpdateOverlay={handleUpdateOverlay}
            segmentDurationSec={segmentDurationSec}
            onChangeDuration={handleChangeDuration}
            previewActive={previewActive}
            previewPlaying={previewPlaying}
            previewProgress={previewProgress}
            previewTotalSec={previewPlan.totalSec}
            previewJointCount={previewPlan.joints.length}
            previewRouteSummary={previewPlan.summary}
            onStartPreview={handleStartPreview}
            onTogglePreviewPlay={handleTogglePreviewPlay}
            onRestartPreview={handleRestartPreview}
            onSeekPreview={handleSeekPreview}
            onExitPreview={handleExitPreview}
          />
        </div>
      </main>
    </div>
  );
}
