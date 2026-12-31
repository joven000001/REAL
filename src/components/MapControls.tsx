import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crosshair,
  Eye,
  EyeOff,
  Film,
  Flag,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Route,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { MAP_PRESETS, MapPreset } from '../map/mapPresets';
import { CameraState, formatCoords } from '../map/geoMath';
import { FlagThumb } from './FlagThumb';
import {
  MAX_SEGMENT_DURATION_SEC,
  MIN_SEGMENT_DURATION_SEC,
  PathJoint,
  formatDurationLabel,
  getTotalDurationSec,
} from '../map/pathMath';
import {
  EditMode,
  FlaggedCountryEntry,
  OverlayPosition,
  OverlaySize,
  PreviewOverlayConfig,
  TEXT_COLOR_SWATCHES,
} from '../map/showcaseTypes';
import type { CountryInfo } from '../map/worldData';
import type { MapLayerOptions } from './SquareMapCanvas';

interface MapControlsProps {
  camera: CameraState;
  autoPan: boolean;
  onToggleAutoPan: () => void;
  onPanSideways: (deltaLon: number) => void;
  onZoomStep: (factor: number) => void;
  onResetView: () => void;
  onSelectPreset: (preset: MapPreset) => void;
  activePresetId: string | null;
  layers: MapLayerOptions;
  onToggleLayer: (key: keyof MapLayerOptions) => void;
  selectedCountry: CountryInfo | null;
  onFocusSelected: () => void;
  onClearSelected: () => void;
  editMode: EditMode;
  onSetEditMode: (mode: EditMode) => void;
  joints: PathJoint[];
  onUndoJoint: () => void;
  onClearPath: () => void;
  allCountries: CountryInfo[];
  finalCountries: FlaggedCountryEntry[];
  finalHoldSec: number;
  hideFlagOnNext: boolean;
  onToggleFinalCountry: (country: CountryInfo) => void;
  onSelectAllFinalCountries: () => void;
  onUpdateFinalCountryHold: (id: string, holdSec: number) => void;
  onRemoveFinalCountry: (id: string) => void;
  onClearFinalCountries: () => void;
  onChangeFinalHoldSec: (sec: number) => void;
  onToggleHideFlagOnNext: () => void;
  overlayConfig: PreviewOverlayConfig;
  onUpdateOverlay: (patch: Partial<PreviewOverlayConfig>) => void;
  segmentDurationSec: number;
  onChangeDuration: (sec: number) => void;
  previewActive: boolean;
  previewPlaying: boolean;
  previewProgress: number;
  previewTotalSec: number;
  previewJointCount: number;
  previewRouteSummary: string;
  onStartPreview: (source?: 'auto' | 'path' | 'final') => void;
  onTogglePreviewPlay: () => void;
  onRestartPreview: () => void;
  onSeekPreview: (progress: number) => void;
  onExitPreview: () => void;
}

export function MapControls({
  camera,
  autoPan,
  onToggleAutoPan,
  onPanSideways,
  onZoomStep,
  onResetView,
  onSelectPreset,
  activePresetId,
  layers,
  onToggleLayer,
  selectedCountry,
  onFocusSelected,
  onClearSelected,
  editMode,
  onSetEditMode,
  joints,
  onUndoJoint,
  onClearPath,
  allCountries,
  finalCountries,
  finalHoldSec,
  hideFlagOnNext,
  onToggleFinalCountry,
  onSelectAllFinalCountries,
  onUpdateFinalCountryHold,
  onRemoveFinalCountry,
  onClearFinalCountries,
  onChangeFinalHoldSec,
  onToggleHideFlagOnNext,
  overlayConfig,
  onUpdateOverlay,
  segmentDurationSec,
  onChangeDuration,
  previewActive,
  previewPlaying,
  previewProgress,
  previewTotalSec,
  previewJointCount,
  previewRouteSummary,
  onStartPreview,
  onTogglePreviewPlay,
  onRestartPreview,
  onSeekPreview,
  onExitPreview,
}: MapControlsProps) {
  const coords = formatCoords(camera.lon, camera.lat);
  const [editOpen, setEditOpen] = useState(false);
  const [countryQuery, setCountryQuery] = useState('');
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const finalIdSet = useMemo(
    () => new Set(finalCountries.map((e) => e.id)),
    [finalCountries]
  );

  const allCountriesSorted = useMemo(
    () => [...allCountries].sort((a, b) => a.name.localeCompare(b.name)),
    [allCountries]
  );

  const filteredCountries = useMemo(() => {
    const q = countryQuery.trim().toLowerCase();
    if (!q) return allCountriesSorted;
    return allCountriesSorted.filter((c) => c.name.toLowerCase().includes(q));
  }, [allCountriesSorted, countryQuery]);

  const canPreviewPath = joints.length >= 2;
  const canPreviewFinal = finalCountries.length >= 2;
  const canPreview =
    canPreviewPath ||
    canPreviewFinal ||
    (joints.length >= 1 && finalCountries.length >= 1);

  const totalSec = previewActive
    ? previewTotalSec
    : canPreviewPath
    ? getTotalDurationSec(joints.length + finalCountries.length, segmentDurationSec)
    : getTotalDurationSec(finalCountries.length, segmentDurationSec);
  const elapsedSec = totalSec * previewProgress;

  // Close Edit dropdown on outside click or Escape key.
  useEffect(() => {
    if (!editOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setEditOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [editOpen]);

  const routeSummary = previewActive
    ? previewRouteSummary
    : joints.length === 0
    ? 'No joints yet'
    : joints
        .map((j, i) => j.countryName || `Joint ${i + 1}`)
        .join(' → ');

  const isEditHighlighted = editOpen || editMode !== 'explore' || previewActive;

  return (
    <div className="w-full flex flex-col gap-2.5">
      {/* Primary motion, zoom, & bottom Edit dropdown bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Sideways pan controls */}
        <div
          className="inline-flex items-center rounded-md bg-white/[0.04] p-0.5 ring-1 ring-white/10"
          role="group"
          aria-label="Sideways panning controls"
        >
          <button
            type="button"
            onClick={() => onPanSideways(-36)}
            aria-label="Pan map left (west)"
            title="Pan west"
            className="inline-flex h-9 w-9 items-center justify-center rounded text-slate-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onToggleAutoPan}
            aria-pressed={autoPan}
            aria-label={autoPan ? 'Pause sideways auto-pan' : 'Start sideways auto-pan'}
            className={`inline-flex h-9 items-center gap-1.5 rounded px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
              autoPan
                ? 'bg-teal-500/20 text-teal-200 ring-1 ring-teal-400/40'
                : 'text-slate-200 hover:bg-white/10 hover:text-white'
            }`}
          >
            {autoPan ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{autoPan ? 'Stop' : 'Auto-pan'}</span>
          </button>
          <button
            type="button"
            onClick={() => onPanSideways(36)}
            aria-label="Pan map right (east)"
            title="Pan east"
            className="inline-flex h-9 w-9 items-center justify-center rounded text-slate-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* Center coordinate & zoom readout */}
        <div
          className="hidden md:flex items-center gap-2 text-xs text-slate-400 font-mono-tabular"
          aria-live="polite"
        >
          <span>{coords.latText}</span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span>{coords.lonText}</span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span className="text-slate-300">{camera.zoom.toFixed(1)}×</span>
        </div>

        {/* Right group: Edit dropdown + Zoom controls */}
        <div className="flex items-center gap-2">
          <div ref={dropdownRef} className="relative">
            <button
              type="button"
              onClick={() => setEditOpen((o) => !o)}
              aria-haspopup="menu"
              aria-expanded={editOpen}
              aria-label="Edit path and preview menu"
              className={`inline-flex h-10 items-center gap-1.5 rounded-md px-3 text-xs font-medium whitespace-nowrap shrink-0 ring-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                isEditHighlighted
                  ? 'bg-teal-500/20 text-teal-100 ring-teal-400/50'
                  : 'bg-white/[0.06] text-slate-100 ring-white/15 hover:bg-white/[0.1]'
              }`}
            >
              <span>Edit</span>
              {editOpen ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>

            {editOpen && (
              <div
                role="menu"
                aria-label="Edit menu"
                className="absolute left-0 sm:left-auto sm:right-0 bottom-full mb-2 w-72 rounded-lg bg-[#0d151a] p-2 shadow-[0_18px_50px_rgba(0,0,0,0.75)] ring-1 ring-white/15 z-30 flex flex-col gap-1"
              >
                {/* 1. Draw path */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onSetEditMode(editMode === 'draw' ? 'explore' : 'draw');
                    setEditOpen(false);
                  }}
                  className={`w-full flex items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                    editMode === 'draw'
                      ? 'bg-teal-500/20 text-teal-100'
                      : 'text-slate-100 hover:bg-white/[0.07]'
                  }`}
                >
                  <Route className="h-4 w-4 mt-0.5 shrink-0 text-teal-300" />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold">
                      {editMode === 'draw' ? 'Finish drawing path' : 'Draw path'}
                    </span>
                    <span className="block text-[11px] text-slate-400 leading-snug mt-0.5">
                      Click dots on the map to connect lines
                    </span>
                  </span>
                </button>

                {/* 2. Preview */}
                <button
                  type="button"
                  role="menuitem"
                  disabled={!canPreview}
                  onClick={() => {
                    if (!canPreview) return;
                    onStartPreview('auto');
                    setEditOpen(false);
                  }}
                  className={`w-full flex items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                    canPreview
                      ? previewActive
                        ? 'bg-amber-500/15 text-amber-100'
                        : 'text-slate-100 hover:bg-white/[0.07]'
                      : 'text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <Film
                    className={`h-4 w-4 mt-0.5 shrink-0 ${
                      canPreview ? 'text-amber-300' : 'text-slate-600'
                    }`}
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold">Preview</span>
                    <span className="block text-[11px] text-slate-400 leading-snug mt-0.5">
                      {canPreview
                        ? `Play camera (${previewJointCount >= 2 ? formatDurationLabel(totalSec) : 'ready'})`
                        : 'Add 2+ joints or countries first'}
                    </span>
                  </span>
                </button>

                {/* 3. Edit preview (text, colors, subtle drift) */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onSetEditMode(editMode === 'edit-preview' ? 'explore' : 'edit-preview');
                    setEditOpen(false);
                  }}
                  className={`w-full flex items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                    editMode === 'edit-preview'
                      ? 'bg-sky-500/20 text-sky-100'
                      : 'text-slate-100 hover:bg-white/[0.07]'
                  }`}
                >
                  <Type className="h-4 w-4 mt-0.5 shrink-0 text-sky-300" />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold">Edit preview</span>
                    <span className="block text-[11px] text-slate-400 leading-snug mt-0.5">
                      Add headline text, colors & subtle motion
                    </span>
                  </span>
                </button>

                {/* 4. Final country (multi-select embossed flags + disappear-on-next toggle + stay time) */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onSetEditMode(editMode === 'final-country' ? 'explore' : 'final-country');
                    setEditOpen(false);
                  }}
                  className={`w-full flex items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                    editMode === 'final-country'
                      ? 'bg-violet-500/20 text-violet-100'
                      : 'text-slate-100 hover:bg-white/[0.07]'
                  }`}
                >
                  <Sparkles className="h-4 w-4 mt-0.5 shrink-0 text-violet-300" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between text-xs font-semibold">
                      <span>Final country</span>
                      {finalCountries.length === 1 && (
                        <span className="text-[10px] text-violet-300 truncate max-w-[90px]">
                          {finalCountries[0].name}
                        </span>
                      )}
                      {finalCountries.length > 1 && (
                        <span className="text-[10px] font-mono-tabular text-violet-300">
                          {finalCountries.length} selected
                        </span>
                      )}
                    </span>
                    <span className="block text-[11px] text-slate-400 leading-snug mt-0.5">
                      Select multiple flags & disappear option
                    </span>
                  </span>
                </button>

                {/* Duration control inside dropdown */}
                <div className="mt-1 pt-2 px-2.5 pb-1.5 border-t border-white/10">
                  <div className="flex items-center justify-between text-[11px] mb-1.5">
                    <label
                      htmlFor="edit-duration-slider"
                      className="text-slate-300 font-medium"
                    >
                      Travel per leg
                    </label>
                    <span className="font-mono-tabular text-teal-200">
                      {formatDurationLabel(segmentDurationSec)}
                    </span>
                  </div>
                  <input
                    id="edit-duration-slider"
                    type="range"
                    min={MIN_SEGMENT_DURATION_SEC}
                    max={MAX_SEGMENT_DURATION_SEC}
                    step={0.5}
                    value={segmentDurationSec}
                    onChange={(e) => onChangeDuration(Number(e.target.value))}
                    className="w-full h-1.5 accent-teal-400 bg-white/10 rounded cursor-pointer"
                  />
                </div>

                {/* Quick path cleanup actions when joints exist */}
                {joints.length > 0 && (
                  <div className="flex items-center justify-between gap-1 pt-1.5 mt-0.5 border-t border-white/10 px-1">
                    <button
                      type="button"
                      onClick={onUndoJoint}
                      className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded px-2 text-xs text-slate-300 hover:bg-white/[0.08] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      <span>Undo joint</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClearPath();
                        setEditOpen(false);
                      }}
                      className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded px-2 text-xs text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Clear path</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Zoom controls */}
          <div
            className="inline-flex items-center rounded-md bg-white/[0.04] p-0.5 ring-1 ring-white/10"
            role="group"
            aria-label="Zoom controls"
          >
            <button
              type="button"
              onClick={() => onZoomStep(1 / 1.35)}
              aria-label="Zoom out"
              title="Zoom out"
              className="inline-flex h-9 w-9 items-center justify-center rounded text-slate-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onResetView}
              aria-label="Reset view to Eurasia"
              title="Reset view"
              className="inline-flex h-9 items-center gap-1.5 rounded px-2.5 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              onClick={() => onZoomStep(1.35)}
              aria-label="Zoom in"
              title="Zoom in"
              className="inline-flex h-9 w-9 items-center justify-center rounded text-slate-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Active Preview Video Playback Bar */}
      {previewActive && (
        <div
          role="region"
          aria-label="Path preview player"
          className="flex flex-col gap-2 border-y border-teal-400/25 bg-teal-950/25 py-2 px-3 rounded-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={onTogglePreviewPlay}
                aria-label={previewPlaying ? 'Pause preview' : 'Play preview'}
                className="inline-flex h-8 w-8 items-center justify-center rounded bg-teal-500/25 text-teal-100 ring-1 ring-teal-400/40 hover:bg-teal-500/35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
              >
                {previewPlaying ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={onRestartPreview}
                aria-label="Restart preview from first joint"
                title="Restart preview"
                className="inline-flex h-8 w-8 items-center justify-center rounded text-slate-300 hover:bg-white/10 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <span className="font-medium text-white truncate max-w-[180px] sm:max-w-[260px]">
                {routeSummary}
              </span>
            </div>

            <div className="flex items-center gap-2.5 text-xs shrink-0">
              <button
                type="button"
                aria-pressed={overlayConfig.driftEnabled}
                onClick={() => onUpdateOverlay({ driftEnabled: !overlayConfig.driftEnabled })}
                className={`inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors ${
                  overlayConfig.driftEnabled
                    ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/40'
                    : 'text-slate-400 hover:bg-white/10 hover:text-white'
                }`}
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span>Drift</span>
              </button>
              {finalCountries.length > 0 && (
                <button
                  type="button"
                  aria-pressed={hideFlagOnNext}
                  aria-label="Toggle flag disappear on next country"
                  onClick={onToggleHideFlagOnNext}
                  title={
                    hideFlagOnNext
                      ? 'Flag disappears when going to the next country'
                      : 'Flags stay visible on the map'
                  }
                  className={`inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors ${
                    hideFlagOnNext
                      ? 'bg-violet-500/25 text-violet-100 ring-1 ring-violet-400/50'
                      : 'text-slate-400 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {hideFlagOnNext ? (
                    <EyeOff className="h-3 w-3" />
                  ) : (
                    <Eye className="h-3 w-3" />
                  )}
                  <span>{hideFlagOnNext ? 'Disappear ON' : 'Disappear OFF'}</span>
                </button>
              )}
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="preview-duration-slider"
                  className="text-slate-400 whitespace-nowrap"
                >
                  Travel
                </label>
                <input
                  id="preview-duration-slider"
                  type="range"
                  min={MIN_SEGMENT_DURATION_SEC}
                  max={MAX_SEGMENT_DURATION_SEC}
                  step={0.5}
                  value={segmentDurationSec}
                  onChange={(e) => onChangeDuration(Number(e.target.value))}
                  className="w-16 sm:w-20 h-1.5 accent-teal-400 bg-white/15 rounded cursor-pointer"
                />
                <span className="font-mono-tabular text-teal-200 w-8 text-right">
                  {formatDurationLabel(segmentDurationSec)}
                </span>
              </div>
              <button
                type="button"
                onClick={onExitPreview}
                aria-label="Exit preview"
                className="inline-flex h-8 items-center gap-1 rounded px-2 text-xs text-slate-300 hover:bg-white/10 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
              >
                <X className="h-3.5 w-3.5" />
                <span>Exit</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <input
              type="range"
              aria-label="Preview timeline"
              min={0}
              max={1}
              step={0.005}
              value={previewProgress}
              onChange={(e) => onSeekPreview(Number(e.target.value))}
              className="w-full h-1.5 accent-teal-300 bg-white/15 rounded cursor-pointer"
            />
            <span className="font-mono-tabular text-[11px] text-slate-300 whitespace-nowrap shrink-0">
              {elapsedSec.toFixed(1)}s / {totalSec.toFixed(1)}s
            </span>
          </div>
        </div>
      )}

      {/* Active Draw Path Bar */}
      {!previewActive && editMode === 'draw' && (
        <div
          role="region"
          aria-label="Path editor bar"
          className="flex flex-wrap items-center justify-between gap-2 border-y border-teal-400/25 bg-teal-950/20 py-2 px-3 rounded-md text-xs"
        >
          <div className="min-w-0 flex items-center gap-2">
            <span className="font-medium text-teal-200 whitespace-nowrap">
              {joints.length === 0
                ? 'Click map to place joint 1'
                : `Joint ${joints.length + 1} next`}
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="text-slate-300 truncate max-w-[200px] sm:max-w-[280px]">
              {routeSummary}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {joints.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={onUndoJoint}
                  aria-label="Undo last joint"
                  className="inline-flex h-8 items-center gap-1 rounded px-2 text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  <span>Undo</span>
                </button>
                <button
                  type="button"
                  onClick={onClearPath}
                  aria-label="Clear path"
                  className="inline-flex h-8 items-center gap-1 rounded px-2 text-rose-300 hover:bg-rose-500/15 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear</span>
                </button>
              </>
            )}
            {canPreviewPath && (
              <button
                type="button"
                onClick={() => onStartPreview('path')}
                className="inline-flex h-8 items-center gap-1 rounded bg-amber-500/20 px-2.5 text-amber-100 font-medium ring-1 ring-amber-400/35 hover:bg-amber-500/30 transition-colors"
              >
                <Play className="h-3 w-3" />
                <span>Preview</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onSetEditMode('explore')}
              className="inline-flex h-8 items-center rounded px-2.5 text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Separate Country selection panel removed and merged into Final country below */}

      {/* Active Edit Preview Panel (editable bold video text, colors, size, position, micro-drift!) */}
      {!previewActive && editMode === 'edit-preview' && (
        <div
          role="region"
          aria-label="Edit preview text panel"
          className="flex flex-col gap-2.5 border-y border-sky-400/30 bg-sky-950/20 py-2.5 px-3 rounded-md text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Type className="h-3.5 w-3.5 text-sky-300" />
              <span className="font-semibold text-sky-100">Edit preview</span>
              <span className="hidden sm:inline text-slate-400">
                Add bold text & colors on top of the map video
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-pressed={overlayConfig.driftEnabled}
                onClick={() => onUpdateOverlay({ driftEnabled: !overlayConfig.driftEnabled })}
                className={`inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors ${
                  overlayConfig.driftEnabled
                    ? 'bg-sky-500/25 text-sky-100 ring-1 ring-sky-400/40'
                    : 'text-slate-400 hover:bg-white/10'
                }`}
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span>Micro-drift {overlayConfig.driftEnabled ? 'ON' : 'OFF'}</span>
              </button>
              <button
                type="button"
                onClick={() => onSetEditMode('explore')}
                className="inline-flex h-7 items-center rounded px-2.5 text-slate-200 hover:bg-white/10"
              >
                Done
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* Headline input + color */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="overlay-headline" className="text-[11px] text-slate-300 font-medium">
                Headline text
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="overlay-headline"
                  type="text"
                  placeholder="e.g. CANADA"
                  value={overlayConfig.headline}
                  onChange={(e) => onUpdateOverlay({ headline: e.target.value })}
                  className="flex-1 min-w-0 rounded bg-black/35 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 ring-1 ring-white/15 focus:outline-none focus:ring-sky-400"
                />
                <input
                  type="color"
                  aria-label="Headline text color"
                  value={overlayConfig.headlineColor}
                  onChange={(e) => onUpdateOverlay({ headlineColor: e.target.value })}
                  className="h-7 w-7 cursor-pointer rounded bg-transparent border-0 p-0"
                />
              </div>
              <div className="flex items-center gap-1">
                {TEXT_COLOR_SWATCHES.map((sw) => (
                  <button
                    key={`hl-${sw.value}`}
                    type="button"
                    aria-label={`Set headline color to ${sw.label}`}
                    onClick={() => onUpdateOverlay({ headlineColor: sw.value })}
                    className={`h-4 w-4 rounded-full ring-1 transition-transform hover:scale-110 ${
                      overlayConfig.headlineColor === sw.value
                        ? 'ring-2 ring-white scale-110'
                        : 'ring-white/30'
                    }`}
                    style={{ backgroundColor: sw.value }}
                  />
                ))}
              </div>
            </div>

            {/* Subtitle input + color */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="overlay-subtitle" className="text-[11px] text-slate-300 font-medium">
                Subtitle text
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="overlay-subtitle"
                  type="text"
                  placeholder="e.g. 2,280,000 COPIES"
                  value={overlayConfig.subtitle}
                  onChange={(e) => onUpdateOverlay({ subtitle: e.target.value })}
                  className="flex-1 min-w-0 rounded bg-black/35 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 ring-1 ring-white/15 focus:outline-none focus:ring-sky-400"
                />
                <input
                  type="color"
                  aria-label="Subtitle text color"
                  value={overlayConfig.subtitleColor}
                  onChange={(e) => onUpdateOverlay({ subtitleColor: e.target.value })}
                  className="h-7 w-7 cursor-pointer rounded bg-transparent border-0 p-0"
                />
              </div>
              <div className="flex items-center gap-1">
                {TEXT_COLOR_SWATCHES.map((sw) => (
                  <button
                    key={`sub-${sw.value}`}
                    type="button"
                    aria-label={`Set subtitle color to ${sw.label}`}
                    onClick={() => onUpdateOverlay({ subtitleColor: sw.value })}
                    className={`h-4 w-4 rounded-full ring-1 transition-transform hover:scale-110 ${
                      overlayConfig.subtitleColor === sw.value
                        ? 'ring-2 ring-white scale-110'
                        : 'ring-white/30'
                    }`}
                    style={{ backgroundColor: sw.value }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-400">Position</span>
              {(['top', 'center', 'bottom'] as OverlayPosition[]).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => onUpdateOverlay({ position: pos })}
                  className={`rounded px-2 py-0.5 text-[11px] capitalize ${
                    overlayConfig.position === pos
                      ? 'bg-sky-500/25 text-sky-100 ring-1 ring-sky-400/40'
                      : 'text-slate-400 hover:bg-white/10'
                  }`}
                >
                  {pos}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-400">Size</span>
              {(['sm', 'md', 'lg'] as OverlaySize[]).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => onUpdateOverlay({ size: sz })}
                  className={`rounded px-2 py-0.5 text-[11px] uppercase ${
                    overlayConfig.size === sz
                      ? 'bg-sky-500/25 text-sky-100 ring-1 ring-sky-400/40'
                      : 'text-slate-400 hover:bg-white/10'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Active Final Country Bar (multi-select all 241 countries + Disappear on next toggle + stay duration) */}
      {!previewActive && editMode === 'final-country' && (
        <div
          role="region"
          aria-label="Final country selector bar"
          className="flex flex-col gap-2 border-y border-violet-400/30 bg-violet-950/20 py-2.5 px-3 rounded-md text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-violet-300" />
              <span className="font-semibold text-violet-100">Final country</span>
              <span className="text-violet-200/80 font-mono-tabular text-[11px]">
                {finalCountries.length} / {allCountries.length}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1 shrink-0">
              <button
                type="button"
                aria-pressed={hideFlagOnNext}
                onClick={onToggleHideFlagOnNext}
                title="When ON, each country flag disappears when going to the next country. When OFF, flags stay visible."
                className={`inline-flex h-7 items-center gap-1 rounded px-2.5 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 ${
                  hideFlagOnNext
                    ? 'bg-violet-500/30 text-white ring-1 ring-violet-400/70'
                    : 'bg-white/[0.06] text-slate-300 ring-1 ring-white/15 hover:bg-white/[0.12] hover:text-white'
                }`}
              >
                {hideFlagOnNext ? (
                  <EyeOff className="h-3 w-3 text-violet-200" />
                ) : (
                  <Eye className="h-3 w-3 text-slate-300" />
                )}
                <span>Disappear on next: {hideFlagOnNext ? 'ON' : 'OFF'}</span>
              </button>
              <button
                type="button"
                onClick={onSelectAllFinalCountries}
                className="inline-flex h-7 items-center gap-1 rounded bg-emerald-500/20 px-2.5 text-emerald-100 font-medium ring-1 ring-emerald-400/35 hover:bg-emerald-500/30 transition-colors"
              >
                <Flag className="h-3 w-3" />
                <span>Show all flags</span>
              </button>
              {finalCountries.length > 0 && (
                <button
                  type="button"
                  onClick={onClearFinalCountries}
                  className="inline-flex h-7 items-center gap-1 rounded px-2 text-rose-300 hover:bg-rose-500/15 transition-colors"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Clear</span>
                </button>
              )}
              {canPreviewFinal && (
                <button
                  type="button"
                  onClick={() => onStartPreview('final')}
                  className="inline-flex h-7 items-center gap-1 rounded bg-amber-500/20 px-2.5 text-amber-100 font-medium ring-1 ring-amber-400/35 hover:bg-amber-500/30 transition-colors"
                >
                  <Play className="h-3 w-3" />
                  <span>Preview</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onSetEditMode('explore')}
                className="inline-flex h-7 items-center rounded px-2.5 text-slate-200 hover:bg-white/10 transition-colors"
              >
                Done
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>
              {hideFlagOnNext
                ? 'Each country flag disappears when moving to the next country.'
                : 'Flags stay visible on the map as you move to the next country.'}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <label htmlFor="final-hold-slider" className="text-slate-300 whitespace-nowrap">
                Stay time
              </label>
              <input
                id="final-hold-slider"
                type="range"
                min={1}
                max={15}
                step={0.5}
                value={finalHoldSec}
                onChange={(e) => onChangeFinalHoldSec(Number(e.target.value))}
                className="w-20 h-1.5 accent-violet-400 bg-white/15 rounded cursor-pointer"
              />
              <span className="font-mono-tabular text-violet-200 w-8 text-right">
                {formatDurationLabel(finalHoldSec)}
              </span>
            </div>
          </div>

          {/* Search box across ALL 241 world countries */}
          <input
            type="text"
            aria-label="Search final countries"
            placeholder={`Search all ${allCountries.length} countries (click map or list to select multiple)...`}
            value={countryQuery}
            onChange={(e) => setCountryQuery(e.target.value)}
            className="w-full rounded bg-black/35 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 ring-1 ring-white/15 focus:outline-none focus:ring-violet-400"
          />

          {/* Compact selected sequence chips with order number and per-country stay times */}
          {finalCountries.length > 0 && finalCountries.length <= 12 && (
            <div className="flex flex-wrap gap-1.5" aria-label="Selected final countries">
              {finalCountries.map((entry, idx) => (
                <div
                  key={entry.id}
                  className="inline-flex items-center gap-1.5 rounded-md bg-violet-500/15 pl-1.5 pr-1 py-0.5 ring-1 ring-violet-400/40"
                >
                  <span className="text-[10px] font-mono-tabular text-violet-300 font-semibold">
                    {idx + 1}
                  </span>
                  <FlagThumb country={entry} className="h-3 w-4.5 rounded-[2px] ring-1 ring-white/20 shrink-0" />
                  <span className="font-medium text-white max-w-[100px] truncate text-[11px]">
                    {entry.name}
                  </span>
                  <div className="inline-flex items-center rounded bg-black/35 px-1 py-0.5 text-[10px] font-mono-tabular text-violet-200 gap-1">
                    <button
                      type="button"
                      aria-label={`Decrease stay time for ${entry.name}`}
                      onClick={() =>
                        onUpdateFinalCountryHold(entry.id, Math.max(0.5, entry.holdSec - 0.5))
                      }
                      className="hover:text-white px-0.5"
                    >
                      −
                    </button>
                    <span>{formatDurationLabel(entry.holdSec)}</span>
                    <button
                      type="button"
                      aria-label={`Increase stay time for ${entry.name}`}
                      onClick={() =>
                        onUpdateFinalCountryHold(entry.id, Math.min(15, entry.holdSec + 0.5))
                      }
                      className="hover:text-white px-0.5"
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${entry.name}`}
                    onClick={() => onRemoveFinalCountry(entry.id)}
                    className="text-slate-300 hover:text-rose-300 p-0.5"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Full scrollable grid of ALL 241 world countries with crisp sprite flags */}
          <div
            role="list"
            aria-label="All countries with flags"
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1 max-h-36 overflow-y-auto pr-1"
          >
            {filteredCountries.map((country) => {
              const isSelected = finalIdSet.has(country.id);
              return (
                <button
                  key={country.id}
                  type="button"
                  role="listitem"
                  aria-pressed={isSelected}
                  onClick={() => onToggleFinalCountry(country)}
                  className={`flex items-center gap-1.5 rounded px-2 py-1 text-left text-[11px] truncate [content-visibility:auto] ${
                    isSelected
                      ? 'bg-violet-500/30 text-white ring-1 ring-violet-400/70 font-medium'
                      : 'bg-white/[0.04] text-slate-300 hover:bg-white/[0.1] hover:text-white'
                  }`}
                >
                  <FlagThumb country={country} className="h-3 w-4 rounded-[1px] shrink-0 ring-1 ring-white/15" />
                  <span className="truncate">{country.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Selected country strip (when clicking a country in explore mode) */}
      {selectedCountry && editMode === 'explore' && !previewActive && (
        <div
          role="region"
          aria-label="Selected country"
          className="flex items-center justify-between gap-3 border-y border-white/10 py-2 text-sm"
        >
          <div className="min-w-0 flex items-center gap-2">
            <FlagThumb country={selectedCountry} className="h-3.5 w-5 rounded-[2px] ring-1 ring-white/20 shrink-0" />
            <span className="text-xs text-slate-400">Selected</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="font-display font-semibold text-white truncate">
              {selectedCountry.name}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onFocusSelected}
              aria-label={`Center on ${selectedCountry.name}`}
              className="inline-flex h-8 items-center gap-1.5 rounded px-2.5 text-xs font-medium text-teal-200 transition-colors hover:bg-teal-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 whitespace-nowrap"
            >
              <Crosshair className="h-3.5 w-3.5" />
              <span>Focus</span>
            </button>
            <button
              type="button"
              onClick={onClearSelected}
              aria-label={`Clear ${selectedCountry.name} selection`}
              className="inline-flex h-8 w-8 items-center justify-center rounded text-slate-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Region quick-jumps & layer toggles row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/[0.08]">
        <div
          className="flex flex-wrap items-center gap-1"
          role="group"
          aria-label="Jump to region"
        >
          {MAP_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPreset(preset)}
                className={`h-7 rounded px-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                  active
                    ? 'bg-teal-500/20 text-teal-100'
                    : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div
          className="flex items-center gap-3 text-xs shrink-0"
          role="group"
          aria-label="Map layer toggles"
        >
          {(
            [
              { key: 'showBorders', label: 'Borders' },
              { key: 'showLabels', label: 'Labels' },
              { key: 'showGraticule', label: 'Grid' },
              { key: 'showVignette', label: 'Vignette' },
            ] as const
          ).map((item) => {
            const on = layers[item.key];
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={on}
                onClick={() => onToggleLayer(item.key)}
                className={`whitespace-nowrap shrink-0 transition-colors py-0.5 border-b focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                  on
                    ? 'border-teal-400 text-slate-100 font-medium'
                    : 'border-transparent text-slate-500 hover:text-slate-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
