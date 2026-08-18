import presetSource from "./uber-presets.json";
import type { UberWaterOverrides, UberWaterPresetName } from "../types";

export type UberFloatMap = Record<string, number>;
export type UberVectorMap = Record<string, number[]>;
export type UberColorMap = Record<string, number[]>;
export type UberTextureMap = Record<string, string | null>;

export interface UberWaterPreset {
  keywords: string[];
  floats: UberFloatMap;
  vectors: UberVectorMap;
  colors: UberColorMap;
  textures: UberTextureMap;
}

interface UberPropertyDefinition {
  type: string;
  displayName: string;
  default: string;
  attrs: string[];
}

interface UberPresetSource {
  source: string;
  sourceCommit: string;
  demoDefault: UberWaterPresetName;
  shaderProperties: Record<string, UberPropertyDefinition>;
  presets: Record<UberWaterPresetName, UberWaterPreset>;
}

export const UBER_WATER_SOURCE = presetSource as UberPresetSource;

export const UBER_WATER_PRESET_NAMES: UberWaterPresetName[] = [
  "anime",
  "clear",
  "genshin",
  "murky",
  "oldschool",
  "tropical",
  "wavy",
  "wavy2",
];

export const UBER_WATER_TEXTURE_SLOTS = [
  "_SurfFoam_Map",
  "_SurfaceDistortion_Map",
  "_InterSec_Foam_Mask",
  "_SL_Dissolve_Mask",
  "_Normal_Map",
  "_Caustics_Map",
  "_Caustics_Distortion_Map",
] as const;

export const UBER_WATER_TEXTURE_OPTIONS = [
  null,
  "Foam 1.png",
  "Foam2.psd",
  "Noise 1.png",
  "Noise 2.png",
  "Noise 3.png",
  "Noise 4.png",
  "Noise 5.png",
  "Noise 6.png",
  "Noise 7.png",
  "Noise 8.png",
  "Normal 1.png",
  "Normal 2.png",
  "Normal 3.png",
  "Caustic 1.png",
  "Caustic 2.png",
  "Caustic 3.png",
] as const;

export const UBER_WATER_TOGGLE_KEYS = new Set([
  "_WorldSpaceDepth",
  "_ShoreFade",
  "_Enable_SurfaceFoam",
  "_Invert_SurfFoam",
  "_Enable_Intersection",
  "_InterSec_Foam_Invert",
  "_InterSec_GradientDissolve",
  "_ENABLESHORELINE",
  "_SL_EnableTrail",
  "_ENABLE_UNDERWATERLAYER",
  "_ConformToGeometry",
  "_ENABLENORMAL",
  "_ENABLEPLANERREFLECTION",
  "_ENABLEREFRACTION",
  "_ENABLECAUSTICS",
  "_ENABLEWAVE",
]);

export const UBER_WATER_SECTIONS: Array<{
  title: string;
  keys: string[];
}> = [
  {
    title: "Base & depth",
    keys: [
      "_Color_Shallow", "_Color_Deep", "_Water_Depth", "_WorldSpaceDepth",
      "_DistanceMask_Start", "_DistanceMask_Fade", "_ShoreFade", "_ShoreFade_Smoothness",
    ],
  },
  {
    title: "Surface foam",
    keys: [
      "_Enable_SurfaceFoam", "_SurfFoam_Color", "_SurfFoam_Map", "_SurfFoam_AlphaBlend",
      "_Invert_SurfFoam", "_SurfFoam_Pan", "_SurfFoam_Scale", "_SurfFoam_Tile",
      "_SurfFoam_Edge", "_SurfFoam_EdgeSmooth", "_SurfaceDistortion_Map",
      "_SurfaceDistortion_Scale", "_SurfaceDistortion_Strength", "_SurfaceDistortion_Pan",
    ],
  },
  {
    title: "Intersection foam",
    keys: [
      "_Enable_Intersection", "_InterSec_Color", "_InterSec_Width", "_InterSec_Foam_Mask",
      "_InterSec_Dissolve", "_InterSec_Foam_Invert", "_InterSec_Foam_Scale",
      "_InterSec_Foam_Tile", "_InterSec_Foam_Pan", "_InterSec_Foam_Distortion",
      "_InterSec_Foam_Smooth", "_InterSec_GradientDissolve", "_InterSec_Edge_Fade",
    ],
  },
  {
    title: "Shoreline",
    keys: [
      "_ENABLESHORELINE", "_SL_Color", "_SL_WaterDepth", "_SL_Speed", "_SL_Ammount",
      "_SL_Thickness", "_SL_CenterMask", "_SL_CenterMaskFade", "_SL_Dissolve_Mask",
      "_SL_Dissolve", "_SL_GradientDissolve", "_SL_MaskPan", "_SL_MaskScale",
      "_SL_MaskTile", "_SL_EnableTrail", "_SL_Trail_Fade",
    ],
  },
  {
    title: "Underwater layer",
    keys: [
      "_ENABLE_UNDERWATERLAYER", "_UnderWater_Depth", "_ConformToGeometry",
      "_Underwater_Color", "_UnderWater_ScaleModifier", "_UnderWater_Start", "_Underwater_Fade",
    ],
  },
  {
    title: "Normals & lighting",
    keys: [
      "_ENABLENORMAL", "_Normal_Map", "_Normal_Strength", "_Normal_Pan", "_Normal_Scale",
      "_Normal_DistanceStrength", "_ShadowColor", "_Specular_Color", "_Specular_Spread",
      "_Specular_Hardness", "_Specular_Size",
    ],
  },
  {
    title: "Reflection & refraction",
    keys: [
      "_ENABLEPLANERREFLECTION", "_Reflection_Strength", "_Reflection_Fresnel",
      "_Reflection_Distortion", "_ENABLEREFRACTION", "_Refraction_Strength",
      "_Refraction_Distance_Strength", "_Refraction_Distance_Fade",
    ],
  },
  {
    title: "Caustics",
    keys: [
      "_ENABLECAUSTICS", "_Caustics_Depth", "_Caustics_Map", "_Caustics_Pan",
      "_Caustics_Scale", "_Caustics_Strength", "_Caustics_Distortion_Map",
      "_Caustics_Distortion_Strength", "_Caustics_Distortion_Scale",
      "_Caustics_Start", "_Caustics_Fade",
    ],
  },
  {
    title: "Gerstner waves",
    keys: [
      "_ENABLEWAVE", "_Wave_Top_Color", "_1st_Wave_Length", "_1st_Wave_Height",
      "_1st_Wave_Speed", "_1st_Wave_Direction", "_1st_Wave_Sharpness",
      "_2nd_Wave_Length", "_2nd_Wave_Height", "_2nd_Wave_Speed",
      "_2nd_Wave_Direction", "_2nd_Wave_Sharpness",
    ],
  },
];

export function resolveUberWaterPreset(
  presetName: UberWaterPresetName,
  overrides: UberWaterOverrides | undefined,
): UberWaterPreset {
  const base = UBER_WATER_SOURCE.presets[presetName] ?? UBER_WATER_SOURCE.presets.tropical;
  return {
    keywords: [...base.keywords],
    floats: { ...base.floats, ...(overrides?.floats ?? {}) },
    vectors: { ...base.vectors, ...(overrides?.vectors ?? {}) },
    colors: { ...base.colors, ...(overrides?.colors ?? {}) },
    textures: { ...base.textures, ...(overrides?.textures ?? {}) },
  };
}

export function uberWaterPropertyDefinition(key: string) {
  return UBER_WATER_SOURCE.shaderProperties[key];
}

export function uberWaterLabel(key: string) {
  const sourceLabel = UBER_WATER_SOURCE.shaderProperties[key]?.displayName ?? key;
  return sourceLabel
    .replace(/^_+/, "")
    .replace(/_/g, " ")
    .replace(/Ammount/g, "Amount")
    .replace(/Planer/g, "Planar")
    .replace(/InterSec/g, "Intersection")
    .replace(/SurfFoam/g, "Surface foam")
    .replace(/SL /g, "Shoreline ");
}

export function uberWaterRange(key: string, current: number) {
  const type = UBER_WATER_SOURCE.shaderProperties[key]?.type ?? "Float";
  const match = type.match(/^Range\(([-\d.]+),\s*([-\d.]+)\)$/);
  if (match) {
    const min = Number(match[1]);
    const max = Number(match[2]);
    return { min, max, step: Math.max((max - min) / 200, 0.001) };
  }
  const values = UBER_WATER_PRESET_NAMES
    .map((name) => UBER_WATER_SOURCE.presets[name].floats[key])
    .filter((value): value is number => Number.isFinite(value));
  const low = Math.min(current, ...values);
  const high = Math.max(current, ...values);
  const spread = Math.max(high - low, Math.abs(current) * 0.5, 0.1);
  const min = low < 0 ? low - spread * 0.35 : Math.max(0, low - spread * 0.35);
  const max = high + spread * 0.55;
  return { min, max, step: Math.max((max - min) / 250, 0.001) };
}

export function uberTextureUrl(sourceName: string | null, normal = false) {
  const normalized = sourceName === null
    ? normal ? "_flatnormal.png" : "_white.png"
    : sourceName
      .toLowerCase()
      .replace("foam2.psd", "foam2.png")
      .replace(/\s+/g, "");
  return `/assets/three-stylized-water/textures/${normalized}`;
}

export function gammaChannelToLinear(channel: number) {
  return channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
}

export function linearChannelToGamma(channel: number) {
  return channel <= 0.0031308
    ? channel * 12.92
    : 1.055 * channel ** (1 / 2.4) - 0.055;
}

export const UBER_HDR_COLOR_KEYS = new Set([
  "_Color_Shallow",
  "_Color_Deep",
  "_Specular_Color",
]);

export function uberColorForShader(key: string, source: number[]) {
  if (UBER_HDR_COLOR_KEYS.has(key)) return source;
  return [
    gammaChannelToLinear(source[0] ?? 0),
    gammaChannelToLinear(source[1] ?? 0),
    gammaChannelToLinear(source[2] ?? 0),
    source[3] ?? 1,
  ];
}
