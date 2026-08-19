export type BiomeName = "Meadow" | "Sakura" | "Alpine" | "Twilight";
export type TerrainStyle = "Little Landscapes" | "Infinite Terrain";
export type TerrainRecipe =
  | "Original"
  | "Rolling Hills"
  | "Archipelago"
  | "River Valley"
  | "Canyon"
  | "Plateau";
export type TerrainSmoothing =
  | "Natural"
  | "Soft"
  | "Preserve Ridges"
  | "Cleanup Spikes";
export type TerrainDebugView = "Final" | "Elevation" | "Slope" | "Roughness";
export type TerrainPaintMode = "Raise" | "Lower" | "Flatten" | "Smooth";
export type StructureStyle =
  | "Off"
  | "Cottage Hamlet"
  | "Lakeside Villas"
  | "Woodland Chapel"
  | "Watchtower Outpost"
  | "Mixed Village";
export type StructurePalette =
  | "Landscape Match"
  | "Warm Plaster"
  | "Forest Timber"
  | "Sakura Clay"
  | "Alpine Stone";
export type StructureDebugView = "Final" | "Rule Plan";
export type TreeStyle =
  | "Branching Grove"
  | "Dryad Broadleaf"
  | "Structured Ash"
  | "Cortiz Pines"
  | "Layered Pine"
  | "Spire Fir"
  | "Mixed Conifers"
  | "TreeGen Aspen"
  | "TreeGen Cambridge Oak"
  | "TreeGen Weeping Willow"
  | "TreeGen Fan Palm"
  | "TreeGen Balsam Fir";
export type FoliagePaletteName =
  | "Sunny Lime"
  | "Evergreen"
  | "Blossom"
  | "Autumn"
  | "Lavender";
export type TerrainFinish =
  | "Clean"
  | "Grass"
  | "Slabs"
  | "Tiles"
  | "Checker"
  | "Poured"
  | "Woodland";
export type BorderStyle = "Soft Curb" | "Stone" | "Fence" | "Hedge" | "Rail" | "Open";
export type SkyMood = "Bright" | "Dawn" | "Forest" | "Night" | "Sunset";
export type DitherMode = "Diamond" | "Bayer";
export type GrassPresetName = "Spring" | "Autumn" | "Mars";
export type GrassSkyPresetName = "Day" | "Sunset" | "Night";
export type GrassRenderMode = "Cortiz Fidelity" | "Landscape Integrated";
export type GrassWindStyle = "Natural Breeze" | "Rolling Field";
export type WaterPaintMode = "Off" | "Add" | "Deepen" | "Erase";
export type LandscapePaintTarget = "Terrain" | "Water" | "Flowers" | "Trees";
export type LandscapePaintMode = "Add" | "Deepen" | "Erase" | TerrainPaintMode;
export type EcologyPaintTarget = Exclude<LandscapePaintTarget, "Terrain" | "Water">;
export type EcologyPaintMode = "Add" | "Erase";
export type LandscapeBrushShape = "Precision" | "Ribbon" | "Area";
export type WaterRenderer = "Anime Cells" | "Uber Stylized";
export type WaterPattern =
  | "Little Landscapes Network"
  | "Glacial Lake"
  | "Lake & Outlet"
  | "Meandering River"
  | "Wetland Chain"
  | "Delta Fan"
  | "Twin Coves";
export type UberWaterPresetName =
  | "anime"
  | "clear"
  | "genshin"
  | "murky"
  | "oldschool"
  | "tropical"
  | "wavy"
  | "wavy2";

export interface UberWaterOverrides {
  floats?: Record<string, number>;
  vectors?: Record<string, number[]>;
  colors?: Record<string, number[]>;
  textures?: Record<string, string | null>;
}

export interface WaterPaintStroke {
  x: number;
  z: number;
  radius: number;
  strength: number;
  mode: Exclude<WaterPaintMode, "Off">;
  /** Joins this sample to the previous sample so painted water is a continuous channel. */
  connectFromPrevious?: boolean;
}

export interface LandscapePaintPoint {
  x: number;
  z: number;
  radius: number;
  strength: number;
  /** Ground height captured when the stroke began, used by Flatten. */
  targetHeight?: number;
}

export interface TerrainPaintStroke extends LandscapePaintPoint {
  mode: TerrainPaintMode;
}

export interface EcologyPaintStroke extends LandscapePaintPoint {
  target: EcologyPaintTarget;
  mode: EcologyPaintMode;
}
export type CameraMode = "Scenic" | "Close" | "Overview" | "Explore";
export type ExploreCameraStyle = "Follow" | "Orbit";
export type ExploreAvatar = "None" | "Lucky";
export interface ExploreControlState {
  mode: ExploreCameraStyle;
  moveX: number;
  moveY: number;
  sprint: boolean;
}
export interface ExploreControlStore {
  current: ExploreControlState;
}
export type ScenePerformanceProfile =
  | "Studio"
  | "Mobile Saver"
  | "Mobile Balanced"
  | "Mobile Detailed";
export type GrassDebugView =
  | "Off"
  | "Height mask"
  | "Dirt mask"
  | "Rock influence"
  | "Shadow factor"
  | "Translucency only"
  | "Blade normals"
  | "Wind field"
  | "Color patches";
export type FlowerStyle = "Cortiz Crosscards" | "Atlas Flower Field";

export interface StudioSettings {
  seed: number;
  biome: BiomeName;
  terrainStyle: TerrainStyle;
  terrainHeight: number;
  terrainRoughness: number;
  islandSize: number;
  terrainNoiseScale: number;
  terrainOctaves: number;
  terrainPersistence: number;
  terrainLacunarity: number;
  terrainRidge: number;
  terrainWarp: number;
  terrainFalloff: number;
  terrainRecipe: TerrainRecipe;
  terrainSmoothing: TerrainSmoothing;
  terrainSmoothingStrength: number;
  terrainFieldSegments: number;
  terrainDebugView: TerrainDebugView;
  terrainPaintStrokes: TerrainPaintStroke[];
  structureStyle: StructureStyle;
  structurePalette: StructurePalette;
  structureDensity: number;
  structureScale: number;
  structureVariation: number;
  structureSeedOffset: number;
  structureWarmWindows: boolean;
  structureDebugView: StructureDebugView;
  infiniteChunkSize: number;
  infiniteSegments: number;
  infiniteScale: number;
  infiniteAmplitude: number;
  infiniteBorderNoise: number;
  infiniteBorderNoiseScale: number;
  infiniteRadius: number;
  infiniteGroundOffset: number;
  infiniteGroundFade: number;
  infiniteDitherMode: DitherMode;
  infinitePixelSize: number;
  infiniteWindLineStrength: number;
  treeStyle: TreeStyle;
  treeDensity: number;
  treeBranching: number;
  canopySize: number;
  treeScale: number;
  treeVariation: number;
  treeBrightness: number;
  treeLayerCount: number;
  treeClustering: number;
  treeBranchAngle: number;
  treeLengthRatio: number;
  treeApicalBias: number;
  treeVerticality: number;
  treeDroop: number;
  treeGirth: number;
  treeFoliageDensity: number;
  treeLeafSize: number;
  treeRootCount: number;
  treeRootSpread: number;
  shrubDensity: number;
  foliageRings: number;
  foliageScale: number;
  foliageSpread: number;
  foliagePalette: FoliagePaletteName;
  outerGrassTint: string;
  terrainFinish: TerrainFinish;
  terrainFinishTint: string;
  terrainPatternScale: number;
  terrainSurfaceRoughness: number;
  borderStyle: BorderStyle;
  borderColor: string;
  borderAccentColor: string;
  borderWidth: number;
  borderHeight: number;
  skyMood: SkyMood;
  ambientIntensity: number;
  sunIntensity: number;
  grassRenderMode: GrassRenderMode;
  cameraMode: CameraMode;
  grassDensity: number;
  grassMaxBlades: number;
  grassWind: number;
  grassWindStyle: GrassWindStyle;
  grassPreset: GrassPresetName;
  grassSkyPreset: GrassSkyPresetName;
  grassMinWidth: number;
  grassMaxWidth: number;
  grassMinLength: number;
  grassMaxLength: number;
  grassSegments: number;
  grassTiltMax: number;
  grassBottomColor: string;
  grassTopColor: string;
  grassBrightness: number;
  grassGradStart: number;
  grassGradEnd: number;
  grassGradPower: number;
  grassPatchLush: string;
  grassPatchDry: string;
  grassPatchStrength: number;
  grassPatchScale: number;
  grassPatchBias: number;
  grassShadowStrength: number;
  grassShadowSamples: number;
  grassShadowSampleY: number;
  grassShadowRadius: number;
  grassTintFloor: boolean;
  grassFlatFloorNormal: number;
  grassPatchLinkColors: boolean;
  grassDirtColor: string;
  grassDirtScale: number;
  grassDirtCoverage: number;
  grassDirtSoftness: number;
  grassDirtWarp: number;
  grassDirtCut: number;
  grassDirtBlend: number;
  grassGroundVariationColor: string;
  grassGroundVariationStrength: number;
  grassGroundVariationScale: number;
  grassGroundGrainStrength: number;
  grassGroundGrainScale: number;
  grassGroundReliefStrength: number;
  grassGroundReliefScale: number;
  grassRockRadiusMultiplier: number;
  grassRockFalloff: number;
  grassRockFlatten: number;
  grassRockBend: number;
  grassTransColor: string;
  grassTransStrength: number;
  grassTransPower: number;
  grassTransTip: number;
  grassTransShadow: number;
  grassWindSpeed: number;
  grassWindFrequency: number;
  grassWindTurbulence: number;
  grassWindLean: number;
  grassWindDirection: number;
  grassWindFixLocal: boolean;
  grassTouchRadius: number;
  grassTouchStrength: number;
  grassTouchSpring: number;
  grassDebugView: GrassDebugView;
  flowerStyle: FlowerStyle;
  flowerDensity: number;
  flowerMaxCount: number;
  flowerMix: number;
  flowerSize: number;
  flowerColorA: string;
  flowerColorB: string;
  flowerColorC: string;
  flowerStemColor: string;
  flowerBrightness: number;
  flowerWindStrength: number;
  flowerWindSpeed: number;
  flowerWindFrequency: number;
  flowerWindTurbulence: number;
  flowerWindLean: number;
  flowerBend: number;
  flowerBendFrequency: number;
  flowerDirtMax: number;
  ecologyPaintStrokes: EcologyPaintStroke[];
  barkScale: number;
  barkTint: string;
  barkTintStrength: number;
  barkSaturation: number;
  barkBrightness: number;
  barkAOStrength: number;
  barkRelief: number;
  pineLeafBottom: string;
  pineLeafTop: string;
  pineLeafGradPower: number;
  pineLeafBrightness: number;
  pineLeafVariationColor: string;
  pineLeafVariationStrength: number;
  pineLeafVariationScale: number;
  pineLeafWindStrength: number;
  pineLeafFlutterAmount: number;
  pineLeafFlutterSpeed: number;
  pineLeafDip: number;
  stylizedMaterialOverride: boolean;
  stylizedRoughness: number;
  stylizedMetalness: number;
  stylizedEnvIntensity: number;
  stylizedFlatShading: boolean;
  rockCount: number;
  rockScale: number;
  rockVariation: number;
  rockTint: string;
  rockAccent: string;
  waterRenderer: WaterRenderer;
  uberWaterPreset: UberWaterPresetName;
  uberWaterOverrides: UberWaterOverrides;
  separateWaterSeed: boolean;
  waterSeed: number;
  waterPattern: WaterPattern;
  waterScale: number;
  waterSpeed: number;
  waterCellSmoothness: number;
  waterEdgeThreshold: number;
  waterEdgeSoftness: number;
  waterFlowX: number;
  waterFlowZ: number;
  waterNoiseScale: number;
  waterNoiseFlowSpeed: number;
  waterDistortAmount: number;
  waterDeepColor: string;
  waterMidColor: string;
  waterHighlightColor: string;
  waterMidPosition: number;
  waterOpacity: number;
  waterDeepOpacity: number;
  waterFadeDistance: number;
  waterFadeStrength: number;
  waterHideDeepTerrain: boolean;
  waterNaturalBlend: number;
  waterShoreIrregularity: number;
  waterShoreScale: number;
  waterBasinDepth: number;
  waterPaintSoftness: number;
  waterBrushSize: number;
  waterBrushStrength: number;
  landscapeBrushShape: LandscapeBrushShape;
  waterPaintMode: WaterPaintMode;
  waterPaintStrokes: WaterPaintStroke[];
  rippleStrength: number;
  rippleSpeed: number;
  rippleWidth: number;
  rippleDecay: number;
  rippleRings: number;
  rippleSpacing: number;
  seabedDepth: number;
  seabedScale: number;
  seabedSpeed: number;
  seabedFlowX: number;
  seabedFlowZ: number;
  seabedEdgeThreshold: number;
  seabedEdgeSoftness: number;
  seabedDeepColor: string;
  seabedHighlightColor: string;
  seabedOpacity: number;
  intersectionLineWidth: number;
  intersectionGlowWidth: number;
  intersectionLineColor: string;
  intersectionLineOpacity: number;
  intersectionGlowColor: string;
  intersectionGlowOpacity: number;
  waveSpeed: number;
  waveDamping: number;
  waveBorderWidth: number;
  waveInjectionStrength: number;
  waveInjectionAmplitude: number;
  waveInjectionInterval: number;
  waveBandWidth: number;
  waveGradientScale: number;
  waveRingThreshold: number;
  waveEdgeSharpness: number;
  waveSizeMultiplier: number;
  waveColor: string;
  waveOpacity: number;
  sparkleCount: number;
  sparkleSpread: number;
  sparkleHeightOffset: number;
  sparkleMinSize: number;
  sparkleMaxSize: number;
  sparkleMinLife: number;
  sparkleMaxLife: number;
  sparkleColor: string;
  sparkleIntensity: number;
  sparkleArmSharpness: number;
  sparkleArmFalloff: number;
  sparkleGlowRadius: number;
  waterLevel: number;
  timeOfDay: number;
  fog: number;
  exposure: number;
  birdHeight: number;
  cloudHeight: number;
  cloudOpacity: number;
  cloudLayers: number;
  cloudSpacing: number;
  cloudRim: number;
  cloudMaskIntensity: number;
  cloudScale: number;
  cloudBottomColor: string;
  cloudTopColor: string;
  cloudShadowTint: string;
  sunGlow: number;
  sunGlowColor: string;
  sunStreaks: number;
  sunStreaksColor: string;
  rimHorizontal: number;
  rimVertical: number;
  aoBakeHeight: number;
  aoFadeHeight: number;
  aoStrength: number;
  aoFalloff: number;
  fogMorning: number;
  fogDay: number;
  fogEvening: number;
  fogNight: number;
  fogBottom: number;
  fogTop: number;
  fogNoise: number;
  fogScale: number;
  fogSpeed: number;
  dayFogIntensity: number;
  nightFogIntensity: number;
  dayMaxDistance: number;
  nightMaxDistance: number;
  godrayBeam: number;
  godrayGround: number;
  godrayLower: number;
  godraySpread: number;
  godrayConvergence: number;
  godrayGroundColor: string;
  paused: boolean;
}

export interface SceneHandle {
  capture: () => string | null;
  resetCamera: () => void;
}

export interface SceneFlags {
  showModels: boolean;
  showWater: boolean;
  showGrass: boolean;
  waterNoise: boolean;
  waterGlints: boolean;
  waterSeabed: boolean;
  waterIntersection: boolean;
  waterWaveSimulation: boolean;
  waterSparkles: boolean;
  wireframe: boolean;
  orbit: boolean;
  sway: boolean;
  grassFlowers: boolean;
  grassTrampling: boolean;
  grassTranslucency: boolean;
  grassPerBladeShadows: boolean;
  infiniteWindLines: boolean;
  treeRoots: boolean;
  foliageShadows: boolean;
  outerGrass: boolean;
  sunLight: boolean;
  threeTone: boolean;
  shadows: boolean;
  grid: boolean;
  stars: boolean;
  heightmapAO: boolean;
  aoPreview: boolean;
  godRays: boolean;
  gtao: boolean;
  verticalGradient: boolean;
  rayDebug: boolean;
  cloudMask: boolean;
  softShadows: boolean;
  godrayGroundAreas: boolean;
  skirtFancy: boolean;
  aoBuffer: boolean;
  birds: boolean;
  clouds: boolean;
  cloudShadow: boolean;
  vignette: boolean;
  comet: boolean;
  tileHover: boolean;
  extraLogs: boolean;
  dayNightLogs: boolean;
  cameraAngleLog: boolean;
  cameraDistanceLog: boolean;
  cameraPositionLog: boolean;
  defaultSeedLog: boolean;
}

export const DEFAULT_SCENE_FLAGS: SceneFlags = {
  showModels: true,
  showWater: true,
  showGrass: true,
  waterNoise: true,
  waterGlints: true,
  waterSeabed: true,
  waterIntersection: true,
  waterWaveSimulation: true,
  waterSparkles: false,
  wireframe: false,
  orbit: true,
  sway: true,
  grassFlowers: true,
  grassTrampling: true,
  grassTranslucency: true,
  grassPerBladeShadows: true,
  infiniteWindLines: true,
  treeRoots: false,
  foliageShadows: true,
  outerGrass: false,
  sunLight: true,
  threeTone: true,
  shadows: true,
  grid: false,
  stars: true,
  heightmapAO: false,
  aoPreview: false,
  godRays: false,
  gtao: false,
  verticalGradient: true,
  rayDebug: false,
  cloudMask: false,
  softShadows: true,
  godrayGroundAreas: false,
  skirtFancy: true,
  aoBuffer: false,
  birds: false,
  clouds: true,
  cloudShadow: false,
  vignette: false,
  comet: false,
  tileHover: false,
  extraLogs: false,
  dayNightLogs: false,
  cameraAngleLog: false,
  cameraDistanceLog: false,
  cameraPositionLog: false,
  defaultSeedLog: false,
};

export const DEFAULT_SETTINGS: StudioSettings = {
  seed: 2481,
  biome: "Meadow",
  terrainStyle: "Little Landscapes",
  terrainHeight: 2.8,
  terrainRoughness: 0.46,
  islandSize: 8.7,
  terrainNoiseScale: 48,
  terrainOctaves: 5,
  terrainPersistence: 0.5,
  terrainLacunarity: 2.03,
  terrainRidge: 0.07,
  terrainWarp: 0.14,
  terrainFalloff: 0.92,
  terrainRecipe: "Original",
  terrainSmoothing: "Natural",
  terrainSmoothingStrength: 0.34,
  terrainFieldSegments: 144,
  terrainDebugView: "Final",
  terrainPaintStrokes: [],
  structureStyle: "Cottage Hamlet",
  structurePalette: "Landscape Match",
  structureDensity: 0.62,
  structureScale: 1,
  structureVariation: 0.58,
  structureSeedOffset: 0,
  structureWarmWindows: true,
  structureDebugView: "Final",
  infiniteChunkSize: 10,
  infiniteSegments: 48,
  infiniteScale: 0.08,
  infiniteAmplitude: 2.2,
  infiniteBorderNoise: 0.45,
  infiniteBorderNoiseScale: 0.35,
  infiniteRadius: 0.9,
  infiniteGroundOffset: -0.75,
  infiniteGroundFade: 1,
  infiniteDitherMode: "Diamond",
  infinitePixelSize: 2,
  infiniteWindLineStrength: 0.65,
  treeStyle: "Layered Pine",
  treeDensity: 15,
  treeBranching: 0.72,
  canopySize: 0.82,
  treeScale: 1,
  treeVariation: 0.55,
  treeBrightness: 1.16,
  treeLayerCount: 5,
  treeClustering: 0.68,
  treeBranchAngle: 0.62,
  treeLengthRatio: 0.66,
  treeApicalBias: 0.68,
  treeVerticality: 0.58,
  treeDroop: 0.08,
  treeGirth: 0.72,
  treeFoliageDensity: 0.86,
  treeLeafSize: 1,
  treeRootCount: 4,
  treeRootSpread: 0.72,
  shrubDensity: 0.65,
  foliageRings: 2,
  foliageScale: 0.9,
  foliageSpread: 1,
  foliagePalette: "Evergreen",
  outerGrassTint: "#ffffff",
  terrainFinish: "Clean",
  terrainFinishTint: "#79c95b",
  terrainPatternScale: 1,
  terrainSurfaceRoughness: 0.86,
  borderStyle: "Soft Curb",
  borderColor: "#556745",
  borderAccentColor: "#82956d",
  borderWidth: 0.86,
  borderHeight: 0.52,
  skyMood: "Bright",
  ambientIntensity: 0.68,
  sunIntensity: 1.15,
  grassRenderMode: "Cortiz Fidelity",
  cameraMode: "Scenic",
  grassDensity: 300,
  grassMaxBlades: 53000,
  grassWind: 0.1,
  grassWindStyle: "Rolling Field",
  grassPreset: "Spring",
  grassSkyPreset: "Day",
  grassMinWidth: 0.06,
  grassMaxWidth: 0.06,
  grassMinLength: 0.15,
  grassMaxLength: 0.25,
  grassSegments: 3,
  grassTiltMax: 0.16,
  grassBottomColor: "#4f7c13",
  grassTopColor: "#79a01c",
  grassBrightness: 0.8,
  grassGradStart: 0.15,
  grassGradEnd: 1,
  grassGradPower: 1.6,
  grassPatchLush: "#6f9a2a",
  grassPatchDry: "#b8a94e",
  grassPatchStrength: 0.73,
  grassPatchScale: 0.9,
  grassPatchBias: 1.6,
  grassShadowStrength: 0.35,
  grassShadowSamples: 1,
  grassShadowSampleY: 0.15,
  grassShadowRadius: 0,
  grassTintFloor: true,
  grassFlatFloorNormal: 1,
  grassPatchLinkColors: true,
  grassDirtColor: "#ac956c",
  grassDirtScale: 0.4,
  grassDirtCoverage: 0.41,
  grassDirtSoftness: 0.06,
  grassDirtWarp: 0.2,
  grassDirtCut: 1,
  grassDirtBlend: 0.8,
  grassGroundVariationColor: "#c4a77d",
  grassGroundVariationStrength: 0.9,
  grassGroundVariationScale: 1.24,
  grassGroundGrainStrength: 0.95,
  grassGroundGrainScale: 6.7,
  grassGroundReliefStrength: 0,
  grassGroundReliefScale: 0.05,
  grassRockRadiusMultiplier: 0.2,
  grassRockFalloff: 0.35,
  grassRockFlatten: 1,
  grassRockBend: 0.41,
  grassTransColor: "#c1e54d",
  grassTransStrength: 2.5,
  grassTransPower: 6.4,
  grassTransTip: 1,
  grassTransShadow: 1,
  grassWindSpeed: 1.3,
  grassWindFrequency: 0.47,
  grassWindTurbulence: 0.04,
  grassWindLean: 0.05,
  grassWindDirection: 4.24115,
  grassWindFixLocal: true,
  grassTouchRadius: 0.9,
  grassTouchStrength: 0.82,
  grassTouchSpring: 5.5,
  grassDebugView: "Off",
  flowerStyle: "Cortiz Crosscards",
  flowerDensity: 0.3,
  flowerMaxCount: 257,
  flowerMix: 0.4,
  flowerSize: 0.6,
  flowerColorA: "#b084c7",
  flowerColorB: "#cbb36a",
  flowerColorC: "#9287ff",
  flowerStemColor: "#648029",
  flowerBrightness: 1,
  flowerWindStrength: 0.15,
  flowerWindSpeed: 0.8,
  flowerWindFrequency: 0.3,
  flowerWindTurbulence: 0.2,
  flowerWindLean: 0.25,
  flowerBend: 0.2,
  flowerBendFrequency: 3,
  flowerDirtMax: 0.15,
  ecologyPaintStrokes: [],
  barkScale: 5.6,
  barkTint: "#8a6a4a",
  barkTintStrength: 0,
  barkSaturation: 0.7,
  barkBrightness: 1.55,
  barkAOStrength: 0.45,
  barkRelief: 1.5,
  pineLeafBottom: "#1c3b23",
  pineLeafTop: "#5c8338",
  pineLeafGradPower: 1.1,
  pineLeafBrightness: 1.08,
  pineLeafVariationColor: "#315b3c",
  pineLeafVariationStrength: 0.6,
  pineLeafVariationScale: 2.5,
  pineLeafWindStrength: 1.5,
  pineLeafFlutterAmount: 0.35,
  pineLeafFlutterSpeed: 3.2,
  pineLeafDip: 1,
  stylizedMaterialOverride: true,
  stylizedRoughness: 1,
  stylizedMetalness: 0,
  stylizedEnvIntensity: 0.4,
  stylizedFlatShading: true,
  rockCount: 18,
  rockScale: 1,
  rockVariation: 0.62,
  rockTint: "#d9d1bf",
  rockAccent: "#8f8775",
  waterRenderer: "Uber Stylized",
  uberWaterPreset: "tropical",
  uberWaterOverrides: {},
  separateWaterSeed: false,
  waterSeed: 2481,
  waterPattern: "Little Landscapes Network",
  waterScale: 0.42,
  waterSpeed: 0.32,
  waterCellSmoothness: 0.46,
  waterEdgeThreshold: 0.09,
  waterEdgeSoftness: 0.02,
  waterFlowX: 0.07,
  waterFlowZ: -0.23,
  waterNoiseScale: 0.87,
  waterNoiseFlowSpeed: 0.11,
  waterDistortAmount: 0.26,
  waterDeepColor: "#27a3d8",
  waterMidColor: "#59c0e8",
  waterHighlightColor: "#ffffff",
  waterMidPosition: 0.31,
  waterOpacity: 1,
  waterDeepOpacity: 0.58,
  waterFadeDistance: 30,
  waterFadeStrength: 1.3,
  waterHideDeepTerrain: false,
  waterNaturalBlend: 0.42,
  waterShoreIrregularity: 0.34,
  waterShoreScale: 1.15,
  waterBasinDepth: 0.64,
  waterPaintSoftness: 0.32,
  waterBrushSize: 0.72,
  waterBrushStrength: 0.9,
  landscapeBrushShape: "Ribbon",
  waterPaintMode: "Off",
  waterPaintStrokes: [],
  rippleStrength: 0.78,
  rippleSpeed: 1.5,
  rippleWidth: 0.12,
  rippleDecay: 1.6,
  rippleRings: 3,
  rippleSpacing: 0.32,
  seabedDepth: -0.42,
  seabedScale: 0.16,
  seabedSpeed: 0.49,
  seabedFlowX: 0,
  seabedFlowZ: -0.11,
  seabedEdgeThreshold: 0.06,
  seabedEdgeSoftness: 0.03,
  seabedDeepColor: "#168fc4",
  seabedHighlightColor: "#125d7b",
  seabedOpacity: 0.48,
  intersectionLineWidth: 0.045,
  intersectionGlowWidth: 0.16,
  intersectionLineColor: "#efffff",
  intersectionLineOpacity: 0.86,
  intersectionGlowColor: "#88ccff",
  intersectionGlowOpacity: 0.25,
  waveSpeed: 0.08,
  waveDamping: 0.993,
  waveBorderWidth: 0.06,
  waveInjectionStrength: 0.21,
  waveInjectionAmplitude: 1,
  waveInjectionInterval: 0.8,
  waveBandWidth: 5,
  waveGradientScale: 1,
  waveRingThreshold: 0.54,
  waveEdgeSharpness: 0.91,
  waveSizeMultiplier: 2.7,
  waveColor: "#ffffff",
  waveOpacity: 0.75,
  sparkleCount: 100,
  sparkleSpread: 8.4,
  sparkleHeightOffset: 0.025,
  sparkleMinSize: 3,
  sparkleMaxSize: 6,
  sparkleMinLife: 0.7,
  sparkleMaxLife: 2.8,
  sparkleColor: "#e5f7ff",
  sparkleIntensity: 1.8,
  sparkleArmSharpness: 27,
  sparkleArmFalloff: 4.8,
  sparkleGlowRadius: 12,
  waterLevel: 0.06,
  timeOfDay: 14.5,
  fog: 0.2,
  exposure: 1.05,
  birdHeight: 0.3,
  cloudHeight: 0.15,
  cloudOpacity: 0.65,
  cloudLayers: 5,
  cloudSpacing: 0.04,
  cloudRim: 0.6,
  cloudMaskIntensity: 0.45,
  cloudScale: 0.25,
  cloudBottomColor: "#f1f5f9",
  cloudTopColor: "#edeef2",
  cloudShadowTint: "#000f85",
  sunGlow: 1,
  sunGlowColor: "#ffc77a",
  sunStreaks: 1,
  sunStreaksColor: "#ffd5a8",
  rimHorizontal: 0.65,
  rimVertical: 0.8,
  aoBakeHeight: 1,
  aoFadeHeight: 1,
  aoStrength: 0.7,
  aoFalloff: 0.4,
  fogMorning: 0.05,
  fogDay: 0,
  fogEvening: 0.1,
  fogNight: 0.25,
  fogBottom: -0.5,
  fogTop: 1.25,
  fogNoise: 0.47,
  fogScale: 0.6,
  fogSpeed: 0.65,
  dayFogIntensity: 0.1,
  nightFogIntensity: 1,
  dayMaxDistance: 72,
  nightMaxDistance: 48,
  godrayBeam: 0.3,
  godrayGround: 0.7,
  godrayLower: 0,
  godraySpread: 1,
  godrayConvergence: 0.5,
  godrayGroundColor: "#5dfede",
  paused: false,
};

export const BIOME_PRESETS: Record<BiomeName, Partial<StudioSettings>> = {
  Meadow: {
    terrainHeight: 2.8,
    terrainRoughness: 0.46,
    terrainNoiseScale: 48,
    terrainOctaves: 5,
    terrainPersistence: 0.5,
    terrainLacunarity: 2.03,
    terrainRidge: 0.07,
    terrainWarp: 0.14,
    terrainFalloff: 0.92,
    treeDensity: 15,
    treeBranching: 0.72,
    canopySize: 0.82,
    grassDensity: 260,
    flowerDensity: 0.6,
    grassBottomColor: "#4f7c2f",
    grassTopColor: "#91bd4f",
    grassPatchLush: "#5f9139",
    grassPatchDry: "#a2a955",
    flowerMix: 0.28,
    waterScale: 0.42,
    waterDeepColor: "#27a3d8",
    waterMidColor: "#59c0e8",
    timeOfDay: 14.5,
  },
  Sakura: {
    terrainHeight: 2.25,
    terrainRoughness: 0.42,
    terrainNoiseScale: 44,
    terrainOctaves: 4,
    terrainPersistence: 0.44,
    terrainLacunarity: 1.94,
    terrainRidge: 0.06,
    terrainWarp: 0.26,
    terrainFalloff: 0.96,
    treeDensity: 14,
    treeBranching: 0.84,
    canopySize: 1.05,
    grassDensity: 220,
    flowerDensity: 0.9,
    grassBottomColor: "#4f7450",
    grassTopColor: "#a7cc7c",
    grassPatchLush: "#78945d",
    grassPatchDry: "#c1ad78",
    flowerMix: 0.62,
    waterScale: 0.55,
    waterDeepColor: "#3d7590",
    waterMidColor: "#8fd5db",
    timeOfDay: 16.4,
  },
  Alpine: {
    terrainHeight: 4.25,
    terrainRoughness: 0.72,
    terrainNoiseScale: 61,
    terrainOctaves: 6,
    terrainPersistence: 0.56,
    terrainLacunarity: 2.18,
    terrainRidge: 0.68,
    terrainWarp: 0.42,
    terrainFalloff: 0.84,
    treeDensity: 8,
    treeBranching: 0.58,
    canopySize: 0.64,
    grassDensity: 150,
    flowerDensity: 0.22,
    grassBottomColor: "#2f5748",
    grassTopColor: "#7eaa72",
    grassPatchLush: "#4f7762",
    grassPatchDry: "#8f9875",
    flowerMix: 0.12,
    waterScale: 0.32,
    waterDeepColor: "#1c5d7b",
    waterMidColor: "#7bc8dc",
    timeOfDay: 10.8,
  },
  Twilight: {
    terrainHeight: 3.15,
    terrainRoughness: 0.56,
    terrainNoiseScale: 64,
    terrainOctaves: 5,
    terrainPersistence: 0.54,
    terrainLacunarity: 2.12,
    terrainRidge: 0.34,
    terrainWarp: 0.58,
    terrainFalloff: 0.88,
    treeDensity: 12,
    treeBranching: 0.78,
    canopySize: 0.92,
    grassDensity: 230,
    flowerDensity: 0.55,
    grassBottomColor: "#314c49",
    grassTopColor: "#759a7b",
    grassPatchLush: "#456966",
    grassPatchDry: "#7f806f",
    flowerMix: 0.4,
    waterScale: 0.62,
    waterDeepColor: "#172f58",
    waterMidColor: "#806bb5",
    timeOfDay: 19.4,
    fog: 0.34,
  },
};
