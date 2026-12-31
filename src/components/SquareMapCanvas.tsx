import { useEffect, useRef, useState } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import {
  CameraState,
  MERC_Y_NORTH,
  MERC_Y_SPAN,
  WORLD_ASPECT,
  clampCenterLat,
  clampZoom,
  dampVelocity,
  fitBoundsToCamera,
  getHorizontalTileOffsets,
  getWorldDimensions,
  lonLatToScreen,
  lonLatToUV,
  screenToLonLat,
  shortestLonDelta,
  uvToLonLat,
  wrapLon,
} from '../map/geoMath';
import {
  CountryInfo,
  OCEAN_LABELS,
  WorldAtlasData,
  findCountryAtLonLat,
  getDisplayLabelPoint,
  getWorldAtlasData,
} from '../map/worldData';
import { ReliefRasterResult, buildReliefRaster } from '../map/reliefRenderer';
import {
  PathJoint,
  PathSample,
  getMicroDrift,
  getPreviewBaseZoom,
  getShortestTargetLon,
  getTotalDurationSec,
  samplePathAtProgress,
} from '../map/pathMath';
import {
  buildReliefLumaCanvas,
  drawEmbossedCountryFlag,
  getCountryPathBounds,
  getOrBuildFlagsCompositeCanvas,
} from '../map/flagRenderer';
import {
  EditMode,
  FlaggedCountryEntry,
  PreviewOverlayConfig,
  getPreviewFlagVisibility,
} from '../map/showcaseTypes';

export interface MapLayerOptions {
  showBorders: boolean;
  showLabels: boolean;
  showGraticule: boolean;
  showVignette: boolean;
}

export interface CameraTargetRequest {
  id: number;
  camera: CameraState;
}

export interface PanImpulseRequest {
  id: number;
  deltaLon: number;
  deltaLat: number;
}

export interface ZoomStepRequest {
  id: number;
  factor: number;
}

interface SquareMapCanvasProps {
  initialCamera: CameraState;
  layers: MapLayerOptions;
  autoPan: boolean;
  onStopAutoPan: () => void;
  selectedCountry: CountryInfo | null;
  onSelectCountry: (country: CountryInfo | null) => void;
  onCameraReadout: (camera: CameraState) => void;
  targetRequest: CameraTargetRequest | null;
  panRequest: PanImpulseRequest | null;
  zoomRequest: ZoomStepRequest | null;
  joints: PathJoint[];
  isDrawingPath: boolean;
  editMode: EditMode;
  onAddJoint: (joint: Omit<PathJoint, 'id'>) => void;
  finalCountries: FlaggedCountryEntry[];
  onToggleFinalCountry: (country: CountryInfo) => void;
  hideFlagOnNext: boolean;
  onAtlasReady?: (countries: CountryInfo[]) => void;
  holdDurations?: number[];
  overlayConfig: PreviewOverlayConfig;
  previewActive: boolean;
  previewPlaying: boolean;
  previewProgress: number;
  segmentDurationSec: number;
  previewSeekVersion: number;
  onPreviewProgress: (progress: number, activeJointIndex?: number) => void;
  onPreviewComplete: () => void;
  onStopPreview: () => void;
}

const PATH_W = 1000;
const PATH_H = PATH_W / WORLD_ASPECT;

function createNormalizedMercatorPath() {
  const proj = geoMercator()
    .scale(PATH_W / (Math.PI * 2))
    .translate([PATH_W / 2, (MERC_Y_NORTH / MERC_Y_SPAN) * PATH_H])
    .clipExtent([
      [0, 0],
      [PATH_W, PATH_H],
    ]);
  return geoPath(proj);
}

interface PrebuiltAssets {
  data: WorldAtlasData;
  raster: ReliefRasterResult;
  reliefLumaCanvas: HTMLCanvasElement;
  bordersCanvas: HTMLCanvasElement;
  coastlineCanvas: HTMLCanvasElement;
  countryPaths: Map<string, Path2D>;
  countryById: Map<string, CountryInfo>;
}

function buildOverlayCanvas(
  pathStr: string,
  strokeStyle: string,
  lineWidth: number,
  width = 2048
): HTMLCanvasElement {
  const height = Math.round(width / WORLD_ASPECT);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;
  ctx.scale(width / PATH_W, height / PATH_H);
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(pathStr));
  return c;
}

export function SquareMapCanvas({
  initialCamera,
  layers,
  autoPan,
  onStopAutoPan,
  selectedCountry,
  onSelectCountry,
  onCameraReadout,
  targetRequest,
  panRequest,
  zoomRequest,
  joints,
  isDrawingPath,
  editMode,
  onAddJoint,
  finalCountries,
  onToggleFinalCountry,
  hideFlagOnNext,
  onAtlasReady,
  holdDurations,
  overlayConfig,
  previewActive,
  previewPlaying,
  previewProgress,
  segmentDurationSec,
  previewSeekVersion,
  onPreviewProgress,
  onPreviewComplete,
  onStopPreview,
}: SquareMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const assetsRef = useRef<PrebuiltAssets | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<{
    name: string;
    x: number;
    y: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Refs synced with latest props so animation loop never tears down.
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const autoPanRef = useRef(autoPan);
  autoPanRef.current = autoPan;
  const selectedRef = useRef<CountryInfo | null>(selectedCountry);
  selectedRef.current = selectedCountry;
  const hoveredRef = useRef<CountryInfo | null>(null);
  const hoverLonLatRef = useRef<{ lon: number; lat: number } | null>(null);
  const onStopAutoPanRef = useRef(onStopAutoPan);
  onStopAutoPanRef.current = onStopAutoPan;
  const onSelectCountryRef = useRef(onSelectCountry);
  onSelectCountryRef.current = onSelectCountry;
  const onCameraReadoutRef = useRef(onCameraReadout);
  onCameraReadoutRef.current = onCameraReadout;

  const jointsRef = useRef<PathJoint[]>(joints);
  jointsRef.current = joints;
  const isDrawingRef = useRef(isDrawingPath);
  isDrawingRef.current = isDrawingPath;
  const editModeRef = useRef<EditMode>(editMode);
  editModeRef.current = editMode;
  const onAddJointRef = useRef(onAddJoint);
  onAddJointRef.current = onAddJoint;
  const finalCountriesRef = useRef<FlaggedCountryEntry[]>(finalCountries);
  finalCountriesRef.current = finalCountries;
  const onToggleFinalRef = useRef(onToggleFinalCountry);
  onToggleFinalRef.current = onToggleFinalCountry;
  const hideFlagOnNextRef = useRef(hideFlagOnNext);
  hideFlagOnNextRef.current = hideFlagOnNext;
  const onAtlasReadyRef = useRef(onAtlasReady);
  onAtlasReadyRef.current = onAtlasReady;
  const holdDurationsRef = useRef<number[] | undefined>(holdDurations);
  holdDurationsRef.current = holdDurations;
  const driftEnabledRef = useRef(overlayConfig.driftEnabled);
  driftEnabledRef.current = overlayConfig.driftEnabled;

  const previewActiveRef = useRef(previewActive);
  previewActiveRef.current = previewActive;
  const previewPlayingRef = useRef(previewPlaying);
  previewPlayingRef.current = previewPlaying;
  const previewDurationRef = useRef(segmentDurationSec);
  previewDurationRef.current = segmentDurationSec;
  const onPreviewProgressRef = useRef(onPreviewProgress);
  onPreviewProgressRef.current = onPreviewProgress;
  const onPreviewCompleteRef = useRef(onPreviewComplete);
  onPreviewCompleteRef.current = onPreviewComplete;
  const onStopPreviewRef = useRef(onStopPreview);
  onStopPreviewRef.current = onStopPreview;

  // Mutable camera physics & preview playback state (no 60Hz setState).
  const camRef = useRef<CameraState>({ ...initialCamera });
  const velRef = useRef<{ vx: number; vy: number }>({ vx: 0, vy: 0 });
  const heldKeysRef = useRef<Set<string>>(new Set());
  const animTargetRef = useRef<{
    from: CameraState;
    to: CameraState;
    startMs: number;
    durationMs: number;
  } | null>(null);
  const previewProgressRef = useRef(previewProgress);
  const previewBaseZoomRef = useRef(getPreviewBaseZoom(initialCamera));
  const previewSampleRef = useRef<PathSample | null>(null);
  const driftTimeRef = useRef(0);
  const lastPreviewEmitRef = useRef(0);
  const needsRenderRef = useRef(true);
  const sizeRef = useRef(640);
  const lastReadoutRef = useRef(0);

  // Expose live state on container element for inspection/testing.
  const syncDataAttrs = (cam: CameraState) => {
    const el = containerRef.current;
    if (!el) return;
    el.dataset.lon = wrapLon(cam.lon).toFixed(2);
    el.dataset.lat = cam.lat.toFixed(2);
    el.dataset.zoom = cam.zoom.toFixed(2);
    el.dataset.selectedCountry = selectedRef.current?.name ?? '';
    el.dataset.jointCount = String(jointsRef.current.length);
    el.dataset.finalCount = String(finalCountriesRef.current.length);
    el.dataset.finalCountries = finalCountriesRef.current
      .slice(0, 8)
      .map((c) => c.name)
      .join('|');
    el.dataset.hideFlagOnNext = hideFlagOnNextRef.current ? 'true' : 'false';
    el.dataset.mode = previewActiveRef.current
      ? 'preview'
      : editModeRef.current;
    el.dataset.previewProgress = previewProgressRef.current.toFixed(3);
    el.dataset.phase = previewActiveRef.current
      ? (previewSampleRef.current?.phase ?? '')
      : '';
    el.dataset.activeJoint = previewActiveRef.current
      ? String(previewSampleRef.current?.activeJointIndex ?? '')
      : '';
  };

  // Build world atlas vectors + seamless bathymetric relief raster once.
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const data = getWorldAtlasData();
      const raster = buildReliefRaster(data, 1536);
      const pathGen = createNormalizedMercatorPath();
      const coastlineCanvas = buildOverlayCanvas(
        pathGen(data.coastlineMesh) || '',
        'rgba(218, 240, 244, 0.24)',
        0.55,
        2048
      );
      const bordersCanvas = buildOverlayCanvas(
        pathGen(data.bordersMesh) || '',
        'rgba(232, 236, 224, 0.34)',
        0.58,
        2048
      );
      const countryPaths = new Map<string, Path2D>();
      const countryById = new Map<string, CountryInfo>();
      for (const c of data.countries) {
        countryPaths.set(c.id, new Path2D(pathGen(c.feature) || ''));
        countryById.set(c.id, c);
      }
      const reliefLumaCanvas = buildReliefLumaCanvas(raster.canvas);
      assetsRef.current = {
        data,
        raster,
        reliefLumaCanvas,
        bordersCanvas,
        coastlineCanvas,
        countryPaths,
        countryById,
      };
      needsRenderRef.current = true;
      setIsReady(true);
      onAtlasReadyRef.current?.(data.countries);
      syncDataAttrs(camRef.current);
      onCameraReadoutRef.current({ ...camRef.current });
    }, 10);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  // Re-render when visual toggles, selection, joints, flags, disappear toggle, or mode change.
  useEffect(() => {
    needsRenderRef.current = true;
    syncDataAttrs(camRef.current);
  }, [layers, selectedCountry, joints, isDrawingPath, editMode, finalCountries, hideFlagOnNext, overlayConfig]);

  // Initialize / sync preview mode camera & base zoom.
  useEffect(() => {
    if (previewActive) {
      velRef.current = { vx: 0, vy: 0 };
      animTargetRef.current = null;
      previewBaseZoomRef.current = getPreviewBaseZoom(camRef.current);
      const sample = samplePathAtProgress(
        jointsRef.current,
        previewProgressRef.current,
        previewBaseZoomRef.current,
        previewDurationRef.current,
        undefined,
        holdDurationsRef.current
      );
      if (sample) {
        previewSampleRef.current = sample;
        camRef.current = { lon: sample.lon, lat: sample.lat, zoom: sample.zoom };
        onCameraReadoutRef.current({ ...camRef.current });
      }
    } else {
      previewSampleRef.current = null;
    }
    needsRenderRef.current = true;
    syncDataAttrs(camRef.current);
  }, [previewActive]);

  // Sync external seek/restart actions into preview ref.
  useEffect(() => {
    previewProgressRef.current = previewProgress;
    if (previewActiveRef.current) {
      const sample = samplePathAtProgress(
        jointsRef.current,
        previewProgress,
        previewBaseZoomRef.current,
        previewDurationRef.current,
        undefined,
        holdDurationsRef.current
      );
      if (sample) {
        previewSampleRef.current = sample;
        camRef.current = { lon: sample.lon, lat: sample.lat, zoom: sample.zoom };
        onCameraReadoutRef.current({ ...camRef.current });
      }
    }
    needsRenderRef.current = true;
    syncDataAttrs(camRef.current);
  }, [previewSeekVersion]);

  // Smooth camera transition for preset jumps or focus actions.
  useEffect(() => {
    if (!targetRequest) return;
    velRef.current = { vx: 0, vy: 0 };
    const safeZoom = clampZoom(targetRequest.camera.zoom);
    const safeLat = clampCenterLat(targetRequest.camera.lat, safeZoom);
    const from = { ...camRef.current };
    const to = { lon: wrapLon(targetRequest.camera.lon), lat: safeLat, zoom: safeZoom };
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      camRef.current = to;
      animTargetRef.current = null;
      needsRenderRef.current = true;
      syncDataAttrs(to);
      onCameraReadoutRef.current(to);
      return;
    }
    animTargetRef.current = {
      from,
      to,
      startMs: performance.now(),
      durationMs: 650,
    };
    needsRenderRef.current = true;
  }, [targetRequest]);

  // Sideways / vertical button impulse pans.
  useEffect(() => {
    if (!panRequest) return;
    const from = { ...camRef.current };
    const to: CameraState = {
      lon: wrapLon(from.lon + panRequest.deltaLon),
      lat: clampCenterLat(from.lat + panRequest.deltaLat, from.zoom),
      zoom: from.zoom,
    };
    velRef.current = { vx: 0, vy: 0 };
    animTargetRef.current = {
      from,
      to,
      startMs: performance.now(),
      durationMs: 420,
    };
    needsRenderRef.current = true;
  }, [panRequest]);

  // Zoom button step.
  useEffect(() => {
    if (!zoomRequest) return;
    const from = { ...camRef.current };
    const nextZoom = clampZoom(from.zoom * zoomRequest.factor);
    const to: CameraState = {
      lon: from.lon,
      lat: clampCenterLat(from.lat, nextZoom),
      zoom: nextZoom,
    };
    velRef.current = { vx: 0, vy: 0 };
    animTargetRef.current = {
      from,
      to,
      startMs: performance.now(),
      durationMs: 260,
    };
    needsRenderRef.current = true;
  }, [zoomRequest]);

  // Keep canvas sized crisp at devicePixelRatio inside square container.
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const side = Math.max(200, Math.round(rect.width));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      sizeRef.current = side;
      canvas.width = Math.round(side * dpr);
      canvas.height = Math.round(side * dpr);
      canvas.style.width = `${side}px`;
      canvas.style.height = `${side}px`;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      needsRenderRef.current = true;
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    return () => ro.disconnect();
  }, []);

  // Main render + physics loop (idle when nothing changes).
  useEffect(() => {
    let rafId = 0;
    let prevMs = performance.now();

    const drawFrame = () => {
      const canvas = canvasRef.current;
      const assets = assetsRef.current;
      if (!canvas || !assets) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const size = sizeRef.current;
      const cam = camRef.current;
      const opts = layersRef.current;
      const { worldWidth, worldHeight } = getWorldDimensions(size, cam.zoom);
      const centerUV = lonLatToUV(cam.lon, cam.lat);
      const offsetY = size / 2 - centerUV.v * worldHeight;
      const { tileOrigins } = getHorizontalTileOffsets(cam.lon, worldWidth, size);

      // Clear with deep abyssal ocean fallback
      ctx.fillStyle = '#03131b';
      ctx.fillRect(0, 0, size, size);

      // 1. Draw seamless relief + bathymetry raster tiles (+ crisp pre-baked coastlines/borders)
      //    Use sub-pixel floating-point coordinates with a constant micro-overlap so
      //    panning/zooming never snaps in 1px integer jumps or shimmers across tile seams.
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      const drawW = worldWidth + 0.6;
      for (const tx of tileOrigins) {
        ctx.drawImage(assets.raster.canvas, tx, offsetY, drawW, worldHeight);
        ctx.drawImage(assets.coastlineCanvas, tx, offsetY, drawW, worldHeight);
        if (opts.showBorders) {
          ctx.drawImage(assets.bordersCanvas, tx, offsetY, drawW, worldHeight);
        }
      }

      // 2. Optional subtle graticule (lat/lon grid)
      if (opts.showGraticule) {
        ctx.save();
        ctx.strokeStyle = 'rgba(180, 224, 232, 0.14)';
        ctx.lineWidth = 0.75;
        const step = cam.zoom >= 3.2 ? 15 : 30;
        ctx.beginPath();
        // Lat lines
        for (let lat = -60; lat <= 75; lat += step) {
          const y = size / 2 + (lonLatToUV(0, lat).v - centerUV.v) * worldHeight;
          if (y >= -2 && y <= size + 2) {
            ctx.moveTo(0, y);
            ctx.lineTo(size, y);
          }
        }
        // Lon lines wrapped
        for (const tx of tileOrigins) {
          for (let lon = -180; lon < 180; lon += step) {
            const x = tx + ((lon + 180) / 360) * worldWidth;
            if (x >= -2 && x <= size + 2) {
              ctx.moveTo(x, Math.max(0, offsetY));
              ctx.lineTo(x, Math.min(size, offsetY + worldHeight));
            }
          }
        }
        ctx.stroke();
        ctx.restore();
      }

      // 3. Draw high-quality terrain-blended embossed flags + hover & selected country highlights
      const scaleX = worldWidth / PATH_W;
      const scaleY = worldHeight / PATH_H;
      const avgScale = (scaleX + scaleY) * 0.5;
      const hov = hoveredRef.current;
      const sel = selectedRef.current;
      const finalList = finalCountriesRef.current;
      const inPreview = previewActiveRef.current;
      const activeSample = previewSampleRef.current;
      const onFlagReady = () => {
        needsRenderRef.current = true;
      };

      const flagVisibility = getPreviewFlagVisibility({
        inPreview,
        finalCountries: finalList,
        previewStops: jointsRef.current,
        phase: inPreview && activeSample ? activeSample.phase : null,
        activeJointIndex: activeSample?.activeJointIndex ?? 0,
        segmentIndex: activeSample?.segmentIndex ?? 0,
        segmentProgress: activeSample?.segmentProgress ?? 0,
        hideFlagOnNext: hideFlagOnNextRef.current,
        highlightLastWhenEditing: editModeRef.current === 'final-country',
      });

      const visibleEntries: Array<{ entry: FlaggedCountryEntry; opacity: number }> = [];
      for (const entry of finalList) {
        const op = flagVisibility.opacities.get(entry.id);
        if (op !== undefined && op > 0.01) {
          visibleEntries.push({ entry, opacity: op });
        }
      }

      if (containerRef.current) {
        containerRef.current.dataset.visibleFlags =
          visibleEntries.length <= 16
            ? visibleEntries.map((v) => v.entry.name).join('|')
            : `${visibleEntries.length}`;
      }

      const hasFlagsToDraw = visibleEntries.length > 0;
      if (hasFlagsToDraw || hov || sel) {
        const useComposite = visibleEntries.length > 16;
        const compositeList = useComposite ? visibleEntries.map((v) => v.entry) : [];
        const compositeCanvas = useComposite
          ? getOrBuildFlagsCompositeCanvas(
              compositeList,
              assets.countryById,
              assets.countryPaths,
              assets.reliefLumaCanvas,
              PATH_H,
              onFlagReady
            )
          : null;

        if (compositeCanvas) {
          for (const tx of tileOrigins) {
            ctx.drawImage(compositeCanvas, tx, offsetY, drawW, worldHeight);
            ctx.save();
            ctx.globalAlpha = 0.72;
            ctx.drawImage(assets.coastlineCanvas, tx, offsetY, drawW, worldHeight);
            ctx.drawImage(assets.bordersCanvas, tx, offsetY, drawW, worldHeight);
            ctx.restore();
          }
        }

        const bakeBudget = { remaining: 24 };
        let deferredAny = false;
        const visibleIdSet = flagVisibility.opacities;

        for (const tx of tileOrigins) {
          ctx.save();
          ctx.translate(tx, offsetY);
          ctx.scale(scaleX, scaleY);

          // Visible viewport rectangle in PATH_W x PATH_H coordinates for fast culling
          const visMinX = (-tx) / scaleX - 10;
          const visMaxX = (size - tx) / scaleX + 10;
          const visMinY = (-offsetY) / scaleY - 10;
          const visMaxY = (size - offsetY) / scaleY + 10;

          const isVisible = (c: CountryInfo): boolean => {
            const b = getCountryPathBounds(c, PATH_H);
            return !(b.x + b.w < visMinX || b.x > visMaxX || b.y + b.h < visMinY || b.y > visMaxY);
          };

          // 3a. Embossed country flags from Final Country selection (respecting Disappear on next)
          let featuredDraw: { country: CountryInfo; path: Path2D; opacity: number } | null = null;

          if (useComposite) {
            // Only draw the active featured country on top crisply above the composite
            const fid = flagVisibility.featuredId;
            if (fid) {
              const fc = assets.countryById.get(fid);
              const fp = assets.countryPaths.get(fid);
              const op = flagVisibility.opacities.get(fid) ?? 1;
              if (fc && fp && isVisible(fc)) {
                featuredDraw = { country: fc, path: fp, opacity: op };
              }
            }
          } else {
            for (const { entry, opacity } of visibleEntries) {
              const c = assets.countryById.get(entry.id);
              const p = assets.countryPaths.get(entry.id);
              if (!c || !p || !isVisible(c)) continue;
              if (flagVisibility.featuredId === c.id) {
                featuredDraw = { country: c, path: p, opacity };
              } else {
                const drawn = drawEmbossedCountryFlag(ctx, c, p, assets.reliefLumaCanvas, avgScale, {
                  featured: false,
                  opacity,
                  pathH: PATH_H,
                  bakeBudget,
                  onFlagReady,
                });
                if (!drawn) deferredAny = true;
              }
            }
          }

          // Draw featured/active flag last so its crisp white cutout rim sits cleanly above neighbors
          if (featuredDraw) {
            const drawn = drawEmbossedCountryFlag(
              ctx,
              featuredDraw.country,
              featuredDraw.path,
              assets.reliefLumaCanvas,
              avgScale,
              {
                featured: true,
                opacity: featuredDraw.opacity,
                pathH: PATH_H,
                bakeBudget,
                onFlagReady,
              }
            );
            if (!drawn) deferredAny = true;
          }

          // 3c. Hovered country subtle highlight
          if (hov && (!sel || hov.id !== sel.id)) {
            const hovPath = assets.countryPaths.get(hov.id);
            if (hovPath) {
              ctx.fillStyle = visibleIdSet.has(hov.id)
                ? 'rgba(255, 255, 255, 0.10)'
                : 'rgba(235, 248, 250, 0.14)';
              ctx.fill(hovPath);
              ctx.strokeStyle = 'rgba(240, 250, 252, 0.78)';
              ctx.lineWidth = 1.4 / avgScale;
              ctx.stroke(hovPath);
            }
          }

          // 3d. Selected country high-contrast cutout highlight (when exploring outside flags)
          if (sel && !visibleIdSet.has(sel.id)) {
            const selPath = assets.countryPaths.get(sel.id);
            if (selPath) {
              ctx.fillStyle = 'rgba(245, 214, 128, 0.16)';
              ctx.fill(selPath);
              ctx.lineJoin = 'round';
              ctx.strokeStyle = 'rgba(0, 0, 0, 0.36)';
              ctx.lineWidth = 6.2 / avgScale;
              ctx.stroke(selPath);
              ctx.strokeStyle = 'rgba(2, 10, 14, 0.68)';
              ctx.lineWidth = 3.6 / avgScale;
              ctx.stroke(selPath);
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 1.95 / avgScale;
              ctx.stroke(selPath);
              ctx.strokeStyle = 'rgba(42, 180, 188, 0.62)';
              ctx.lineWidth = 0.8 / avgScale;
              ctx.stroke(selPath);
            }
          }

          ctx.restore();
        }

        if (deferredAny) {
          needsRenderRef.current = true;
        }
      }

      // 4. Optional Ocean & Country labels
      if (opts.showLabels) {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Ocean labels
        ctx.font = `500 ${Math.max(10, Math.round(size * 0.0145))}px "Outfit", sans-serif`;
        for (const ol of OCEAN_LABELS) {
          if (ol.minZoom && cam.zoom < ol.minZoom) continue;
          const pt = lonLatToScreen(ol.lon, ol.lat, cam, size);
          if (pt.x < -80 || pt.x > size + 80 || pt.y < 14 || pt.y > size - 14) continue;
          ctx.fillStyle = 'rgba(138, 198, 208, 0.56)';
          ctx.fillText(ol.name, pt.x, pt.y);
        }

        // Country labels scaled by area & zoom so the map stays clean and legible.
        const minArea = cam.zoom >= 3.2 ? 0.0025 : cam.zoom >= 2.0 ? 0.009 : cam.zoom >= 1.35 ? 0.025 : 0.055;
        const fontSize = Math.max(9.5, Math.min(13, size * 0.0155));
        ctx.font = `600 ${fontSize}px "DM Sans", sans-serif`;
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3;

        for (const c of assets.data.countries) {
          const isSelected = selectedRef.current?.id === c.id;
          if (!isSelected && c.area < minArea) continue;
          if (c.name === 'Antarctica' && cam.zoom < 1.2) continue;
          const [lon, lat] = getDisplayLabelPoint(c);
          const pt = lonLatToScreen(lon, lat, cam, size);
          if (pt.x < 24 || pt.x > size - 24 || pt.y < 20 || pt.y > size - 20) continue;

          ctx.strokeStyle = 'rgba(2, 10, 14, 0.85)';
          ctx.strokeText(c.name, pt.x, pt.y);
          ctx.fillStyle = isSelected ? '#ffffff' : 'rgba(234, 240, 238, 0.88)';
          ctx.fillText(c.name, pt.x, pt.y);
        }

        ctx.restore();
      }

      // 5. Draw path joints & connecting lines ONLY when editing/exploring.
      //    During Preview mode, the path is an invisible guide (no line or dots shown).
      const curJoints = jointsRef.current;
      if (curJoints.length > 0 && !previewActiveRef.current) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const drawGeoLine = (
          fromLon: number,
          fromLat: number,
          toLon: number,
          toLat: number
        ) => {
          const v1 = lonLatToUV(fromLon, fromLat).v;
          const v2 = lonLatToUV(toLon, toLat).v;
          const y1 = size / 2 + (v1 - centerUV.v) * worldHeight;
          const y2 = size / 2 + (v2 - centerUV.v) * worldHeight;

          const u1 = ((fromLon + 180) / 360) * worldWidth;
          const u2 = ((toLon + 180) / 360) * worldWidth;
          const minU = Math.min(u1, u2);
          const maxU = Math.max(u1, u2);

          // Draw across every wrapped tile copy intersecting the square viewport.
          const baseOrigin = tileOrigins[0];
          for (let k = -1; k <= 3; k++) {
            const origin = baseOrigin + k * worldWidth;
            const sx1 = origin + u1;
            const sx2 = origin + u2;
            if (origin + maxU < -24 || origin + minU > size + 24) continue;
            ctx.beginPath();
            ctx.moveTo(sx1, y1);
            ctx.lineTo(sx2, y2);
            ctx.stroke();
          }
        };

        // Base connecting segments (bright dashed in edit/explore, subtle guide during preview)
        if (curJoints.length >= 2) {
          ctx.setLineDash([]);
          ctx.strokeStyle = previewActiveRef.current
            ? 'rgba(2, 10, 14, 0.35)'
            : 'rgba(2, 10, 14, 0.65)';
          ctx.lineWidth = previewActiveRef.current ? 4 : 5.5;
          for (let i = 0; i < curJoints.length - 1; i++) {
            const a = curJoints[i];
            const b = curJoints[i + 1];
            drawGeoLine(a.lon, a.lat, getShortestTargetLon(a.lon, b.lon), b.lat);
          }

          ctx.setLineDash([7, 7]);
          ctx.strokeStyle = previewActiveRef.current
            ? 'rgba(182, 232, 238, 0.38)'
            : 'rgba(120, 230, 236, 0.92)';
          ctx.lineWidth = previewActiveRef.current ? 2 : 2.5;
          for (let i = 0; i < curJoints.length - 1; i++) {
            const a = curJoints[i];
            const b = curJoints[i + 1];
            drawGeoLine(a.lon, a.lat, getShortestTargetLon(a.lon, b.lon), b.lat);
          }
          ctx.setLineDash([]);
        }

        // Live rubber-band guide line while placing the next joint
        if (isDrawingRef.current && !previewActiveRef.current && hoverLonLatRef.current) {
          const last = curJoints[curJoints.length - 1];
          const cursor = hoverLonLatRef.current;
          ctx.setLineDash([5, 6]);
          ctx.strokeStyle = 'rgba(252, 224, 148, 0.72)';
          ctx.lineWidth = 2;
          drawGeoLine(last.lon, last.lat, getShortestTargetLon(last.lon, cursor.lon), cursor.lat);
          ctx.setLineDash([]);
        }

        // Joint dot markers with step number & country name (visible only outside Preview)
        curJoints.forEach((joint, index) => {
          const pt = lonLatToScreen(joint.lon, joint.lat, cam, size);
          if (pt.x < -30 || pt.x > size + 30 || pt.y < -30 || pt.y > size + 30) return;

          const isEndpoint = index === 0 || index === curJoints.length - 1;
          const radius = isEndpoint ? 10 : 8.5;

          ctx.beginPath();
          ctx.arc(pt.x, pt.y, radius + 2.5, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(2, 10, 14, 0.78)';
          ctx.fill();

          ctx.beginPath();
          ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
          ctx.fillStyle =
            index === 0 ? '#14b8a6' : index === curJoints.length - 1 ? '#f59e0b' : '#0ea5e9';
          ctx.fill();
          ctx.lineWidth = 1.8;
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();

          ctx.fillStyle = '#041016';
          ctx.font = '700 10.5px "Outfit", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(index + 1), pt.x, pt.y + 0.5);

          if (joint.countryName) {
            ctx.font = '600 11px "DM Sans", sans-serif';
            ctx.lineWidth = 3;
            ctx.strokeStyle = 'rgba(2, 10, 14, 0.9)';
            ctx.strokeText(joint.countryName, pt.x, pt.y + radius + 12);
            ctx.fillStyle = '#f3f7f8';
            ctx.fillText(joint.countryName, pt.x, pt.y + radius + 12);
          }
        });

        ctx.restore();
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevMs) / 1000));
      prevMs = now;
      let moved = false;

      // Preview playback tracks the connected line segments smoothly (+ organic micro-drift).
      if (previewActiveRef.current && previewPlayingRef.current) {
        driftTimeRef.current += dt;
        const totalSec = getTotalDurationSec(
          jointsRef.current.length,
          previewDurationRef.current,
          undefined,
          holdDurationsRef.current
        );
        if (totalSec > 0) {
          const nextProgress = Math.min(1, previewProgressRef.current + dt / totalSec);
          previewProgressRef.current = nextProgress;
          const sample = samplePathAtProgress(
            jointsRef.current,
            nextProgress,
            previewBaseZoomRef.current,
            previewDurationRef.current,
            undefined,
            holdDurationsRef.current
          );
          if (sample) {
            previewSampleRef.current = sample;
            const drift = getMicroDrift(
              driftTimeRef.current,
              sample.zoom,
              driftEnabledRef.current
            );
            const nextZoom = clampZoom(sample.zoom + drift.dZoom);
            camRef.current = {
              lon: wrapLon(sample.lon + drift.dLon),
              lat: clampCenterLat(sample.lat + drift.dLat, nextZoom),
              zoom: nextZoom,
            };
            moved = true;
          }
          if (now - lastPreviewEmitRef.current > 85 || nextProgress >= 1) {
            lastPreviewEmitRef.current = now;
            onPreviewProgressRef.current(nextProgress, sample?.activeJointIndex);
          }
          if (nextProgress >= 1) {
            onPreviewCompleteRef.current();
          }
        }
      } else if (previewActiveRef.current && driftEnabledRef.current && !previewPlayingRef.current && previewSampleRef.current && editModeRef.current === 'edit-preview') {
        // Gentle living micro-movement while editing preview text so it feels alive like the video
        driftTimeRef.current += dt;
        const sample = previewSampleRef.current;
        const drift = getMicroDrift(driftTimeRef.current, sample.zoom, true);
        const nextZoom = clampZoom(sample.zoom + drift.dZoom);
        camRef.current = {
          lon: wrapLon(sample.lon + drift.dLon),
          lat: clampCenterLat(sample.lat + drift.dLat, nextZoom),
          zoom: nextZoom,
        };
        moved = true;
      } else if (animTargetRef.current) {
        // Eased camera preset/focus transition
        const anim = animTargetRef.current;
        const rawT = (now - anim.startMs) / anim.durationMs;
        const t = Math.min(1, Math.max(0, rawT));
        // Cubic ease-out
        const e = 1 - Math.pow(1 - t, 3);
        const dLon = shortestLonDelta(anim.from.lon, anim.to.lon);
        const zoom = anim.from.zoom + (anim.to.zoom - anim.from.zoom) * e;
        const fromV = lonLatToUV(0, anim.from.lat).v;
        const toV = lonLatToUV(0, anim.to.lat).v;
        const lat = clampCenterLat(uvToLonLat(0.5, fromV + (toV - fromV) * e).lat, zoom);
        camRef.current = {
          lon: wrapLon(anim.from.lon + dLon * e),
          lat,
          zoom,
        };
        moved = true;
        if (t >= 1) {
          animTargetRef.current = null;
          onCameraReadoutRef.current({ ...camRef.current });
        }
      } else if (heldKeysRef.current.size > 0 && !previewActiveRef.current) {
        // Smooth continuous keyboard sideways/vertical camera glide with gentle velocity ramp
        const keys = heldKeysRef.current;
        const dx = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0);
        const dy = (keys.has('up') ? 1 : 0) - (keys.has('down') ? 1 : 0);
        if (dx !== 0 || dy !== 0) {
          const { worldWidth, worldHeight } = getWorldDimensions(sizeRef.current, camRef.current.zoom);
          const targetSpeedLon = 50 / Math.max(1, camRef.current.zoom * 0.72);
          const targetSpeedLat = 30 / Math.max(1, camRef.current.zoom * 0.72);
          const targetVx = (-dx * targetSpeedLon / 360) * worldWidth;
          const targetVy = (dy * targetSpeedLat / 180) * worldHeight;
          const blend = 1 - Math.exp(-10 * dt);
          velRef.current = {
            vx: velRef.current.vx + (targetVx - velRef.current.vx) * blend,
            vy: velRef.current.vy + (targetVy - velRef.current.vy) * blend,
          };
          const deltaLon = (-velRef.current.vx * dt / worldWidth) * 360;
          const centerV = lonLatToUV(0, camRef.current.lat).v;
          const nextV = Math.max(0, Math.min(1, centerV - (velRef.current.vy * dt) / worldHeight));
          camRef.current = {
            ...camRef.current,
            lon: wrapLon(camRef.current.lon + deltaLon),
            lat: clampCenterLat(uvToLonLat(0.5, nextV).lat, camRef.current.zoom),
          };
          moved = true;
        }
      } else if (autoPanRef.current) {
        // Gentle continuous sideways drift like the reference video!
        camRef.current = {
          ...camRef.current,
          lon: wrapLon(camRef.current.lon + 9.5 * dt),
        };
        moved = true;
      } else if (velRef.current.vx !== 0 || velRef.current.vy !== 0) {
        const { worldWidth, worldHeight } = getWorldDimensions(sizeRef.current, camRef.current.zoom);
        const deltaLon = (-velRef.current.vx * dt / worldWidth) * 360;
        const centerV = lonLatToUV(0, camRef.current.lat).v;
        const nextV = Math.max(0, Math.min(1, centerV - (velRef.current.vy * dt) / worldHeight));
        const nextLat = clampCenterLat(uvToLonLat(0.5, nextV).lat, camRef.current.zoom);
        camRef.current = {
          ...camRef.current,
          lon: wrapLon(camRef.current.lon + deltaLon),
          lat: nextLat,
        };
        velRef.current = dampVelocity(velRef.current.vx, velRef.current.vy, dt, 5.2);
        moved = true;
        if (velRef.current.vx === 0 && velRef.current.vy === 0) {
          onCameraReadoutRef.current({ ...camRef.current });
        }
      }

      if (moved || needsRenderRef.current) {
        needsRenderRef.current = false;
        drawFrame();
        syncDataAttrs(camRef.current);
        if (moved && now - lastReadoutRef.current > 90) {
          lastReadoutRef.current = now;
          onCameraReadoutRef.current({ ...camRef.current });
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Keyboard navigation: hold or tap ArrowLeft/ArrowRight or A/D to glide sideways,
  // ArrowUp/ArrowDown or W/S to pan vertically, +/- to zoom, Esc to clear selection.
  useEffect(() => {
    const mapDir = (key: string): string | null => {
      if (key === 'ArrowLeft' || key === 'a' || key === 'A') return 'left';
      if (key === 'ArrowRight' || key === 'd' || key === 'D') return 'right';
      if (key === 'ArrowUp' || key === 'w' || key === 'W') return 'up';
      if (key === 'ArrowDown' || key === 's' || key === 'S') return 'down';
      return null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }

      const dir = mapDir(e.key);
      if (dir) {
        e.preventDefault();
        if (autoPanRef.current) onStopAutoPanRef.current();
        if (previewActiveRef.current) onStopPreviewRef.current();
        animTargetRef.current = null;

        // Seed smooth velocity on initial press so taps glide cleanly with inertia.
        if (!e.repeat && !heldKeysRef.current.has(dir)) {
          const { worldWidth, worldHeight } = getWorldDimensions(sizeRef.current, camRef.current.zoom);
          const impulseLon = 28 / Math.max(1, camRef.current.zoom * 0.72);
          const impulseLat = 18 / Math.max(1, camRef.current.zoom * 0.72);
          if (dir === 'left') {
            velRef.current = { vx: (impulseLon / 360) * worldWidth * 1.4, vy: velRef.current.vy };
          } else if (dir === 'right') {
            velRef.current = { vx: -(impulseLon / 360) * worldWidth * 1.4, vy: velRef.current.vy };
          } else if (dir === 'up') {
            velRef.current = { vx: velRef.current.vx, vy: (impulseLat / 180) * worldHeight * 1.4 };
          } else if (dir === 'down') {
            velRef.current = { vx: velRef.current.vx, vy: -(impulseLat / 180) * worldHeight * 1.4 };
          }
          needsRenderRef.current = true;
        }
        heldKeysRef.current.add(dir);
        return;
      }

      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        const nextZoom = clampZoom(camRef.current.zoom * 1.25);
        camRef.current = {
          ...camRef.current,
          zoom: nextZoom,
          lat: clampCenterLat(camRef.current.lat, nextZoom),
        };
        needsRenderRef.current = true;
        onCameraReadoutRef.current({ ...camRef.current });
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        const nextZoom = clampZoom(camRef.current.zoom / 1.25);
        camRef.current = {
          ...camRef.current,
          zoom: nextZoom,
          lat: clampCenterLat(camRef.current.lat, nextZoom),
        };
        needsRenderRef.current = true;
        onCameraReadoutRef.current({ ...camRef.current });
      } else if (e.key === 'Escape') {
        onSelectCountryRef.current(null);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const dir = mapDir(e.key);
      if (dir) {
        heldKeysRef.current.delete(dir);
        onCameraReadoutRef.current({ ...camRef.current });
      }
    };

    const onBlur = () => {
      heldKeysRef.current.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Pointer drag, pinch zoom, hover lookup, click select, wheel zoom.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let dragging = false;
    let dragMoved = false;
    let downX = 0;
    let downY = 0;
    let lastX = 0;
    let lastY = 0;
    let lastTime = 0;
    let activePointers = new Map<number, { x: number; y: number }>();
    let lastPinchDist = 0;

    const getLocal = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      return { x: clientX - rect.left, y: clientY - rect.top };
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      canvas.setPointerCapture(e.pointerId);
      const pt = getLocal(e.clientX, e.clientY);
      activePointers.set(e.pointerId, pt);

      if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        dragging = false;
        return;
      }

      dragging = true;
      dragMoved = false;
      downX = pt.x;
      downY = pt.y;
      lastX = pt.x;
      lastY = pt.y;
      lastTime = performance.now();
      velRef.current = { vx: 0, vy: 0 };
      animTargetRef.current = null;
      if (autoPanRef.current) onStopAutoPanRef.current();
      if (previewActiveRef.current) onStopPreviewRef.current();
      setIsDragging(true);
    };

    const onPointerMove = (e: PointerEvent) => {
      const pt = getLocal(e.clientX, e.clientY);

      if (activePointers.has(e.pointerId)) {
        activePointers.set(e.pointerId, pt);
      }

      // Pinch zoom for touch devices
      if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (lastPinchDist > 8) {
          const factor = dist / lastPinchDist;
          const nextZoom = clampZoom(camRef.current.zoom * factor);
          camRef.current = {
            ...camRef.current,
            zoom: nextZoom,
            lat: clampCenterLat(camRef.current.lat, nextZoom),
          };
          needsRenderRef.current = true;
        }
        lastPinchDist = dist;
        return;
      }

      if (dragging) {
        const dx = pt.x - lastX;
        const dy = pt.y - lastY;
        const now = performance.now();
        const dt = Math.max(0.008, (now - lastTime) / 1000);

        if (Math.hypot(pt.x - downX, pt.y - downY) > 4) {
          dragMoved = true;
        }

        const { worldWidth, worldHeight } = getWorldDimensions(sizeRef.current, camRef.current.zoom);
        const deltaLon = (-dx / worldWidth) * 360;
        const centerV = lonLatToUV(0, camRef.current.lat).v;
        const nextV = Math.max(0, Math.min(1, centerV - dy / worldHeight));
        const nextLat = clampCenterLat(uvToLonLat(0.5, nextV).lat, camRef.current.zoom);

        camRef.current = {
          ...camRef.current,
          lon: wrapLon(camRef.current.lon + deltaLon),
          lat: nextLat,
        };

        // Smoothed instantaneous velocity for silky inertia release
        velRef.current = {
          vx: velRef.current.vx * 0.35 + (dx / dt) * 0.65,
          vy: velRef.current.vy * 0.35 + (dy / dt) * 0.65,
        };

        lastX = pt.x;
        lastY = pt.y;
        lastTime = now;
        needsRenderRef.current = true;
        setHoverInfo(null);
        return;
      }

      // Hover country detection (mouse only)
      if (e.pointerType === 'mouse' && assetsRef.current) {
        const { lon, lat } = screenToLonLat(pt.x, pt.y, camRef.current, sizeRef.current);
        hoverLonLatRef.current = { lon, lat };
        if (isDrawingRef.current && jointsRef.current.length > 0 && !previewActiveRef.current) {
          needsRenderRef.current = true;
        }
        const hit = findCountryAtLonLat(lon, lat, assetsRef.current.data);
        if (hit?.id !== hoveredRef.current?.id) {
          hoveredRef.current = hit;
          needsRenderRef.current = true;
        }
        if (hit) {
          setHoverInfo({ name: hit.name, x: pt.x, y: pt.y });
        } else {
          setHoverInfo(null);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }

      if (dragging) {
        dragging = false;
        setIsDragging(false);
        const ageMs = performance.now() - lastTime;
        if (ageMs > 90) {
          velRef.current = { vx: 0, vy: 0 };
        }
        // Clamp fling speed so map glides smoothly rather than jumping wildly.
        const maxSpeed = 1600;
        const speed = Math.hypot(velRef.current.vx, velRef.current.vy);
        if (speed > maxSpeed) {
          const s = maxSpeed / speed;
          velRef.current = { vx: velRef.current.vx * s, vy: velRef.current.vy * s };
        }

        if (!dragMoved && assetsRef.current) {
          const pt = getLocal(e.clientX, e.clientY);
          const { lon, lat } = screenToLonLat(pt.x, pt.y, camRef.current, sizeRef.current);
          const hit = findCountryAtLonLat(lon, lat, assetsRef.current.data);
          if (!previewActiveRef.current && editModeRef.current === 'draw') {
            onAddJointRef.current({ lon, lat, countryName: hit?.name });
          } else if (!previewActiveRef.current && editModeRef.current === 'final-country') {
            if (hit) onToggleFinalRef.current(hit);
          } else {
            onSelectCountryRef.current(hit);
          }
          needsRenderRef.current = true;
        } else {
          onCameraReadoutRef.current({ ...camRef.current });
        }
      }
    };

    const onPointerLeave = () => {
      hoverLonLatRef.current = null;
      if (hoveredRef.current) {
        hoveredRef.current = null;
        needsRenderRef.current = true;
      } else if (isDrawingRef.current) {
        needsRenderRef.current = true;
      }
      setHoverInfo(null);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (autoPanRef.current) onStopAutoPanRef.current();
      animTargetRef.current = null;
      velRef.current = { vx: 0, vy: 0 };

      // Allow horizontal wheel / trackpad swipe to pan sideways effortlessly!
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.15) {
        const { worldWidth } = getWorldDimensions(sizeRef.current, camRef.current.zoom);
        const deltaLon = (e.deltaX / worldWidth) * 360;
        camRef.current = {
          ...camRef.current,
          lon: wrapLon(camRef.current.lon + deltaLon),
        };
        needsRenderRef.current = true;
        onCameraReadoutRef.current({ ...camRef.current });
        return;
      }

      const pt = getLocal(e.clientX, e.clientY);
      const before = screenToLonLat(pt.x, pt.y, camRef.current, sizeRef.current);
      const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      const nextZoom = clampZoom(camRef.current.zoom * factor);

      // Keep cursor point anchored while zooming
      const { worldWidth: nw, worldHeight: nh } = getWorldDimensions(sizeRef.current, nextZoom);
      const beforeUV = lonLatToUV(before.lon, before.lat);
      const nextU = beforeUV.u - (pt.x - sizeRef.current / 2) / nw;
      const nextV = beforeUV.v - (pt.y - sizeRef.current / 2) / nh;
      const nextCenter = uvToLonLat(nextU, nextV);
      camRef.current = {
        lon: nextCenter.lon,
        lat: clampCenterLat(nextCenter.lat, nextZoom),
        zoom: nextZoom,
      };
      needsRenderRef.current = true;
      onCameraReadoutRef.current({ ...camRef.current });
    };

    const onDoubleClick = (e: MouseEvent) => {
      if (!assetsRef.current) return;
      const pt = getLocal(e.clientX, e.clientY);
      const { lon, lat } = screenToLonLat(pt.x, pt.y, camRef.current, sizeRef.current);
      const hit = findCountryAtLonLat(lon, lat, assetsRef.current.data);
      const from = { ...camRef.current };
      let to: CameraState;
      if (hit && hit.area < 0.45) {
        to = fitBoundsToCamera(hit.bounds, sizeRef.current, 0.72);
        onSelectCountryRef.current(hit);
      } else {
        const nextZoom = clampZoom(from.zoom * 1.6);
        to = { lon, lat: clampCenterLat(lat, nextZoom), zoom: nextZoom };
      }
      animTargetRef.current = { from, to, startMs: performance.now(), durationMs: 420 };
      needsRenderRef.current = true;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('dblclick', onDoubleClick);

    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('dblclick', onDoubleClick);
    };
  }, []);

  // Clamp tooltip cleanly inside the square viewport.
  const tooltipX = hoverInfo ? Math.min(Math.max(hoverInfo.x + 12, 10), sizeRef.current - 140) : 0;
  const tooltipY = hoverInfo ? Math.max(hoverInfo.y - 34, 10) : 0;

  // Determine bold video text overlay shown during Preview / Edit Preview
  const showOverlay =
    overlayConfig.enabled &&
    (previewActive || editMode === 'edit-preview') &&
    (overlayConfig.headline.trim().length > 0 || overlayConfig.subtitle.trim().length > 0);

  const posClass =
    overlayConfig.position === 'center'
      ? 'inset-y-0 flex items-center justify-center'
      : overlayConfig.position === 'bottom'
      ? 'bottom-6 sm:bottom-8'
      : 'top-6 sm:top-8';

  const headlineSizeClass =
    overlayConfig.size === 'lg'
      ? 'text-3xl sm:text-5xl'
      : overlayConfig.size === 'sm'
      ? 'text-xl sm:text-2xl'
      : 'text-2xl sm:text-4xl';

  const subtitleSizeClass =
    overlayConfig.size === 'lg'
      ? 'text-base sm:text-xl'
      : overlayConfig.size === 'sm'
      ? 'text-xs sm:text-sm'
      : 'text-sm sm:text-lg';

  return (
    <div
      ref={containerRef}
      data-testid="square-map-stage"
      data-ready={isReady ? 'true' : 'false'}
      className="relative w-full aspect-square overflow-hidden bg-[#03131b] shadow-[0_24px_80px_rgba(0,0,0,0.68)] ring-1 ring-white/10 select-none"
    >
      <canvas
        ref={canvasRef}
        data-testid="world-map-canvas"
        aria-label="Interactive 1:1 square world relief map. Drag sideways or use arrow keys to pan seamlessly around the globe, scroll to zoom, and click a country to highlight it."
        className={`block w-full h-full touch-none ${
          isDragging
            ? 'cursor-grabbing'
            : (editMode === 'draw' || editMode === 'final-country') && !previewActive
            ? 'cursor-crosshair'
            : 'cursor-grab'
        }`}
      />

      {/* Signature square radial vignette matching the video */}
      {layers.showVignette && (
        <div
          aria-hidden="true"
          className="map-vignette pointer-events-none absolute inset-0"
        />
      )}

      {/* Bold video-style editable text overlay (matching GTA_6 & Famous songs videos) */}
      {showOverlay && (
        <div
          data-testid="preview-text-overlay"
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-4 z-10 flex flex-col items-center text-center gap-1 ${posClass}`}
        >
          {overlayConfig.headline.trim().length > 0 && (
            <div
              className={`font-display font-black uppercase tracking-tight leading-[1.02] ${headlineSizeClass}`}
              style={{
                color: overlayConfig.headlineColor,
                WebkitTextStroke: '2px rgba(4, 8, 12, 0.92)',
                paintOrder: 'stroke fill',
                textShadow:
                  '0 3px 0 rgba(0,0,0,0.85), 0 6px 20px rgba(0,0,0,0.75)',
              }}
            >
              {overlayConfig.headline}
            </div>
          )}
          {overlayConfig.subtitle.trim().length > 0 && (
            <div
              className={`font-display font-extrabold tracking-wide leading-tight ${subtitleSizeClass}`}
              style={{
                color: overlayConfig.subtitleColor,
                WebkitTextStroke: '1.4px rgba(4, 8, 12, 0.92)',
                paintOrder: 'stroke fill',
                textShadow:
                  '0 2px 0 rgba(0,0,0,0.85), 0 4px 14px rgba(0,0,0,0.75)',
              }}
            >
              {overlayConfig.subtitle}
            </div>
          )}
        </div>
      )}

      {/* Subtle loading state while procedural relief raster generates */}
      {!isReady && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-[#03131b] text-slate-300">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-teal-400/25 border-t-teal-300" />
          <p className="mt-3 text-sm tracking-wide text-slate-300/90">
            Rendering relief map...
          </p>
        </div>
      )}

      {/* Minimal hover country label */}
      {hoverInfo && !isDragging && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded bg-[#071117]/88 px-2.5 py-1 text-xs font-medium text-slate-100 shadow-lg ring-1 ring-white/15 backdrop-blur-sm"
          style={{
            transform: `translate3d(${tooltipX}px, ${tooltipY}px, 0)`,
          }}
        >
          {hoverInfo.name}
        </div>
      )}
    </div>
  );
}
