"use client";

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useId,
  type ChangeEvent,
} from "react";
import {
  Activity,
  Bug,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Dice5,
  Download,
  FileJson,
  Flower2,
  GripHorizontal,
  Github,
  House,
  Leaf,
  Maximize2,
  Minimize2,
  Moon,
  Mountain,
  Navigation,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Paintbrush,
  Play,
  Redo2,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  SunMedium,
  TreePine,
  Trash2,
  Undo2,
  Upload,
  Waves,
  X,
} from "lucide-react";
import { LandscapeScene } from "./scene/LandscapeScene";
import {
  BORDER_STYLES,
  CORTIZ_SKY_PRESETS,
  ENVIRONMENT_PRESETS,
  FOLIAGE_PALETTES,
  SKY_MOODS,
  TERRAIN_FINISHES,
} from "./scene/environment";
import {
  BIOME_PRESETS,
  DEFAULT_SCENE_FLAGS,
  DEFAULT_SETTINGS,
  type BiomeName,
  type BorderStyle,
  type EcologyPaintStroke,
  type FoliagePaletteName,
  type FlowerStyle,
  type GrassRenderMode,
  type GrassPresetName,
  type GrassSkyPresetName,
  type GrassWindStyle,
  type LandscapePaintMode,
  type LandscapePaintPoint,
  type LandscapePaintTarget,
  type LandscapeBrushShape,
  type SceneFlags,
  type SceneHandle,
  type StudioSettings,
  type StructureDebugView,
  type StructurePalette,
  type StructureStyle,
  type TerrainDebugView,
  type TerrainPaintMode,
  type TerrainPaintStroke,
  type TerrainRecipe,
  type TerrainSmoothing,
  type TerrainStyle,
  type TerrainFinish,
  type TreeStyle,
  type WaterPattern,
  type WaterPaintMode,
  type WaterPaintStroke,
} from "./scene/types";
import { terrainDiagnosticsAt } from "./scene/noise";
import { createSettlementPlan } from "./scene/structureGrammar";

const UberWaterInspector = lazy(() => import("./scene/water/UberWaterInspector"));

type InspectorTab = "World" | "Structures" | "Lab" | "Ecology" | "Water" | "Atmosphere" | "Diagnostics";
type GenerationSpeed = "Slow" | "Fast" | "Instant";
type PaintWorkspaceMode = "Paint" | "Move View";

interface LogEntry {
  id: number;
  time: string;
  message: string;
  category: "system" | "edit" | "export" | "scene";
}

interface PaintPanelPosition {
  x: number;
  y: number;
}

const TABS: Array<{ name: InspectorTab; icon: typeof Mountain }> = [
  { name: "World", icon: Mountain },
  { name: "Structures", icon: House },
  { name: "Lab", icon: Sparkles },
  { name: "Ecology", icon: Leaf },
  { name: "Water", icon: Waves },
  { name: "Atmosphere", icon: SunMedium },
  { name: "Diagnostics", icon: Bug },
];

const STRUCTURE_STYLES: StructureStyle[] = [
  "Off",
  "Cottage Hamlet",
  "Lakeside Villas",
  "Woodland Chapel",
  "Watchtower Outpost",
  "Mixed Village",
];

const STRUCTURE_PALETTES: StructurePalette[] = [
  "Landscape Match",
  "Warm Plaster",
  "Forest Timber",
  "Sakura Clay",
  "Alpine Stone",
];

function distinctSeed(current: number) {
  let next = Math.floor(100000 + Math.random() * 899999);
  if (next === current) next = next >= 999999 ? 100000 : next + 1;
  return next;
}

function seededSequence(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function compatiblePaintMode(
  target: LandscapePaintTarget,
  current: LandscapePaintMode,
): LandscapePaintMode {
  if (target === "Terrain") {
    return (["Raise", "Lower", "Flatten", "Smooth"] as LandscapePaintMode[]).includes(current)
      ? current
      : "Raise";
  }
  if (target === "Water") {
    return (["Add", "Deepen", "Erase"] as LandscapePaintMode[]).includes(current)
      ? current
      : "Add";
  }
  return current === "Add" || current === "Erase" ? current : "Add";
}

const BIOMES: BiomeName[] = ["Meadow", "Sakura", "Alpine", "Twilight"];
const TERRAIN_STYLES: TerrainStyle[] = ["Little Landscapes", "Infinite Terrain"];
const TERRAIN_RECIPES: TerrainRecipe[] = [
  "Original",
  "Rolling Hills",
  "Archipelago",
  "River Valley",
  "Canyon",
  "Plateau",
];
const TERRAIN_SMOOTHING: TerrainSmoothing[] = [
  "Natural",
  "Soft",
  "Preserve Ridges",
  "Cleanup Spikes",
];
const TREE_STYLES: TreeStyle[] = [
  "Branching Grove",
  "Dryad Broadleaf",
  "Structured Ash",
  "Cortiz Pines",
  "Layered Pine",
  "Spire Fir",
  "Mixed Conifers",
  "TreeGen Aspen",
  "TreeGen Cambridge Oak",
  "TreeGen Weeping Willow",
  "TreeGen Fan Palm",
  "TreeGen Balsam Fir",
];
const FLOWER_STYLES: FlowerStyle[] = ["Cortiz Crosscards", "Atlas Flower Field"];
const WATER_PATTERNS: WaterPattern[] = [
  "Little Landscapes Network",
  "Glacial Lake",
  "Lake & Outlet",
  "Meandering River",
  "Wetland Chain",
  "Delta Fan",
  "Twin Coves",
];
const WATER_PATTERN_DESCRIPTIONS: Record<WaterPattern, string> = {
  "Little Landscapes Network": "The original generator's approach rebuilt for smooth terrain: a seeded cross-landscape river grows into connected lakes, coves, side pools, channels, and natural land pockets.",
  "Glacial Lake": "One broad turquoise alpine lake with a narrow headwater and a continuous gravity-fed outlet, composed for a clear scenic overlook.",
  "Lake & Outlet": "A broad irregular lake, a smaller spring-fed pond, and a narrow outlet toward the landscape edge.",
  "Meandering River": "A winding river made from offset pools and connected reaches, with naturally changing width.",
  "Wetland Chain": "A sequence of shallow marsh pools joined by narrow channels for a softer, habitat-rich layout.",
  "Delta Fan": "One headwater basin that splits into three smaller distributaries and marshy mouths.",
  "Twin Coves": "Two sheltered coves with tidal pools and short channels for a coastal or island composition.",
};

interface OriginalWorldRecipe {
  name: string;
  description: string;
  biome: BiomeName;
  grassPreset: GrassPresetName;
  skyPreset: GrassSkyPresetName;
  settings: Partial<StudioSettings>;
}

const ORIGINAL_WORLD_RECIPES: OriginalWorldRecipe[] = [
  {
    name: "Spring Headwaters",
    description: "Lively green highlands, layered pines, soft flowers, and a winding source river.",
    biome: "Meadow",
    grassPreset: "Spring",
    skyPreset: "Day",
    settings: {
      treeStyle: "Layered Pine",
      flowerStyle: "Cortiz Crosscards",
      foliagePalette: "Evergreen",
      waterPattern: "Meandering River",
      waterRenderer: "Anime Cells",
    },
  },
  {
    name: "Blossom Delta",
    description: "Pink canopy islands, a broad delta, and a bright atlas flower meadow.",
    biome: "Sakura",
    grassPreset: "Spring",
    skyPreset: "Day",
    settings: {
      treeStyle: "TreeGen Aspen",
      flowerStyle: "Atlas Flower Field",
      foliagePalette: "Blossom",
      waterPattern: "Delta Fan",
      waterRenderer: "Uber Stylized",
      uberWaterPreset: "genshin",
    },
  },
  {
    name: "Alpine Mirrors",
    description: "Open mountain grass, balsam fir stands, and two sheltered blue coves.",
    biome: "Alpine",
    grassPreset: "Spring",
    skyPreset: "Day",
    settings: {
      treeStyle: "TreeGen Balsam Fir",
      flowerStyle: "Cortiz Crosscards",
      foliagePalette: "Evergreen",
      waterPattern: "Twin Coves",
      waterRenderer: "Anime Cells",
    },
  },
  {
    name: "Amber Wetlands",
    description: "Warm structured Ash groves weave around linked pools and low flower-rich marshes.",
    biome: "Meadow",
    grassPreset: "Autumn",
    skyPreset: "Day",
    settings: {
      treeStyle: "Structured Ash",
      flowerStyle: "Atlas Flower Field",
      foliagePalette: "Autumn",
      waterPattern: "Wetland Chain",
      waterRenderer: "Uber Stylized",
      uberWaterPreset: "clear",
    },
  },
  {
    name: "Moonlit River",
    description: "Lavender twilight, narrow fir silhouettes, and reflective meanders.",
    biome: "Twilight",
    grassPreset: "Spring",
    skyPreset: "Night",
    settings: {
      treeStyle: "Mixed Conifers",
      flowerStyle: "Cortiz Crosscards",
      foliagePalette: "Lavender",
      waterPattern: "Meandering River",
      waterRenderer: "Uber Stylized",
      uberWaterPreset: "wavy2",
    },
  },
];

const FRESH_ORIGINAL_BASELINE: Partial<StudioSettings> = {
  cameraMode: "Scenic",
  terrainStyle: "Little Landscapes",
  grassRenderMode: "Cortiz Fidelity",
  terrainFinish: "Grass",
  borderStyle: "Open",
  treeBrightness: 1.24,
  pineLeafBrightness: 1.2,
  flowerBrightness: 1.08,
  grassBrightness: 0.86,
  waterNaturalBlend: 0.82,
  waterShoreIrregularity: 0.54,
  waterShoreScale: 0.62,
  waterOpacity: 0.96,
  waterDeepOpacity: 0.62,
  waterHideDeepTerrain: false,
};
const GRASS_PRESETS: Record<GrassPresetName, Partial<StudioSettings>> = {
  Spring: {
    grassMinWidth: 0.06,
    grassMaxWidth: 0.06,
    grassMinLength: 0.15,
    grassMaxLength: 0.25,
    grassBottomColor: "#4f7c13",
    grassTopColor: "#79a01c",
    grassGradStart: 0.15,
    grassGradEnd: 1,
    grassBrightness: 0.8,
    grassDirtColor: "#ac956c",
    grassDirtCoverage: 0.41,
    grassDirtScale: 0.4,
    grassDirtSoftness: 0.06,
    grassDirtCut: 1,
    grassDirtBlend: 0.8,
    grassGroundVariationColor: "#c4a77d",
    grassGroundVariationStrength: 0.9,
    grassTransColor: "#c1e54d",
    grassTransStrength: 2.5,
    grassWind: 0.1,
    grassWindSpeed: 1.3,
    pineLeafBottom: "#1c3b23",
    pineLeafTop: "#5c8338",
  },
  Autumn: {
    grassBottomColor: "#7e8005",
    grassTopColor: "#d2db18",
    grassDirtColor: "#e2b329",
    grassDirtCoverage: 0.48,
    grassDirtScale: 0.26,
    grassDirtSoftness: 0.11,
    grassDirtCut: 0.7,
    grassDirtBlend: 1,
    grassGroundVariationColor: "#ffc866",
    grassGroundVariationStrength: 0.9,
    grassTransColor: "#f8f454",
    grassTransStrength: 3,
    pineLeafBottom: "#ffaf36",
    pineLeafTop: "#ff1910",
  },
  Mars: {
    grassMinWidth: 0.08,
    grassMaxWidth: 0.025,
    grassMinLength: 0.24,
    grassMaxLength: 0.4,
    grassBottomColor: "#c7611a",
    grassTopColor: "#f879e7",
    grassGradStart: 0.14,
    grassGradEnd: 0.75,
    grassBrightness: 0.9,
    grassDirtColor: "#66cde5",
    grassDirtCoverage: 0.44,
    grassDirtScale: 0.28,
    grassDirtSoftness: 0.13,
    grassGroundVariationColor: "#8386ff",
    grassTransColor: "#ffffff",
    grassTransStrength: 2.5,
    grassWind: 0.081,
    grassWindSpeed: 2.2,
    pineLeafBottom: "#c7611a",
    pineLeafTop: "#f879e7",
  },
};

const FIDELITY_FLAG_PRESET: Partial<SceneFlags> = {
  showWater: true,
  outerGrass: false,
  godRays: false,
  godrayGroundAreas: false,
  gtao: false,
  heightmapAO: false,
  aoBuffer: false,
  clouds: true,
  cloudShadow: false,
  birds: false,
  comet: false,
  vignette: false,
  waterSparkles: false,
  softShadows: true,
  shadows: true,
  foliageShadows: true,
  grassPerBladeShadows: true,
  grassTranslucency: true,
  grassTrampling: true,
};

const FIDELITY_REVIEW_FLAG_PRESET: Partial<SceneFlags> = {
  ...FIDELITY_FLAG_PRESET,
  showWater: false,
};

function stamp() {
  return new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date());
}

function downloadText(content: string, filename: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function formatTime(value: number) {
  const hours = Math.floor(value) % 24;
  const minutes = Math.round((value - Math.floor(value)) * 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function timePeriod(value: number) {
  if (value < 5.5) return "Night";
  if (value < 8) return "Dawn";
  if (value < 16.5) return "Day";
  if (value < 19) return "Golden hour";
  return "Night";
}

interface RangeControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (value: number) => void;
  onBegin: () => void;
  onCommit: () => void;
}

function RangeControl({
  label,
  value,
  min,
  max,
  step,
  unit = "",
  onChange,
  onBegin,
  onCommit,
}: RangeControlProps) {
  const progress = ((value - min) / (max - min)) * 100;
  const inputId = useId();
  const labelId = `${inputId}-label`;
  return (
    <div className="range-control">
      <span className="range-heading">
        <span id={labelId}>{label}</span>
        <output>
          {Number.isInteger(step) ? Math.round(value) : value.toFixed(step < 0.1 ? 2 : 1)}
          {unit}
        </output>
      </span>
      <input
        id={inputId}
        aria-labelledby={labelId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--range-progress": `${progress}%` } as React.CSSProperties}
        onPointerDown={onBegin}
        onPointerUp={onCommit}
        onKeyDown={onBegin}
        onKeyUp={onCommit}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

function ColorControl({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="color-control">
      <span>{label}</span>
      <span>
        <code>{value}</code>
        <input
          type="color"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-label={label}
        />
      </span>
    </label>
  );
}

function Toggle({
  label,
  detail,
  checked,
  onChange,
}: {
  label: string;
  detail?: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      className={`toggle-row ${checked ? "is-on" : ""}`}
      onClick={onChange}
      aria-pressed={checked}
    >
      <span>
        <strong>{label}</strong>
        {detail && <small>{detail}</small>}
      </span>
      <span className="switch" aria-hidden="true">
        <span />
      </span>
    </button>
  );
}

function IconButton({
  label,
  children,
  onClick,
  disabled = false,
  active = false,
}: {
  label: string;
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      className={`icon-button ${active ? "is-active" : ""}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
    >
      {children}
    </button>
  );
}

export function LandscapeStudio() {
  const [settings, setSettings] = useState<StudioSettings>(DEFAULT_SETTINGS);
  const [flags, setFlags] = useState<SceneFlags>(DEFAULT_SCENE_FLAGS);
  const [past, setPast] = useState<StudioSettings[]>([]);
  const [future, setFuture] = useState<StudioSettings[]>([]);
  const [tab, setTab] = useState<InspectorTab>("World");
  const [generationSpeed, setGenerationSpeed] = useState<GenerationSpeed>("Instant");
  const [aoStyle, setAOStyle] = useState("Ground Color");
  const [gtaoStyle, setGtaoStyle] = useState("Tint + Color");
  const [progress, setProgress] = useState(100);
  const [logOpen, setLogOpen] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(true);
  const [advancedWaterInspectorOpen, setAdvancedWaterInspectorOpen] = useState(false);
  const [newWorldMenuOpen, setNewWorldMenuOpen] = useState(false);
  const [paintPanelOpen, setPaintPanelOpen] = useState(false);
  const [paintPanelCollapsed, setPaintPanelCollapsed] = useState(false);
  const [paintPanelPosition, setPaintPanelPosition] = useState<PaintPanelPosition | null>(null);
  const [paintTarget, setPaintTarget] = useState<LandscapePaintTarget>("Flowers");
  const [paintMode, setPaintMode] = useState<LandscapePaintMode>("Add");
  const [paintWorkspaceMode, setPaintWorkspaceMode] = useState<PaintWorkspaceMode>("Paint");
  const [presentationMode, setPresentationMode] = useState(false);
  const [saved, setSaved] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([
    {
      id: 1,
      time: "startup",
      message: "Studio initialized · source-derived world systems ready",
      category: "system",
    },
    {
      id: 2,
      time: "startup",
      message:
        "Terrain modes, Cortiz grass/Anime Cells water, eight-preset Uber Stylized water, Chīsana + Dryad + tree-gen species, and Environment Lab loaded",
      category: "system",
    },
    {
      id: 3,
      time: "startup",
      message: `Landscape generated from seed ${DEFAULT_SETTINGS.seed}`,
      category: "scene",
    },
    {
      id: 4,
      time: "startup",
      message: "Water fidelity online · scene depth, guarded screen refraction, planar reflection, and cached environment probe",
      category: "system",
    },
    {
      id: 5,
      time: "startup",
      message: "Advanced water inspector and source texture families are loaded only when requested",
      category: "system",
    },
    {
      id: 6,
      time: "startup",
      message: "Tree readability pass · brighter foliage ramps, softer canopy shading, and universal brightness control",
      category: "scene",
    },
    {
      id: 7,
      time: "startup",
      message: "Natural water templates online · lakes, meanders, wetlands, deltas, and coves use one terrain-aware mask",
      category: "scene",
    },
    {
      id: 8,
      time: "startup",
      message: "Procedural vegetation gallery options online · structured Ash growth and eight-species atlas flowers",
      category: "scene",
    },
    {
      id: 9,
      time: "startup",
      message: "Landscape Paint online · terrain, water, flowers, and trees share one touch-ready manual editing tool",
      category: "scene",
    },
    {
      id: 10,
      time: "startup",
      message: "Fresh Original guardrails online · Scenic camera, curated palettes, balanced relief, ecology, lighting, and water",
      category: "scene",
    },
    {
      id: 11,
      time: "startup",
      message: "Landscape Paint workspace controls online · drag the header or collapse the tool while painting",
      category: "scene",
    },
    {
      id: 12,
      time: "startup",
      message: "Boundary water outlets and split camera controls online · WASD moves, arrow keys rotate",
      category: "scene",
    },
    {
      id: 13,
      time: "startup",
      message: "Paint navigation and shaped brushes online · switch between Paint and Move View without closing the tool",
      category: "scene",
    },
    {
      id: 14,
      time: "startup",
      message: "Gravity-aware water painting online · continuous channels route through nearby low ground",
      category: "scene",
    },
    {
      id: 15,
      time: "startup",
      message: "Scenic atmosphere online · layered procedural clouds, horizon haze, and composition-aware distance fog",
      category: "scene",
    },
    {
      id: 16,
      time: "startup",
      message: "Optional character exploration hook ready · supply your own licensed avatar for Follow/Orbit movement and shoreline safety",
      category: "scene",
    },
    {
      id: 17,
      time: "startup",
      message: "Alpine Serenity online · glacial lake, evergreen depth bands, faceted mountain wall, rocky foreground, and cloud-rich mobile sky",
      category: "scene",
    },
    {
      id: 18,
      time: "startup",
      message: "Piece-built alpine geology online · unique ridges, rock shoulders, gullies, strata, and embedded summit snow",
      category: "scene",
    },
    {
      id: 19,
      time: "startup",
      message: "Stable painting online · camera and phone motion lock for each paint session with touch-jitter filtering",
      category: "scene",
    },
    {
      id: 20,
      time: "startup",
      message: "Open-source release ready · MIT project license, preserved third-party notices, public CI, and GitHub source link",
      category: "system",
    },
    {
      id: 21,
      time: "startup",
      message: "Terrain Lab online · shared heightfield cache, curated landforms, source-derived smoothing, sculpt brushes, diagnostics, and heightmap export",
      category: "scene",
    },
    {
      id: 22,
      time: "startup",
      message: "Markov settlement grammar online · ordered plot rules compile terrain-aware cottages, villas, chapels, pavilions, and watchtowers",
      category: "scene",
    },
    {
      id: 23,
      time: "startup",
      message: "Storybook structure kit online · layered roofs, stone skirts, porches, framed windows, foliage grounding, and biome-matched materials",
      category: "scene",
    },
  ]);
  const sceneRef = useRef<SceneHandle>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const gestureStartRef = useRef<StudioSettings | null>(null);
  const logIdRef = useRef(24);
  const generationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timeAnimationRef = useRef<number | null>(null);
  const paintPanelRef = useRef<HTMLElement>(null);
  const paintPanelDragRef = useRef<{
    pointerId: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const structurePlan = useMemo(() => createSettlementPlan(settings), [settings]);

  const addLog = useCallback(
    (message: string, category: LogEntry["category"] = "edit") => {
      setLogs((current) => [
        ...current.slice(-79),
        { id: logIdRef.current++, time: stamp(), message, category },
      ]);
    },
    [],
  );

  const cancelTimeAnimation = useCallback(() => {
    if (timeAnimationRef.current !== null) {
      window.cancelAnimationFrame(timeAnimationRef.current);
      timeAnimationRef.current = null;
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const savedState = localStorage.getItem("little-landscapes-studio");
        if (!savedState) return;
        const parsed = JSON.parse(savedState) as {
          version?: number;
          settings?: StudioSettings;
          flags?: SceneFlags;
        };
        if (parsed.settings) {
          const legacyGrass = !("grassMaxBlades" in parsed.settings);
          const legacyFidelity = !("grassRenderMode" in parsed.settings);
          const savedCameraMode = String(parsed.settings.cameraMode ?? DEFAULT_SETTINGS.cameraMode);
          setSettings({
            ...DEFAULT_SETTINGS,
            ...parsed.settings,
            ...(legacyGrass ? GRASS_PRESETS.Spring : {}),
            waterPaintMode: "Off",
            cameraMode: savedCameraMode === "Field"
              ? "Scenic"
              : parsed.settings.cameraMode ?? DEFAULT_SETTINGS.cameraMode,
          });
          if (legacyGrass) addLog("Upgraded the saved field to the complete Stylized Components grass model", "system");
          if (legacyFidelity) addLog("Upgraded the saved field to the Cortiz fidelity renderer", "system");
          if (parsed.flags) {
            setFlags({
              ...DEFAULT_SCENE_FLAGS,
              ...parsed.flags,
              ...(legacyFidelity ? FIDELITY_FLAG_PRESET : {}),
            });
          }
        } else if (parsed.flags) {
          setFlags({ ...DEFAULT_SCENE_FLAGS, ...parsed.flags });
        }
        addLog("Recovered the last locally saved setup", "system");
      } catch {
        addLog("Saved setup could not be read; defaults kept", "system");
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [addLog]);

  useEffect(
    () => () => {
      if (generationTimerRef.current) clearTimeout(generationTimerRef.current);
      if (timeAnimationRef.current !== null) {
        window.cancelAnimationFrame(timeAnimationRef.current);
      }
    },
    [],
  );

  const changeSettings = useCallback(
    (next: StudioSettings, label: string) => {
      setPast((current) => [...current.slice(-39), settings]);
      setFuture([]);
      setSettings(next);
      addLog(label);
      setSaved(false);
    },
    [addLog, settings],
  );

  const patchSettings = useCallback(
    (patch: Partial<StudioSettings>, label: string) => {
      changeSettings({ ...settings, ...patch }, label);
    },
    [changeSettings, settings],
  );

  const beginGesture = () => {
    if (!gestureStartRef.current) gestureStartRef.current = settings;
  };

  const commitGesture = (label: string, value: string) => {
    const start = gestureStartRef.current;
    if (start && JSON.stringify(start) !== JSON.stringify(settings)) {
      setPast((current) => [...current.slice(-39), start]);
      setFuture([]);
      addLog(`${label} changed to ${value}`);
      setSaved(false);
    }
    gestureStartRef.current = null;
  };

  const setLive = <K extends keyof StudioSettings>(key: K, value: StudioSettings[K]) => {
    setSettings((current) => ({ ...current, [key]: value }));
  };

  const animateTimeTo = useCallback(
    (target: number, label: string, skyPreset?: GrassSkyPresetName) => {
      cancelTimeAnimation();
      const startingSettings = settings;
      const skyPatch = skyPreset ? CORTIZ_SKY_PRESETS[skyPreset].settings : {};
      setPast((current) => [...current.slice(-39), startingSettings]);
      setFuture([]);
      setSaved(false);
      if (skyPreset) {
        setFlags((current) => ({
          ...current,
          clouds: true,
          stars: skyPreset !== "Day",
          sunLight: true,
        }));
      }

      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setSettings((current) => ({ ...current, ...skyPatch, timeOfDay: target }));
        addLog(`${label} light applied · ${formatTime(target)}`, "scene");
        return;
      }

      const motion = {
        value: settings.timeOfDay,
        velocity: 0,
        previousTime: performance.now(),
      };
      const stiffness = 72;
      const damping = 17;

      const step = (now: number) => {
        const delta = Math.min((now - motion.previousTime) / 1000, 0.032);
        motion.previousTime = now;
        const acceleration = stiffness * (target - motion.value) - damping * motion.velocity;
        motion.velocity += acceleration * delta;
        motion.value += motion.velocity * delta;
        setSettings((current) => ({
          ...current,
          ...skyPatch,
          timeOfDay: Math.min(23.75, Math.max(0, motion.value)),
        }));

        if (Math.abs(target - motion.value) < 0.01 && Math.abs(motion.velocity) < 0.025) {
          setSettings((current) => ({ ...current, ...skyPatch, timeOfDay: target }));
          timeAnimationRef.current = null;
          addLog(`${label} light applied · ${formatTime(target)}`, "scene");
          return;
        }
        timeAnimationRef.current = window.requestAnimationFrame(step);
      };

      timeAnimationRef.current = window.requestAnimationFrame(step);
    },
    [addLog, cancelTimeAnimation, settings],
  );

  const undo = useCallback(() => {
    if (!past.length) return;
    const previous = past[past.length - 1];
    setPast((current) => current.slice(0, -1));
    setFuture((current) => [settings, ...current].slice(0, 40));
    setSettings(previous);
    addLog("Undo applied", "system");
  }, [addLog, past, settings]);

  const redo = useCallback(() => {
    if (!future.length) return;
    const next = future[0];
    setFuture((current) => current.slice(1));
    setPast((current) => [...current.slice(-39), settings]);
    setSettings(next);
    addLog("Redo applied", "system");
  }, [addLog, future, settings]);

  const runGeneration = useCallback(
    (nextSeed: number) => {
      if (generationTimerRef.current) clearTimeout(generationTimerRef.current);
      setProgress(generationSpeed === "Instant" ? 100 : 12);
      const duration = generationSpeed === "Slow" ? 1150 : generationSpeed === "Fast" ? 420 : 0;
      if (duration) {
        generationTimerRef.current = setTimeout(() => setProgress(100), duration);
      }
      if (nextSeed !== settings.seed) {
        patchSettings(
          settings.separateWaterSeed
            ? { seed: nextSeed, waterPaintMode: "Off" }
            : {
                seed: nextSeed,
                waterSeed: nextSeed,
                waterPaintMode: "Off",
                waterPaintStrokes: [],
              },
          settings.separateWaterSeed
            ? `New constrained world · seed ${nextSeed} · separate water preserved`
            : `New constrained world · seed ${nextSeed} · water regenerated`,
        );
        setPaintPanelOpen(false);
        setNewWorldMenuOpen(false);
      } else {
        setSettings((current) => ({ ...current }));
        addLog(
          `Rebuilt exact seed ${nextSeed} · ${generationSpeed.toLowerCase()} mode`,
          "scene",
        );
      }
    },
    [
      addLog,
      generationSpeed,
      patchSettings,
      settings.separateWaterSeed,
      settings.seed,
    ],
  );

  const randomize = useCallback(() => {
    runGeneration(distinctSeed(settings.seed));
  }, [runGeneration, settings.seed]);

  const generateOriginalWorld = useCallback(() => {
    if (generationTimerRef.current) clearTimeout(generationTimerRef.current);
    cancelTimeAnimation();
    const nextSeed = distinctSeed(settings.seed);
    const random = seededSequence(nextSeed + 70391);
    const availableRecipes = ORIGINAL_WORLD_RECIPES.filter((recipe) =>
      recipe.biome !== settings.biome ||
      recipe.settings.treeStyle !== settings.treeStyle ||
      recipe.settings.waterPattern !== settings.waterPattern ||
      recipe.grassPreset !== settings.grassPreset
    );
    const recipePool = availableRecipes.length ? availableRecipes : ORIGINAL_WORLD_RECIPES;
    const recipe = recipePool[Math.floor(random() * recipePool.length)] ?? ORIGINAL_WORLD_RECIPES[0];
    const foundation: StudioSettings = {
      ...DEFAULT_SETTINGS,
      ...ENVIRONMENT_PRESETS["Stylized Field"],
      ...BIOME_PRESETS[recipe.biome],
      ...GRASS_PRESETS[recipe.grassPreset],
      ...CORTIZ_SKY_PRESETS[recipe.skyPreset].settings,
      ...recipe.settings,
      ...FRESH_ORIGINAL_BASELINE,
      seed: nextSeed,
      waterSeed: nextSeed,
      biome: recipe.biome,
      grassPreset: recipe.grassPreset,
      grassSkyPreset: recipe.skyPreset,
      separateWaterSeed: false,
      waterPaintMode: "Off",
      waterPaintStrokes: [],
      ecologyPaintStrokes: [],
      terrainPaintStrokes: [],
      terrainDebugView: "Final",
      uberWaterOverrides: {},
      paused: false,
    };
    const vary = (value: number, amount: number) => value * (1 - amount + random() * amount * 2);
    const clamp = (value: number, minimum: number, maximum: number) =>
      Math.min(maximum, Math.max(minimum, value));
    const nextSettings: StudioSettings = {
      ...foundation,
      cameraMode: "Scenic",
      terrainStyle: "Little Landscapes",
      structureStyle: recipe.biome === "Alpine"
        ? "Watchtower Outpost"
        : recipe.biome === "Sakura"
          ? "Woodland Chapel"
          : random() > 0.52
            ? "Lakeside Villas"
            : "Cottage Hamlet",
      structurePalette: "Landscape Match",
      structureDensity: clamp(0.42 + random() * 0.32, 0.35, 0.78),
      structureVariation: clamp(0.42 + random() * 0.28, 0.3, 0.76),
      structureSeedOffset: 0,
      structureDebugView: "Final",
      terrainHeight: clamp(vary(foundation.terrainHeight, 0.09), 1.8, 3.6),
      terrainRoughness: clamp(vary(foundation.terrainRoughness, 0.08), 0.3, 0.68),
      islandSize: clamp(vary(foundation.islandSize, 0.05), 7.6, 9.2),
      terrainNoiseScale: clamp(vary(foundation.terrainNoiseScale, 0.11), 38, 68),
      terrainWarp: clamp(foundation.terrainWarp + (random() - 0.5) * 0.18, 0.06, 0.5),
      terrainFalloff: clamp(foundation.terrainFalloff + (random() - 0.5) * 0.07, 0.82, 0.98),
      treeDensity: Math.round(clamp(vary(foundation.treeDensity, 0.16), 8, 17)),
      treeScale: clamp(vary(foundation.treeScale, 0.1), 0.8, 1.15),
      treeVariation: clamp(foundation.treeVariation + (random() - 0.5) * 0.18, 0.28, 0.68),
      treeClustering: clamp(foundation.treeClustering + (random() - 0.5) * 0.16, 0.3, 0.78),
      shrubDensity: clamp(vary(foundation.shrubDensity, 0.18), 0.2, 0.72),
      flowerDensity: clamp(
        recipe.settings.flowerStyle === "Atlas Flower Field"
          ? 0.58 + random() * 0.38
          : 0.2 + random() * 0.32,
        0.18,
        1,
      ),
      flowerMaxCount: recipe.settings.flowerStyle === "Atlas Flower Field"
        ? Math.round(700 + random() * 550)
        : Math.round(220 + random() * 180),
      waterNaturalBlend: clamp(0.78 + random() * 0.12, 0, 1),
      waterShoreIrregularity: clamp(0.46 + random() * 0.2, 0, 1),
      waterShoreScale: clamp(0.5 + random() * 0.22, 0.1, 1.5),
    };

    setProgress(generationSpeed === "Instant" ? 100 : 12);
    const duration = generationSpeed === "Slow" ? 1150 : generationSpeed === "Fast" ? 420 : 0;
    if (duration) generationTimerRef.current = setTimeout(() => setProgress(100), duration);
    changeSettings(
      nextSettings,
      `Fresh original · ${recipe.name} · seed ${nextSeed} · scenic aesthetic rules applied`,
    );
    setFlags({
      ...DEFAULT_SCENE_FLAGS,
      ...FIDELITY_FLAG_PRESET,
      showWater: true,
      showGrass: true,
      showModels: true,
      clouds: true,
      stars: recipe.skyPreset === "Night",
    });
    setPaintPanelOpen(false);
    setPaintMode("Add");
    setNewWorldMenuOpen(false);
    sceneRef.current?.resetCamera();
    addLog(`${recipe.description} · balanced relief, ecology, lighting, and water`, "scene");
  }, [
    addLog,
    cancelTimeAnimation,
    changeSettings,
    generationSpeed,
    settings.biome,
    settings.grassPreset,
    settings.seed,
    settings.treeStyle,
    settings.waterPattern,
  ]);

  const toggleSeparateWater = useCallback(() => {
    const separateWaterSeed = !settings.separateWaterSeed;
    patchSettings(
      {
        separateWaterSeed,
        waterSeed: separateWaterSeed ? settings.seed : settings.waterSeed,
      },
      separateWaterSeed
        ? `Water separated from world regeneration · water seed ${settings.seed}`
        : "Water reconnected to New World regeneration",
    );
  }, [patchSettings, settings.seed, settings.separateWaterSeed, settings.waterSeed]);

  const randomizeWater = useCallback(() => {
    const currentWaterSeed = settings.separateWaterSeed
      ? settings.waterSeed
      : settings.seed;
    const nextWaterSeed = distinctSeed(currentWaterSeed);
    patchSettings(
      {
        separateWaterSeed: true,
        waterSeed: nextWaterSeed,
        waterPaintMode: "Off",
        waterPaintStrokes: [],
      },
      `New ${settings.waterPattern.toLowerCase()} layout · water seed ${nextWaterSeed}`,
    );
    if (!flags.showWater) {
      setFlags((current) => ({ ...current, showWater: true }));
    }
  }, [
    flags.showWater,
    patchSettings,
    settings.seed,
    settings.separateWaterSeed,
    settings.waterPattern,
    settings.waterSeed,
  ]);

  const surpriseWater = useCallback(() => {
    const choices = WATER_PATTERNS.filter((pattern) => pattern !== settings.waterPattern);
    const waterPattern = choices[Math.floor(Math.random() * choices.length)] ?? "Lake & Outlet";
    const currentWaterSeed = settings.separateWaterSeed ? settings.waterSeed : settings.seed;
    const waterSeed = distinctSeed(currentWaterSeed);
    patchSettings(
      {
        waterPattern,
        separateWaterSeed: true,
        waterSeed,
        waterPaintMode: "Off",
        waterPaintStrokes: [],
      },
      `${waterPattern} water template generated · water seed ${waterSeed}`,
    );
    if (!flags.showWater) {
      setFlags((current) => ({ ...current, showWater: true }));
    }
  }, [
    flags.showWater,
    patchSettings,
    settings.seed,
    settings.separateWaterSeed,
    settings.waterPattern,
    settings.waterSeed,
  ]);

  const selectWaterPattern = useCallback((waterPattern: WaterPattern) => {
    patchSettings(
      {
        waterPattern,
        waterPaintMode: "Off",
        waterPaintStrokes: [],
      },
      `${waterPattern} natural water template selected`,
    );
    if (!flags.showWater) {
      setFlags((current) => ({ ...current, showWater: true }));
    }
  }, [flags.showWater, patchSettings]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const input = target instanceof HTMLInputElement ? target : null;
      const isTextEntry =
        target.isContentEditable ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        (input !== null && ["text", "search", "email", "url", "tel", "password"].includes(input.type));
      if (event.key === "Escape") {
        setNewWorldMenuOpen(false);
      }
      if (event.key.toLowerCase() === "r" && !isTextEntry) {
        if (event.repeat) return;
        event.preventDefault();
        randomize();
        return;
      }
      if (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (event.code === "Space") {
        event.preventDefault();
        patchSettings(
          { paused: !settings.paused },
          settings.paused ? "World motion resumed" : "World motion paused",
        );
      } else if (event.key.toLowerCase() === "p") {
        setPresentationMode((current) => !current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [patchSettings, randomize, redo, settings.paused, undo]);

  const setBiome = (biome: BiomeName) => {
    changeSettings(
      { ...settings, ...BIOME_PRESETS[biome], biome, seed: settings.seed },
      `${biome} biome applied`,
    );
  };

  const setGrassPreset = (preset: GrassPresetName) => {
    changeSettings(
      {
        ...settings,
        ...GRASS_PRESETS.Spring,
        ...GRASS_PRESETS[preset],
        grassPreset: preset,
      },
      `${preset} stylized grass preset applied`,
    );
  };

  const setGrassSkyPreset = (preset: GrassSkyPresetName) => {
    changeSettings(
      {
        ...settings,
        ...CORTIZ_SKY_PRESETS[preset].settings,
        grassSkyPreset: preset,
      },
      `${preset} Cortiz sky preset applied`,
    );
    setFlags((current) => ({
      ...current,
      clouds: true,
      stars: preset !== "Day",
      sunLight: true,
    }));
  };

  const setEnvironmentPreset = () => {
    const preset = "Stylized Field" as const;
    const environment = ENVIRONMENT_PRESETS[preset];
    const skyPreset = environment.grassSkyPreset ?? settings.grassSkyPreset;
    changeSettings(
      { ...settings, ...environment },
      `${preset} environment applied`,
    );
    setFlags((current) => ({
      ...current,
      ...FIDELITY_FLAG_PRESET,
      clouds: true,
      stars: skyPreset !== "Day",
      sunLight: true,
    }));
    addLog("Unified Stylized Field lighting and material contract applied", "scene");
  };

  const setGrassRenderMode = (mode: GrassRenderMode) => {
    changeSettings(
      { ...settings, grassRenderMode: mode, cameraMode: mode === "Cortiz Fidelity" ? "Scenic" : settings.cameraMode },
      `${mode} grass renderer enabled`,
    );
    if (mode === "Cortiz Fidelity") {
      setFlags((current) => ({ ...current, ...FIDELITY_FLAG_PRESET }));
    }
  };

  const setGrassWindStyle = (style: GrassWindStyle) => {
    patchSettings(
      style === "Rolling Field"
        ? {
            grassWindStyle: style,
            grassWind: 0.13,
            grassWindSpeed: 1.05,
            grassWindFrequency: 0.55,
            grassWindTurbulence: 0.18,
            grassWindLean: 0.08,
          }
        : {
            grassWindStyle: style,
            grassWind: 0.1,
            grassWindSpeed: 1.3,
            grassWindFrequency: 0.47,
            grassWindTurbulence: 0.04,
            grassWindLean: 0.05,
          },
      `${style} grass motion enabled`,
    );
  };

  const activatePaintTarget = (target: LandscapePaintTarget) => {
    const nextMode = compatiblePaintMode(target, paintMode);
    setPaintTarget(target);
    setPaintMode(nextMode);
    setPaintWorkspaceMode("Paint");
    setPaintPanelOpen(true);
    setNewWorldMenuOpen(false);
    setSettings((current) => ({
      ...current,
      waterPaintMode: target === "Water" ? nextMode as WaterPaintMode : "Off",
    }));
    setSaved(false);
    setFlags((current) => ({
      ...current,
      ...(target === "Water" ? { showWater: true } : {}),
      ...(target === "Terrain" ? { wireframe: false } : {}),
      ...(target === "Flowers" ? { showGrass: true, grassFlowers: true } : {}),
      ...(target === "Trees" ? { showModels: true } : {}),
    }));
    addLog(`${target} paint brush active · drag on the landscape`, "scene");
  };

  const openLandscapePaint = () => activatePaintTarget(paintTarget);

  const closeLandscapePaint = () => {
    paintPanelDragRef.current = null;
    setPaintPanelOpen(false);
    setSettings((current) => ({ ...current, waterPaintMode: "Off" }));
    addLog("Landscape paint tool closed", "scene");
  };

  const constrainPaintPanelToCanvas = useCallback(() => {
    const panel = paintPanelRef.current;
    const canvas = panel?.parentElement;
    if (!panel || !canvas) return;
    const panelRect = panel.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    const inset = 8;
    setPaintPanelPosition((current) => {
      if (!current) return current;
      return {
        x: Math.min(
          Math.max(inset, current.x),
          Math.max(inset, canvasRect.width - panelRect.width - inset),
        ),
        y: Math.min(
          Math.max(inset, current.y),
          Math.max(inset, canvasRect.height - panelRect.height - inset),
        ),
      };
    });
  }, []);

  const beginPaintPanelDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const panel = paintPanelRef.current;
    const canvas = panel?.parentElement;
    if (!panel || !canvas) return;
    const panelRect = panel.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    paintPanelDragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - panelRect.left,
      offsetY: event.clientY - panelRect.top,
    };
    setPaintPanelPosition({
      x: panelRect.left - canvasRect.left,
      y: panelRect.top - canvasRect.top,
    });
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const movePaintPanel = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = paintPanelDragRef.current;
    const panel = paintPanelRef.current;
    const canvas = panel?.parentElement;
    if (!drag || drag.pointerId !== event.pointerId || !panel || !canvas) return;
    const canvasRect = canvas.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const inset = 8;
    setPaintPanelPosition({
      x: Math.min(
        Math.max(inset, event.clientX - canvasRect.left - drag.offsetX),
        Math.max(inset, canvasRect.width - panelRect.width - inset),
      ),
      y: Math.min(
        Math.max(inset, event.clientY - canvasRect.top - drag.offsetY),
        Math.max(inset, canvasRect.height - panelRect.height - inset),
      ),
    });
  };

  const endPaintPanelDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (paintPanelDragRef.current?.pointerId !== event.pointerId) return;
    paintPanelDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    addLog("Landscape Paint repositioned on the canvas", "scene");
  };

  const togglePaintPanelCollapsed = () => {
    const next = !paintPanelCollapsed;
    setPaintPanelCollapsed(next);
    window.requestAnimationFrame(constrainPaintPanelToCanvas);
    addLog(`Landscape Paint ${next ? "collapsed" : "expanded"}`, "scene");
  };

  const selectLandscapePaintMode = (mode: LandscapePaintMode) => {
    if (compatiblePaintMode(paintTarget, mode) !== mode) return;
    setPaintMode(mode);
    setSettings((current) => ({
      ...current,
      waterPaintMode: paintTarget === "Water" ? mode as WaterPaintMode : "Off",
    }));
    addLog(`${mode} ${paintTarget.toLowerCase()} brush selected`, "scene");
  };

  const selectPaintWorkspaceMode = (mode: PaintWorkspaceMode) => {
    setPaintWorkspaceMode(mode);
    // Keep scene touch/ripple layers quiet in Move View while the camera owns
    // the pointer. The actual paint surface is controlled separately.
    setSettings((current) => ({
      ...current,
      waterPaintMode: paintTarget === "Water" ? paintMode as WaterPaintMode : "Off",
    }));
    addLog(
      mode === "Paint"
        ? `${paintTarget} brush resumed`
        : "Move View enabled · drag to orbit, right-drag to pan, and pinch or wheel to zoom",
      "scene",
    );
  };

  const commitLandscapePaint = useCallback(
    (points: LandscapePaintPoint[]) => {
      if (!points.length) return;
      if (paintTarget === "Terrain") {
        const mode = paintMode as TerrainPaintMode;
        const strokes: TerrainPaintStroke[] = points.map((point) => ({ ...point, mode }));
        const combined = [...(settings.terrainPaintStrokes ?? []), ...strokes].slice(-96);
        patchSettings(
          { terrainPaintStrokes: combined },
          `${mode} terrain stroke committed · ${strokes.length} shared heightfield points`,
        );
        return;
      }
      if (paintTarget === "Water") {
        const mode = paintMode as WaterPaintStroke["mode"];
        const strokes: WaterPaintStroke[] = points.map((point, index) => ({
          ...point,
          mode,
          connectFromPrevious: index > 0,
        }));
        const combined = [...(settings.waterPaintStrokes ?? []), ...strokes].slice(-64);
        patchSettings(
          { waterPaintStrokes: combined },
          `${mode} water stroke committed · continuous gravity-routed channel · ${strokes.length} brush points`,
        );
        return;
      }
      const mode: EcologyPaintStroke["mode"] = paintMode === "Erase" ? "Erase" : "Add";
      const strokes: EcologyPaintStroke[] = points.map((point) => ({
        ...point,
        target: paintTarget,
        mode,
      }));
      const combined = [...(settings.ecologyPaintStrokes ?? []), ...strokes].slice(-128);
      patchSettings(
        { ecologyPaintStrokes: combined },
        `${mode} ${paintTarget.toLowerCase()} stroke committed · ${strokes.length} brush points`,
      );
    },
    [
      paintMode,
      paintTarget,
      patchSettings,
      settings.ecologyPaintStrokes,
      settings.terrainPaintStrokes,
      settings.waterPaintStrokes,
    ],
  );

  const clearPaintedTarget = () => {
    if (paintTarget === "Terrain") {
      patchSettings({ terrainPaintStrokes: [] }, "All terrain sculpting cleared");
      return;
    }
    if (paintTarget === "Water") {
      patchSettings({ waterPaintStrokes: [] }, "All painted water cleared");
      return;
    }
    patchSettings(
      {
        ecologyPaintStrokes: (settings.ecologyPaintStrokes ?? []).filter(
          (stroke) => stroke.target !== paintTarget,
        ),
      },
      `All painted ${paintTarget.toLowerCase()} cleared`,
    );
  };

  useEffect(() => {
    if (!paintPanelOpen) return;
    const onPaintKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setPaintPanelOpen(false);
      setSettings((current) => ({ ...current, waterPaintMode: "Off" }));
      addLog("Landscape paint tool closed", "scene");
    };
    window.addEventListener("keydown", onPaintKeyDown);
    return () => window.removeEventListener("keydown", onPaintKeyDown);
  }, [addLog, paintPanelOpen]);

  useEffect(() => {
    if (!paintPanelOpen) return;
    const frame = window.requestAnimationFrame(constrainPaintPanelToCanvas);
    window.addEventListener("resize", constrainPaintPanelToCanvas);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", constrainPaintPanelToCanvas);
    };
  }, [constrainPaintPanelToCanvas, paintPanelCollapsed, paintPanelOpen]);

  const setReviewView = (view: "Field Day" | "Overview Day" | "Field Night") => {
    const overview = view === "Overview Day";
    const night = view === "Field Night";
    changeSettings(
      {
        ...settings,
        ...ENVIRONMENT_PRESETS["Stylized Field"],
        ...CORTIZ_SKY_PRESETS[night ? "Night" : "Day"].settings,
        grassRenderMode: "Cortiz Fidelity",
        cameraMode: overview ? "Overview" : "Scenic",
        timeOfDay: night ? 21 : 13.25,
        paused: true,
      },
      `${view} comparison view applied`,
    );
    setFlags((current) => ({
      ...current,
      ...FIDELITY_REVIEW_FLAG_PRESET,
      clouds: true,
      stars: night,
    }));
  };

  const setSkyMood = (skyMood: keyof typeof SKY_MOODS) => {
    const skyPreset = SKY_MOODS[skyMood].grassSkyPreset ?? settings.grassSkyPreset;
    changeSettings(
      { ...settings, ...SKY_MOODS[skyMood], skyMood },
      `${skyMood} sky mood applied`,
    );
    setFlags((current) => ({
      ...current,
      clouds: true,
      stars: skyPreset !== "Day",
      sunLight: true,
    }));
  };

  const toggleFlag = (key: keyof SceneFlags, label: string) => {
    setFlags((current) => {
      const next = !current[key];
      addLog(`${label} ${next ? "enabled" : "disabled"}`, "scene");
      return { ...current, [key]: next };
    });
    setSaved(false);
  };

  const saveSetup = () => {
    const savedSettings = { ...settings, waterPaintMode: "Off" as const };
    localStorage.setItem(
      "little-landscapes-studio",
      JSON.stringify({ version: 3, settings: savedSettings, flags, savedAt: new Date().toISOString() }),
    );
    setSaved(true);
    addLog("Setup saved locally", "system");
  };

  const exportSetup = () => {
    downloadText(
      JSON.stringify({ version: 3, settings: { ...settings, waterPaintMode: "Off" }, flags }, null, 2),
      `little-landscape-${settings.seed}.json`,
    );
    addLog("Editable scene file exported", "export");
  };

  const importSetup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as {
        settings?: Partial<StudioSettings>;
        flags?: Partial<SceneFlags>;
      };
      const nextSettings = { ...DEFAULT_SETTINGS, ...parsed.settings, waterPaintMode: "Off" as const };
      setPast((current) => [...current.slice(-39), settings]);
      setSettings(nextSettings);
      setPaintPanelOpen(false);
      setNewWorldMenuOpen(false);
      setFlags({ ...DEFAULT_SCENE_FLAGS, ...parsed.flags });
      addLog(`Imported ${file.name}`, "system");
    } catch {
      addLog(`Import failed · ${file.name} is not a valid scene`, "system");
    }
    event.target.value = "";
  };

  const exportImage = () => {
    const dataUrl = sceneRef.current?.capture();
    if (!dataUrl) return;
    const anchor = document.createElement("a");
    anchor.href = dataUrl;
    anchor.download = `little-landscape-${settings.seed}.png`;
    anchor.click();
    addLog("High-resolution PNG captured", "export");
  };

  const exportHeightmap = () => {
    const resolution = 512;
    const canvas = document.createElement("canvas");
    canvas.width = resolution;
    canvas.height = resolution;
    const context = canvas.getContext("2d");
    if (!context) return;
    const image = context.createImageData(resolution, resolution);
    for (let pixelZ = 0; pixelZ < resolution; pixelZ += 1) {
      const z = -9 + (pixelZ / (resolution - 1)) * 18;
      for (let pixelX = 0; pixelX < resolution; pixelX += 1) {
        const x = -9 + (pixelX / (resolution - 1)) * 18;
        const elevation = terrainDiagnosticsAt(x, z, settings).elevation;
        const value = Math.round(Math.max(0, Math.min(1, elevation)) * 255);
        const offset = (pixelZ * resolution + pixelX) * 4;
        image.data[offset] = value;
        image.data[offset + 1] = value;
        image.data[offset + 2] = value;
        image.data[offset + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
    const anchor = document.createElement("a");
    anchor.href = canvas.toDataURL("image/png");
    anchor.download = `little-landscape-${settings.seed}-heightmap.png`;
    anchor.click();
    addLog("512px terrain heightmap exported", "export");
  };

  const exportLogs = () => {
    const body = logs.map((entry) => `[${entry.time}] ${entry.message}`).join("\n");
    downloadText(body, `little-landscape-${settings.seed}-devlog.txt`, "text/plain");
    addLog("Development log exported", "export");
  };

  const resetAll = () => {
    changeSettings(DEFAULT_SETTINGS, "All world settings reset to defaults");
    setFlags(DEFAULT_SCENE_FLAGS);
    setGenerationSpeed("Instant");
    setPaintPanelOpen(false);
    setPaintMode("Add");
    setNewWorldMenuOpen(false);
    sceneRef.current?.resetCamera();
  };

  const slider = (
    key: keyof StudioSettings,
    label: string,
    min: number,
    max: number,
    step: number,
    unit = "",
  ) => (
    <RangeControl
      label={label}
      value={settings[key] as number}
      min={min}
      max={max}
      step={step}
      unit={unit}
      onBegin={beginGesture}
      onChange={(value) => setLive(key, value as StudioSettings[typeof key])}
      onCommit={() => commitGesture(label, `${settings[key]}${unit}`)}
    />
  );

  const diagnostics = useMemo(
    () => [
      ["showModels", "3D models", "Trees, rocks and scene objects"],
      ["rayDebug", "Ray debug", "World axes and ray origin"],
      ["cloudMask", "Cloud mask", "Inspect cloud coverage"],
      ["waterNoise", "Pool noise", "Animated Voronoi cells"],
      ["waterSeabed", "Seabed", "Parallax Voronoi depth layer"],
      ["waterIntersection", "Water intersection", "Shoreline line and halo"],
      ["waterWaveSimulation", "Wave simulation", "Propagating additive wave pass"],
      ["waterSparkles", "Water sparkles", "GPU four-point star particles"],
      ["wireframe", "Edges", "Terrain topology overlay"],
      ["orbit", "Orbit camera", "Rotate, pan and zoom"],
      ["sway", "Sway", "Wind-reactive vegetation"],
      ["grassFlowers", "Stylized flowers", "Seeded cross-billboard flowers"],
      ["grassTrampling", "Rock trampling", "Flatten and splay blades around rocks"],
      ["grassTranslucency", "Grass translucency", "Subsurface back-light lobe"],
      ["grassPerBladeShadows", "Per-blade shadows", "Stable whole-blade shade"],
      ["infiniteWindLines", "Wind lines", "Infinite Terrain wind streaks"],
      ["treeRoots", "Tree roots", "Dryad-inspired radial root reveal"],
      ["foliageShadows", "Foliage shadows", "Trees and shrubs cast ground shadows"],
      ["outerGrass", "Outer grass", "Seeded perimeter grass tufts"],
      ["sunLight", "Sun light", "Directional daylight source"],
      ["threeTone", "3-tone shading", "Layered anime color bands"],
      ["shadows", "Shadows", "Directional cast shadows"],
      ["softShadows", "Soft shadows", "Wider shadow penumbra"],
      ["grid", "Grid", "World-space authoring grid"],
      ["godrayGroundAreas", "Godray ground areas", "Light pools on the terrain"],
      ["skirtFancy", "Fancy skirt", "Finished island edge treatment"],
      ["heightmapAO", "Heightmap AO", "Terrain-aware color depth"],
      ["aoPreview", "Heightmap AO preview", "Inspect the raw height mask"],
      ["gtao", "GTAO", "Ambient occlusion composite"],
      ["aoBuffer", "AO buffer", "Inspect ambient occlusion only"],
      ["birds", "Birds", "Moving high-altitude flock"],
      ["clouds", "Clouds", "Layered procedural sky forms"],
      ["cloudShadow", "Cloud shadows", "Cloud-tinted terrain shade"],
      ["showWater", "Water", "Anime surface rendering"],
      ["showGrass", "Mini grass", "Instanced blades and flowers"],
      ["waterGlints", "Water glints", "Surface highlights"],
      ["godRays", "God rays", "Atmospheric light veil"],
      ["vignette", "Vignette", "Soft frame depth"],
      ["stars", "Stars", "Night sky particle field"],
      ["comet", "Comet", "Night-sky pass"],
      ["tileHover", "Tile hover", "Terrain inspection highlight"],
      ["extraLogs", "Extra logs", "Verbose renderer events"],
      ["dayNightLogs", "Day / night logs", "Lighting transition events"],
      ["cameraAngleLog", "Camera angle", "Track orbit angle changes"],
      ["cameraDistanceLog", "Camera distance", "Track zoom distance"],
      ["cameraPositionLog", "Camera position", "Track world coordinates"],
      ["defaultSeedLog", "Default seed", "Record startup seed"],
    ] as Array<[keyof SceneFlags, string, string]>,
    [],
  );

  const isNightTime = settings.timeOfDay < 6.25 || settings.timeOfDay >= 18.5;
  const timeProgress = (settings.timeOfDay / 23.75) * 100;
  const solarHeight = Math.sin(((settings.timeOfDay - 6) / 24) * Math.PI * 2);
  const daylightVeil = Math.min(1, Math.max(0, (solarHeight + 0.08) / 0.35));
  const activeSkyVisual = CORTIZ_SKY_PRESETS[settings.grassSkyPreset].visual;
  const paintedPointCount = paintTarget === "Terrain"
    ? (settings.terrainPaintStrokes ?? []).length
    : paintTarget === "Water"
      ? settings.waterPaintStrokes.length
      : (settings.ecologyPaintStrokes ?? []).filter((stroke) => stroke.target === paintTarget).length;

  return (
    <main className={`studio-shell ${flags.godRays ? "has-rays" : ""} ${presentationMode ? "is-presentation" : ""}`}>
      <div className="scene-stage">
        <LandscapeScene
          ref={sceneRef}
          settings={settings}
          flags={flags}
          onSceneEvent={(message) => addLog(message, "scene")}
          paintTarget={paintPanelOpen && paintWorkspaceMode === "Paint" ? paintTarget : null}
          paintMode={paintMode}
          onLandscapePaint={commitLandscapePaint}
        />
      </div>
      <div
        className="sky-color-filter"
        aria-hidden="true"
        style={{
          backgroundColor: activeSkyVisual.filterColor,
          opacity: activeSkyVisual.filterOpacity,
        }}
      />
      {settings.cameraMode === "Explore" && (
        <div className="explore-hud" aria-live="polite">
          <span className="explore-reticle" aria-hidden="true" />
          <span className="explore-hud-copy">
            <strong>Explore</strong>
            WASD moves · arrows rotate · drag/pinch to look · C switches Follow / Orbit
          </span>
        </div>
      )}
      {flags.godRays && (
        <div
          className="god-rays"
          aria-hidden="true"
          style={{
            opacity: settings.godrayBeam * 0.24 * daylightVeil,
            transform: `translateY(${settings.godrayLower * 12}%) rotate(${-15 + settings.godrayConvergence * 8}deg) scaleX(${0.65 + settings.godraySpread * 0.55})`,
          }}
        />
      )}
      {flags.vignette && <div className="ambient-vignette" aria-hidden="true" />}

      <header className="topbar">
        <div className="brand-lockup">
          <span className="brand-mark">
            <Sparkles size={17} strokeWidth={1.8} />
          </span>
          <span>
            <strong>Little Landscapes</strong>
            <small>Procedural world studio</small>
          </span>
        </div>

        <div className="topbar-center">
          <span className="live-dot" />
          <span>Scene live</span>
          <span className="topbar-divider" />
          <span className="mono">Seed {settings.seed}</span>
          {progress < 100 && <span className="building-status">Building {progress}%</span>}
        </div>

        <div className="topbar-actions">
          <IconButton label="Undo" onClick={undo} disabled={!past.length}>
            <Undo2 size={17} />
          </IconButton>
          <IconButton label="Redo" onClick={redo} disabled={!future.length}>
            <Redo2 size={17} />
          </IconButton>
          <span className="topbar-divider" />
          <IconButton label="Save setup" onClick={saveSetup} active={saved}>
            {saved ? <Check size={17} /> : <Save size={17} />}
          </IconButton>
          <IconButton label="Import scene" onClick={() => importRef.current?.click()}>
            <Upload size={17} />
          </IconButton>
          <IconButton label="Export scene file" onClick={exportSetup}>
            <FileJson size={17} />
          </IconButton>
          <IconButton label="Capture PNG" onClick={exportImage}>
            <Camera size={17} />
          </IconButton>
          <a
            className="icon-button"
            href="https://github.com/plushbase/little-landscapes"
            target="_blank"
            rel="noreferrer"
            aria-label="View source on GitHub"
            title="View source on GitHub"
          >
            <Github size={17} />
          </a>
          <IconButton
            label="Presentation mode"
            onClick={() => {
              setPresentationMode(true);
              setControlsOpen(false);
              setLogOpen(false);
              setPaintPanelOpen(false);
              setNewWorldMenuOpen(false);
              setSettings((current) => ({ ...current, waterPaintMode: "Off" }));
              addLog("Presentation view enabled", "scene");
            }}
          >
            <Sparkles size={17} />
          </IconButton>
          <IconButton
            label="Fullscreen"
            onClick={() => document.documentElement.requestFullscreen?.()}
          >
            <Maximize2 size={17} />
          </IconButton>
          <IconButton
            label={controlsOpen ? "Hide controls" : "Show controls"}
            onClick={() => setControlsOpen((value) => !value)}
          >
            <SlidersHorizontal size={17} />
          </IconButton>
        </div>
      </header>

      {presentationMode && (
        <button
          type="button"
          className="presentation-exit"
          onClick={() => setPresentationMode(false)}
        >
          <Minimize2 size={14} />
          Editor
          <kbd>P</kbd>
        </button>
      )}

      <aside className={`inspector ${controlsOpen ? "is-open" : ""}`}>
        <div className="inspector-heading">
          <div>
            <span className="eyebrow">World controls</span>
            <h1>{tab}</h1>
          </div>
          <button type="button" className="panel-close" onClick={() => setControlsOpen(false)}>
            <X size={17} />
            <span className="sr-only">Close controls</span>
          </button>
        </div>

        <nav className="inspector-tabs" aria-label="World inspector">
          {TABS.map(({ name, icon: Icon }) => (
            <button
              type="button"
              key={name}
              className={tab === name ? "is-active" : ""}
              onClick={() => setTab(name)}
              aria-label={name}
              title={name}
            >
              <Icon size={17} />
            </button>
          ))}
        </nav>

        <div className="inspector-content">
          {tab === "World" && (
            <>
              <section className="control-section">
                <div className="section-title">
                  <span>Generation</span>
                  <span className="status-chip">{progress === 100 ? "Ready" : "Building"}</span>
                </div>
                <div className="seed-row">
                  <IconButton
                    label="Previous seed"
                    onClick={() => runGeneration(Math.max(1, settings.seed - 1))}
                  >
                    <ChevronLeft size={17} />
                  </IconButton>
                  <label>
                    <span>Seed</span>
                    <input
                      className="seed-input"
                      type="number"
                      value={settings.seed}
                      onChange={(event) => setLive("seed", Number(event.target.value))}
                      onBlur={() => addLog(`Seed set to ${settings.seed}`)}
                    />
                  </label>
                  <IconButton
                    label="Next seed"
                    onClick={() => runGeneration(settings.seed + 1)}
                  >
                    <ChevronRight size={17} />
                  </IconButton>
                  <IconButton label="Random seed" onClick={randomize}>
                    <Dice5 size={17} />
                  </IconButton>
                </div>
                <div className="segmented-control" aria-label="Generation speed">
                  {(["Slow", "Fast", "Instant"] as GenerationSpeed[]).map((speed) => (
                    <button
                      type="button"
                      key={speed}
                      className={generationSpeed === speed ? "is-active" : ""}
                      onClick={() => {
                        setGenerationSpeed(speed);
                        addLog(`Generation speed set to ${speed.toLowerCase()}`);
                      }}
                    >
                      {speed}
                    </button>
                  ))}
                </div>
                <span className="mini-label">Choose what New World keeps</span>
                <div className="generation-choice-grid">
                  <button type="button" onClick={randomize}>
                    <span className="generation-choice-icon"><Dice5 size={15} /></span>
                    <span>
                      <strong>Keep constraints</strong>
                      <small>New seed, same settings and manual ecology</small>
                    </span>
                    <kbd>R</kbd>
                  </button>
                  <button type="button" className="is-original" onClick={generateOriginalWorld}>
                    <span className="generation-choice-icon"><Sparkles size={15} /></span>
                    <span>
                      <strong>Fresh original</strong>
                      <small>New curated scene with no prior edits</small>
                    </span>
                  </button>
                </div>
                <div className="fresh-original-rules">
                  <Check size={15} />
                  <span>
                    <strong>Curated scenic baseline</strong>
                    <small>Scenic view · compatible colors · moderate relief · balanced plants · visible natural water</small>
                  </span>
                </div>
                <p className="section-copy generation-choice-copy">
                  Keep constraints preserves your chosen world controls{settings.separateWaterSeed
                    ? " and the separately locked water."
                    : ", while regenerating the water with the seed."} Fresh original clears manual paint and composes a different world inside the scenic aesthetic baseline.
                </p>
                <div className="quick-overrides">
                  <button
                    type="button"
                    className={flags.gtao ? "is-on" : ""}
                    onClick={() => toggleFlag("gtao", "GTAO")}
                  >
                    GTAO <span>{flags.gtao ? "On" : "Off"}</span>
                  </button>
                  <button
                    type="button"
                    className={flags.heightmapAO ? "is-on" : ""}
                    onClick={() => toggleFlag("heightmapAO", "Heightmap AO")}
                  >
                    Heightmap AO <span>{flags.heightmapAO ? "On" : "Off"}</span>
                  </button>
                  <button
                    type="button"
                    className={flags.verticalGradient ? "is-on" : ""}
                    onClick={() => toggleFlag("verticalGradient", "Vertical gradient")}
                  >
                    Gradient <span>{flags.verticalGradient ? "On" : "Off"}</span>
                  </button>
                </div>
              </section>

              <section className="control-section">
                <div className="section-title">
                  <span>Terrain style</span>
                  <span className="source-badge">
                    {settings.terrainStyle === "Infinite Terrain" ? "mesqme" : "ZyFou"}
                  </span>
                </div>
                <div className="style-option-grid">
                  {TERRAIN_STYLES.map((style) => (
                    <button
                      type="button"
                      key={style}
                      className={settings.terrainStyle === style ? "is-active" : ""}
                      onClick={() => patchSettings({ terrainStyle: style }, `${style} style enabled`)}
                    >
                      <Mountain size={15} />
                      <span>{style}</span>
                    </button>
                  ))}
                </div>
              </section>

              {settings.terrainStyle === "Little Landscapes" ? (
                <>
                  <section className="control-section">
                    <div className="section-title"><span>Terrain form</span></div>
                    {slider("terrainHeight", "Relief", 1.2, 5, 0.1)}
                    {slider("terrainRoughness", "Roughness", 0.12, 1.2, 0.01)}
                    {slider("islandSize", "Island footprint", 5.8, 9.6, 0.1)}
                  </section>

                  <section className="control-section">
                    <div className="section-title">
                      <span>Terrain Lab</span>
                      <span className="source-badge">THREE.Terrain</span>
                    </div>
                    <p className="section-copy">
                      One cached terrain field now drives the land, ecology, water carving, camera, and collision.
                    </p>
                    <span className="mini-label">Landform recipe</span>
                    <div className="preset-grid terrain-recipe-grid">
                      {TERRAIN_RECIPES.map((recipe) => (
                        <button
                          type="button"
                          key={recipe}
                          className={settings.terrainRecipe === recipe ? "is-active" : ""}
                          onClick={() => patchSettings(
                            { terrainRecipe: recipe },
                            `${recipe} terrain recipe applied`,
                          )}
                        >
                          {recipe}
                        </button>
                      ))}
                    </div>
                    <label className="select-control">
                      <span>Smoothing</span>
                      <select
                        value={settings.terrainSmoothing}
                        onChange={(event) => patchSettings(
                          { terrainSmoothing: event.target.value as TerrainSmoothing },
                          `${event.target.value} terrain smoothing applied`,
                        )}
                      >
                        {TERRAIN_SMOOTHING.map((smoothing) => (
                          <option key={smoothing}>{smoothing}</option>
                        ))}
                      </select>
                    </label>
                    {slider("terrainSmoothingStrength", "Smoothing strength", 0, 1, 0.01)}
                    <label className="select-control">
                      <span>Field view</span>
                      <select
                        value={settings.terrainDebugView}
                        onChange={(event) => patchSettings(
                          { terrainDebugView: event.target.value as TerrainDebugView },
                          `${event.target.value} terrain field view`,
                        )}
                      >
                        {(["Final", "Elevation", "Slope", "Roughness"] as TerrainDebugView[]).map(
                          (view) => <option key={view}>{view}</option>,
                        )}
                      </select>
                    </label>
                    <div className="style-option-grid terrain-lab-actions">
                      <button type="button" onClick={() => activatePaintTarget("Terrain")}>
                        <Paintbrush size={14} />
                        Sculpt terrain
                      </button>
                      <button type="button" onClick={exportHeightmap}>
                        <Download size={14} />
                        Export heightmap
                      </button>
                    </div>
                    <p className="section-copy terrain-grid-readout">
                      {settings.terrainFieldSegments + 1} × {settings.terrainFieldSegments + 1} shared samples
                    </p>
                  </section>

                  <section className="control-section">
                    <div className="section-title">
                      <span>Terrain noise</span>
                      <span className="source-badge">ProceduralTerrains</span>
                    </div>
                    <p className="section-copy">
                      Layered fractal noise, ridges and domain warp reshape the same seed live.
                    </p>
                    {slider("terrainNoiseScale", "Noise scale", 24, 90, 1)}
                    {slider("terrainOctaves", "Octaves", 1, 8, 1)}
                    {slider("terrainPersistence", "Persistence", 0.2, 0.8, 0.01)}
                    {slider("terrainLacunarity", "Lacunarity", 1.5, 3.2, 0.01)}
                    {slider("terrainRidge", "Ridge intensity", 0, 1, 0.01)}
                    {slider("terrainWarp", "Domain warp", 0, 1.8, 0.01)}
                    {slider("terrainFalloff", "Edge falloff", 0.12, 1, 0.01)}
                  </section>
                </>
              ) : (
                <>
                  <section className="control-section">
                    <div className="section-title">
                      <span>Infinite chunks</span>
                      <span className="source-badge">Infinite Terrain</span>
                    </div>
                    <p className="section-copy">
                      Continuous world-space noise spans a 3 × 3 chunk preview with no island falloff.
                    </p>
                    {slider("infiniteChunkSize", "Chunk size", 6, 20, 1)}
                    {slider("infiniteSegments", "Segments / chunk", 8, 64, 1)}
                    {slider("infiniteScale", "Noise scale", 0.01, 0.25, 0.01)}
                    {slider("infiniteAmplitude", "Amplitude", 0, 6, 0.1)}
                  </section>
                  <section className="control-section">
                    <div className="section-title"><span>Dithered border</span></div>
                    {slider("infiniteBorderNoise", "Noise strength", 0, 1, 0.01)}
                    {slider("infiniteBorderNoiseScale", "Noise scale", 0.01, 1, 0.01)}
                    {slider("infiniteRadius", "Reveal radius", 0.3, 1.15, 0.01)}
                    {slider("infiniteGroundOffset", "Ground offset", -3, 3, 0.01)}
                    {slider("infiniteGroundFade", "Ground fade", 0.05, 3, 0.01)}
                    {slider("infinitePixelSize", "Dither pixel", 1, 10, 1)}
                    <label className="select-control">
                      <span>Dither mode</span>
                      <select
                        value={settings.infiniteDitherMode}
                        onChange={(event) =>
                          patchSettings(
                            { infiniteDitherMode: event.target.value as StudioSettings["infiniteDitherMode"] },
                            `${event.target.value} terrain dithering enabled`,
                          )
                        }
                      >
                        <option>Diamond</option>
                        <option>Bayer</option>
                      </select>
                    </label>
                    {slider("infiniteWindLineStrength", "Wind lines", 0, 1.5, 0.01)}
                  </section>
                </>
              )}

              <section className="control-section">
                <div className="section-title"><span>Biome starting points</span></div>
                <div className="biome-grid">
                  {BIOMES.map((biome) => (
                    <button
                      type="button"
                      key={biome}
                      className={`biome-card biome-${biome.toLowerCase()} ${settings.biome === biome ? "is-active" : ""}`}
                      onClick={() => setBiome(biome)}
                    >
                      <span className="biome-swatch" />
                      <span>{biome}</span>
                    </button>
                  ))}
                </div>
              </section>
            </>
          )}

          {tab === "Structures" && (
            <>
              <section className="control-section structure-lab-intro">
                <div className="section-title">
                  <span>Settlement grammar</span>
                  <span className="source-badge">MarkovJunior</span>
                </div>
                <p className="section-copy">
                  Ordered rewrite rules reserve wet and steep ground, grow clear plots beside the path,
                  enforce spacing, then promote a landmark before the stylized kit is compiled.
                </p>
                <span className="mini-label">Structure template</span>
                <div className="style-option-grid structure-style-grid">
                  {STRUCTURE_STYLES.map((style) => (
                    <button
                      type="button"
                      key={style}
                      className={settings.structureStyle === style ? "is-active" : ""}
                      onClick={() => patchSettings(
                        { structureStyle: style, structureDebugView: "Final" },
                        style === "Off" ? "Procedural structures hidden" : `${style} grammar applied`,
                      )}
                    >
                      <House size={14} />
                      <span>{style}</span>
                    </button>
                  ))}
                </div>
              </section>

              {settings.structureStyle !== "Off" && (
                <>
                  <section className="control-section">
                    <div className="section-title">
                      <span>Composition</span>
                      <span className="status-chip">{structurePlan.sites.length} placed</span>
                    </div>
                    {slider("structureDensity", "Settlement size", 0.15, 1, 0.01)}
                    {slider("structureScale", "Building scale", 0.72, 1.35, 0.01)}
                    {slider("structureVariation", "Variation", 0, 1, 0.01)}
                    <Toggle
                      label="Warm windows"
                      detail="A restrained evening glow that follows the same scene lighting."
                      checked={settings.structureWarmWindows}
                      onChange={() => patchSettings(
                        { structureWarmWindows: !settings.structureWarmWindows },
                        `Warm cottage windows ${settings.structureWarmWindows ? "disabled" : "enabled"}`,
                      )}
                    />
                    <button
                      type="button"
                      className="wide-action"
                      onClick={() => patchSettings(
                        { structureSeedOffset: settings.structureSeedOffset + 1 },
                        `New structure layout · variation ${settings.structureSeedOffset + 1}`,
                      )}
                    >
                      <Dice5 size={15} />
                      New structure layout
                    </button>
                  </section>

                  <section className="control-section">
                    <div className="section-title"><span>Material direction</span></div>
                    <div className="preset-grid structure-palette-grid">
                      {STRUCTURE_PALETTES.map((palette) => (
                        <button
                          type="button"
                          key={palette}
                          className={settings.structurePalette === palette ? "is-active" : ""}
                          onClick={() => patchSettings(
                            { structurePalette: palette },
                            `${palette} structure palette applied`,
                          )}
                        >
                          {palette}
                        </button>
                      ))}
                    </div>
                  </section>

                  <section className="control-section">
                    <div className="section-title"><span>Rule diagnostics</span></div>
                    <label className="select-control">
                      <span>Scene view</span>
                      <select
                        value={settings.structureDebugView}
                        onChange={(event) => patchSettings(
                          { structureDebugView: event.target.value as StructureDebugView },
                          `${event.target.value} structure view enabled`,
                        )}
                      >
                        <option>Final</option>
                        <option>Rule Plan</option>
                      </select>
                    </label>
                    <div className="structure-diagnostics" aria-label="Structure rule diagnostics">
                      <span><strong>{structurePlan.diagnostics.requestedSites}</strong> requested</span>
                      <span><strong>{structurePlan.diagnostics.rejectedWater}</strong> wet rejected</span>
                      <span><strong>{structurePlan.diagnostics.rejectedSlope}</strong> steep rejected</span>
                      <span><strong>{structurePlan.diagnostics.rejectedOverlap}</strong> overlaps rejected</span>
                    </div>
                    <div className="structure-rule-list">
                      {structurePlan.rules.map((rule) => (
                        <span key={rule.rule}>
                          <code>{rule.rule}</code>
                          <small>{rule.applied}/{rule.matches}</small>
                        </span>
                      ))}
                    </div>
                    <p className="section-copy">
                      Rule Plan reveals the accepted footprints. Final compiles them into a shared
                      low-draw-call storybook kit with layered roofs, stone skirts, porches,
                      framed windows, timber braces, and landscape-matched planting.
                    </p>
                  </section>
                </>
              )}
            </>
          )}

          {tab === "Lab" && (
            <>
              <section className="control-section environment-lab-intro">
                <div className="section-title">
                  <span>Environment Lab</span>
                  <span className="source-badge">Cozy Game Maker</span>
                </div>
                <p className="section-copy">
                  One outdoor art direction now coordinates foliage, terrain, water, shadows, sky light, and movement across every imported asset family.
                </p>
                <div className="preset-grid environment-preset-grid single-environment-preset">
                  <button type="button" className="is-active" onClick={setEnvironmentPreset}>
                    <Sparkles size={15} />
                    Stylized Field
                  </button>
                </div>
                <div className="fresh-original-rules environment-style-contract">
                  <Check size={15} />
                  <span>
                    <strong>Unified outdoor shading</strong>
                    <small>One key-light direction · matte materials · soft shadows · shared sky color · Scenic camera</small>
                  </span>
                </div>
              </section>

              <section className="control-section">
                <div className="section-title"><span>Foliage</span></div>
                <div className="seed-row lab-seed-row">
                  <label>
                    <span>World seed</span>
                    <input
                      className="seed-input"
                      type="number"
                      min={1}
                      max={999999}
                      value={settings.seed}
                      onChange={(event) => setLive("seed", Math.max(1, Number(event.target.value) || 1))}
                      onBlur={() => addLog(`Environment seed set to ${settings.seed}`)}
                    />
                  </label>
                  <IconButton label="New environment seed" onClick={randomize}>
                    <Dice5 size={17} />
                  </IconButton>
                </div>
                {slider("treeDensity", "Trees", 2, 30, 1)}
                {slider("shrubDensity", "Shrubs", 0, 1, 0.05)}
                {slider("foliageRings", "Planting rings", 1, 3, 1)}
                {slider("foliageScale", "Plant size", 0.45, 1.35, 0.05)}
                {slider("treeVariation", "Variation", 0, 0.9, 0.05)}
                {slider("foliageSpread", "Spread", 0.65, 1.45, 0.05)}
                <span className="mini-label">Leaf palette</span>
                <div className="foliage-palette-grid">
                  {(Object.entries(FOLIAGE_PALETTES) as Array<
                    [FoliagePaletteName, (typeof FOLIAGE_PALETTES)[FoliagePaletteName]]
                  >).map(([name, palette]) => (
                    <button
                      type="button"
                      key={name}
                      className={settings.foliagePalette === name ? "is-active" : ""}
                      onClick={() => patchSettings({ foliagePalette: name }, `Leaf palette ${name}`)}
                    >
                      <i style={{ background: `linear-gradient(135deg, ${palette.dark}, ${palette.mid} 55%, ${palette.light})` }} />
                      <span>{name}</span>
                    </button>
                  ))}
                </div>
                <ColorControl
                  label="Outer grass tint"
                  value={settings.outerGrassTint}
                  onChange={(value) => patchSettings({ outerGrassTint: value }, `Outer grass ${value}`)}
                />
                <div className="toggle-stack compact-toggles">
                  <Toggle label="Outer grass" checked={flags.outerGrass} onChange={() => toggleFlag("outerGrass", "Outer grass")} />
                  <Toggle label="Foliage shadows" checked={flags.foliageShadows} onChange={() => toggleFlag("foliageShadows", "Foliage shadows")} />
                  <Toggle label="Reveal roots" checked={flags.treeRoots} onChange={() => toggleFlag("treeRoots", "Tree roots")} />
                </div>
              </section>

              <section className="control-section">
                <div className="section-title"><span>Terrain finish</span></div>
                <div className="style-option-grid lab-choice-grid">
                  {TERRAIN_FINISHES.map((finish: TerrainFinish) => (
                    <button
                      type="button"
                      key={finish}
                      className={settings.terrainFinish === finish ? "is-active" : ""}
                      onClick={() => patchSettings({ terrainFinish: finish }, `Terrain finish ${finish}`)}
                    >
                      {finish}
                    </button>
                  ))}
                </div>
                <ColorControl
                  label="Surface tint"
                  value={settings.terrainFinishTint}
                  onChange={(value) => patchSettings({ terrainFinishTint: value }, `Surface tint ${value}`)}
                />
                {slider("terrainPatternScale", "Pattern size", 0.35, 2.5, 0.05)}
                {slider("terrainSurfaceRoughness", "Soft / shiny", 0.35, 1, 0.05)}
              </section>

              <section className="control-section">
                <div className="section-title"><span>Border</span></div>
                <div className="style-option-grid lab-choice-grid">
                  {BORDER_STYLES.map((style: BorderStyle) => (
                    <button
                      type="button"
                      key={style}
                      className={settings.borderStyle === style ? "is-active" : ""}
                      onClick={() => patchSettings({ borderStyle: style }, `Border style ${style}`)}
                    >
                      {style}
                    </button>
                  ))}
                </div>
                <ColorControl label="Border main" value={settings.borderColor} onChange={(value) => patchSettings({ borderColor: value }, `Border main ${value}`)} />
                <ColorControl label="Border accent" value={settings.borderAccentColor} onChange={(value) => patchSettings({ borderAccentColor: value }, `Border accent ${value}`)} />
                {slider("borderWidth", "Border width", 0.3, 2, 0.05)}
                {slider("borderHeight", "Border height", 0.2, 1.4, 0.05)}
              </section>

              <section className="control-section">
                <div className="section-title"><span>Light & movement</span></div>
                <label className="select-control">
                  <span>Sky mood</span>
                  <select value={settings.skyMood} onChange={(event) => setSkyMood(event.target.value as keyof typeof SKY_MOODS)}>
                    {(Object.keys(SKY_MOODS) as Array<keyof typeof SKY_MOODS>).map((mood) => (
                      <option key={mood}>{mood}</option>
                    ))}
                  </select>
                </label>
                {slider("ambientIntensity", "Ambient light", 0, 1.5, 0.05)}
                {slider("sunIntensity", "Sun strength", 0, 2, 0.05)}
                {slider("grassWind", "Breeze", 0, 0.25, 0.005)}
                <div className="toggle-stack compact-toggles">
                  <Toggle label="Sun light" checked={flags.sunLight} onChange={() => toggleFlag("sunLight", "Sun light")} />
                  <Toggle label="Ground shadows" checked={flags.shadows} onChange={() => toggleFlag("shadows", "Ground shadows")} />
                  <Toggle label="Vegetation movement" checked={flags.sway} onChange={() => toggleFlag("sway", "Vegetation movement")} />
                </div>
              </section>
            </>
          )}

          {tab === "Ecology" && (
            <>
              <section className="control-section paint-entry-card">
                <div className="section-title">
                  <span>Landscape Paint</span>
                  <span className="source-badge">Touch ready</span>
                </div>
                <p className="section-copy">
                  Add or erase flowers and trees directly on the world. Water is in the same painting palette.
                </p>
                <button type="button" className="primary-action" onClick={() => activatePaintTarget("Flowers")}>
                  <Paintbrush size={16} />
                  Paint the landscape
                </button>
              </section>
              <section className="control-section">
                <div className="section-title">
                  <span>Procedural forest</span>
                  <span className="source-badge">
                    {settings.treeStyle === "Dryad Broadleaf"
                      ? "Dryad physics"
                      : settings.treeStyle === "Structured Ash"
                        ? "Procedural vegetation"
                      : settings.treeStyle === "Cortiz Pines"
                        ? "Stylized Components"
                        : settings.treeStyle.startsWith("TreeGen")
                          ? "tree-gen species"
                        : "Tree styles"}
                  </span>
                </div>
                <div className="style-option-grid tree-style-grid">
                  {TREE_STYLES.map((style) => (
                    <button
                      type="button"
                      key={style}
                      className={settings.treeStyle === style ? "is-active" : ""}
                      onClick={() => patchSettings({ treeStyle: style }, `Tree style ${style}`)}
                    >
                      {style}
                    </button>
                  ))}
                </div>
                <p className="section-copy">
                  {settings.treeStyle === "Branching Grove"
                    ? "Recursive Chīsana forks, randomized scraggle, and faceted crowns."
                    : settings.treeStyle === "Dryad Broadleaf"
                      ? "Environment-shaped allometry couples stature, girth, branching, foliage, droop, and roots."
                    : settings.treeStyle === "Structured Ash"
                      ? "A realistic four-level Ash: stratified lateral growth, terminal continuations, taper-coupled branches, textured bark, double leaf cards, and rooted wind."
                    : settings.treeStyle === "Cortiz Pines"
                      ? "The source pine geometry, needle silhouettes, bark maps, seasonal recoloring, and shared wind system."
                    : settings.treeStyle === "TreeGen Aspen"
                      ? "A slim, high-crowned aspen with fine upward branches and narrow leaf clusters."
                    : settings.treeStyle === "TreeGen Cambridge Oak"
                      ? "A low-splitting oak with a broad hemispherical crown and heavy lateral limbs."
                    : settings.treeStyle === "TreeGen Weeping Willow"
                      ? "A spreading multi-stem willow with arched limbs and long hanging foliage."
                    : settings.treeStyle === "TreeGen Fan Palm"
                      ? "A curved, ringed trunk topped by an open radial fan of long fronds."
                    : settings.treeStyle === "TreeGen Balsam Fir"
                      ? "A dense conical fir built from whorled branches and a tapered crown."
                    : settings.treeStyle === "Layered Pine"
                      ? "Broad overlapping foliage skirts recreate the sculpted pines in your reference."
                      : settings.treeStyle === "Spire Fir"
                        ? "Tall, narrow conifers make denser silhouettes without covering the terrain."
                        : "Seeded stands combine broad layered pines with narrow spire firs."}
                </p>
                {slider("treeDensity", "Tree count", 2, 30, 1)}
                {slider("treeScale", "Tree size", 0.55, 1.65, 0.01)}
                {slider("treeVariation", "Size variation", 0, 1, 0.01)}
                {slider("treeBrightness", "Tree brightness", 0.65, 1.75, 0.01)}
                {slider("treeClustering", "Forest clustering", 0, 1, 0.01)}
                {settings.treeStyle === "Branching Grove" ||
                settings.treeStyle === "Dryad Broadleaf" ||
                settings.treeStyle.startsWith("TreeGen") ? (
                  <>
                    {slider("treeBranching", "Branch complexity", 0.35, 0.94, 0.01)}
                    {slider("canopySize", "Canopy volume", 0.42, 1.3, 0.01)}
                  </>
                ) : (
                  <>
                    {slider("treeLayerCount", "Foliage layers", 3, 7, 1)}
                    {slider("canopySize", "Crown width", 0.42, 1.3, 0.01)}
                  </>
                )}
                {settings.treeStyle === "Dryad Broadleaf" && (
                  <div className="dryad-controls">
                    <span className="mini-label">Dryad morphology</span>
                    {slider("treeBranchAngle", "Branch angle", 0.3, 0.95, 0.01)}
                    {slider("treeLengthRatio", "Child length", 0.45, 0.88, 0.01)}
                    {slider("treeApicalBias", "Apical dominance", 0, 1, 0.01)}
                    {slider("treeVerticality", "Verticality", 0, 1, 0.01)}
                    {slider("treeDroop", "Gravity droop", 0, 0.65, 0.01)}
                    {slider("treeGirth", "Stem girth", 0.25, 1.4, 0.01)}
                    {slider("treeFoliageDensity", "Foliage density", 0.2, 1.5, 0.01)}
                    {slider("treeLeafSize", "Leaf cluster size", 0.5, 1.8, 0.01)}
                    {slider("treeRootCount", "Root count", 2, 8, 1)}
                    {slider("treeRootSpread", "Root spread", 0.2, 1.5, 0.01)}
                    <Toggle label="Reveal root systems" checked={flags.treeRoots} onChange={() => toggleFlag("treeRoots", "Tree roots")} />
                  </div>
                )}
                {settings.treeStyle.startsWith("TreeGen") && (
                  <div className="dryad-controls">
                    <span className="mini-label">tree-gen morphology</span>
                    {slider("treeBranchAngle", "Branch angle", 0.3, 0.95, 0.01)}
                    {slider("treeLengthRatio", "Branch length", 0.45, 0.88, 0.01)}
                    {slider("treeVerticality", "Upward growth", 0, 1, 0.01)}
                    {slider("treeDroop", "Gravity / droop", 0, 0.65, 0.01)}
                    {slider("treeGirth", "Stem girth", 0.25, 1.4, 0.01)}
                    {slider("treeFoliageDensity", "Foliage density", 0.2, 1.5, 0.01)}
                    {slider("treeLeafSize", "Leaf cluster size", 0.5, 1.8, 0.01)}
                  </div>
                )}
              </section>
              <section className="control-section">
                <div className="section-title">
                  <span>Stylized grass</span>
                  <span className="source-badge">Stylized Components</span>
                </div>
                <p className="section-copy">
                  Instanced blades and flowers share dirt, wind, patch, shadow, trampling, and translucency systems.
                </p>
                <span className="mini-label">Rendering contract</span>
                <div className="segmented-control fidelity-mode-control">
                  {(["Cortiz Fidelity", "Landscape Integrated"] as GrassRenderMode[]).map((mode) => (
                    <button
                      type="button"
                      key={mode}
                      className={settings.grassRenderMode === mode ? "is-active" : ""}
                      onClick={() => setGrassRenderMode(mode)}
                    >
                      {mode === "Cortiz Fidelity" ? "Fidelity" : "Integrated"}
                    </button>
                  ))}
                </div>
                <span className="mini-label">Season</span>
                <div className="preset-grid three-up">
                  {(["Spring", "Autumn", "Mars"] as GrassPresetName[]).map((preset) => (
                    <button
                      type="button"
                      key={preset}
                      className={settings.grassPreset === preset ? "is-active" : ""}
                      onClick={() => setGrassPreset(preset)}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <span className="mini-label">Sky</span>
                <div className="preset-grid three-up">
                  {(["Day", "Sunset", "Night"] as GrassSkyPresetName[]).map((preset) => (
                    <button
                      type="button"
                      key={preset}
                      className={settings.grassSkyPreset === preset ? "is-active" : ""}
                      onClick={() => setGrassSkyPreset(preset)}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <p className="section-copy">
                  Season changes the field materials. Sky updates the gradient, clouds, celestial light, fog, stars, and whole-scene color mood.
                </p>
                <div className="toggle-stack compact-toggles">
                  <Toggle label="Cross-billboard flowers" checked={flags.grassFlowers} onChange={() => toggleFlag("grassFlowers", "Stylized flowers")} />
                  <Toggle label="Rock trampling" checked={flags.grassTrampling} onChange={() => toggleFlag("grassTrampling", "Rock trampling")} />
                  <Toggle label="Backlit translucency" checked={flags.grassTranslucency} onChange={() => toggleFlag("grassTranslucency", "Grass translucency")} />
                  <Toggle label="Per-blade shadows" checked={flags.grassPerBladeShadows} onChange={() => toggleFlag("grassPerBladeShadows", "Per-blade shadows")} />
                </div>
              </section>

              <section className="control-section">
                <div className="section-title"><span>Blades</span></div>
                {slider("grassDensity", "Density · blades / unit²", 1, 300, 1)}
                {slider("grassMaxBlades", "Maximum blades", 100, 60000, 100)}
                {slider("grassSegments", "Bend segments", 1, 8, 1)}
                {slider("grassMinWidth", "Minimum width", 0.005, 0.5, 0.005)}
                {slider("grassMaxWidth", "Maximum width", 0.005, 0.5, 0.005)}
                {slider("grassMinLength", "Minimum length", 0.02, 3, 0.01)}
                {slider("grassMaxLength", "Maximum length", 0.02, 3, 0.01)}
                {slider("grassTiltMax", "Random tilt", 0, 1.5, 0.01)}
              </section>

              <section className="control-section">
                <div className="section-title"><span>Color and wind</span></div>
                <span className="mini-label">Wind motion</span>
                <div className="segmented-control">
                  {(["Rolling Field", "Natural Breeze"] as GrassWindStyle[]).map((style) => (
                    <button
                      type="button"
                      key={style}
                      className={settings.grassWindStyle === style ? "is-active" : ""}
                      onClick={() => setGrassWindStyle(style)}
                    >
                      {style}
                    </button>
                  ))}
                </div>
                <p className="section-copy">
                  Rolling Field sends broad, layered gusts across the grass instead of moving every blade in unison.
                </p>
                <ColorControl label="Blade base" value={settings.grassBottomColor} onChange={(value) => patchSettings({ grassBottomColor: value }, `Grass base ${value}`)} />
                <ColorControl label="Blade tip" value={settings.grassTopColor} onChange={(value) => patchSettings({ grassTopColor: value }, `Grass tip ${value}`)} />
                {slider("grassBrightness", "Brightness", 0.2, 2, 0.01)}
                {slider("grassGradStart", "Gradient start", 0, 0.9, 0.01)}
                {slider("grassGradEnd", "Gradient end", 0.1, 1, 0.01)}
                {slider("grassGradPower", "Gradient curve", 0.2, 6, 0.1)}
                <div className="toggle-stack compact-toggles">
                  <Toggle
                    label="Tint terrain to blade base"
                    checked={settings.grassTintFloor}
                    onChange={() => patchSettings({ grassTintFloor: !settings.grassTintFloor }, "Grass floor tint")}
                  />
                  <Toggle
                    label="Correct world-space wind"
                    checked={settings.grassWindFixLocal}
                    onChange={() => patchSettings({ grassWindFixLocal: !settings.grassWindFixLocal }, "Grass wind space")}
                  />
                </div>
                {slider("grassFlatFloorNormal", "Flatten terrain normal", 0, 1, 0.05)}
                {slider("grassWind", "Wind strength", 0, 0.25, 0.001)}
                {slider("grassWindSpeed", "Wind speed", 0.1, 6, 0.05)}
                {slider("grassWindFrequency", "Wind frequency", 0.05, 3, 0.025)}
                {slider("grassWindTurbulence", "Turbulence", 0, 1, 0.01)}
                {slider("grassWindLean", "Base lean", 0, 3, 0.05)}
                {slider("grassWindDirection", "Direction", 0, 6.28, 0.01, " rad")}
              </section>

              <section className="control-section">
                <div className="section-title"><span>Touch interaction</span></div>
                <p className="section-copy">
                  Press and drag directly across the terrain to brush the blades aside. They spring back after release.
                </p>
                {slider("grassTouchRadius", "Brush radius", 0.2, 2.4, 0.05)}
                {slider("grassTouchStrength", "Push strength", 0, 1.5, 0.01)}
                {slider("grassTouchSpring", "Spring back", 0.5, 14, 0.1)}
              </section>

              <section className="control-section">
                <div className="section-title"><span>Shared dirt and patches</span></div>
                <ColorControl label="Dirt color" value={settings.grassDirtColor} onChange={(value) => patchSettings({ grassDirtColor: value }, `Dirt color ${value}`)} />
                {slider("grassDirtCoverage", "Dirt coverage", 0, 1, 0.01)}
                {slider("grassDirtScale", "Dirt scale", 0.01, 1, 0.01)}
                {slider("grassDirtSoftness", "Dirt softness", 0.01, 0.5, 0.01)}
                {slider("grassDirtWarp", "Dirt warp", 0, 3, 0.05)}
                {slider("grassDirtCut", "Blade shortening", 0, 1, 0.01)}
                {slider("grassDirtBlend", "Blade dirt blend", 0, 1, 0.01)}
                <ColorControl label="Lush patches" value={settings.grassPatchLush} onChange={(value) => patchSettings({ grassPatchLush: value }, `Lush patch ${value}`)} />
                <ColorControl label="Dry patches" value={settings.grassPatchDry} onChange={(value) => patchSettings({ grassPatchDry: value }, `Dry patch ${value}`)} />
                <Toggle
                  label="Match grass colors"
                  checked={settings.grassPatchLinkColors}
                  onChange={() => patchSettings({ grassPatchLinkColors: !settings.grassPatchLinkColors }, "Grass patch color link")}
                />
                {slider("grassPatchStrength", "Patch strength", 0, 1, 0.01)}
                {slider("grassPatchScale", "Patch scale", 0.02, 1, 0.01)}
                {slider("grassPatchBias", "Dry bias", 0.2, 5, 0.1)}
              </section>

              <section className="control-section">
                <div className="section-title"><span>Ground texture and relief</span></div>
                <ColorControl label="Variation color" value={settings.grassGroundVariationColor} onChange={(value) => patchSettings({ grassGroundVariationColor: value }, `Ground variation ${value}`)} />
                {slider("grassGroundVariationStrength", "Variation strength", 0, 2, 0.05)}
                {slider("grassGroundVariationScale", "Variation scale", 0.01, 2, 0.01)}
                {slider("grassGroundGrainStrength", "Grain strength", 0, 2, 0.05)}
                {slider("grassGroundGrainScale", "Grain scale", 0.5, 20, 0.1)}
                {slider("grassGroundReliefStrength", "Relief strength", 0, 4, 0.05)}
                {slider("grassGroundReliefScale", "Relief scale", 0.05, 4, 0.05)}
              </section>

              <section className="control-section">
                <div className="section-title"><span>Trampling, shadows, translucency</span></div>
                {slider("grassRockRadiusMultiplier", "Rock radius", 0.2, 3, 0.05)}
                {slider("grassRockFalloff", "Rock falloff", 0.01, 3, 0.01)}
                {slider("grassRockFlatten", "Rock flatten", 0, 1, 0.01)}
                {slider("grassRockBend", "Rock splay", 0, 2, 0.01)}
                {slider("grassShadowStrength", "Shadow strength", 0, 1, 0.01)}
                {slider("grassShadowSamples", "Shadow taps", 1, 4, 1)}
                {slider("grassShadowSampleY", "Shadow sample height", 0, 1, 0.05)}
                {slider("grassShadowRadius", "Shadow softness", 0, 1.5, 0.01)}
                <ColorControl label="Transmission" value={settings.grassTransColor} onChange={(value) => patchSettings({ grassTransColor: value }, `Grass transmission ${value}`)} />
                {slider("grassTransStrength", "Transmission strength", 0, 3, 0.05)}
                {slider("grassTransPower", "Transmission falloff", 0.5, 16, 0.1)}
                {slider("grassTransTip", "Tip concentration", 0, 1, 0.05)}
                {slider("grassTransShadow", "Killed by shadow", 0, 1, 0.05)}
              </section>

              <section className="control-section">
                <div className="section-title">
                  <span>Flowers</span>
                  <span className="source-badge">
                    {settings.flowerStyle === "Atlas Flower Field"
                      ? "Procedural vegetation"
                      : "Stylized Components"}
                  </span>
                </div>
                <div className="preset-grid flower-style-grid">
                  {FLOWER_STYLES.map((style) => (
                    <button
                      type="button"
                      key={style}
                      className={settings.flowerStyle === style ? "is-active" : ""}
                      onClick={() => patchSettings(
                        style === "Atlas Flower Field"
                          ? {
                              flowerStyle: style,
                              flowerDensity: Math.max(settings.flowerDensity, 1.45),
                              flowerMaxCount: Math.max(settings.flowerMaxCount, 900),
                              flowerSize: Math.min(settings.flowerSize, 0.48),
                              flowerDirtMax: Math.max(settings.flowerDirtMax, 0.34),
                            }
                          : { flowerStyle: style },
                        `${style} selected`,
                      )}
                    >
                      {style}
                    </button>
                  ))}
                </div>
                <p className="section-copy">
                  {settings.flowerStyle === "Atlas Flower Field"
                    ? "Eight flower species, five painted petal variants, curved flower heads, patch ecology, near/middle/far silhouette tiers, rooted wind, and touch bending."
                    : "The original Stylized Components cross-card flower textures with editable recoloring and wind."}
                </p>
                {slider("flowerDensity", "Density", 0, 5, 0.05)}
                {slider("flowerMaxCount", "Maximum flowers", 1, settings.flowerStyle === "Atlas Flower Field" ? 5000 : 1000, 1)}
                {slider("flowerSize", "Size", 0.05, 3, 0.05)}
                {slider("flowerMix", settings.flowerStyle === "Atlas Flower Field" ? "Petal variant mix" : "Source variant mix", 0, 1, 0.05)}
                {settings.flowerStyle === "Cortiz Crosscards" && (
                  <>
                    <ColorControl label="Palette A" value={settings.flowerColorA} onChange={(value) => patchSettings({ flowerColorA: value }, `Flower A ${value}`)} />
                    <ColorControl label="Palette B" value={settings.flowerColorB} onChange={(value) => patchSettings({ flowerColorB: value }, `Flower B ${value}`)} />
                    <ColorControl label="Palette C" value={settings.flowerColorC} onChange={(value) => patchSettings({ flowerColorC: value }, `Flower C ${value}`)} />
                  </>
                )}
                <ColorControl label="Stem" value={settings.flowerStemColor} onChange={(value) => patchSettings({ flowerStemColor: value }, `Flower stem ${value}`)} />
                {slider("flowerBrightness", "Brightness", 0, 3, 0.05)}
                {slider("flowerDirtMax", "Hide on dirt", 0, 1, 0.05)}
                {slider("flowerWindStrength", "Wind strength", 0, 2, 0.01)}
                {slider("flowerWindSpeed", "Wind speed", 0, 5, 0.05)}
                {slider("flowerWindFrequency", "Wind frequency", 0, 3, 0.01)}
                {slider("flowerWindTurbulence", "Turbulence", 0, 1, 0.01)}
                {slider("flowerWindLean", "Lean", 0, 2, 0.01)}
                {slider("flowerBend", "Bend amplitude", 0, 1, 0.01)}
                {slider("flowerBendFrequency", "Bend frequency", 0, 20, 0.5)}
              </section>

              <section className="control-section">
                <div className="section-title">
                  <span>Cortiz pine bark</span>
                  <span className="source-badge">Source textures</span>
                </div>
                {slider("barkScale", "Texture scale", 0.1, 20, 0.1)}
                <ColorControl label="Bark tint" value={settings.barkTint} onChange={(value) => patchSettings({ barkTint: value }, `Bark tint ${value}`)} />
                {slider("barkTintStrength", "Tint strength", 0, 1, 0.05)}
                {slider("barkSaturation", "Saturation", 0, 2, 0.05)}
                {slider("barkBrightness", "Brightness", 0.1, 3, 0.05)}
                {slider("barkAOStrength", "AO strength", 0, 1, 0.05)}
                {slider("barkRelief", "Height relief", 0, 10, 0.1)}
              </section>

              <section className="control-section">
                <div className="section-title"><span>Cortiz pine foliage</span></div>
                <ColorControl label="Inner needles" value={settings.pineLeafBottom} onChange={(value) => patchSettings({ pineLeafBottom: value }, `Pine inner ${value}`)} />
                <ColorControl label="Outer needles" value={settings.pineLeafTop} onChange={(value) => patchSettings({ pineLeafTop: value }, `Pine outer ${value}`)} />
                <ColorControl label="Variation" value={settings.pineLeafVariationColor} onChange={(value) => patchSettings({ pineLeafVariationColor: value }, `Pine variation ${value}`)} />
                {slider("pineLeafGradPower", "Gradient curve", 0.2, 6, 0.1)}
                {slider("pineLeafBrightness", "Brightness", 0.1, 3, 0.05)}
                {slider("pineLeafVariationStrength", "Variation strength", 0, 2, 0.05)}
                {slider("pineLeafVariationScale", "Variation scale", 0.1, 20, 0.1)}
                {slider("pineLeafWindStrength", "Wind strength", 0, 3, 0.01)}
                {slider("pineLeafFlutterAmount", "Flutter amount", 0, 2, 0.05)}
                {slider("pineLeafFlutterSpeed", "Flutter speed", 0, 10, 0.1)}
                {slider("pineLeafDip", "Pendulum dip", 0, 1, 0.05)}
              </section>

              <section className="control-section">
                <div className="section-title">
                  <span>Stylized source rocks</span>
                  <span className="source-badge">GLB geometry</span>
                </div>
                {slider("rockCount", "Rock count", 0, 48, 1)}
                {slider("rockScale", "Rock size", 0.2, 2.5, 0.05)}
                {slider("rockVariation", "Shape variation", 0, 1, 0.01)}
                <ColorControl label="Rock tint" value={settings.rockTint} onChange={(value) => patchSettings({ rockTint: value }, `Rock tint ${value}`)} />
                <ColorControl label="Rock accent" value={settings.rockAccent} onChange={(value) => patchSettings({ rockAccent: value }, `Rock accent ${value}`)} />
                <div className="toggle-stack compact-toggles">
                  <Toggle label="Material override" checked={settings.stylizedMaterialOverride} onChange={() => patchSettings({ stylizedMaterialOverride: !settings.stylizedMaterialOverride }, "Stylized material override")} />
                  <Toggle label="Flat shading" checked={settings.stylizedFlatShading} onChange={() => patchSettings({ stylizedFlatShading: !settings.stylizedFlatShading }, "Stylized flat shading")} />
                </div>
                {slider("stylizedRoughness", "Roughness", 0, 1, 0.01)}
                {slider("stylizedMetalness", "Metalness", 0, 1, 0.01)}
                {slider("stylizedEnvIntensity", "Environment intensity", 0, 3, 0.05)}
              </section>

              <section className="control-section">
                <div className="section-title"><span>Shader diagnostics</span></div>
                <label className="select-control">
                  <span>Debug view</span>
                  <select
                    value={settings.grassDebugView}
                    onChange={(event) =>
                      patchSettings(
                        { grassDebugView: event.target.value as StudioSettings["grassDebugView"] },
                        `Grass debug view ${event.target.value}`,
                      )
                    }
                  >
                    {([
                      "Off",
                      "Height mask",
                      "Dirt mask",
                      "Rock influence",
                      "Shadow factor",
                      "Translucency only",
                      "Blade normals",
                      "Wind field",
                      "Color patches",
                    ] as const).map((view) => (
                      <option key={view}>{view}</option>
                    ))}
                  </select>
                </label>
              </section>
            </>
          )}

          {tab === "Water" && (
            <>
              <section className="control-section water-intro">
                <div className="section-title">
                  <span>Water renderer</span>
                  <span className="source-badge">
                    {settings.waterRenderer === "Uber Stylized" ? "norio / MatrixRex" : "Stylized Components"}
                  </span>
                </div>
                <div className="water-master-toggle">
                  <Toggle
                    label="Water layer"
                    detail={flags.showWater
                      ? "Visible in Fidelity and Integrated landscapes"
                      : "Off — terrain and grass remain unchanged"}
                    checked={flags.showWater}
                    onChange={() => toggleFlag("showWater", "Anime water")}
                  />
                </div>
                <div className="segmented-control water-renderer-control" aria-label="Water renderer">
                  {(["Uber Stylized", "Anime Cells"] as const).map((renderer) => (
                    <button
                      type="button"
                      key={renderer}
                      className={settings.waterRenderer === renderer ? "is-active" : ""}
                      onClick={() => patchSettings(
                        { waterRenderer: renderer },
                        `${renderer} water renderer selected`,
                      )}
                    >
                      {renderer}
                    </button>
                  ))}
                </div>
                <Toggle
                  label="Hide deep terrain"
                  detail={settings.waterHideDeepTerrain
                    ? "Deep lake centers show uninterrupted water"
                    : "Submerged terrain and the optional seabed remain visible"}
                  checked={settings.waterHideDeepTerrain}
                  onChange={() => patchSettings(
                    { waterHideDeepTerrain: !settings.waterHideDeepTerrain },
                    settings.waterHideDeepTerrain
                      ? "Deep terrain shown below water"
                      : "Deep terrain hidden below water",
                  )}
                />
                <div className="water-sample" aria-hidden="true">
                  <span /><span /><span />
                </div>
                <p className="section-copy">
                  {settings.waterRenderer === "Uber Stylized"
                    ? "Layered depth color, foam, shoreline, caustics, normals, reflections, refraction, specular light, and Gerstner motion share the same generated and painted water mask."
                    : "F1 minus SmoothF1 cel bands, noise distortion, star glints, and stacked ripples."}
                  {" "}Water starts on and remains available in both grass renderers.
                </p>
              </section>
              {settings.waterRenderer === "Uber Stylized" && (
                <section className="control-section">
                  <div className="section-title">
                    <span>Source water lab</span>
                    <span className="source-badge">Loads on demand</span>
                  </div>
                  <p className="section-copy">
                    The eight exact source presets, core layer switches, 100-property inspector, and alternate texture families stay out of the initial interface load.
                  </p>
                  <button
                    type="button"
                    className="secondary-action"
                    onClick={() => setAdvancedWaterInspectorOpen((open) => !open)}
                    aria-expanded={advancedWaterInspectorOpen}
                  >
                    {advancedWaterInspectorOpen ? "Close advanced water lab" : "Open advanced water lab"}
                  </button>
                </section>
              )}
              {settings.waterRenderer === "Uber Stylized" && advancedWaterInspectorOpen && (
                <Suspense
                  fallback={(
                    <section className="control-section">
                      <p className="section-copy">Loading source water controls…</p>
                    </section>
                  )}
                >
                  <UberWaterInspector
                    presetName={settings.uberWaterPreset}
                    overrides={settings.uberWaterOverrides}
                    onSelectPreset={(presetName) => patchSettings(
                      { uberWaterPreset: presetName, uberWaterOverrides: {} },
                      `${presetName} Uber Stylized water preset loaded`,
                    )}
                    onLiveOverrides={(uberWaterOverrides) => setSettings((current) => ({
                      ...current,
                      uberWaterOverrides,
                    }))}
                    onCommitOverrides={(uberWaterOverrides, message) => patchSettings(
                      { uberWaterOverrides },
                      message,
                    )}
                    onBeginGesture={beginGesture}
                    onCommitGesture={commitGesture}
                  />
                </Suspense>
              )}
              <section className="control-section">
                <div className="section-title">
                  <span>Water shape</span>
                  <span className="source-badge">Natural templates</span>
                </div>
                <div className="preset-grid water-pattern-grid">
                  {WATER_PATTERNS.map((pattern) => (
                    <button
                      type="button"
                      key={pattern}
                      className={settings.waterPattern === pattern ? "is-active" : ""}
                      onClick={() => selectWaterPattern(pattern)}
                    >
                      {pattern}
                    </button>
                  ))}
                </div>
                <p className="section-copy">
                  {WATER_PATTERN_DESCRIPTIONS[settings.waterPattern]}
                </p>
              </section>
              <section className="control-section">
                <div className="section-title"><span>Water regeneration</span></div>
                <Toggle
                  label="Keep water separate"
                  detail={settings.separateWaterSeed
                    ? `Locked to water seed ${settings.waterSeed}; New World preserves this layout and painted water`
                    : "New World regenerates lakes, streams, and painted water"}
                  checked={settings.separateWaterSeed}
                  onChange={toggleSeparateWater}
                />
                <button type="button" className="primary-action" onClick={randomizeWater}>
                  <Waves size={16} />
                  New water only
                </button>
                <button type="button" className="secondary-action" onClick={surpriseWater}>
                  <Dice5 size={16} />
                  Surprise me
                </button>
                <p className="section-copy">
                  New water keeps the selected template. Surprise me chooses a different natural system. Both clear painted strokes without changing the world seed or environment settings.
                </p>
              </section>
              <section className="control-section">
                <div className="section-title">
                  <span>Manual editing</span>
                  <span className="source-badge">One paint tool</span>
                </div>
                <p className="section-copy">
                  Water now shares the same easy painting palette as flowers and trees. Open it, choose a brush, then drag directly on the landscape.
                </p>
                <button type="button" className="primary-action" onClick={() => activatePaintTarget("Water")}>
                  <Paintbrush size={16} />
                  Open Landscape Paint
                </button>
              </section>
              <section className="control-section">
                <div className="section-title"><span>Natural shaping</span></div>
                {slider("waterNaturalBlend", "Natural surface blend", 0, 1, 0.01)}
                {slider("waterShoreIrregularity", "Shore irregularity", 0, 1, 0.01)}
                {slider("waterShoreScale", "Shore detail scale", 0.2, 3, 0.05)}
                {slider("waterPaintSoftness", "Shore softness", 0.05, 0.9, 0.01)}
                {slider("waterBasinDepth", "Painted basin depth", 0.12, 1.2, 0.02)}
              </section>
              <section className="control-section">
                <div className="section-title"><span>Rendering passes</span></div>
                <div className="toggle-stack compact-toggles">
                  <Toggle label="Parallax seabed" checked={flags.waterSeabed} onChange={() => toggleFlag("waterSeabed", "Water seabed")} />
                  {settings.waterRenderer === "Anime Cells" && (
                    <Toggle label="Depth intersection" checked={flags.waterIntersection} onChange={() => toggleFlag("waterIntersection", "Water intersection")} />
                  )}
                  <Toggle label="Wave simulation" checked={flags.waterWaveSimulation} onChange={() => toggleFlag("waterWaveSimulation", "Wave simulation")} />
                  <Toggle label="GPU sparkles" checked={flags.waterSparkles} onChange={() => toggleFlag("waterSparkles", "Water sparkles")} />
                </div>
              </section>
              <section className="control-section">
                <div className="section-title"><span>Shared surface</span></div>
                {settings.waterRenderer === "Anime Cells" && (
                  <>
                    {slider("waterScale", "Cell scale", 0.01, 1.5, 0.01)}
                    {slider("waterCellSmoothness", "Cell smoothness", 0.01, 2, 0.01)}
                    {slider("waterEdgeThreshold", "Edge threshold", 0, 0.3, 0.005)}
                    {slider("waterEdgeSoftness", "Edge softness", 0.001, 0.1, 0.005)}
                    {slider("waterFlowX", "Flow X", -0.5, 0.5, 0.01)}
                    {slider("waterFlowZ", "Flow Z", -0.5, 0.5, 0.01)}
                    {slider("waterSpeed", "Cell animation", 0, 3, 0.05)}
                    {slider("waterNoiseScale", "Noise scale", 0.1, 10, 0.01)}
                    {slider("waterNoiseFlowSpeed", "Noise flow", 0, 2, 0.01)}
                    {slider("waterDistortAmount", "Distortion", 0, 3, 0.01)}
                    <ColorControl label="Deep color" value={settings.waterDeepColor} onChange={(value) => patchSettings({ waterDeepColor: value }, `Water deep ${value}`)} />
                    <ColorControl label="Mid color" value={settings.waterMidColor} onChange={(value) => patchSettings({ waterMidColor: value }, `Water mid ${value}`)} />
                    <ColorControl label="Highlight" value={settings.waterHighlightColor} onChange={(value) => patchSettings({ waterHighlightColor: value }, `Water highlight ${value}`)} />
                    {slider("waterMidPosition", "Mid color position", 0.001, 0.999, 0.001)}
                  </>
                )}
                {slider("waterOpacity", "Opacity", 0, 1, 0.01)}
                {slider("waterDeepOpacity", "Deep opacity", 0, 1, 0.01)}
                {slider("waterFadeDistance", "Fade distance", 6, 80, 1)}
                {slider("waterFadeStrength", "Fade strength", 0.1, 5, 0.1)}
                {slider("waterLevel", "Waterline", -0.18, 0.42, 0.01)}
              </section>
              <section className="control-section">
                <div className="section-title"><span>Ripple event bus</span></div>
                {slider("rippleStrength", "Intensity", 0, 1.4, 0.01)}
                {slider("rippleSpeed", "Speed", 0.1, 4, 0.01)}
                {slider("rippleWidth", "Ring width", 0.01, 0.5, 0.01)}
                {slider("rippleDecay", "Decay", 0.1, 5, 0.01)}
                {slider("rippleRings", "Ring count", 1, 4, 1)}
                {slider("rippleSpacing", "Ring spacing", 0.05, 1.5, 0.01)}
                <div className="hint-card">
                  <Waves size={16} />
                  <span>Click anywhere on the water to send out a ripple.</span>
                </div>
              </section>
              <section className="control-section">
                <div className="section-title"><span>Seabed parallax</span></div>
                {slider("seabedDepth", "Depth", -2.5, -0.05, 0.01)}
                {slider("seabedScale", "Cell scale", 0.01, 1, 0.01)}
                {slider("seabedSpeed", "Cell speed", 0, 2, 0.01)}
                {slider("seabedFlowX", "Flow X", -0.5, 0.5, 0.005)}
                {slider("seabedFlowZ", "Flow Z", -0.5, 0.5, 0.005)}
                {slider("seabedEdgeThreshold", "Edge threshold", 0, 0.3, 0.005)}
                {slider("seabedEdgeSoftness", "Edge softness", 0.001, 0.1, 0.005)}
                <ColorControl label="Deep color" value={settings.seabedDeepColor} onChange={(value) => patchSettings({ seabedDeepColor: value }, `Seabed deep ${value}`)} />
                <ColorControl label="Highlight" value={settings.seabedHighlightColor} onChange={(value) => patchSettings({ seabedHighlightColor: value }, `Seabed highlight ${value}`)} />
                {slider("seabedOpacity", "Opacity", 0, 1, 0.01)}
              </section>
              <section className="control-section">
                <div className="section-title"><span>Depth intersection</span></div>
                {slider("intersectionLineWidth", "Line width", 0.005, 0.3, 0.005)}
                {slider("intersectionGlowWidth", "Glow width", 0.02, 0.8, 0.01)}
                <ColorControl label="Line color" value={settings.intersectionLineColor} onChange={(value) => patchSettings({ intersectionLineColor: value }, `Intersection line ${value}`)} />
                {slider("intersectionLineOpacity", "Line opacity", 0, 1, 0.01)}
                <ColorControl label="Glow color" value={settings.intersectionGlowColor} onChange={(value) => patchSettings({ intersectionGlowColor: value }, `Intersection glow ${value}`)} />
                {slider("intersectionGlowOpacity", "Glow opacity", 0, 1, 0.01)}
              </section>
              <section className="control-section">
                <div className="section-title"><span>Wave simulation</span></div>
                {slider("waveSpeed", "Propagation speed", 0.005, 0.49, 0.001)}
                {slider("waveDamping", "Damping", 0.9, 0.9999, 0.0001)}
                {slider("waveBorderWidth", "Border absorption", 0.01, 0.25, 0.005)}
                {slider("waveInjectionStrength", "Injection strength", 0, 1, 0.01)}
                {slider("waveInjectionAmplitude", "Injection amplitude", 0.1, 1, 0.01)}
                {slider("waveInjectionInterval", "Injection interval", 0.1, 5, 0.1)}
                {slider("waveBandWidth", "Band width", 0.1, 5, 0.1)}
                {slider("waveGradientScale", "Gradient scale", 0.5, 60, 0.5)}
                {slider("waveRingThreshold", "Ring threshold", 0.05, 1, 0.01)}
                {slider("waveEdgeSharpness", "Anime edge", 0, 1, 0.01)}
                {slider("waveSizeMultiplier", "Region size", 1, 10, 0.1)}
                <ColorControl label="Wave color" value={settings.waveColor} onChange={(value) => patchSettings({ waveColor: value }, `Wave color ${value}`)} />
                {slider("waveOpacity", "Wave opacity", 0, 1, 0.01)}
              </section>
              <section className="control-section">
                <div className="section-title"><span>Four-point sparkles</span></div>
                {slider("sparkleCount", "Count", 0, 500, 1)}
                {slider("sparkleSpread", "Spread", 2, 20, 0.1)}
                {slider("sparkleHeightOffset", "Height offset", 0, 0.2, 0.005)}
                {slider("sparkleMinSize", "Minimum size", 1, 40, 1)}
                {slider("sparkleMaxSize", "Maximum size", 1, 80, 1)}
                {slider("sparkleMinLife", "Minimum lifetime", 0.1, 10, 0.1)}
                {slider("sparkleMaxLife", "Maximum lifetime", 0.1, 15, 0.1)}
                <ColorControl label="Sparkle color" value={settings.sparkleColor} onChange={(value) => patchSettings({ sparkleColor: value }, `Sparkle color ${value}`)} />
                {slider("sparkleIntensity", "Intensity", 0.1, 15, 0.1)}
                {slider("sparkleArmSharpness", "Arm sharpness", 1, 40, 0.5)}
                {slider("sparkleArmFalloff", "Arm falloff", 0.1, 8, 0.1)}
                {slider("sparkleGlowRadius", "Glow radius", 0.5, 12, 0.1)}
              </section>
            </>
          )}

          {tab === "Atmosphere" && (
            <>
              <section className="control-section">
                <div className="section-title"><span>Daylight</span></div>
                <div className="time-readout">
                  {isNightTime ? <Moon size={18} /> : <SunMedium size={18} />}
                  <strong>{formatTime(settings.timeOfDay)}</strong>
                  <span>{timePeriod(settings.timeOfDay)}</span>
                </div>
                <p className="section-copy">
                  Use the clock dock along the bottom edge for continuous daylight control.
                </p>
                {slider("fog", "Distance fog", 0, 0.8, 0.01)}
              </section>
              <section className="control-section">
                <div className="section-title"><span>Quick light</span></div>
                <div className="quick-time-grid">
                  {([
                    ["Morning", 8.25, "Day"],
                    ["Noon", 12, "Day"],
                    ["Golden", 17.25, "Sunset"],
                    ["Night", 21, "Night"],
                  ] as Array<[string, number, GrassSkyPresetName]>).map(([label, value, skyPreset]) => (
                    <button
                      type="button"
                      key={label}
                      onClick={() => animateTimeTo(value, label, skyPreset)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </section>
            </>
          )}

          {tab === "Diagnostics" && (
            <>
              <section className="control-section">
                <div className="section-title">
                  <span>Comparison views</span>
                  <span className="source-badge">1280 × 720</span>
                </div>
                <p className="section-copy">
                  Deterministic views for material, camera-distance, and day/night checks.
                </p>
                <div className="preset-grid three-up">
                  {(["Field Day", "Overview Day", "Field Night"] as const).map((view) => (
                    <button type="button" key={view} onClick={() => setReviewView(view)}>
                      {view}
                    </button>
                  ))}
                </div>
              </section>
              <section className="control-section">
                <div className="section-title">
                  <span>Overrides</span>
                  <span className="source-badge">Live</span>
                </div>
                <p className="section-copy">
                  Modern equivalents of the original debug toolkit, connected to the scene.
                </p>
                <div className="toggle-stack">
                  {diagnostics.map(([key, label, detail]) => (
                    <Toggle
                      key={key}
                      label={label}
                      detail={detail}
                      checked={flags[key]}
                      onChange={() => toggleFlag(key, label)}
                    />
                  ))}
                </div>
              </section>
              <section className="control-section">
                <div className="section-title"><span>Composite styles</span></div>
                <span className="mini-label">Heightmap AO tint</span>
                <div className="segmented-control style-control">
                  {["Multiply", "Tint + Color", "Ground Color"].map((style) => (
                    <button
                      type="button"
                      key={style}
                      className={aoStyle === style ? "is-active" : ""}
                      onClick={() => {
                        setAOStyle(style);
                        addLog(`Heightmap AO style set to ${style}`);
                      }}
                    >
                      {style}
                    </button>
                  ))}
                </div>
                <span className="mini-label">GTAO composite</span>
                <div className="segmented-control style-control">
                  {["Multiply", "Tint + Color", "Ground Color"].map((style) => (
                    <button
                      type="button"
                      key={style}
                      className={gtaoStyle === style ? "is-active" : ""}
                      onClick={() => {
                        setGtaoStyle(style);
                        addLog(`GTAO style set to ${style}`);
                      }}
                    >
                      {style}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="secondary-action"
                  onClick={() => {
                    if (!flags.aoPreview) toggleFlag("aoPreview", "AO preview");
                    addLog("Heightmap AO preview baked from current terrain", "scene");
                  }}
                >
                  Bake AO preview
                </button>
              </section>
              <section className="control-section tweakables">
                <div className="section-title"><span>Tweakables</span></div>
                <details open>
                  <summary>General</summary>
                  {slider("exposure", "Exposure", 0.4, 3, 0.05)}
                  {slider("birdHeight", "Bird height", 0, 1, 0.01, "%")}
                </details>
                <details>
                  <summary>Sky & clouds</summary>
                  {slider("cloudHeight", "Cloud height", 0, 1, 0.01, "%")}
                  {slider("cloudOpacity", "Cloud opacity", 0, 1, 0.01, "%")}
                  {slider("cloudLayers", "Cloud layers", 1, 9, 1)}
                  {slider("cloudSpacing", "Layer spacing", 0, 0.2, 0.01)}
                  {slider("cloudRim", "Cloud rim light", 0, 1, 0.01, "%")}
                  {slider("cloudMaskIntensity", "Mask intensity", 0, 1, 0.01, "%")}
                  {slider("cloudScale", "Cloud scale", 0.08, 0.8, 0.01)}
                  <ColorControl
                    label="Cloud bottom"
                    value={settings.cloudBottomColor}
                    onChange={(value) => patchSettings({ cloudBottomColor: value }, `Cloud bottom color ${value}`)}
                  />
                  <ColorControl
                    label="Cloud top"
                    value={settings.cloudTopColor}
                    onChange={(value) => patchSettings({ cloudTopColor: value }, `Cloud top color ${value}`)}
                  />
                  <ColorControl
                    label="Shadow tint"
                    value={settings.cloudShadowTint}
                    onChange={(value) => patchSettings({ cloudShadowTint: value }, `Cloud shadow tint ${value}`)}
                  />
                </details>
                <details>
                  <summary>Sun</summary>
                  {slider("sunGlow", "Glow intensity", 0, 2, 0.01, "%")}
                  {slider("sunStreaks", "Streak intensity", 0, 2, 0.01, "%")}
                  <ColorControl
                    label="Glow color"
                    value={settings.sunGlowColor}
                    onChange={(value) => patchSettings({ sunGlowColor: value }, `Sun glow color ${value}`)}
                  />
                  <ColorControl
                    label="Streak color"
                    value={settings.sunStreaksColor}
                    onChange={(value) => patchSettings({ sunStreaksColor: value }, `Sun streak color ${value}`)}
                  />
                </details>
                <details>
                  <summary>Night rim light</summary>
                  {slider("rimHorizontal", "Left / right bias", 0, 1, 0.01, "%")}
                  {slider("rimVertical", "Vertical bias", 0, 1, 0.01, "%")}
                </details>
                <details>
                  <summary>Heightmap AO</summary>
                  {slider("aoBakeHeight", "Bake height", 0, 2, 0.01)}
                  {slider("aoFadeHeight", "Fade height", 0, 3, 0.01)}
                  {slider("aoStrength", "Strength", 0, 1, 0.01, "%")}
                  {slider("aoFalloff", "Light falloff", 0, 1, 0.01, "%")}
                </details>
                <details>
                  <summary>Height fog</summary>
                  {slider("fogMorning", "Morning strength", 0, 1, 0.01, "%")}
                  {slider("fogDay", "Day strength", 0, 1, 0.01, "%")}
                  {slider("fogEvening", "Evening strength", 0, 1, 0.01, "%")}
                  {slider("fogNight", "Night strength", 0, 1, 0.01, "%")}
                  {slider("fogBottom", "Fog bottom height", -2, 2, 0.05)}
                  {slider("fogTop", "Fog top height", 0, 4, 0.05)}
                  {slider("fogNoise", "Noise amount", 0, 1, 0.01, "%")}
                  {slider("fogScale", "Noise scale", 0, 1, 0.01, "%")}
                  {slider("fogSpeed", "Drift speed", 0, 1, 0.01, "%")}
                </details>
                <details>
                  <summary>Distance fog</summary>
                  {slider("dayFogIntensity", "Day intensity", 0, 1, 0.01, "%")}
                  {slider("nightFogIntensity", "Night intensity", 0, 1, 0.01, "%")}
                  {slider("dayMaxDistance", "Day max distance", 20, 100, 1)}
                  {slider("nightMaxDistance", "Night max distance", 15, 80, 1)}
                </details>
                <details>
                  <summary>God rays</summary>
                  {slider("godrayBeam", "Beam opacity", 0, 1, 0.01, "%")}
                  {slider("godrayGround", "Ground opacity", 0, 1, 0.01, "%")}
                  {slider("godrayLower", "Lower amount", -1, 1, 0.01)}
                  {slider("godraySpread", "Spread", 0, 2, 0.01, "%")}
                  {slider("godrayConvergence", "Convergence", 0, 1, 0.01, "%")}
                  <ColorControl
                    label="Ground color"
                    value={settings.godrayGroundColor}
                    onChange={(value) => patchSettings({ godrayGroundColor: value }, `Godray ground color ${value}`)}
                  />
                </details>
                <button
                  type="button"
                  className="secondary-action log-combos"
                  onClick={() => {
                    const active = Object.entries(flags)
                      .filter(([, enabled]) => enabled)
                      .map(([name]) => name)
                      .join(", ");
                    addLog(`Active combinations: ${active}`, "system");
                  }}
                >
                  Log active combinations
                </button>
              </section>
            </>
          )}
        </div>

        <div className="inspector-footer">
          <button type="button" onClick={resetAll}>
            <RotateCcw size={15} />
            Reset defaults
          </button>
          <span>R randomize · Space pause</span>
        </div>
      </aside>

      <aside className={`devlog-panel ${logOpen ? "is-open" : ""}`}>
        <button
          type="button"
          className="devlog-handle"
          onClick={() => setLogOpen((value) => !value)}
          aria-label={logOpen ? "Hide development log" : "Show development log"}
        >
          {logOpen ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
        </button>
        <div className="devlog-content">
          <div className="devlog-heading">
            <div>
              <span className="eyebrow">Development log</span>
              <h2>Changes</h2>
            </div>
            <span className="log-count">{logs.length}</span>
          </div>
          <div className="devlog-status">
            <span className="pulse-ring"><Activity size={13} /></span>
            <span>
              <strong>Renderer healthy</strong>
              <small>Scene updates are being recorded</small>
            </span>
          </div>
          <div className="log-list" aria-live="polite">
            {[...logs].reverse().map((entry) => (
              <div className={`log-entry log-${entry.category}`} key={entry.id}>
                <span className="log-node" />
                <span>
                  <strong>{entry.message}</strong>
                  <time>{entry.time}</time>
                </span>
              </div>
            ))}
          </div>
          <button type="button" className="export-log" onClick={exportLogs}>
            <Download size={15} />
            Export complete log
          </button>
        </div>
      </aside>

      {paintPanelOpen && (
        <section
          ref={paintPanelRef}
          className={`landscape-paint-panel ${paintPanelCollapsed ? "is-collapsed" : ""} ${paintPanelPosition ? "is-positioned" : ""}`}
          role="dialog"
          aria-label="Landscape Paint"
          style={paintPanelPosition
            ? {
                left: `${paintPanelPosition.x}px`,
                top: `${paintPanelPosition.y}px`,
                right: "auto",
                bottom: "auto",
                transform: "none",
              }
            : undefined}
        >
          <div className="landscape-paint-heading">
            <div
              className="paint-panel-drag-region"
              onPointerDown={beginPaintPanelDrag}
              onPointerMove={movePaintPanel}
              onPointerUp={endPaintPanelDrag}
              onPointerCancel={endPaintPanelDrag}
              onDoubleClick={togglePaintPanelCollapsed}
              title="Drag to move · double-click to collapse"
            >
              <GripHorizontal className="paint-panel-grip" size={16} aria-hidden="true" />
              <div>
                <span className="eyebrow">Manual editing</span>
                <h2>Landscape Paint</h2>
                <small className="paint-panel-collapsed-summary">
                  {paintWorkspaceMode === "Move View"
                    ? "Move View · orbit and pan"
                    : `${paintTarget} · ${paintMode} · ${settings.landscapeBrushShape}`}
                </small>
              </div>
            </div>
            <div className="paint-panel-heading-actions">
              <button
                type="button"
                className="panel-close"
                onClick={togglePaintPanelCollapsed}
                aria-label={paintPanelCollapsed ? "Expand Landscape Paint" : "Collapse Landscape Paint"}
                aria-expanded={!paintPanelCollapsed}
                title={paintPanelCollapsed ? "Expand tool" : "Collapse tool"}
              >
                {paintPanelCollapsed ? <Maximize2 size={16} /> : <Minimize2 size={16} />}
              </button>
              <button type="button" className="panel-close" onClick={closeLandscapePaint}>
                <X size={17} />
                <span className="sr-only">Close Landscape Paint</span>
              </button>
            </div>
          </div>

          {!paintPanelCollapsed && (
            <>
          <div className="paint-workspace-switch" aria-label="Canvas interaction">
            <button
              type="button"
              className={paintWorkspaceMode === "Paint" ? "is-active" : ""}
              onClick={() => selectPaintWorkspaceMode("Paint")}
              aria-pressed={paintWorkspaceMode === "Paint"}
            >
              <Paintbrush size={15} />
              <span>
                <strong>Paint</strong>
                <small>Drag to apply</small>
              </span>
            </button>
            <button
              type="button"
              className={paintWorkspaceMode === "Move View" ? "is-active" : ""}
              onClick={() => selectPaintWorkspaceMode("Move View")}
              aria-pressed={paintWorkspaceMode === "Move View"}
            >
              <Navigation size={15} />
              <span>
                <strong>Move View</strong>
                <small>Orbit, pan, zoom</small>
              </span>
            </button>
          </div>
          <p className="paint-navigation-note">
            Paint with drag · Alt-drag rotates · right-drag pans · wheel zooms. On touch, choose Move View.
          </p>
          <div className="paint-target-switch" aria-label="Paint material">
            {([
              ["Terrain", Mountain],
              ["Water", Waves],
              ["Flowers", Flower2],
              ["Trees", TreePine],
            ] as Array<[LandscapePaintTarget, typeof Waves]>).map(([target, Icon]) => (
              <button
                type="button"
                key={target}
                className={paintTarget === target ? "is-active" : ""}
                onClick={() => activatePaintTarget(target)}
                aria-pressed={paintTarget === target}
              >
                <Icon size={15} />
                {target}
              </button>
            ))}
          </div>

          <div className="paint-panel-scroll">
            <div className="paint-mode-row">
              <span className="mini-label">Brush action</span>
              <div className={`segmented-control ${paintTarget === "Water" ? "" : paintTarget === "Terrain" ? "four-up" : "two-up"}`}>
                {(paintTarget === "Terrain"
                  ? (["Raise", "Lower", "Flatten", "Smooth"] as LandscapePaintMode[])
                  : paintTarget === "Water"
                    ? (["Add", "Deepen", "Erase"] as LandscapePaintMode[])
                    : (["Add", "Erase"] as LandscapePaintMode[])
                ).map((mode) => (
                  <button
                    type="button"
                    key={mode}
                    className={paintMode === mode ? "is-active" : ""}
                    onClick={() => selectLandscapePaintMode(mode)}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            <p className="paint-instruction">
              {paintWorkspaceMode === "Move View"
                ? "Move the camera, then switch back to Paint. WASD moves and arrow keys rotate the viewpoint."
                : paintTarget === "Terrain"
                  ? paintMode === "Lower"
                    ? "Drag to carve valleys and lower ground. Water and ecology remain attached to the edited field."
                    : paintMode === "Flatten"
                      ? "Drag to level the surrounding ground toward the height where the stroke began."
                      : paintMode === "Smooth"
                        ? "Drag to soften only the terrain beneath the brush while preserving the wider landform."
                        : "Drag to raise hills and sculpt stronger silhouettes."
                : paintTarget === "Water"
                ? paintMode === "Deepen"
                  ? "Drag over water to make a deeper, darker channel or basin."
                  : paintMode === "Erase"
                    ? "Drag to trim generated or painted water and reshape the shore."
                    : "Drag to add connected ponds, streams, and shoreline water. Flow follows nearby lower ground."
                : paintMode === "Erase"
                  ? `Drag to clear ${paintTarget.toLowerCase()}, including generated ones.`
                  : `Drag to plant natural clusters of ${paintTarget.toLowerCase()}.`}
            </p>

            <div className="paint-brush-shape-control">
              <span className="mini-label">Brush shape</span>
              <div className="segmented-control">
                {(["Precision", "Ribbon", "Area"] as LandscapeBrushShape[]).map((shape) => (
                  <button
                    type="button"
                    key={shape}
                    className={settings.landscapeBrushShape === shape ? "is-active" : ""}
                    onClick={() => patchSettings(
                      { landscapeBrushShape: shape },
                      `${shape} landscape brush selected`,
                    )}
                  >
                    {shape}
                  </button>
                ))}
              </div>
              <small>
                {settings.landscapeBrushShape === "Precision"
                  ? "A small crosshair for exact edges and individual placements."
                  : settings.landscapeBrushShape === "Ribbon"
                    ? "A narrow continuous stroke that follows your drag direction."
                    : "A broad footprint for quickly filling larger natural areas."}
              </small>
            </div>

            <div className="paint-brush-controls">
              {slider("waterBrushSize", "Brush size", 0.18, 2.4, 0.02)}
              {slider(
                "waterBrushStrength",
                paintTarget === "Terrain"
                  ? "Sculpt strength"
                  : paintTarget === "Water"
                    ? "Depth / strength"
                    : "Plant density",
                0.1,
                1,
                0.01,
              )}
            </div>

            {paintTarget === "Terrain" && (
              <div className="paint-material-options">
                <span className="mini-label">Shared terrain field</span>
                <p className="paint-option-note">
                  Sculpting updates terrain, shore carving, trees, flowers, Lucky, and camera collision together. Switch Field view in Terrain Lab to inspect elevation, slope, or roughness.
                </p>
              </div>
            )}

            {paintTarget === "Flowers" && (
              <div className="paint-material-options">
                <span className="mini-label">Flower look</span>
                <div className="segmented-control two-up">
                  {FLOWER_STYLES.map((style) => (
                    <button
                      type="button"
                      key={style}
                      className={settings.flowerStyle === style ? "is-active" : ""}
                      onClick={() => patchSettings({ flowerStyle: style }, `${style} selected`)}
                    >
                      {style === "Cortiz Crosscards" ? "Stylized" : "Atlas field"}
                    </button>
                  ))}
                </div>
                {settings.flowerStyle === "Cortiz Crosscards" ? (
                  <div className="paint-color-grid">
                    <ColorControl label="Flower color A" value={settings.flowerColorA} onChange={(value) => patchSettings({ flowerColorA: value }, `Flower A ${value}`)} />
                    <ColorControl label="Flower color B" value={settings.flowerColorB} onChange={(value) => patchSettings({ flowerColorB: value }, `Flower B ${value}`)} />
                    <ColorControl label="Flower color C" value={settings.flowerColorC} onChange={(value) => patchSettings({ flowerColorC: value }, `Flower C ${value}`)} />
                  </div>
                ) : (
                  <p className="paint-option-note">Atlas field uses its eight painted flower species and five petal variants.</p>
                )}
              </div>
            )}

            {paintTarget === "Trees" && (
              <div className="paint-material-options">
                <label className="select-control paint-style-select">
                  <span>Tree style</span>
                  <select
                    value={settings.treeStyle}
                    onChange={(event) => patchSettings({ treeStyle: event.target.value as TreeStyle }, `Tree style ${event.target.value}`)}
                  >
                    {TREE_STYLES.map((style) => <option key={style}>{style}</option>)}
                  </select>
                </label>
                <span className="mini-label">Canopy palette</span>
                <div className="foliage-palette-grid compact-palette-grid">
                  {(Object.entries(FOLIAGE_PALETTES) as Array<
                    [FoliagePaletteName, (typeof FOLIAGE_PALETTES)[FoliagePaletteName]]
                  >).map(([name, palette]) => (
                    <button
                      type="button"
                      key={name}
                      className={settings.foliagePalette === name ? "is-active" : ""}
                      onClick={() => patchSettings({ foliagePalette: name }, `Leaf palette ${name}`)}
                    >
                      <i style={{ background: `linear-gradient(135deg, ${palette.dark}, ${palette.mid} 55%, ${palette.light})` }} />
                      <span>{name}</span>
                    </button>
                  ))}
                </div>
                <div className="paint-color-grid">
                  <ColorControl label="Pine inner color" value={settings.pineLeafBottom} onChange={(value) => patchSettings({ pineLeafBottom: value }, `Pine inner ${value}`)} />
                  <ColorControl label="Pine outer color" value={settings.pineLeafTop} onChange={(value) => patchSettings({ pineLeafTop: value }, `Pine outer ${value}`)} />
                </div>
                {slider("treeBrightness", "Tree brightness", 0.65, 1.75, 0.01)}
                <p className="paint-option-note">
                  Canopy palettes recolor broadleaf and procedural trees. Pine inner and outer colors directly recolor the layered pines shown in the scene.
                </p>
              </div>
            )}

            <div className="paint-status-card">
              <span className="paint-status-dot" aria-hidden="true" />
              <span>
                <strong>{paintMode} {paintTarget}</strong>
                <small>{paintedPointCount} saved control points · one drag is one Undo</small>
              </span>
            </div>
          </div>

          <div className="landscape-paint-footer">
            <button
              type="button"
              className="paint-clear-button"
              onClick={clearPaintedTarget}
              disabled={!paintedPointCount}
            >
              <Trash2 size={14} />
              Clear {paintTarget.toLowerCase()}
            </button>
            <button type="button" className="paint-done-button" onClick={closeLandscapePaint}>
              Done
            </button>
          </div>
            </>
          )}
        </section>
      )}

      <div className="bottom-toolbar">
        <div
          className="camera-mode-switch"
          aria-label="Camera view. WASD moves and arrow keys rotate the viewpoint."
          title="WASD moves · arrow keys rotate · hold Shift for faster control"
        >
          <button
            type="button"
            className={settings.cameraMode === "Scenic" ? "is-active" : ""}
            onClick={() => patchSettings({ cameraMode: "Scenic" }, "Scenic composition applied")}
          >
            <Camera size={14} />
            Scenic
          </button>
          <button
            type="button"
            className={settings.cameraMode === "Close" ? "is-active" : ""}
            onClick={() => patchSettings({ cameraMode: "Close" }, "Close composition applied")}
          >
            <Sparkles size={14} />
            Close
          </button>
          <button
            type="button"
            className={settings.cameraMode === "Overview" ? "is-active" : ""}
            onClick={() => patchSettings({ cameraMode: "Overview" }, "Overview camera applied")}
          >
            <Mountain size={14} />
            Overview
          </button>
          <button
            type="button"
            className={settings.cameraMode === "Explore" ? "is-active" : ""}
            onClick={() => patchSettings({ cameraMode: "Explore" }, "Explore view enabled · WASD movement and arrow rotation")}
          >
            <Navigation size={14} />
            Explore
          </button>
        </div>
        <div className={`time-dock ${isNightTime ? "is-night" : "is-day"}`}>
          <div className="time-status" aria-live="polite">
            <span className="time-status-icon" aria-hidden="true">
              {isNightTime ? <Moon size={15} /> : <SunMedium size={16} />}
            </span>
            <span>
              <strong>{formatTime(settings.timeOfDay)}</strong>
              <small>{timePeriod(settings.timeOfDay)}</small>
            </span>
          </div>
          <label className="time-slider">
            <span className="sr-only">Time of day</span>
            <span className="time-track-labels" aria-hidden="true">
              <span>00</span><span>06</span><span>12</span><span>18</span><span>24</span>
            </span>
            <input
              type="range"
              min="0"
              max="23.75"
              step="0.25"
              value={settings.timeOfDay}
              style={{ "--time-progress": `${timeProgress}%` } as React.CSSProperties}
              onPointerDown={() => {
                cancelTimeAnimation();
                beginGesture();
              }}
              onPointerUp={() => commitGesture("Time of day", formatTime(settings.timeOfDay))}
              onPointerCancel={() => commitGesture("Time of day", formatTime(settings.timeOfDay))}
              onKeyDown={() => {
                cancelTimeAnimation();
                beginGesture();
              }}
              onKeyUp={() => commitGesture("Time of day", formatTime(settings.timeOfDay))}
              onChange={(event) => setLive("timeOfDay", Number(event.target.value))}
            />
          </label>
          <button
            type="button"
            className="day-night-toggle"
            onClick={() => animateTimeTo(
              isNightTime ? 13.25 : 21,
              isNightTime ? "Day" : "Night",
              isNightTime ? "Day" : "Night",
            )}
            aria-label={isNightTime ? "Switch to day" : "Switch to night"}
            aria-pressed={isNightTime}
          >
            <span className="day-night-thumb" aria-hidden="true" />
            <span><SunMedium size={13} />Day</span>
            <span><Moon size={12} />Night</span>
          </button>
        </div>
        <div className="bottom-actions">
          <IconButton
            label={paintPanelOpen ? "Close Landscape Paint" : "Open Landscape Paint"}
            onClick={paintPanelOpen ? closeLandscapePaint : openLandscapePaint}
            active={paintPanelOpen}
          >
            <Paintbrush size={17} />
          </IconButton>
          <IconButton
            label={flags.showWater ? "Hide water" : "Show water"}
            onClick={() => toggleFlag("showWater", "Anime water")}
            active={flags.showWater}
          >
            <Waves size={17} />
          </IconButton>
          <IconButton
            label={settings.paused ? "Resume animation" : "Pause animation"}
            onClick={() =>
              patchSettings(
                { paused: !settings.paused },
                settings.paused ? "World motion resumed" : "World motion paused",
              )
            }
            active={settings.paused}
          >
            {settings.paused ? <Play size={17} /> : <Pause size={17} />}
          </IconButton>
          <IconButton
            label="Reset camera"
            onClick={() => {
              sceneRef.current?.resetCamera();
              addLog("Camera reset to studio view", "scene");
            }}
          >
            <RotateCcw size={17} />
          </IconButton>
          {newWorldMenuOpen && (
            <div className="new-world-popover" role="menu" aria-label="New World options">
              <div className="new-world-popover-heading">
                <span>New World</span>
                <small>What should stay?</small>
              </div>
              <button type="button" role="menuitem" onClick={randomize}>
                <span className="new-world-option-icon"><Dice5 size={15} /></span>
                <span>
                  <strong>Keep constraints</strong>
                  <small>Same controls and painted ecology, new seed</small>
                </span>
                <kbd>R</kbd>
              </button>
              <button type="button" role="menuitem" className="is-original" onClick={generateOriginalWorld}>
                <span className="new-world-option-icon"><Sparkles size={15} /></span>
                <span>
                  <strong>Fresh original</strong>
                  <small>Curated Scenic view with harmonious terrain, plants, water, and sky</small>
                </span>
              </button>
            </div>
          )}
          <button
            type="button"
            className="randomize-button"
            onClick={() => setNewWorldMenuOpen((current) => !current)}
            aria-keyshortcuts="R"
            aria-haspopup="menu"
            aria-expanded={newWorldMenuOpen}
            title="Choose constrained regeneration or a fresh original world. R keeps constraints."
          >
            <Dice5 size={17} />
            New world
            <kbd>R</kbd>
            <ChevronUp className={newWorldMenuOpen ? "is-open" : ""} size={13} />
          </button>
        </div>
      </div>

      <input
        ref={importRef}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        onChange={importSetup}
      />
    </main>
  );
}
