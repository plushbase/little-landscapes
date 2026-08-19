/* eslint-disable react/no-unknown-property, react-hooks/immutability, react-hooks/exhaustive-deps */
"use client";

import {
  forwardRef,
  lazy,
  Suspense,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { Canvas, type ThreeEvent, useFrame, useThree } from "@react-three/fiber";
import { Grid, OrbitControls, Stars, useAnimations, useGLTF, useTexture } from "@react-three/drei";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import {
  CORTIZ_SKY_PRESETS,
  FOLIAGE_PALETTES,
  type CortizSkyVisualProfile,
} from "./environment";
import {
  compositionMasksAt,
  compositionPlanFor,
  waterPaintStrokeConnects,
  waterSeedFor,
  type CompositionPlan,
} from "./composition";
import {
  groundDirtAt,
  seededRandom,
  terrainDiagnosticsAt,
  terrainHeightAt,
  valueNoise,
} from "./noise";
import {
  ecologyEraseInfluenceAt,
  ecologyPaintSignature,
  paintedEcologyCandidates,
} from "./ecologyPaint";
import { structureClearanceAt } from "./structureGrammar";
import type {
  ExploreControlState,
  ExploreControlStore,
  ExploreAvatar,
  LandscapePaintMode,
  LandscapePaintPoint,
  LandscapePaintTarget,
  SceneFlags,
  SceneHandle,
  ScenePerformanceProfile,
  StudioSettings,
} from "./types";

const UberStylizedWater = lazy(() =>
  import("./water/UberStylizedWater").then((module) => ({ default: module.UberStylizedWater })),
);
const StructuredAshTrees = lazy(() =>
  import("./vegetation/StructuredAshTrees").then((module) => ({ default: module.StructuredAshTrees })),
);
const AtlasFlowerField = lazy(() =>
  import("./vegetation/AtlasFlowerField").then((module) => ({ default: module.AtlasFlowerField })),
);
const ProceduralVillage = lazy(() =>
  import("./ProceduralVillage").then((module) => ({ default: module.ProceduralVillage })),
);

interface SceneProps {
  settings: StudioSettings;
  flags: SceneFlags;
  onSceneEvent: (message: string) => void;
  paintTarget: LandscapePaintTarget | null;
  paintMode: LandscapePaintMode;
  onLandscapePaint: (points: LandscapePaintPoint[]) => void;
  /** Keeps direct grass bending opt-in on touch devices so camera gestures stay predictable. */
  grassTouchEnabled?: boolean;
  /** Rotates orbit cameras from calibrated phone tilt without claiming the touch pointer. */
  phoneMotionEnabled?: boolean;
  /** Mutable mobile/embedded input read by Explore each frame without rerendering the scene. */
  exploreControls?: ExploreControlStore;
  /** Reveals the Explore navigation anchor as a playable character. */
  exploreAvatar?: ExploreAvatar;
  /** Applies a renderer budget without changing the generated landscape's authored settings. */
  performanceProfile?: ScenePerformanceProfile;
  /** Stops the render loop while the mobile page is backgrounded. */
  suspended?: boolean;
}

interface ExploreActorState {
  position: THREE.Vector3;
  direction: THREE.Vector2;
  heading: number;
  speed: number;
  moving: boolean;
  blockedByWater: boolean;
}

interface ExploreActorStore {
  current: ExploreActorState;
}

const LUCKY_MODEL_URL = "/assets/lucky/lucky-rigged-mobile.glb";
const LUCKY_WALK_URL = "/assets/lucky/lucky-walking.glb";
const LUCKY_SCALE = 1.04;

function sceneRenderProfile(profile: ScenePerformanceProfile) {
  switch (profile) {
    case "Mobile Saver":
      return {
        dpr: 1,
        shadowMapSize: 768,
        shadowRadius: 1,
        antialias: false,
        preserveDrawingBuffer: false,
      };
    case "Mobile Balanced":
      return {
        dpr: 1.25,
        shadowMapSize: 1024,
        shadowRadius: 1.5,
        antialias: false,
        preserveDrawingBuffer: false,
      };
    case "Mobile Detailed":
      return {
        dpr: 1.5,
        shadowMapSize: 1536,
        shadowRadius: 2,
        antialias: false,
        preserveDrawingBuffer: false,
      };
    default:
      return {
        dpr: [1, 1.7] as [number, number],
        shadowMapSize: 4096,
        shadowRadius: 4,
        antialias: true,
        preserveDrawingBuffer: true,
      };
  }
}

const CORTIZ_GRASS_SCENE_URL = "/assets/stylized-components/grass-scene.glb";
const ALPINE_SKY_PROFILE: CortizSkyVisualProfile = {
  ...CORTIZ_SKY_PRESETS.Day.visual,
  skyLow: "#9fd8ee",
  skyHigh: "#1678d8",
  cloudCore: "#dce8ed",
  cloudEdge: "#ffffff",
  cloudRim: "#f8fdff",
  cloudOpacity: 0.74,
  ambientColor: "#dbe8df",
  directionalColor: "#fff9e9",
  fogColor: "#78aeca",
};
const CORTIZ_FLOWER_TEXTURES = [
  "/assets/stylized-components/textures/flower/flowers.png",
  "/assets/stylized-components/textures/flower/flowersRGB.png",
  "/assets/stylized-components/textures/flower/flowersGradient.png",
  "/assets/stylized-components/textures/flower3/flowers.png",
  "/assets/stylized-components/textures/flower3/flowersRGB.png",
  "/assets/stylized-components/textures/flower3/flowersGradient.png",
] as const;
const CORTIZ_BARK_TEXTURES = [
  "/assets/stylized-components/textures/bark/bark_color.png",
  "/assets/stylized-components/textures/bark/bark_AO.png",
  "/assets/stylized-components/textures/bark/bark_height.png",
] as const;

interface Palette {
  groundLow: string;
  groundHigh: string;
  grassBase: string;
  grassTip: string;
  canopyA: string;
  canopyB: string;
  flower: string;
  waterDeep: string;
  waterMid: string;
  sky: string;
}

function paletteFor(settings: StudioSettings): Palette {
  const palettes: Record<StudioSettings["biome"], Palette> = {
    Meadow: {
      groundLow: "#709c4c",
      groundHigh: "#4e7f39",
      grassBase: "#4f7c2f",
      grassTip: "#91bd4f",
      canopyA: "#4f834f",
      canopyB: "#86ad5f",
      flower: "#f7d9b6",
      waterDeep: "#50c8d3",
      waterMid: "#91e6e5",
      sky: "#b9ddea",
    },
    Sakura: {
      groundLow: "#675b60",
      groundHigh: "#a9b985",
      grassBase: "#4f7450",
      grassTip: "#a7cc7c",
      canopyA: "#d7869a",
      canopyB: "#f3c0c7",
      flower: "#fff0c8",
      waterDeep: "#3d7590",
      waterMid: "#8fd5db",
      sky: "#f1d8d3",
    },
    Alpine: {
      groundLow: "#4b5552",
      groundHigh: "#8aa17d",
      grassBase: "#2f5748",
      grassTip: "#7eaa72",
      canopyA: "#234f43",
      canopyB: "#528063",
      flower: "#e7e4c5",
      waterDeep: "#1c5d7b",
      waterMid: "#7bc8dc",
      sky: "#c8ddeb",
    },
    Twilight: {
      groundLow: "#343d4c",
      groundHigh: "#657263",
      grassBase: "#314c49",
      grassTip: "#759a7b",
      canopyA: "#364d56",
      canopyB: "#796b89",
      flower: "#d7c2ff",
      waterDeep: "#172f58",
      waterMid: "#806bb5",
      sky: "#3c496c",
    },
  };
  return palettes[settings.biome];
}

function foliageColorsFor(settings: StudioSettings) {
  return FOLIAGE_PALETTES[settings.foliagePalette];
}

function liftedTreeColor(
  color: THREE.ColorRepresentation,
  brightness: number,
  fill = 0.08,
  fillColor: THREE.ColorRepresentation = "#dce9d5",
) {
  return new THREE.Color(color)
    .lerp(new THREE.Color(fillColor), fill)
    .multiplyScalar(brightness);
}

function terrainFinishAt(x: number, z: number, settings: StudioSettings) {
  if (settings.terrainFinish === "Clean") return { mix: 0.08, shade: 1 };
  const scale = Math.max(0.15, settings.terrainPatternScale);
  const px = x / scale;
  const pz = z / scale;
  const gridX = Math.min(Math.abs((px - Math.floor(px)) - 0.5), 0.5);
  const gridZ = Math.min(Math.abs((pz - Math.floor(pz)) - 0.5), 0.5);
  const grout = Math.min(gridX, gridZ);
  const cell = (Math.floor(px) + Math.floor(pz)) & 1;
  const noise = valueNoise(x * 0.62, z * 0.62, settings.seed + 7331);

  switch (settings.terrainFinish) {
    case "Grass":
      return { mix: 0.16 + noise * 0.18, shade: 0.94 + noise * 0.1 };
    case "Slabs":
      return { mix: grout < 0.055 ? 0.48 : 0.2, shade: grout < 0.055 ? 0.76 : 0.96 + noise * 0.06 };
    case "Tiles":
      return { mix: grout < 0.045 ? 0.5 : 0.28, shade: grout < 0.045 ? 0.8 : 0.94 + cell * 0.08 };
    case "Checker":
      return { mix: cell ? 0.42 : 0.18, shade: cell ? 0.9 : 1.02 };
    case "Poured":
      return { mix: 0.24, shade: 0.9 + noise * 0.16 };
    case "Woodland": {
      const rings = Math.sin((Math.hypot(x + noise, z - noise) + noise * 1.7) * 5 / scale);
      return { mix: 0.18 + Math.abs(rings) * 0.14, shade: 0.88 + Math.abs(rings) * 0.14 };
    }
    default:
      return { mix: 0, shade: 1 };
  }
}

const INFINITE_TERRAIN_VERTEX = /* glsl */ `
  varying vec3 vColor;
  varying vec3 vWorldPosition;
  varying vec3 vNormal;
  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vColor = color;
    vWorldPosition = worldPosition.xyz;
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const INFINITE_TERRAIN_FRAGMENT = /* glsl */ `
  uniform float uRadius;
  uniform float uNoiseStrength;
  uniform float uNoiseScale;
  uniform float uGroundOffset;
  uniform float uGroundFade;
  uniform float uPixelSize;
  uniform int uDitherMode;
  varying vec3 vColor;
  varying vec3 vWorldPosition;
  varying vec3 vNormal;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  float diamondThreshold(vec2 fragCoord, float pixelSize) {
    vec2 uv = mod(fragCoord + 0.01, pixelSize);
    vec2 centered = (uv / pixelSize) * 2.0 - 1.0;
    return (abs(centered.x) + abs(centered.y)) * 0.5;
  }

  float bayerThreshold(vec2 fragCoord, float pixelSize) {
    vec2 pixelCoord = floor(fragCoord / max(pixelSize, 1.0));
    int x = int(mod(pixelCoord.x, 8.0));
    int y = int(mod(pixelCoord.y, 8.0));
    int matrix[64];
    matrix[0]=0;  matrix[1]=32; matrix[2]=8;  matrix[3]=40; matrix[4]=2;  matrix[5]=34; matrix[6]=10; matrix[7]=42;
    matrix[8]=48; matrix[9]=16; matrix[10]=56;matrix[11]=24;matrix[12]=50;matrix[13]=18;matrix[14]=58;matrix[15]=26;
    matrix[16]=12;matrix[17]=44;matrix[18]=4; matrix[19]=36;matrix[20]=14;matrix[21]=46;matrix[22]=6; matrix[23]=38;
    matrix[24]=60;matrix[25]=28;matrix[26]=52;matrix[27]=20;matrix[28]=62;matrix[29]=30;matrix[30]=54;matrix[31]=22;
    matrix[32]=3; matrix[33]=35;matrix[34]=11;matrix[35]=43;matrix[36]=1; matrix[37]=33;matrix[38]=9; matrix[39]=41;
    matrix[40]=51;matrix[41]=19;matrix[42]=59;matrix[43]=27;matrix[44]=49;matrix[45]=17;matrix[46]=57;matrix[47]=25;
    matrix[48]=15;matrix[49]=47;matrix[50]=7; matrix[51]=39;matrix[52]=13;matrix[53]=45;matrix[54]=5; matrix[55]=37;
    matrix[56]=63;matrix[57]=31;matrix[58]=55;matrix[59]=23;matrix[60]=61;matrix[61]=29;matrix[62]=53;matrix[63]=21;
    return float(matrix[y * 8 + x]) / 64.0;
  }

  void main() {
    float borderNoise = (noise2(vWorldPosition.xz * uNoiseScale) * 2.0 - 1.0) * uNoiseStrength;
    float groundRadius = uRadius * (1.0 + borderNoise * 0.12) + uGroundOffset;
    float fade = smoothstep(groundRadius, groundRadius + max(uGroundFade, 0.001), length(vWorldPosition.xz));
    float threshold = uDitherMode == 0
      ? diamondThreshold(gl_FragCoord.xy, uPixelSize + 4.0)
      : bayerThreshold(gl_FragCoord.xy, uPixelSize);
    if (threshold < fade) discard;

    vec3 normal = normalize(vNormal);
    float hemi = normal.y * 0.28 + 0.72;
    float light = max(dot(normal, normalize(vec3(0.7, 1.0, 0.45))), 0.0) * 0.28 + hemi;
    gl_FragColor = vec4(vColor * light, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function terrainShapeKey(settings: StudioSettings) {
  return [
    "composition-v1",
    settings.seed,
    waterSeedFor(settings),
    settings.waterPattern,
    settings.terrainStyle,
    settings.terrainHeight,
    settings.terrainRoughness,
    settings.islandSize,
    settings.terrainNoiseScale,
    settings.terrainOctaves,
    settings.terrainPersistence,
    settings.terrainLacunarity,
    settings.terrainRidge,
    settings.terrainWarp,
    settings.terrainFalloff,
    settings.terrainRecipe,
    settings.terrainSmoothing,
    settings.terrainSmoothingStrength,
    settings.terrainFieldSegments,
    JSON.stringify(settings.terrainPaintStrokes),
    settings.infiniteChunkSize,
    settings.infiniteSegments,
    settings.infiniteScale,
    settings.infiniteAmplitude,
    settings.waterShoreIrregularity,
    settings.waterShoreScale,
    settings.waterBasinDepth,
    settings.waterPaintSoftness,
    JSON.stringify(settings.waterPaintStrokes),
  ].join("|");
}

function dirtShapeKey(settings: StudioSettings) {
  return [
    terrainShapeKey(settings),
    settings.grassDirtScale,
    settings.grassDirtCoverage,
    settings.grassDirtSoftness,
    settings.grassDirtWarp,
  ].join("|");
}

function removeDeepTerrainTriangles(
  geometry: THREE.BufferGeometry,
  settings: StudioSettings,
) {
  if (!settings.waterHideDeepTerrain || !geometry.index) return;
  const positions = geometry.attributes.position as THREE.BufferAttribute;
  const source = geometry.index;
  const waterMasks = geometry.getAttribute("aWaterMask") as THREE.BufferAttribute | undefined;
  const kept: number[] = [];
  for (let offset = 0; offset < source.count; offset += 3) {
    const a = source.getX(offset);
    const b = source.getX(offset + 1);
    const c = source.getX(offset + 2);
    const averageHeight =
      (positions.getY(a) + positions.getY(b) + positions.getY(c)) / 3;
    const averageWater = waterMasks
      ? (waterMasks.getX(a) + waterMasks.getX(b) + waterMasks.getX(c)) / 3
      : compositionMasksAt(
          (positions.getX(a) + positions.getX(b) + positions.getX(c)) / 3,
          (positions.getZ(a) + positions.getZ(b) + positions.getZ(c)) / 3,
          settings,
        ).water;
    if (averageWater > 0.7 && averageHeight < settings.waterLevel - 0.12) continue;
    kept.push(a, b, c);
  }
  geometry.setIndex(kept);
}

function Terrain({ settings, flags }: { settings: StudioSettings; flags: SceneFlags }) {
  const palette = paletteFor(settings);
  const geometryKey = [
    dirtShapeKey(settings),
    settings.waterLevel,
    settings.waterHideDeepTerrain,
    settings.grassDirtColor,
    settings.grassDirtBlend,
    settings.grassTintFloor,
    settings.grassFlatFloorNormal,
    settings.grassBottomColor,
    settings.grassGroundVariationColor,
    settings.grassGroundVariationStrength,
    settings.grassGroundVariationScale,
    settings.grassGroundGrainStrength,
    settings.grassGroundGrainScale,
    settings.grassGroundReliefStrength,
    settings.grassGroundReliefScale,
    settings.terrainFinish,
    settings.terrainFinishTint,
    settings.terrainPatternScale,
    settings.terrainDebugView,
    palette.groundLow,
    palette.groundHigh,
    flags.aoPreview,
    flags.gtao,
    flags.heightmapAO,
    flags.threeTone,
    flags.verticalGradient,
  ].join("|");
  const infiniteUniforms = useMemo(
    () => ({
      uRadius: { value: settings.infiniteChunkSize * 1.5 * settings.infiniteRadius },
      uNoiseStrength: { value: settings.infiniteBorderNoise },
      uNoiseScale: { value: settings.infiniteBorderNoiseScale },
      uGroundOffset: { value: settings.infiniteGroundOffset },
      uGroundFade: { value: settings.infiniteGroundFade },
      uPixelSize: { value: settings.infinitePixelSize },
      uDitherMode: { value: settings.infiniteDitherMode === "Bayer" ? 1 : 0 },
    }),
    [settings],
  );
  const geometry = useMemo(() => {
    // A denser surface and interpolated normals keep the miniature landform
    // softly rounded while the vertex colors retain the stylized tone bands.
    const infinite = settings.terrainStyle === "Infinite Terrain";
    const size = infinite ? settings.infiniteChunkSize * 3 : 18;
    const segments = infinite
      ? Math.min(192, Math.max(24, Math.round(settings.infiniteSegments * 3)))
      : Math.max(48, Math.min(160, Math.round(settings.terrainFieldSegments)));
    const mesh = new THREE.PlaneGeometry(size, size, segments, segments);
    mesh.rotateX(-Math.PI / 2);
    const positions = mesh.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(positions.count * 3);
    const low = new THREE.Color(palette.groundLow);
    const high = new THREE.Color(palette.groundHigh);
    if (settings.grassTintFloor) {
      const grassFloor = new THREE.Color(settings.grassBottomColor);
      low.lerp(grassFloor, 0.72);
      high.lerp(grassFloor, 0.48);
    }
    const shore = new THREE.Color("#9bb866");
    const dirtColor = new THREE.Color(settings.grassDirtColor);
    const groundVariationColor = new THREE.Color(settings.grassGroundVariationColor);
    const finishColor = new THREE.Color(settings.terrainFinishTint);
    const color = new THREE.Color();

    for (let index = 0; index < positions.count; index += 1) {
      const x = positions.getX(index);
      const z = positions.getZ(index);
      const baseHeight = terrainHeightAt(x, z, settings);
      const dirt = groundDirtAt(x, z, settings);
      const relief = (valueNoise(
        x * settings.grassGroundReliefScale,
        z * settings.grassGroundReliefScale,
        settings.seed + 4903,
      ) * 2 - 1) * settings.grassGroundReliefStrength * 0.025 * dirt;
      const height = baseHeight + relief;
      positions.setY(index, height);
      const variation = valueNoise(x * 1.4, z * 1.4, settings.seed + 81);
      const elevation = THREE.MathUtils.clamp(
        (height - settings.waterLevel) / Math.max(settings.terrainHeight * 0.72, 1),
        0,
        1,
      );
      const blend = THREE.MathUtils.clamp(0.12 + elevation * 0.7 + variation * 0.18, 0, 1);
      const toneBlend = flags.threeTone
        ? blend < 0.34
          ? 0.24
          : blend < 0.67
            ? 0.56
            : 0.84
        : blend;
      if (flags.aoPreview) {
        color.setScalar(blend);
      } else {
        color.copy(low).lerp(
          high,
          flags.verticalGradient ? (flags.heightmapAO ? toneBlend : 0.58) : 0.48,
        );
        if (height < settings.waterLevel + 0.12) {
          color.lerp(shore, 0.42);
        }
        color.lerp(dirtColor, dirt * settings.grassDirtBlend);
        if (dirt > 0.001) {
          const groundVariation = valueNoise(
            x * settings.grassGroundVariationScale,
            z * settings.grassGroundVariationScale,
            settings.seed + 1723,
          );
          const grain = valueNoise(
            x * settings.grassGroundGrainScale,
            z * settings.grassGroundGrainScale,
            settings.seed + 9181,
          );
          color.lerp(
            groundVariationColor,
            dirt * groundVariation * settings.grassGroundVariationStrength * 0.48,
          );
          color.multiplyScalar(
            1 + (grain - 0.5) * dirt * settings.grassGroundGrainStrength * 0.18,
          );
        }
        const finish = terrainFinishAt(x, z, settings);
        color.lerp(finishColor, finish.mix * 0.55).multiplyScalar(finish.shade);
        if (flags.gtao) color.multiplyScalar(0.9 + blend * settings.aoStrength * 0.16);
      }
      if (settings.terrainDebugView !== "Final") {
        const diagnostics = terrainDiagnosticsAt(x, z, settings);
        const value = settings.terrainDebugView === "Elevation"
          ? diagnostics.elevation
          : settings.terrainDebugView === "Slope"
            ? diagnostics.slope
            : diagnostics.roughness;
        if (settings.terrainDebugView === "Elevation") {
          color.set("#163b53").lerp(new THREE.Color("#f6edc5"), value);
        } else if (settings.terrainDebugView === "Slope") {
          color.set("#193c2d").lerp(new THREE.Color("#ff9b52"), value);
        } else {
          color.set("#21335b").lerp(new THREE.Color("#f06fae"), value);
        }
      }
      colors[index * 3] = color.r;
      colors[index * 3 + 1] = color.g;
      colors[index * 3 + 2] = color.b;
    }

    mesh.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    removeDeepTerrainTriangles(mesh, settings);
    mesh.computeVertexNormals();
    if (settings.grassFlatFloorNormal > 0.001) {
      const normals = mesh.attributes.normal as THREE.BufferAttribute;
      const flatten = THREE.MathUtils.clamp(settings.grassFlatFloorNormal, 0, 1);
      const normal = new THREE.Vector3();
      for (let index = 0; index < normals.count; index += 1) {
        normal.fromBufferAttribute(normals, index).lerp(new THREE.Vector3(0, 1, 0), flatten).normalize();
        normals.setXYZ(index, normal.x, normal.y, normal.z);
      }
      normals.needsUpdate = true;
    }
    return mesh;
  }, [geometryKey]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <mesh geometry={geometry} receiveShadow castShadow>
      {settings.terrainStyle === "Infinite Terrain" ? (
        <shaderMaterial
          vertexColors
          vertexShader={INFINITE_TERRAIN_VERTEX}
          fragmentShader={INFINITE_TERRAIN_FRAGMENT}
          uniforms={infiniteUniforms}
          wireframe={flags.wireframe}
        />
      ) : (
        <meshStandardMaterial
          vertexColors
          roughness={settings.terrainSurfaceRoughness}
          metalness={0}
          wireframe={flags.wireframe}
          flatShading={false}
        />
      )}
    </mesh>
  );
}

function DioramaBase({ settings, flags }: { settings: StudioSettings; flags: SceneFlags }) {
  const depth = settings.borderHeight;
  const top = -0.45;
  const half = 9.13;
  const rimWidth = settings.borderWidth * 0.19;
  const rimHeight = 0.08 + settings.borderHeight * 0.24;
  const edgeRuns = [
    { position: [0, top + rimHeight * 0.5, -half] as const, scale: [18.28, rimHeight, rimWidth] as const },
    { position: [0, top + rimHeight * 0.5, half] as const, scale: [18.28, rimHeight, rimWidth] as const },
    { position: [-half, top + rimHeight * 0.5, 0] as const, scale: [rimWidth, rimHeight, 18.28] as const },
    { position: [half, top + rimHeight * 0.5, 0] as const, scale: [rimWidth, rimHeight, 18.28] as const },
  ];
  const borderPoints = Array.from({ length: 15 }, (_, index) => -8.4 + index * 1.2).flatMap(
    (offset) => [
      [offset, -half] as const,
      [offset, half] as const,
      [-half, offset] as const,
      [half, offset] as const,
    ],
  );

  return (
    <group>
      <mesh position-y={top - depth * 0.5} castShadow receiveShadow>
        <boxGeometry args={[18.12, depth, 18.12]} />
        <meshStandardMaterial color={settings.borderColor} roughness={0.96} />
      </mesh>
      {flags.skirtFancy && settings.borderStyle === "Soft Curb" && edgeRuns.map((edge, index) => (
        <mesh key={index} position={edge.position} castShadow receiveShadow>
          <boxGeometry args={edge.scale} />
          <meshStandardMaterial
            color={index % 2 ? settings.borderAccentColor : settings.borderColor}
            roughness={0.9}
          />
        </mesh>
      ))}
      {flags.skirtFancy && settings.borderStyle === "Stone" && borderPoints.map(([x, z], index) => (
        <mesh
          key={index}
          position={[x, top + 0.1 + (index % 3) * 0.015, z]}
          rotation={[index * 0.19, index * 0.47, index * 0.11]}
          scale={[rimWidth * 1.4, rimHeight * 1.2, rimWidth * 1.4]}
          castShadow
          receiveShadow
        >
          <dodecahedronGeometry args={[1, 0]} />
          <meshStandardMaterial color={index % 3 ? settings.borderColor : settings.borderAccentColor} roughness={1} flatShading />
        </mesh>
      ))}
      {flags.skirtFancy && settings.borderStyle === "Hedge" && borderPoints.map(([x, z], index) => (
        <mesh
          key={index}
          position={[x, top + 0.18, z]}
          scale={[rimWidth * 2.1, rimHeight * 1.65, rimWidth * 2.1]}
          castShadow
          receiveShadow
        >
          <icosahedronGeometry args={[1, 1]} />
          <meshStandardMaterial color={index % 4 ? settings.borderColor : settings.borderAccentColor} roughness={0.96} flatShading />
        </mesh>
      ))}
      {flags.skirtFancy && (settings.borderStyle === "Fence" || settings.borderStyle === "Rail") && (
        <group>
          {borderPoints.map(([x, z], index) => (
            <mesh key={index} position={[x, top + rimHeight * 1.8, z]} castShadow>
              <cylinderGeometry args={[rimWidth * 0.18, rimWidth * 0.22, rimHeight * 3.6, 6]} />
              <meshStandardMaterial color={settings.borderColor} roughness={0.9} flatShading />
            </mesh>
          ))}
          {edgeRuns.map((edge, index) => {
            const fence = settings.borderStyle === "Fence";
            const railScale: [number, number, number] = edge.scale[0] > edge.scale[2]
              ? [edge.scale[0], rimHeight * 0.2, rimWidth * 0.28]
              : [rimWidth * 0.28, rimHeight * 0.2, edge.scale[2]];
            return (
              <group key={index}>
                <mesh position={[edge.position[0], top + rimHeight * 1.45, edge.position[2]]} castShadow>
                  <boxGeometry args={railScale} />
                  <meshStandardMaterial color={settings.borderAccentColor} roughness={fence ? 0.92 : 0.5} metalness={fence ? 0 : 0.28} />
                </mesh>
                {fence && (
                  <mesh position={[edge.position[0], top + rimHeight * 2.45, edge.position[2]]} castShadow>
                    <boxGeometry args={railScale} />
                    <meshStandardMaterial color={settings.borderAccentColor} roughness={0.92} />
                  </mesh>
                )}
              </group>
            );
          })}
        </group>
      )}
    </group>
  );
}

const WATER_VERTEX = /* glsl */ `
  varying vec2 vWorldPos;
  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

// Directly adapted from Christian Ortiz's MIT-licensed WaterFloor shader:
// animated Voronoi F1 minus SmoothF1, a hard three-stop color ramp, noise
// distortion and stacked anime ripple rings.
const WATER_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uScale;
  uniform float uSmoothness;
  uniform float uEdgeThreshold;
  uniform float uEdgeSoftness;
  uniform vec2 uFlow;
  uniform float uCellSpeed;
  uniform float uNoiseScale;
  uniform float uNoiseFlowSpeed;
  uniform float uDistortAmount;
  uniform float uGlints;
  uniform vec3 uDeepColor;
  uniform vec3 uMidColor;
  uniform vec3 uHighlight;
  uniform float uMidPos;
  uniform float uOpacity;
  uniform float uDeepOpacity;
  uniform float uFadeDistance;
  uniform float uFadeStrength;
  uniform vec2 uCamXZ;
  uniform vec2 uRippleCenters[8];
  uniform float uRippleTimes[8];
  uniform int uRippleCount;
  uniform float uRippleSpeed;
  uniform float uRippleWidth;
  uniform float uRippleStrength;
  uniform float uRippleDecay;
  uniform int uRippleRings;
  uniform float uRippleSpacing;
  uniform vec4 uWaterBodies[8];
  uniform float uWaterBodyAngles[8];
  uniform int uWaterBodyCount;
  uniform vec2 uWaterChannelStarts[8];
  uniform vec2 uWaterChannelEnds[8];
  uniform float uWaterChannelWidths[8];
  uniform int uWaterChannelCount;
  uniform float uNaturalBlend;
  uniform float uShoreIrregularity;
  uniform float uShoreScale;
  uniform float uPaintSoftness;
  uniform float uSeed;
  uniform vec4 uPaintPoints[64];
  uniform float uPaintModes[64];
  uniform float uPaintConnections[64];
  uniform int uPaintCount;
  varying vec2 vWorldPos;

  float organicWaterEdge(vec2 point) {
    float phase = uSeed * 0.017;
    return
      sin((point.x + phase) * uShoreScale * 1.37) * 0.48 +
      sin((point.y - phase * 0.7) * uShoreScale * 2.11) * 0.32 +
      sin((point.x + point.y + phase * 0.23) * uShoreScale * 0.73) * 0.2;
  }

  float waterEllipse(vec2 point, vec4 lake, float angle) {
    vec2 delta = point - lake.xy;
    float cosine = cos(angle);
    float sine = sin(angle);
    vec2 localPoint = vec2(
      delta.x * cosine + delta.y * sine,
      -delta.x * sine + delta.y * cosine
    );
    float distanceToCenter = length(localPoint / max(lake.zw, vec2(0.001)));
    distanceToCenter += organicWaterEdge(point) * uShoreIrregularity * 0.17;
    return 1.0 - smoothstep(0.72, 1.035, distanceToCenter);
  }

  float waterSegmentDistance(vec2 point, vec2 start, vec2 end) {
    vec2 delta = end - start;
    float along = clamp(dot(point - start, delta) / max(dot(delta, delta), 0.0001), 0.0, 1.0);
    return length(point - (start + delta * along));
  }

  vec2 hash2(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453);
  }

  float smin(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / k;
    return min(a, b) - h * h * h * k / 6.0;
  }

  vec2 cellPoint(vec2 seed) {
    return 0.5 + 0.5 * sin(uTime * uCellSpeed + 6.2831 * seed);
  }

  float voronoiF1(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float nearest = 8.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 n = vec2(float(x), float(y));
        nearest = min(nearest, length(n + cellPoint(hash2(i + n)) - f));
      }
    }
    return nearest;
  }

  float voronoiSmoothF1(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float result = 8.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 n = vec2(float(x), float(y));
        result = smin(result, length(n + cellPoint(hash2(i + n)) - f), uSmoothness);
      }
    }
    return result;
  }

  float nHash(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(nHash(i), nHash(i + vec2(1.0, 0.0)), f.x),
      mix(nHash(i + vec2(0.0, 1.0)), nHash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float fbmWater(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int octave = 0; octave < 2; octave++) {
      value += amplitude * vnoise(p);
      p *= 2.0;
      amplitude *= 0.5;
    }
    return value;
  }

  void main() {
    float lakeShape = 0.0;
    for (int bodyIndex = 0; bodyIndex < 8; bodyIndex++) {
      if (bodyIndex >= uWaterBodyCount) break;
      lakeShape = max(
        lakeShape,
        waterEllipse(vWorldPos, uWaterBodies[bodyIndex], uWaterBodyAngles[bodyIndex])
      );
    }
    float streamShape = 0.0;
    for (int channelIndex = 0; channelIndex < 8; channelIndex++) {
      if (channelIndex >= uWaterChannelCount) break;
      float streamDistance = waterSegmentDistance(
        vWorldPos,
        uWaterChannelStarts[channelIndex],
        uWaterChannelEnds[channelIndex]
      );
      float organicStreamWidth = uWaterChannelWidths[channelIndex] * max(
        0.62,
        1.0 - organicWaterEdge(vWorldPos) * uShoreIrregularity * 0.28
      );
      streamShape = max(
        streamShape,
        1.0 - smoothstep(
          organicStreamWidth * 0.55,
          organicStreamWidth * 1.45,
          streamDistance
        )
      );
    }
    float waterShape = max(lakeShape, streamShape);
    float paintedDeep = 0.0;
    for (int paintIndex = 0; paintIndex < 64; paintIndex++) {
      if (paintIndex >= uPaintCount) break;
      vec4 stroke = uPaintPoints[paintIndex];
      vec2 strokeStart = stroke.xy;
      float strokeRadius = stroke.z;
      if (paintIndex > 0 && uPaintConnections[paintIndex] > 0.5) {
        vec4 previousStroke = uPaintPoints[paintIndex - 1];
        strokeStart = previousStroke.xy;
        strokeRadius = max(strokeRadius, previousStroke.z);
      }
      float strokeNoise = organicWaterEdge(
        vWorldPos + stroke.xy * 0.17 + vec2(1.31, -0.77)
      );
      float normalizedDistance =
        waterSegmentDistance(vWorldPos, strokeStart, stroke.xy) / max(strokeRadius, 0.001) +
        strokeNoise * uShoreIrregularity * 0.16;
      float influence =
        (1.0 - smoothstep(
          1.0 - uPaintSoftness * 0.72,
          1.0 + uPaintSoftness * 0.42,
          normalizedDistance
        )) * stroke.w;
      float mode = uPaintModes[paintIndex];
      if (mode < -0.5) {
        waterShape *= 1.0 - influence;
        paintedDeep *= 1.0 - influence;
      } else {
        waterShape = max(waterShape, influence);
        if (mode > 1.5) paintedDeep = max(paintedDeep, influence);
      }
    }
    if (waterShape < 0.006) discard;

    vec2 noiseUv = vWorldPos * uNoiseScale + vec2(uTime * uNoiseFlowSpeed, 0.0);
    float noiseFactor = fbmWater(noiseUv);
    vec2 distort = vec2(noiseFactor - 0.5) * uDistortAmount;
    vec2 uv = vWorldPos * uScale + uFlow * uTime + distort;

    float f1 = voronoiF1(uv);
    float smoothF1 = voronoiSmoothF1(uv);
    float edge = f1 - smoothF1;
    float t = smoothstep(
      uEdgeThreshold - uEdgeSoftness,
      uEdgeThreshold + uEdgeSoftness,
      edge
    );

    float safeMid = max(uMidPos, 0.0001);
    float segment0 = clamp(t / safeMid, 0.0, 1.0);
    float segment1 = clamp((t - safeMid) / max(1.0 - safeMid, 0.0001), 0.0, 1.0);
    vec3 color = mix(
      mix(uDeepColor, uMidColor, segment0),
      mix(uMidColor, uHighlight, segment1),
      step(safeMid, t)
    );
    float naturalVariation = fbmWater(
      vWorldPos * 0.23 + uFlow * uTime * 0.12 + vec2(uSeed * 0.003)
    );
    vec3 naturalColor = mix(
      uDeepColor,
      uMidColor,
      clamp(0.24 + naturalVariation * 0.62, 0.0, 1.0)
    );
    color = mix(color, naturalColor, uNaturalBlend * 0.58);
    color = mix(color, uDeepColor, paintedDeep * (0.24 + uNaturalBlend * 0.28));

    float rippleAmount = 0.0;
    for (int rippleIndex = 0; rippleIndex < 8; rippleIndex++) {
      float isActive = step(float(rippleIndex), float(uRippleCount) - 0.5);
      float elapsed = max(uTime - uRippleTimes[rippleIndex], 0.0);
      float distanceToRipple = length(vWorldPos - uRippleCenters[rippleIndex]);
      for (int ringIndex = 0; ringIndex < 4; ringIndex++) {
        float ringActive = step(float(ringIndex), float(uRippleRings) - 0.5);
        float ringElapsed = max(elapsed - float(ringIndex) * uRippleSpacing, 0.0);
        float ringRadius = ringElapsed * uRippleSpeed;
        float ringDistance = abs(distanceToRipple - ringRadius);
        float ring = 1.0 - smoothstep(0.0, uRippleWidth, ringDistance);
        rippleAmount += ring * exp(-ringElapsed * uRippleDecay) * isActive * ringActive;
      }
    }
    float ripple = clamp(rippleAmount * uRippleStrength, 0.0, 1.0);
    color = mix(color, vec3(0.9, 1.0, 0.98), ripple);

    vec2 sparkleCell = fract(vWorldPos * 1.45) - 0.5;
    float sparkleSeed = nHash(floor(vWorldPos * 1.45));
    float sparklePulse = smoothstep(0.7, 1.0, sin(uTime * 1.7 + sparkleSeed * 18.0) * 0.5 + 0.5);
    float sparkleShape = exp(-abs(sparkleCell.x) * 42.0) * exp(-abs(sparkleCell.y) * 8.0)
      + exp(-abs(sparkleCell.y) * 42.0) * exp(-abs(sparkleCell.x) * 8.0);
    float sparkle = sparkleShape * step(0.82, sparkleSeed) * sparklePulse * uGlints;
    color = mix(color, vec3(0.93, 1.0, 0.99), clamp(sparkle, 0.0, 0.72));

    float distanceToCamera = length(vWorldPos - uCamXZ);
    float distanceFade = 1.0 - pow(
      clamp(distanceToCamera / max(uFadeDistance, 0.001), 0.0, 1.0),
      uFadeStrength
    );
    float alpha = mix(uDeepOpacity, 1.0, max(t, ripple)) * uOpacity * distanceFade;
    alpha *= smoothstep(0.0, 0.24, waterShape);
    gl_FragColor = vec4(color, alpha);
  }
`;

interface WaterRippleEvent {
  x: number;
  z: number;
  time: number;
}

const waterRippleBus: { events: WaterRippleEvent[] } = { events: [] };

function createWaterShapeUniforms(composition: CompositionPlan): Record<string, THREE.IUniform> {
  return {
    uWaterBodies: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
    uWaterBodyAngles: { value: new Array(8).fill(0) },
    uWaterBodyCount: { value: composition.waterBodies.length },
    uWaterChannelStarts: { value: Array.from({ length: 8 }, () => new THREE.Vector2()) },
    uWaterChannelEnds: { value: Array.from({ length: 8 }, () => new THREE.Vector2()) },
    uWaterChannelWidths: { value: new Array(8).fill(0) },
    uWaterChannelCount: { value: composition.waterChannels.length },
  };
}

function syncWaterShapeUniforms(
  uniforms: Record<string, THREE.IUniform>,
  composition: CompositionPlan,
) {
  const bodies = uniforms.uWaterBodies.value as THREE.Vector4[];
  const angles = uniforms.uWaterBodyAngles.value as number[];
  for (let index = 0; index < 8; index += 1) {
    const body = composition.waterBodies[index];
    bodies[index].set(
      body?.x ?? 0,
      body?.z ?? 0,
      body?.radiusX ?? 0.001,
      body?.radiusZ ?? 0.001,
    );
    angles[index] = body?.angle ?? 0;
  }
  uniforms.uWaterBodyCount.value = composition.waterBodies.length;

  const starts = uniforms.uWaterChannelStarts.value as THREE.Vector2[];
  const ends = uniforms.uWaterChannelEnds.value as THREE.Vector2[];
  const widths = uniforms.uWaterChannelWidths.value as number[];
  for (let index = 0; index < 8; index += 1) {
    const waterChannel = composition.waterChannels[index];
    starts[index].set(waterChannel?.start.x ?? 0, waterChannel?.start.z ?? 0);
    ends[index].set(waterChannel?.end.x ?? 0, waterChannel?.end.z ?? 0);
    widths[index] = waterChannel?.width ?? 0;
  }
  uniforms.uWaterChannelCount.value = composition.waterChannels.length;
}

function AnimeWater({ settings, flags, onSceneEvent }: SceneProps) {
  const palette = paletteFor(settings);
  const composition = compositionPlanFor(settings);
  const elapsedRef = useRef(0);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader: WATER_VERTEX,
        fragmentShader: WATER_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uScale: { value: settings.waterScale },
          uSmoothness: { value: settings.waterCellSmoothness },
          uEdgeThreshold: { value: settings.waterEdgeThreshold },
          uEdgeSoftness: { value: settings.waterEdgeSoftness },
          uFlow: { value: new THREE.Vector2(settings.waterFlowX, settings.waterFlowZ) },
          uCellSpeed: { value: settings.waterSpeed },
          uNoiseScale: { value: settings.waterNoiseScale },
          uNoiseFlowSpeed: { value: settings.waterNoiseFlowSpeed },
          uDistortAmount: { value: settings.waterDistortAmount },
          uGlints: { value: flags.waterGlints ? 1 : 0 },
          uOpacity: { value: settings.waterOpacity },
          uDeepOpacity: { value: settings.waterDeepOpacity },
          uFadeDistance: { value: settings.waterFadeDistance },
          uFadeStrength: { value: settings.waterFadeStrength },
          uCamXZ: { value: new THREE.Vector2() },
          uRippleCenters: {
            value: Array.from({ length: 8 }, () => new THREE.Vector2()),
          },
          uRippleTimes: { value: new Array(8).fill(-20) },
          uRippleCount: { value: 0 },
          uRippleSpeed: { value: settings.rippleSpeed },
          uRippleWidth: { value: settings.rippleWidth },
          uRippleStrength: { value: settings.rippleStrength * 5.5 },
          uRippleDecay: { value: settings.rippleDecay },
          uRippleRings: { value: settings.rippleRings },
          uRippleSpacing: { value: settings.rippleSpacing },
          ...createWaterShapeUniforms(composition),
          uNaturalBlend: { value: settings.waterNaturalBlend },
          uShoreIrregularity: { value: settings.waterShoreIrregularity },
          uShoreScale: { value: settings.waterShoreScale },
          uPaintSoftness: { value: settings.waterPaintSoftness },
          uSeed: { value: waterSeedFor(settings) },
          uPaintPoints: {
            value: Array.from({ length: 64 }, () => new THREE.Vector4(0, 0, 0.01, 0)),
          },
          uPaintModes: { value: new Array(64).fill(0) },
          uPaintConnections: { value: new Array(64).fill(0) },
          uPaintCount: { value: 0 },
          uDeepColor: { value: new THREE.Color(settings.waterDeepColor) },
          uMidColor: { value: new THREE.Color(settings.waterMidColor) },
          uHighlight: { value: new THREE.Color(settings.waterHighlightColor) },
          uMidPos: { value: settings.waterMidPosition },
        },
      }),
    [],
  );

  useEffect(() => {
    material.uniforms.uScale.value = settings.waterScale;
    material.uniforms.uSmoothness.value = settings.waterCellSmoothness;
    material.uniforms.uEdgeThreshold.value = settings.waterEdgeThreshold;
    material.uniforms.uEdgeSoftness.value = settings.waterEdgeSoftness;
    material.uniforms.uFlow.value.set(settings.waterFlowX, settings.waterFlowZ);
    material.uniforms.uCellSpeed.value = flags.waterNoise ? settings.waterSpeed : 0;
    material.uniforms.uNoiseScale.value = settings.waterNoiseScale;
    material.uniforms.uNoiseFlowSpeed.value = settings.waterNoiseFlowSpeed;
    material.uniforms.uDistortAmount.value = settings.waterDistortAmount;
    material.uniforms.uRippleStrength.value = settings.rippleStrength * 5.5;
    material.uniforms.uRippleSpeed.value = settings.rippleSpeed;
    material.uniforms.uRippleWidth.value = settings.rippleWidth;
    material.uniforms.uRippleDecay.value = settings.rippleDecay;
    material.uniforms.uRippleRings.value = settings.rippleRings;
    material.uniforms.uRippleSpacing.value = settings.rippleSpacing;
    material.uniforms.uGlints.value = flags.waterGlints ? 1 : 0;
    material.uniforms.uDeepColor.value.set(settings.waterDeepColor || palette.waterDeep);
    material.uniforms.uMidColor.value.set(settings.waterMidColor || palette.waterMid);
    material.uniforms.uHighlight.value.set(settings.waterHighlightColor);
    material.uniforms.uMidPos.value = settings.waterMidPosition;
    material.uniforms.uOpacity.value = settings.waterOpacity;
    material.uniforms.uDeepOpacity.value = settings.waterDeepOpacity;
    material.uniforms.uFadeDistance.value = settings.waterFadeDistance;
    material.uniforms.uFadeStrength.value = settings.waterFadeStrength;
    syncWaterShapeUniforms(material.uniforms, composition);
    material.uniforms.uNaturalBlend.value = settings.waterNaturalBlend;
    material.uniforms.uShoreIrregularity.value = settings.waterShoreIrregularity;
    material.uniforms.uShoreScale.value = settings.waterShoreScale;
    material.uniforms.uPaintSoftness.value = settings.waterPaintSoftness;
    material.uniforms.uSeed.value = waterSeedFor(settings);
    const paintPoints = material.uniforms.uPaintPoints.value as THREE.Vector4[];
    const paintModes = material.uniforms.uPaintModes.value as number[];
    const paintConnections = material.uniforms.uPaintConnections.value as number[];
    const strokes = (settings.waterPaintStrokes ?? []).slice(-64);
    strokes.forEach((stroke, index) => {
      paintPoints[index].set(
        stroke.x,
        stroke.z,
        Math.max(0.01, stroke.radius),
        THREE.MathUtils.clamp(stroke.strength, 0, 1),
      );
      paintModes[index] = stroke.mode === "Erase" ? -1 : stroke.mode === "Deepen" ? 2 : 1;
      paintConnections[index] = waterPaintStrokeConnects(strokes, index) ? 1 : 0;
    });
    for (let index = strokes.length; index < 64; index += 1) {
      paintPoints[index].set(0, 0, 0.01, 0);
      paintModes[index] = 0;
      paintConnections[index] = 0;
    }
    material.uniforms.uPaintCount.value = strokes.length;
  }, [composition, flags.waterGlints, flags.waterNoise, material, palette.waterDeep, palette.waterMid, settings]);

  useFrame(({ camera }, delta) => {
    if (!settings.paused) elapsedRef.current += delta;
    material.uniforms.uTime.value = elapsedRef.current;
    material.uniforms.uCamXZ.value.set(camera.position.x, camera.position.z);
    waterRippleBus.events = waterRippleBus.events
      .filter((ripple) => elapsedRef.current - ripple.time < 6)
      .slice(-8);
    material.uniforms.uRippleCount.value = waterRippleBus.events.length;
    waterRippleBus.events.forEach((ripple, index) => {
      material.uniforms.uRippleCenters.value[index].set(ripple.x, ripple.z);
      material.uniforms.uRippleTimes.value[index] = ripple.time;
    });
  });

  useEffect(() => () => material.dispose(), [material]);

  const emitRipple = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    waterRippleBus.events.push({
      x: event.point.x,
      z: event.point.z,
      time: elapsedRef.current,
    });
    onSceneEvent("Ripple emitted on water surface");
  };

  return (
    <mesh
      rotation-x={-Math.PI / 2}
      position-y={settings.waterLevel}
      material={material}
      onPointerDown={settings.waterPaintMode === "Off" ? emitRipple : undefined}
      receiveShadow
    >
      <planeGeometry
        args={[
          settings.terrainStyle === "Infinite Terrain" ? settings.infiniteChunkSize * 3 : 17.94,
          settings.terrainStyle === "Infinite Terrain" ? settings.infiniteChunkSize * 3 : 17.94,
          1,
          1,
        ]}
      />
    </mesh>
  );
}

const SEABED_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uScale;
  uniform float uCellSpeed;
  uniform vec2 uFlow;
  uniform float uEdgeThreshold;
  uniform float uEdgeSoftness;
  uniform vec3 uDeepColor;
  uniform vec3 uHighlight;
  uniform float uOpacity;
  uniform vec4 uWaterBodies[8];
  uniform float uWaterBodyAngles[8];
  uniform int uWaterBodyCount;
  uniform vec2 uWaterChannelStarts[8];
  uniform vec2 uWaterChannelEnds[8];
  uniform float uWaterChannelWidths[8];
  uniform int uWaterChannelCount;
  varying vec2 vWorldPos;
  float seabedEllipse(vec2 point, vec4 lake, float angle) {
    vec2 delta = point - lake.xy;
    float cosine = cos(angle);
    float sine = sin(angle);
    vec2 localPoint = vec2(
      delta.x * cosine + delta.y * sine,
      -delta.x * sine + delta.y * cosine
    );
    float distanceToCenter = length(localPoint / max(lake.zw, vec2(0.001)));
    return 1.0 - smoothstep(0.72, 1.035, distanceToCenter);
  }
  float seabedSegmentDistance(vec2 point, vec2 start, vec2 end) {
    vec2 delta = end - start;
    float along = clamp(dot(point - start, delta) / max(dot(delta, delta), 0.0001), 0.0, 1.0);
    return length(point - (start + delta * along));
  }

  vec2 sbHash2(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453);
  }
  vec2 sbCell(vec2 seed) {
    return 0.5 + 0.5 * sin(uTime * uCellSpeed + 6.2831 * seed);
  }
  float sbVoronoi(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    float nearest = 8.0;
    float second = 8.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 n = vec2(float(x), float(y));
        float d = length(n + sbCell(sbHash2(i + n)) - f);
        if (d < nearest) { second = nearest; nearest = d; }
        else if (d < second) { second = d; }
      }
    }
    return second - nearest;
  }
  void main() {
    float waterShape = 0.0;
    for (int bodyIndex = 0; bodyIndex < 8; bodyIndex++) {
      if (bodyIndex >= uWaterBodyCount) break;
      waterShape = max(
        waterShape,
        seabedEllipse(vWorldPos, uWaterBodies[bodyIndex], uWaterBodyAngles[bodyIndex])
      );
    }
    for (int channelIndex = 0; channelIndex < 8; channelIndex++) {
      if (channelIndex >= uWaterChannelCount) break;
      float channelWidth = uWaterChannelWidths[channelIndex];
      float channelShape = 1.0 - smoothstep(
        channelWidth * 0.55,
        channelWidth * 1.45,
        seabedSegmentDistance(
          vWorldPos,
          uWaterChannelStarts[channelIndex],
          uWaterChannelEnds[channelIndex]
        )
      );
      waterShape = max(waterShape, channelShape);
    }
    if (waterShape < 0.006) discard;
    vec2 uv = vWorldPos * uScale + uFlow * uTime;
    float edge = sbVoronoi(uv);
    float band = smoothstep(uEdgeThreshold - uEdgeSoftness, uEdgeThreshold + uEdgeSoftness, edge);
    vec3 color = mix(uDeepColor, uHighlight, band * 0.7);
    gl_FragColor = vec4(color, uOpacity * smoothstep(0.0, 0.24, waterShape));
  }
`;

function SeabedFloor({ settings }: { settings: StudioSettings }) {
  const elapsed = useRef(0);
  const composition = compositionPlanFor(settings);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: WATER_VERTEX,
        fragmentShader: SEABED_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uScale: { value: settings.seabedScale },
          uCellSpeed: { value: settings.seabedSpeed },
          uFlow: { value: new THREE.Vector2(settings.seabedFlowX, settings.seabedFlowZ) },
          uEdgeThreshold: { value: settings.seabedEdgeThreshold },
          uEdgeSoftness: { value: settings.seabedEdgeSoftness },
          uDeepColor: { value: new THREE.Color(settings.seabedDeepColor) },
          uHighlight: { value: new THREE.Color(settings.seabedHighlightColor) },
          uOpacity: { value: settings.seabedOpacity },
          ...createWaterShapeUniforms(composition),
        },
      }),
    [],
  );

  useEffect(() => {
    const u = material.uniforms;
    u.uScale.value = settings.seabedScale;
    u.uCellSpeed.value = settings.seabedSpeed;
    u.uFlow.value.set(settings.seabedFlowX, settings.seabedFlowZ);
    u.uEdgeThreshold.value = settings.seabedEdgeThreshold;
    u.uEdgeSoftness.value = settings.seabedEdgeSoftness;
    u.uDeepColor.value.set(settings.seabedDeepColor);
    u.uHighlight.value.set(settings.seabedHighlightColor);
    u.uOpacity.value = settings.seabedOpacity;
    syncWaterShapeUniforms(u, composition);
  }, [composition, material, settings]);

  useFrame((_, delta) => {
    if (!settings.paused) elapsed.current += delta;
    material.uniforms.uTime.value = elapsed.current;
  });

  useEffect(() => () => material.dispose(), [material]);
  const size = settings.terrainStyle === "Infinite Terrain" ? settings.infiniteChunkSize * 3 : 17.94;
  return (
    <mesh
      rotation-x={-Math.PI / 2}
      position-y={settings.waterLevel + settings.seabedDepth}
      material={material}
      renderOrder={0}
      receiveShadow
    >
      <planeGeometry args={[size, size]} />
    </mesh>
  );
}

const SPARKLE_VERTEX = /* glsl */ `
  attribute float aLifetime;
  attribute float aMaxLifetime;
  attribute float aSize;
  varying float vAlpha;
  void main() {
    float t = clamp(aLifetime / max(aMaxLifetime, 0.001), 0.0, 1.0);
    vAlpha = sin(t * 3.14159265);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (300.0 / max(-mvPosition.z, 4.0));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const SPARKLE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uArmSharpness;
  uniform float uArmFalloff;
  uniform float uGlowRadius;
  varying float vAlpha;
  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float hArm = exp(-abs(uv.y) * uArmSharpness) * exp(-abs(uv.x) * uArmFalloff);
    float vArm = exp(-abs(uv.x) * uArmSharpness) * exp(-abs(uv.y) * uArmFalloff);
    float glow = exp(-length(uv) * uGlowRadius);
    float star = max(max(hArm, vArm), glow);
    if (star < 0.005) discard;
    gl_FragColor = vec4(uColor * uIntensity, star * vAlpha);
  }
`;

function WaterSparkles({ settings }: { settings: StudioSettings }) {
  const maxCount = 500;
  const layoutKey = [
    terrainShapeKey(settings),
    settings.waterLevel,
    settings.sparkleSpread,
    settings.sparkleHeightOffset,
    settings.sparkleMinSize,
    settings.sparkleMaxSize,
    settings.sparkleMinLife,
    settings.sparkleMaxLife,
  ].join("|");
  const field = useMemo(() => {
    const positions = new Float32Array(maxCount * 3);
    const lifetimes = new Float32Array(maxCount);
    const maxLifetimes = new Float32Array(maxCount);
    const sizes = new Float32Array(maxCount);
    const random = seededRandom(settings.seed + 61721);
    const spread = settings.sparkleSpread;
    const place = (index: number) => {
      let x = 0;
      let z = 0;
      for (let attempt = 0; attempt < 24; attempt += 1) {
        x = (random() - 0.5) * spread * 2;
        z = (random() - 0.5) * spread * 2;
        if (
          terrainHeightAt(x, z, settings) < settings.waterLevel + 0.02 &&
          compositionMasksAt(x, z, settings).water > 0.08
        ) break;
      }
      positions[index * 3] = x;
      positions[index * 3 + 1] = settings.waterLevel + settings.sparkleHeightOffset;
      positions[index * 3 + 2] = z;
      lifetimes[index] = random() * settings.sparkleMaxLife;
      maxLifetimes[index] =
        settings.sparkleMinLife + random() * (settings.sparkleMaxLife - settings.sparkleMinLife);
      sizes[index] = settings.sparkleMinSize + random() * (settings.sparkleMaxSize - settings.sparkleMinSize);
    };
    for (let index = 0; index < maxCount; index += 1) place(index);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("aLifetime", new THREE.BufferAttribute(lifetimes, 1));
    geometry.setAttribute("aMaxLifetime", new THREE.BufferAttribute(maxLifetimes, 1));
    geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: SPARKLE_VERTEX,
      fragmentShader: SPARKLE_FRAGMENT,
      uniforms: {
        uColor: { value: new THREE.Color(settings.sparkleColor) },
        uIntensity: { value: settings.sparkleIntensity },
        uArmSharpness: { value: settings.sparkleArmSharpness },
        uArmFalloff: { value: settings.sparkleArmFalloff },
        uGlowRadius: { value: settings.sparkleGlowRadius },
      },
    });
    return { geometry, material, positions, lifetimes, maxLifetimes, sizes, random, place };
  }, [layoutKey]);

  useEffect(() => {
    const u = field.material.uniforms;
    u.uColor.value.set(settings.sparkleColor);
    u.uIntensity.value = settings.sparkleIntensity;
    u.uArmSharpness.value = settings.sparkleArmSharpness;
    u.uArmFalloff.value = settings.sparkleArmFalloff;
    u.uGlowRadius.value = settings.sparkleGlowRadius;
    field.geometry.setDrawRange(0, Math.min(maxCount, Math.round(settings.sparkleCount)));
  }, [field, settings]);

  useFrame((_, delta) => {
    if (settings.paused) return;
    const count = Math.min(maxCount, Math.round(settings.sparkleCount));
    for (let index = 0; index < count; index += 1) {
      field.lifetimes[index] += delta;
      field.positions[index * 3 + 1] = settings.waterLevel + settings.sparkleHeightOffset;
      if (field.lifetimes[index] >= field.maxLifetimes[index]) field.place(index);
    }
    (field.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    (field.geometry.getAttribute("aLifetime") as THREE.BufferAttribute).needsUpdate = true;
    (field.geometry.getAttribute("aMaxLifetime") as THREE.BufferAttribute).needsUpdate = true;
    (field.geometry.getAttribute("aSize") as THREE.BufferAttribute).needsUpdate = true;
  });

  useEffect(
    () => () => {
      field.geometry.dispose();
      field.material.dispose();
    },
    [field],
  );
  return <points geometry={field.geometry} material={field.material} frustumCulled={false} renderOrder={4} />;
}

const WAVE_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec2 uCenters[8];
  uniform float uTimes[8];
  uniform int uCount;
  uniform float uSpeed;
  uniform float uDamping;
  uniform float uBorderWidth;
  uniform float uInjectStrength;
  uniform float uInjectAmp;
  uniform float uInjectInterval;
  uniform float uBandWidth;
  uniform float uGradScale;
  uniform float uThreshold;
  uniform float uSharpness;
  uniform float uSizeMul;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uHalfSize;
  varying vec2 vWorldPos;
  void main() {
    float wave = 0.0;
    for (int i = 0; i < 8; i++) {
      float rippleEnabled = step(float(i), float(uCount) - 0.5);
      float elapsed = max(uTime - uTimes[i], 0.0);
      float d = length(vWorldPos - uCenters[i]);
      for (int ring = 0; ring < 4; ring++) {
        float re = max(elapsed - float(ring) * uInjectInterval, 0.0);
        float radius = re * (0.45 + uSpeed * 13.0);
        float width = mix(0.28, 0.025, uSharpness) * (0.5 + uBandWidth * 0.1);
        float ridge = 1.0 - smoothstep(0.0, width, abs(d - radius));
        float decay = pow(clamp(uDamping, 0.0, 0.9999), re * 60.0);
        float region = 1.0 - smoothstep(uSizeMul * 2.0, uSizeMul * 3.0, d);
        wave += ridge * decay * region * rippleEnabled;
      }
    }
    float edgeDistance = min(
      min(vWorldPos.x + uHalfSize, uHalfSize - vWorldPos.x),
      min(vWorldPos.y + uHalfSize, uHalfSize - vWorldPos.y)
    );
    float border = smoothstep(
      0.0,
      max(uBorderWidth, 0.001),
      edgeDistance / max(uHalfSize * 2.0, 0.001)
    );
    float energy = wave * uInjectStrength * uInjectAmp * uGradScale * border;
    float halfEdge = mix(0.35, 0.01, uSharpness);
    float ring = smoothstep(uThreshold - halfEdge, uThreshold + halfEdge, energy);
    if (ring < 0.01) discard;
    gl_FragColor = vec4(uColor, ring * uOpacity);
  }
`;

function WaterWaveSimulation({ settings }: { settings: StudioSettings }) {
  const elapsed = useRef(0);
  const size = settings.terrainStyle === "Infinite Terrain" ? settings.infiniteChunkSize * 3 : 17.94;
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: WATER_VERTEX,
        fragmentShader: WAVE_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uCenters: { value: Array.from({ length: 8 }, () => new THREE.Vector2()) },
          uTimes: { value: new Array(8).fill(-20) },
          uCount: { value: 0 },
          uSpeed: { value: settings.waveSpeed },
          uDamping: { value: settings.waveDamping },
          uBorderWidth: { value: settings.waveBorderWidth },
          uInjectStrength: { value: settings.waveInjectionStrength },
          uInjectAmp: { value: settings.waveInjectionAmplitude },
          uInjectInterval: { value: settings.waveInjectionInterval },
          uBandWidth: { value: settings.waveBandWidth },
          uGradScale: { value: settings.waveGradientScale },
          uThreshold: { value: settings.waveRingThreshold },
          uSharpness: { value: settings.waveEdgeSharpness },
          uSizeMul: { value: settings.waveSizeMultiplier },
          uColor: { value: new THREE.Color(settings.waveColor) },
          uOpacity: { value: settings.waveOpacity },
          uHalfSize: { value: size * 0.5 },
        },
      }),
    [],
  );
  useEffect(() => {
    const u = material.uniforms;
    u.uSpeed.value = settings.waveSpeed;
    u.uDamping.value = settings.waveDamping;
    u.uBorderWidth.value = settings.waveBorderWidth;
    u.uInjectStrength.value = settings.waveInjectionStrength;
    u.uInjectAmp.value = settings.waveInjectionAmplitude;
    u.uInjectInterval.value = settings.waveInjectionInterval;
    u.uBandWidth.value = settings.waveBandWidth;
    u.uGradScale.value = settings.waveGradientScale;
    u.uThreshold.value = settings.waveRingThreshold;
    u.uSharpness.value = settings.waveEdgeSharpness;
    u.uSizeMul.value = settings.waveSizeMultiplier;
    u.uColor.value.set(settings.waveColor);
    u.uOpacity.value = settings.waveOpacity;
    u.uHalfSize.value = size * 0.5;
  }, [material, settings]);
  useFrame((_, delta) => {
    if (!settings.paused) elapsed.current += delta;
    const u = material.uniforms;
    u.uTime.value = elapsed.current;
    u.uCount.value = waterRippleBus.events.length;
    waterRippleBus.events.forEach((ripple, index) => {
      u.uCenters.value[index].set(ripple.x, ripple.z);
      u.uTimes.value[index] = ripple.time;
    });
  });
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh
      rotation-x={-Math.PI / 2}
      position-y={settings.waterLevel + 0.014}
      material={material}
      renderOrder={3}
    >
      <planeGeometry args={[size, size]} />
    </mesh>
  );
}

function buildIntersectionGeometry(settings: StudioSettings, width: number) {
  const size = settings.terrainStyle === "Infinite Terrain" ? settings.infiniteChunkSize * 3 : 17.8;
  const cells = 72;
  const step = size / cells;
  const half = size * 0.5;
  const positions: number[] = [];
  const indices: number[] = [];

  const crossing = (
    ax: number,
    az: number,
    ah: number,
    bx: number,
    bz: number,
    bh: number,
  ) => {
    if ((ah < settings.waterLevel) === (bh < settings.waterLevel)) return null;
    const t = (settings.waterLevel - ah) / Math.max(Math.abs(bh - ah), 0.00001) * Math.sign(bh - ah);
    return new THREE.Vector2(
      THREE.MathUtils.lerp(ax, bx, t),
      THREE.MathUtils.lerp(az, bz, t),
    );
  };

  const addRibbon = (a: THREE.Vector2, b: THREE.Vector2) => {
    const dx = b.x - a.x;
    const dz = b.y - a.y;
    const length = Math.hypot(dx, dz);
    if (length < 0.0001) return;
    const nx = (-dz / length) * width * 0.5;
    const nz = (dx / length) * width * 0.5;
    const base = positions.length / 3;
    const y = settings.waterLevel + 0.022;
    positions.push(a.x + nx, y, a.y + nz, a.x - nx, y, a.y - nz);
    positions.push(b.x + nx, y, b.y + nz, b.x - nx, y, b.y - nz);
    indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  };

  for (let ix = 0; ix < cells; ix += 1) {
    for (let iz = 0; iz < cells; iz += 1) {
      const x0 = -half + ix * step;
      const z0 = -half + iz * step;
      const x1 = x0 + step;
      const z1 = z0 + step;
      const h00 = terrainHeightAt(x0, z0, settings);
      const h10 = terrainHeightAt(x1, z0, settings);
      const h11 = terrainHeightAt(x1, z1, settings);
      const h01 = terrainHeightAt(x0, z1, settings);
      const points = [
        crossing(x0, z0, h00, x1, z0, h10),
        crossing(x1, z0, h10, x1, z1, h11),
        crossing(x1, z1, h11, x0, z1, h01),
        crossing(x0, z1, h01, x0, z0, h00),
      ].filter((point): point is THREE.Vector2 => Boolean(point));
      if (points.length >= 2) addRibbon(points[0], points[1]);
      if (points.length === 4) addRibbon(points[2], points[3]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function WaterDepthIntersection({ settings }: { settings: StudioSettings }) {
  const shorelineKey = [terrainShapeKey(settings), settings.waterLevel].join("|");
  const lineGeometry = useMemo(
    () => buildIntersectionGeometry(settings, settings.intersectionLineWidth),
    [settings.intersectionLineWidth, shorelineKey],
  );
  const glowGeometry = useMemo(
    () => buildIntersectionGeometry(settings, settings.intersectionGlowWidth),
    [settings.intersectionGlowWidth, shorelineKey],
  );
  useEffect(
    () => () => {
      lineGeometry.dispose();
      glowGeometry.dispose();
    },
    [glowGeometry, lineGeometry],
  );
  return (
    <group>
      <mesh geometry={glowGeometry} renderOrder={4}>
        <meshBasicMaterial
          color={settings.intersectionGlowColor}
          transparent
          opacity={settings.intersectionGlowOpacity}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <mesh geometry={lineGeometry} renderOrder={5}>
        <meshBasicMaterial
          color={settings.intersectionLineColor}
          transparent
          opacity={settings.intersectionLineOpacity}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

function AnimeWaterSystem(props: SceneProps) {
  const { settings, flags } = props;
  return (
    <group>
      {flags.waterSeabed && !settings.waterHideDeepTerrain && <SeabedFloor settings={settings} />}
      {settings.waterRenderer === "Uber Stylized" ? (
        <Suspense fallback={<AnimeWater {...props} />}>
          <UberStylizedWater
            settings={settings}
            flags={flags}
            onSceneEvent={props.onSceneEvent}
          />
        </Suspense>
      ) : (
        <AnimeWater {...props} />
      )}
      {flags.waterIntersection && settings.waterRenderer === "Anime Cells" && (
        <WaterDepthIntersection settings={settings} />
      )}
      {flags.waterWaveSimulation && <WaterWaveSimulation settings={settings} />}
      {flags.waterSparkles && <WaterSparkles settings={settings} />}
    </group>
  );
}

interface GrassTouchState {
  position: THREE.Vector2;
  direction: THREE.Vector2;
  strength: number;
  active: boolean;
  pointerId: number | null;
}

function buildTerrainInteractionSurface(settings: StudioSettings) {
  const infinite = settings.terrainStyle === "Infinite Terrain";
  const size = infinite ? settings.infiniteChunkSize * 3 : 18;
  const segments = infinite
    ? Math.min(96, Math.max(32, Math.round(settings.infiniteSegments * 1.5)))
    : Math.max(48, Math.min(96, Math.round(settings.terrainFieldSegments)));
  const surface = new THREE.PlaneGeometry(size, size, segments, segments);
  surface.rotateX(-Math.PI / 2);
  const positions = surface.attributes.position as THREE.BufferAttribute;
  for (let index = 0; index < positions.count; index += 1) {
    positions.setY(
      index,
      terrainHeightAt(positions.getX(index), positions.getZ(index), settings) + 0.025,
    );
  }
  positions.needsUpdate = true;
  surface.computeVertexNormals();
  surface.computeBoundingSphere();
  return surface;
}

function GrassTouchSurface({
  settings,
  brush,
  onActiveChange,
  onSceneEvent,
}: {
  settings: StudioSettings;
  brush: GrassTouchState;
  onActiveChange: (active: boolean) => void;
  onSceneEvent: (message: string) => void;
}) {
  const geometryKey = [terrainShapeKey(settings), settings.waterLevel].join("|");
  const geometry = useMemo(() => buildTerrainInteractionSurface(settings), [geometryKey]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  const release = (event?: ThreeEvent<PointerEvent>) => {
    if (event && brush.pointerId !== event.pointerId) return;
    brush.active = false;
    brush.pointerId = null;
    onActiveChange(false);
  };

  const begin = (event: ThreeEvent<PointerEvent>) => {
    if (!event.isPrimary) return;
    const composition = compositionMasksAt(event.point.x, event.point.z, settings);
    if (
      composition.water > 0.15 ||
      terrainHeightAt(event.point.x, event.point.z, settings) < settings.waterLevel + 0.07
    ) return;
    event.stopPropagation();
    brush.position.set(event.point.x, event.point.z);
    brush.direction.set(
      Math.cos(settings.grassWindDirection),
      Math.sin(settings.grassWindDirection),
    );
    brush.strength = 1;
    brush.active = true;
    brush.pointerId = event.pointerId;
    (event.target as HTMLElement | null)?.setPointerCapture?.(event.pointerId);
    onActiveChange(true);
    onSceneEvent("Grass brushed by touch");
  };

  const move = (event: ThreeEvent<PointerEvent>) => {
    if (!brush.active || brush.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const movement = new THREE.Vector2(
      event.point.x - brush.position.x,
      event.point.z - brush.position.y,
    );
    if (movement.lengthSq() > 0.000025) {
      movement.normalize();
      brush.direction.lerp(movement, 0.68).normalize();
    }
    brush.position.set(event.point.x, event.point.z);
    brush.strength = 1;
  };

  return (
    <mesh
      geometry={geometry}
      onPointerDown={begin}
      onPointerMove={move}
      onPointerUp={(event) => {
        event.stopPropagation();
        release(event);
      }}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
    </mesh>
  );
}

function LandscapePaintSurface({
  settings,
  paintTarget,
  paintMode,
  onLandscapePaint,
  onActiveChange,
}: {
  settings: StudioSettings;
  paintTarget: LandscapePaintTarget;
  paintMode: LandscapePaintMode;
  onLandscapePaint: (points: LandscapePaintPoint[]) => void;
  onActiveChange: (active: boolean) => void;
}) {
  const geometryKey = [terrainShapeKey(settings), settings.waterLevel].join("|");
  const geometry = useMemo(() => buildTerrainInteractionSurface(settings), [geometryKey]);
  const pointerId = useRef<number | null>(null);
  const draft = useRef<LandscapePaintPoint[]>([]);
  const cursorRef = useRef<THREE.Group>(null);
  const cursorPoint = useRef(new THREE.Vector2(Number.NaN, Number.NaN));
  const cursorAngle = useRef(0);
  const stabilizedPoint = useRef(new THREE.Vector2(Number.NaN, Number.NaN));
  const lastScreenPoint = useRef(new THREE.Vector2(Number.NaN, Number.NaN));
  const sampledPoint = useRef(new THREE.Vector2());
  const brushRadius = settings.waterBrushSize * (
    settings.landscapeBrushShape === "Precision"
      ? 0.3
      : settings.landscapeBrushShape === "Ribbon"
        ? 0.52
        : 1
  );
  const brushAspect = settings.landscapeBrushShape === "Ribbon" ? 1.75 : 1;
  const brushSpacing = Math.max(
    0.045,
    brushRadius * (settings.landscapeBrushShape === "Area" ? 0.48 : 0.3),
  );
  const preview = useMemo(() => {
    const previewGeometry = new THREE.CircleGeometry(1, 24);
    const previewMaterial = new THREE.MeshBasicMaterial({
      color: "#42cfe3",
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const mesh = new THREE.InstancedMesh(previewGeometry, previewMaterial, 64);
    mesh.count = 0;
    mesh.renderOrder = 8;
    mesh.raycast = () => {};
    return { mesh, previewGeometry, previewMaterial };
  }, []);
  const cursorGeometry = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([
        -1, 0, 0, 1, 0, 0,
        0, 0, -0.48, 0, 0, 0.48,
        0.68, 0, -0.22, 1, 0, 0,
        0.68, 0, 0.22, 1, 0, 0,
      ], 3),
    );
    return geometry;
  }, []);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const modeColor = paintMode === "Erase"
    ? "#ff816f"
    : paintTarget === "Terrain" && paintMode === "Lower"
      ? "#ef7f50"
      : paintTarget === "Terrain" && paintMode === "Flatten"
        ? "#e7c76d"
        : paintTarget === "Terrain" && paintMode === "Smooth"
          ? "#7fc9df"
          : paintTarget === "Terrain"
            ? "#9de182"
    : paintTarget === "Water" && paintMode === "Deepen"
      ? "#176d9c"
      : paintTarget === "Water"
        ? "#42cfe3"
        : paintTarget === "Flowers"
          ? "#d99cff"
          : "#8ed16a";

  useEffect(() => {
    preview.previewMaterial.color.set(modeColor);
  }, [modeColor, preview.previewMaterial]);
  useEffect(
    () => () => {
      geometry.dispose();
      preview.previewGeometry.dispose();
      preview.previewMaterial.dispose();
      cursorGeometry.dispose();
    },
    [cursorGeometry, geometry, preview],
  );

  const samplePaintPoint = (event: ThreeEvent<PointerEvent>, immediate = false) => {
    const native = event.nativeEvent;
    const screenX = native.clientX;
    const screenY = native.clientY;
    sampledPoint.current.set(event.point.x, event.point.z);
    if (
      immediate ||
      !Number.isFinite(stabilizedPoint.current.x) ||
      !Number.isFinite(lastScreenPoint.current.x)
    ) {
      stabilizedPoint.current.copy(sampledPoint.current);
      lastScreenPoint.current.set(screenX, screenY);
      return stabilizedPoint.current;
    }
    const screenDistance = Math.hypot(
      screenX - lastScreenPoint.current.x,
      screenY - lastScreenPoint.current.y,
    );
    const jitterThreshold = native.pointerType === "touch" ? 2.8 : 0.75;
    if (screenDistance < jitterThreshold) return null;
    lastScreenPoint.current.set(screenX, screenY);
    const response = THREE.MathUtils.clamp(
      (screenDistance - jitterThreshold) / 12,
      native.pointerType === "touch" ? 0.34 : 0.62,
      0.88,
    );
    stabilizedPoint.current.lerp(sampledPoint.current, response);
    return stabilizedPoint.current;
  };

  const showCursor = (point: THREE.Vector2) => {
    if (!cursorRef.current) return;
    cursorRef.current.visible = true;
    const groundHeight = terrainHeightAt(point.x, point.y, settings);
    cursorRef.current.position.set(
      point.x,
      (paintTarget === "Terrain" ? groundHeight : Math.max(groundHeight, settings.waterLevel)) + 0.035,
      point.y,
    );
    if (Number.isFinite(cursorPoint.current.x)) {
      const dx = point.x - cursorPoint.current.x;
      const dz = point.y - cursorPoint.current.y;
      if (dx * dx + dz * dz > 0.00001) cursorAngle.current = Math.atan2(dz, dx);
    }
    cursorPoint.current.copy(point);
    cursorRef.current.rotation.y = -cursorAngle.current;
    cursorRef.current.scale.set(brushRadius * brushAspect, 1, brushRadius);
  };

  const routeWaterPointDownhill = (
    baseX: number,
    baseZ: number,
    directionX: number,
    directionZ: number,
  ) => {
    if (paintTarget !== "Water" || paintMode === "Erase") {
      return { x: baseX, z: baseZ };
    }
    const directionLength = Math.hypot(directionX, directionZ);
    if (directionLength < 0.0001) return { x: baseX, z: baseZ };
    const normalX = -directionZ / directionLength;
    const normalZ = directionX / directionLength;
    const corridor = brushRadius * 0.42;
    let best = { x: baseX, z: baseZ };
    let bestScore = terrainHeightAt(baseX, baseZ, settings);
    for (const factor of [-1, -0.5, 0.5, 1]) {
      const offset = corridor * factor;
      const candidateX = baseX + normalX * offset;
      const candidateZ = baseZ + normalZ * offset;
      // A small centerline penalty keeps manual intent dominant while gravity
      // pulls the connected channel into nearby low ground.
      const score =
        terrainHeightAt(candidateX, candidateZ, settings) +
        Math.abs(offset) * 0.08;
      if (score < bestScore) {
        best = { x: candidateX, z: candidateZ };
        bestScore = score;
      }
    }
    return best;
  };

  const appendDraftPoint = (x: number, z: number, strokeAngle: number) => {
    if (draft.current.length >= 64) return;
    const stroke: LandscapePaintPoint = {
      x,
      z,
      radius: brushRadius,
      strength: settings.waterBrushStrength,
      targetHeight: terrainHeightAt(x, z, settings),
    };
    draft.current.push(stroke);
    const index = draft.current.length - 1;
    const groundHeight = terrainHeightAt(stroke.x, stroke.z, settings);
    dummy.position.set(
      stroke.x,
      (paintTarget === "Terrain" ? groundHeight : Math.max(groundHeight, settings.waterLevel)) + 0.028,
      stroke.z,
    );
    dummy.rotation.set(-Math.PI / 2, 0, strokeAngle);
    dummy.scale.set(stroke.radius * brushAspect, stroke.radius, 1);
    dummy.updateMatrix();
    preview.mesh.setMatrixAt(index, dummy.matrix);
    preview.mesh.count = draft.current.length;
    preview.mesh.instanceMatrix.needsUpdate = true;
  };

  const addDraftPoint = (point: THREE.Vector2) => {
    if (draft.current.length >= 64) return;
    const last = draft.current[draft.current.length - 1];
    if (!last) {
      appendDraftPoint(point.x, point.y, cursorAngle.current);
      return;
    }
    const deltaX = point.x - last.x;
    const deltaZ = point.y - last.z;
    const distance = Math.hypot(deltaX, deltaZ);
    if (distance < brushSpacing) return;
    const strokeAngle = Math.atan2(deltaZ, deltaX);
    const steps = Math.max(1, Math.ceil(distance / brushSpacing));
    for (let step = 1; step <= steps && draft.current.length < 64; step += 1) {
      const progress = step / steps;
      const baseX = last.x + deltaX * progress;
      const baseZ = last.z + deltaZ * progress;
      const routed = routeWaterPointDownhill(baseX, baseZ, deltaX, deltaZ);
      appendDraftPoint(routed.x, routed.z, strokeAngle);
    }
  };

  const finish = (commit: boolean) => {
    if (commit && draft.current.length) onLandscapePaint([...draft.current]);
    draft.current = [];
    preview.mesh.count = 0;
    preview.mesh.instanceMatrix.needsUpdate = true;
    if (cursorRef.current) cursorRef.current.visible = false;
    pointerId.current = null;
    stabilizedPoint.current.set(Number.NaN, Number.NaN);
    lastScreenPoint.current.set(Number.NaN, Number.NaN);
    cursorPoint.current.set(Number.NaN, Number.NaN);
    onActiveChange(false);
  };

  const begin = (event: ThreeEvent<PointerEvent>) => {
    if (!event.isPrimary) return;
    if (
      event.nativeEvent.pointerType === "mouse" &&
      (event.nativeEvent.button !== 0 || event.nativeEvent.altKey)
    ) return;
    event.stopPropagation();
    if (pointerId.current !== null) return;
    pointerId.current = event.pointerId;
    (event.target as HTMLElement | null)?.setPointerCapture?.(event.pointerId);
    onActiveChange(true);
    const point = samplePaintPoint(event, true);
    if (!point) return;
    showCursor(point);
    addDraftPoint(point);
  };

  const move = (event: ThreeEvent<PointerEvent>) => {
    if (pointerId.current === null) {
      sampledPoint.current.set(event.point.x, event.point.z);
      showCursor(sampledPoint.current);
      return;
    }
    if (pointerId.current !== event.pointerId) return;
    event.stopPropagation();
    const point = samplePaintPoint(event);
    if (!point) return;
    showCursor(point);
    addDraftPoint(point);
  };

  return (
    <group>
      <mesh
        geometry={geometry}
        onPointerDown={begin}
        onPointerMove={move}
        onPointerOver={(event) => {
          if (pointerId.current !== null) return;
          sampledPoint.current.set(event.point.x, event.point.z);
          showCursor(sampledPoint.current);
        }}
        onPointerOut={() => {
          if (pointerId.current === null && cursorRef.current) {
            cursorRef.current.visible = false;
            cursorPoint.current.set(Number.NaN, Number.NaN);
          }
        }}
        onPointerUp={(event) => {
          if (pointerId.current !== event.pointerId) return;
          event.stopPropagation();
          const point = samplePaintPoint(event, true);
          if (point) {
            showCursor(point);
            addDraftPoint(point);
          }
          finish(true);
        }}
        onPointerCancel={() => finish(false)}
        onLostPointerCapture={() => {
          if (pointerId.current !== null) finish(true);
        }}
      >
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>
      <primitive object={preview.mesh} />
      <group
        ref={cursorRef}
        visible={false}
        renderOrder={9}
      >
        <lineSegments geometry={cursorGeometry} raycast={() => null}>
          <lineBasicMaterial color={modeColor} transparent opacity={0.94} depthWrite={false} />
        </lineSegments>
        <mesh rotation-x={-Math.PI / 2} scale={0.12} raycast={() => null}>
          <circleGeometry args={[1, 12]} />
          <meshBasicMaterial color={modeColor} transparent opacity={0.94} depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
}

const GRASS_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uWind;
  uniform float uWindSpeed;
  uniform float uWindFrequency;
  uniform float uWindTurbulence;
  uniform float uWindLean;
  uniform vec2 uWindDirection;
  uniform float uWindFixLocal;
  uniform float uWindStyle;
  uniform vec2 uTouchPosition;
  uniform vec2 uTouchDirection;
  uniform float uTouchRadius;
  uniform float uTouchStrength;
  uniform float uDirtCut;
  uniform float uRockFlatten;
  uniform float uRockBend;
  attribute float aDirt;
  attribute float aPatch;
  attribute float aShadow;
  attribute float aRockInfluence;
  attribute vec2 aRockAway;
  varying float vHeight;
  varying float vPatch;
  varying float vDirt;
  varying float vShadow;
  varying float vRockInfluence;
  varying float vWindSignal;
  varying vec3 vWorldPosition;
  varying vec3 vBladeNormal;

  void main() {
    vec3 transformed = position;
    vDirt = aDirt;
    vPatch = aPatch;
    vShadow = aShadow;
    vRockInfluence = aRockInfluence;
    float shrink = (1.0 - uDirtCut * vDirt) * (1.0 - uRockFlatten * aRockInfluence);
    transformed.y *= shrink;
    vHeight = position.y * shrink;
    float heightMask = vHeight * vHeight;

    vec2 baseXZ = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;
    float primary = sin(dot(baseXZ, uWindDirection) * uWindFrequency + uTime * uWindSpeed);
    float secondary = sin(dot(baseXZ, uWindDirection) * uWindFrequency * 2.6 + uTime * uWindSpeed * 1.8 + 1.3) * 0.35;
    vec2 perpendicular = vec2(-uWindDirection.y, uWindDirection.x);
    float turbulence = sin(dot(baseXZ, perpendicular) * uWindFrequency * 1.9 + uTime * uWindSpeed * 0.7 + 2.6) * uWindTurbulence;
    float naturalWind = primary + secondary + turbulence;
    float rollingA = sin(dot(baseXZ, uWindDirection) * uWindFrequency * 0.44 + uTime * uWindSpeed * 0.72);
    float rollingB = sin(dot(baseXZ, perpendicular) * uWindFrequency * 0.28 - uTime * uWindSpeed * 0.38 + 1.7);
    float rollingGust = smoothstep(-0.52, 0.72, rollingA * 0.82 + rollingB * 0.42);
    float rollingWind = primary * 0.3 + secondary * 0.2 + turbulence * 0.2 + (rollingGust * 2.0 - 1.0) * 0.92;
    float windSignal = mix(naturalWind, rollingWind, uWindStyle);
    vWindSignal = clamp(windSignal * 0.5 + 0.5, 0.0, 1.0);
    float swing = windSignal * uWind * heightMask;

    mat3 instanceRotation = mat3(
      normalize(vec3(instanceMatrix[0])),
      normalize(vec3(instanceMatrix[1])),
      normalize(vec3(instanceMatrix[2]))
    );
    vec3 worldWind = vec3(uWindDirection.x, 0.0, uWindDirection.y);
    vec3 localWind = mix(worldWind, transpose(instanceRotation) * worldWind, uWindFixLocal);
    transformed += localWind * (swing + uWindLean * heightMask);
    vec2 touchDelta = baseXZ - uTouchPosition;
    float touchDistance = length(touchDelta);
    float touchInfluence =
      (1.0 - smoothstep(uTouchRadius * 0.16, max(uTouchRadius, 0.001), touchDistance)) *
      uTouchStrength;
    vec2 touchAway = touchDistance > 0.0001 ? touchDelta / touchDistance : uTouchDirection;
    vec2 touchFlow = mix(touchAway, uTouchDirection, 0.68);
    touchFlow = length(touchFlow) > 0.0001 ? normalize(touchFlow) : vec2(1.0, 0.0);
    transformed.y *= 1.0 - touchInfluence * 0.46;
    vec3 localTouch = transpose(instanceRotation) * vec3(touchFlow.x, 0.0, touchFlow.y);
    transformed += localTouch * (touchInfluence * heightMask * 0.72);
    vec3 localAway = transpose(instanceRotation) * vec3(aRockAway.x, 0.0, aRockAway.y);
    transformed += localAway * (uRockBend * aRockInfluence * heightMask);

    vec4 worldPosition = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
    vWorldPosition = worldPosition.xyz;
    vBladeNormal = normalize(mat3(modelMatrix) * instanceRotation * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const GRASS_FRAGMENT = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uTipColor;
  uniform vec3 uDirtColor;
  uniform vec3 uPatchLush;
  uniform vec3 uPatchDry;
  uniform vec3 uSunDirection;
  uniform vec3 uTransColor;
  uniform float uBrightness;
  uniform float uGradStart;
  uniform float uGradEnd;
  uniform float uGradPower;
  uniform float uPatchStrength;
  uniform float uPatchBias;
  uniform float uDirtBlend;
  uniform float uShadowStrength;
  uniform float uTransStrength;
  uniform float uTransPower;
  uniform float uTransTip;
  uniform float uTransShadow;
  uniform int uDebugChannel;
  varying float vHeight;
  varying float vPatch;
  varying float vDirt;
  varying float vShadow;
  varying float vRockInfluence;
  varying float vWindSignal;
  varying vec3 vWorldPosition;
  varying vec3 vBladeNormal;
  void main() {
    float gradient = pow(smoothstep(uGradStart, max(uGradEnd, uGradStart + 0.001), vHeight), uGradPower);
    vec3 color = mix(uBaseColor, uTipColor, gradient) * uBrightness;
    color = mix(color, mix(uPatchLush, uPatchDry, pow(vPatch, uPatchBias)), uPatchStrength);
    color = mix(color, uDirtColor, vDirt * uDirtBlend);
    float diffuse = 0.76 + max(dot(normalize(vBladeNormal), normalize(uSunDirection)), 0.0) * 0.24;
    vec3 viewDirection = normalize(cameraPosition - vWorldPosition);
    float backlight = pow(max(dot(viewDirection, -normalize(uSunDirection)), 0.0), uTransPower);
    float edgeLight = 1.0 - abs(dot(normalize(vBladeNormal), normalize(uSunDirection)));
    float shadow = 1.0 - vShadow * uShadowStrength;
    color *= diffuse * shadow;
    float tipMask = smoothstep(uTransTip, 1.0, vHeight);
    float transmissionShadow = mix(1.0, shadow, uTransShadow);
    color += uTransColor * backlight * edgeLight * tipMask * uTransStrength * transmissionShadow;
    if (uDebugChannel == 1) color = vec3(vHeight);
    else if (uDebugChannel == 2) color = vec3(vDirt);
    else if (uDebugChannel == 3) color = mix(vec3(0.04), vec3(1.0, 0.32, 0.08), vRockInfluence);
    else if (uDebugChannel == 4) color = vec3(shadow);
    else if (uDebugChannel == 5) color = uTransColor * backlight * edgeLight * tipMask * uTransStrength;
    else if (uDebugChannel == 6) color = normalize(vBladeNormal) * 0.5 + 0.5;
    else if (uDebugChannel == 7) color = mix(vec3(0.08, 0.2, 0.8), vec3(1.0, 0.24, 0.08), vWindSignal);
    else if (uDebugChannel == 8) color = mix(uPatchLush, uPatchDry, vPatch);
    gl_FragColor = vec4(color, 1.0);
  }
`;

function makeBladeGeometry(segments = 4) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array((segments * 2 + 1) * 3);
  for (let segment = 0; segment < segments; segment += 1) {
    const t = segment / segments;
    const halfWidth = 0.5 * Math.pow(1 - t, 1.55);
    const curve = t * t * 0.14;
    positions[segment * 6] = curve - halfWidth;
    positions[segment * 6 + 1] = t;
    positions[segment * 6 + 3] = curve + halfWidth;
    positions[segment * 6 + 4] = t;
  }
  positions[segments * 6] = 0.14;
  positions[segments * 6 + 1] = 1;
  const indices: number[] = [];
  for (let segment = 0; segment < segments - 1; segment += 1) {
    const left = segment * 2;
    const right = left + 1;
    const nextLeft = left + 2;
    const nextRight = left + 3;
    indices.push(left, nextLeft, right, right, nextLeft, nextRight);
  }
  const lastLeft = (segments - 1) * 2;
  indices.push(lastLeft, segments * 2, lastLeft + 1);
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

interface RockData {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotationX: number;
  rotationY: number;
  rotationZ: number;
  radius: number;
}

function buildRockData(settings: StudioSettings): RockData[] {
  const random = seededRandom(settings.seed + 2287);
  const rocks: RockData[] = [];
  const plan = compositionPlanFor(settings);
  const anchors = plan.rockAnchors;
  let attempts = 0;
  const targetCount = Math.max(0, Math.round(settings.rockCount));
  while (rocks.length < targetCount && attempts < Math.max(1, targetCount) * 48) {
    attempts += 1;
    const groupSize = Math.max(3, Math.ceil(targetCount / Math.max(1, anchors.length)));
    const groupIndex = Math.floor(rocks.length / groupSize) % anchors.length;
    const groupSlot = rocks.length % groupSize;
    const anchor = anchors[groupIndex];
    const angle = random() * Math.PI * 2;
    const clusterRadius = groupSlot === 0 ? random() * 0.08 : 0.22 + Math.pow(random(), 1.4) * 0.78;
    const x = anchor.x + Math.cos(angle) * clusterRadius;
    const z = anchor.z + Math.sin(angle) * clusterRadius;
    const composition = compositionMasksAt(x, z, settings);
    if (composition.water > 0.1 || composition.path > 0.52) continue;
    if (structureClearanceAt(x, z, settings) > 0.08) continue;
    const y = terrainHeightAt(x, z, settings);
    if (y < settings.waterLevel + 0.045) continue;
    const variation = settings.rockVariation;
    const hero = groupSlot === 0;
    // Keep one readable anchor per cluster without letting a foreground prop
    // become the composition. The previous hero range could fill the camera
    // whenever a valid scenic position happened to land beside a cluster.
    const scale = settings.rockScale * (hero
      ? 0.68 + random() * (0.22 + variation * 0.16)
      : 0.18 + random() * (0.2 + variation * 0.2));
    const scaleX = scale * (0.76 + (random() - 0.5) * variation * 0.62);
    const scaleZ = scale * (0.82 + (random() - 0.5) * variation * 0.52);
    rocks.push({
      x,
      y: y - scale * (hero ? 0.16 : 0.1),
      z,
      scaleX,
      scaleY: scale * (0.68 + random() * variation * 0.42),
      scaleZ,
      rotationX: random() * 0.42,
      rotationY: random() * Math.PI,
      rotationZ: random() * 0.28,
      radius: Math.max(scaleX, scaleZ) * (hero ? 0.9 : 0.76),
    });
  }
  return rocks;
}

function MiniGrass({
  settings,
  flags,
  grassTouch,
}: {
  settings: StudioSettings;
  flags: SceneFlags;
  grassTouch: GrassTouchState;
}) {
  const elapsedRef = useRef(0);
  const layoutKey = [
    dirtShapeKey(settings),
    settings.waterLevel,
    settings.grassDensity,
    settings.grassMaxBlades,
    settings.grassMinWidth,
    settings.grassMaxWidth,
    settings.grassMinLength,
    settings.grassMaxLength,
    settings.grassSegments,
    settings.grassTiltMax,
    settings.structureStyle,
    settings.structureSeedOffset,
    settings.structureDensity,
    settings.structureScale,
    settings.structureVariation,
    settings.grassPatchScale,
    settings.grassShadowSamples,
    settings.grassShadowSampleY,
    settings.grassShadowRadius,
    settings.grassRockRadiusMultiplier,
    settings.grassRockFalloff,
    settings.rockCount,
    settings.rockScale,
    settings.rockVariation,
  ].join("|");
  const field = useMemo(() => {
    const geometry = makeBladeGeometry(Math.round(settings.grassSegments));
    const material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexShader: GRASS_VERTEX,
      fragmentShader: GRASS_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uWind: { value: settings.grassWind },
        uWindSpeed: { value: settings.grassWindSpeed },
        uWindFrequency: { value: settings.grassWindFrequency },
        uWindTurbulence: { value: settings.grassWindTurbulence },
        uWindLean: { value: settings.grassWindLean },
        uWindDirection: {
          value: new THREE.Vector2(
            Math.cos(settings.grassWindDirection),
            Math.sin(settings.grassWindDirection),
          ),
        },
        uWindFixLocal: { value: settings.grassWindFixLocal ? 1 : 0 },
        uWindStyle: { value: settings.grassWindStyle === "Rolling Field" ? 1 : 0 },
        uTouchPosition: { value: new THREE.Vector2(1000, 1000) },
        uTouchDirection: { value: new THREE.Vector2(1, 0) },
        uTouchRadius: { value: settings.grassTouchRadius },
        uTouchStrength: { value: 0 },
        uDirtCut: { value: settings.grassDirtCut },
        uRockFlatten: { value: settings.grassRockFlatten },
        uRockBend: { value: settings.grassRockBend },
        uBaseColor: { value: new THREE.Color(settings.grassBottomColor) },
        uTipColor: { value: new THREE.Color(settings.grassTopColor) },
        uDirtColor: { value: new THREE.Color(settings.grassDirtColor) },
        uPatchLush: {
          value: new THREE.Color(settings.grassPatchLinkColors ? settings.grassBottomColor : settings.grassPatchLush),
        },
        uPatchDry: {
          value: new THREE.Color(settings.grassPatchLinkColors ? settings.grassTopColor : settings.grassPatchDry),
        },
        uSunDirection: { value: new THREE.Vector3(-0.42, 0.84, -0.32).normalize() },
        uTransColor: { value: new THREE.Color(settings.grassTransColor) },
        uBrightness: { value: settings.grassBrightness },
        uGradStart: { value: settings.grassGradStart },
        uGradEnd: { value: settings.grassGradEnd },
        uGradPower: { value: settings.grassGradPower },
        uPatchStrength: { value: settings.grassPatchStrength },
        uPatchBias: { value: settings.grassPatchBias },
        uDirtBlend: { value: settings.grassDirtBlend },
        uShadowStrength: { value: settings.grassShadowStrength },
        uTransStrength: { value: settings.grassTransStrength },
        uTransPower: { value: settings.grassTransPower },
        uTransTip: { value: settings.grassTransTip },
        uTransShadow: { value: settings.grassTransShadow },
        uDebugChannel: { value: 0 },
      },
    });
    const estimatedLandArea = settings.terrainStyle === "Infinite Terrain"
      ? settings.infiniteChunkSize * settings.infiniteChunkSize * 5.4
      : 182;
    const count = Math.min(
      Math.max(100, Math.round(settings.grassMaxBlades)),
      Math.max(100, Math.round(settings.grassDensity * estimatedLandArea)),
    );
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    const random = seededRandom(settings.seed + 4441);
    const dummy = new THREE.Object3D();
    const rocks = buildRockData(settings);
    const dirtValues = new Float32Array(count);
    const patchValues = new Float32Array(count);
    const shadowValues = new Float32Array(count);
    const rockValues = new Float32Array(count);
    const rockAway = new Float32Array(count * 2);
    const span = settings.terrainStyle === "Infinite Terrain"
      ? settings.infiniteChunkSize * 2.7
      : 16.2;
    let placed = 0;
    let attempts = 0;

    while (placed < count && attempts < count * 8) {
      attempts += 1;
      const x = (random() - 0.5) * span;
      const z = (random() - 0.5) * span;
      const y = terrainHeightAt(x, z, settings);
      const slope = Math.max(
        Math.abs(terrainHeightAt(x + 0.16, z, settings) - y),
        Math.abs(terrainHeightAt(x, z + 0.16, settings) - y),
      );
      if (y < settings.waterLevel + 0.09 || slope > 0.22) continue;
      if (structureClearanceAt(x, z, settings) > 0.08) continue;
      const width = settings.grassMinWidth + random() * (settings.grassMaxWidth - settings.grassMinWidth);
      const height = settings.grassMinLength + random() * (settings.grassMaxLength - settings.grassMinLength);
      const dirt = groundDirtAt(x, z, settings);
      const patch = valueNoise(x * settings.grassPatchScale, z * settings.grassPatchScale, settings.seed + 951);
      let rockInfluence = 0;
      let awayX = 1;
      let awayZ = 0;
      for (const rock of rocks) {
        const dx = x - rock.x;
        const dz = z - rock.z;
        const distance = Math.hypot(dx, dz);
        const radius = rock.radius * settings.grassRockRadiusMultiplier;
        const influence = 1 - THREE.MathUtils.smoothstep(
          distance,
          radius,
          radius + settings.grassRockFalloff,
        );
        if (influence > rockInfluence) {
          rockInfluence = influence;
          awayX = distance > 0.0001 ? dx / distance : 1;
          awayZ = distance > 0.0001 ? dz / distance : 0;
        }
      }
      const shadow = THREE.MathUtils.clamp(
        valueNoise(
          x * (0.12 + settings.grassShadowRadius * 0.08) + settings.grassShadowSampleY,
          z * (0.12 + settings.grassShadowRadius * 0.08),
          settings.seed + 4009 + Math.round(settings.grassShadowSamples),
        ),
        0,
        1,
      );
      dummy.position.set(x, y + 0.005, z);
      dummy.rotation.set((random() - 0.5) * settings.grassTiltMax * 2, random() * Math.PI * 2, 0);
      dummy.scale.set(width, height, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(placed, dummy.matrix);
      dirtValues[placed] = dirt;
      patchValues[placed] = patch;
      shadowValues[placed] = shadow;
      rockValues[placed] = rockInfluence;
      rockAway[placed * 2] = awayX;
      rockAway[placed * 2 + 1] = awayZ;
      placed += 1;
    }
    geometry.setAttribute("aDirt", new THREE.InstancedBufferAttribute(dirtValues, 1));
    geometry.setAttribute("aPatch", new THREE.InstancedBufferAttribute(patchValues, 1));
    geometry.setAttribute("aShadow", new THREE.InstancedBufferAttribute(shadowValues, 1));
    geometry.setAttribute("aRockInfluence", new THREE.InstancedBufferAttribute(rockValues, 1));
    geometry.setAttribute("aRockAway", new THREE.InstancedBufferAttribute(rockAway, 2));
    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    return { mesh, material, geometry };
  }, [layoutKey]);

  useEffect(() => {
    const u = field.material.uniforms;
    u.uWind.value = flags.sway ? settings.grassWind : 0;
    u.uWindSpeed.value = settings.grassWindSpeed;
    u.uWindFrequency.value = settings.grassWindFrequency;
    u.uWindTurbulence.value = settings.grassWindTurbulence;
    u.uWindLean.value = settings.grassWindLean;
    u.uWindDirection.value.set(
      Math.cos(settings.grassWindDirection),
      Math.sin(settings.grassWindDirection),
    );
    u.uWindFixLocal.value = settings.grassWindFixLocal ? 1 : 0;
    u.uWindStyle.value = settings.grassWindStyle === "Rolling Field" ? 1 : 0;
    u.uTouchRadius.value = settings.grassTouchRadius;
    u.uDirtCut.value = settings.grassDirtCut;
    u.uRockFlatten.value = flags.grassTrampling ? settings.grassRockFlatten : 0;
    u.uRockBend.value = flags.grassTrampling ? settings.grassRockBend : 0;
    u.uBaseColor.value.set(settings.grassBottomColor);
    u.uTipColor.value.set(settings.grassTopColor);
    u.uDirtColor.value.set(settings.grassDirtColor);
    u.uPatchLush.value.set(
      settings.grassPatchLinkColors ? settings.grassBottomColor : settings.grassPatchLush,
    );
    u.uPatchDry.value.set(
      settings.grassPatchLinkColors ? settings.grassTopColor : settings.grassPatchDry,
    );
    u.uTransColor.value.set(settings.grassTransColor);
    u.uBrightness.value = settings.grassBrightness;
    u.uGradStart.value = settings.grassGradStart;
    u.uGradEnd.value = settings.grassGradEnd;
    u.uGradPower.value = settings.grassGradPower;
    u.uPatchStrength.value = settings.grassPatchStrength;
    u.uPatchBias.value = settings.grassPatchBias;
    u.uDirtBlend.value = settings.grassDirtBlend;
    u.uShadowStrength.value = flags.grassPerBladeShadows ? settings.grassShadowStrength : 0;
    u.uTransStrength.value = flags.grassTranslucency ? settings.grassTransStrength : 0;
    u.uTransPower.value = settings.grassTransPower;
    u.uTransTip.value = settings.grassTransTip;
    u.uTransShadow.value = settings.grassTransShadow;
    u.uDebugChannel.value = [
      "Off",
      "Height mask",
      "Dirt mask",
      "Rock influence",
      "Shadow factor",
      "Translucency only",
      "Blade normals",
      "Wind field",
      "Color patches",
    ].indexOf(
      settings.grassDebugView,
    );
  }, [field, flags, settings]);

  useFrame((_, delta) => {
    if (!settings.paused) elapsedRef.current += delta;
    const uniforms = field.material.uniforms;
    uniforms.uTime.value = elapsedRef.current;
    uniforms.uTouchPosition.value.copy(grassTouch.position);
    uniforms.uTouchDirection.value.copy(grassTouch.direction);
    uniforms.uTouchStrength.value = grassTouch.strength * settings.grassTouchStrength;
  });

  useEffect(
    () => () => {
      field.geometry.dispose();
      field.material.dispose();
    },
    [field],
  );

  return <primitive object={field.mesh} />;
}

// Source-faithful Cortiz field path. The flexible Landscape Integrated mode
// above stays available; this mode preserves the original system's contract:
// one live dirt field for ground and blades, Lambert light integration, real
// directional-shadow samples, rooted world-space wind, rock trampling, and
// area-weighted placement directly over the generated terrain triangles.
const FIDELITY_MAX_ROCKS = 24;
const FIDELITY_SHADOW_TAPS = 4;

const FIDELITY_GROUND_MASK_UNIFORMS = `
  uniform vec3  uDirtColor;
  uniform float uDirtScale;
  uniform float uDirtCoverage;
  uniform float uDirtSoftness;
  uniform float uDirtWarp;
`;

const FIDELITY_GROUND_MASK_GLSL = `
  float _gmHash(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 19.19);
    return fract(p.x * p.y);
  }

  float _gmNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(_gmHash(i), _gmHash(i + vec2(1.0, 0.0)), u.x),
      mix(_gmHash(i + vec2(0.0, 1.0)), _gmHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float _gmFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    float n = 0.0;
    for (int i = 0; i < 4; i++) {
      v += a * _gmNoise(p);
      n += a;
      p = p * 2.03 + vec2(3.1, 7.7);
      a *= 0.5;
    }
    return v / max(n, 0.001);
  }

  float groundDirt(vec2 worldXZ) {
    vec2 p = worldXZ * uDirtScale;
    if (uDirtWarp > 0.001) {
      vec2 w = vec2(_gmFbm(p + vec2(11.3, 2.7)), _gmFbm(p + vec2(5.9, 17.1)));
      p += (w - 0.5) * uDirtWarp;
    }
    float n = _gmFbm(p);
    float threshold = 1.0 - uDirtCoverage;
    return smoothstep(threshold - uDirtSoftness, threshold + uDirtSoftness, n);
  }
`;

type FidelityUniformValue =
  | number
  | THREE.Color
  | THREE.Vector2
  | THREE.Vector3
  | THREE.Vector4[];

type FidelityUniforms = Record<string, THREE.IUniform<FidelityUniformValue>>;

interface FidelitySurfaceSampler {
  vertices: number[];
  cumulativeArea: number[];
  totalArea: number;
}

function buildFidelityTerrainGeometry(settings: StudioSettings) {
  const infinite = settings.terrainStyle === "Infinite Terrain";
  const size = infinite ? settings.infiniteChunkSize * 3 : 18;
  const segments = infinite
    ? Math.min(192, Math.max(24, Math.round(settings.infiniteSegments * 3)))
    : 144;
  const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  const positions = geometry.attributes.position as THREE.BufferAttribute;
  const pathMasks = new Float32Array(positions.count);
  const waterMasks = new Float32Array(positions.count);
  const shoreMasks = new Float32Array(positions.count);
  const canopyMasks = new Float32Array(positions.count);
  const meadowMasks = new Float32Array(positions.count);
  for (let index = 0; index < positions.count; index += 1) {
    const x = positions.getX(index);
    const z = positions.getZ(index);
    const composition = compositionMasksAt(x, z, settings);
    const dirt = groundDirtAt(x, z, settings);
    const relief =
      (valueNoise(
        x * settings.grassGroundReliefScale,
        z * settings.grassGroundReliefScale,
        settings.seed + 4903,
      ) *
        2 -
        1) *
      settings.grassGroundReliefStrength *
      0.025 *
      dirt;
    positions.setY(index, terrainHeightAt(x, z, settings) + relief);
    pathMasks[index] = composition.path;
    waterMasks[index] = composition.water;
    shoreMasks[index] = composition.shore;
    canopyMasks[index] = composition.canopy;
    meadowMasks[index] = composition.meadow;
  }
  positions.needsUpdate = true;
  geometry.setAttribute("aPathMask", new THREE.BufferAttribute(pathMasks, 1));
  geometry.setAttribute("aWaterMask", new THREE.BufferAttribute(waterMasks, 1));
  geometry.setAttribute("aShoreMask", new THREE.BufferAttribute(shoreMasks, 1));
  geometry.setAttribute("aCanopyMask", new THREE.BufferAttribute(canopyMasks, 1));
  geometry.setAttribute("aMeadowMask", new THREE.BufferAttribute(meadowMasks, 1));
  removeDeepTerrainTriangles(geometry, settings);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function buildFidelitySurfaceSampler(
  geometry: THREE.BufferGeometry,
  waterLevel: number,
): FidelitySurfaceSampler {
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const index = geometry.index;
  const vertices: number[] = [];
  const cumulativeArea: number[] = [];
  let totalArea = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const triangleCount = index ? index.count / 3 : position.count / 3;

  for (let face = 0; face < triangleCount; face += 1) {
    const i0 = index ? index.getX(face * 3) : face * 3;
    const i1 = index ? index.getX(face * 3 + 1) : face * 3 + 1;
    const i2 = index ? index.getX(face * 3 + 2) : face * 3 + 2;
    a.fromBufferAttribute(position, i0);
    b.fromBufferAttribute(position, i1);
    c.fromBufferAttribute(position, i2);
    const averageHeight = (a.y + b.y + c.y) / 3;
    if (averageHeight < waterLevel + 0.08) continue;
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    normal.crossVectors(ab, ac);
    const doubledArea = normal.length();
    if (doubledArea < 1e-8) continue;
    const up = Math.abs(normal.y) / doubledArea;
    if (up < 0.72) continue;
    totalArea += doubledArea * 0.5;
    cumulativeArea.push(totalArea);
    vertices.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  }

  return { vertices, cumulativeArea, totalArea };
}

function sampleFidelitySurface(
  sampler: FidelitySurfaceSampler,
  random: () => number,
  target: THREE.Vector3,
) {
  const weighted = random() * sampler.totalArea;
  let low = 0;
  let high = sampler.cumulativeArea.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sampler.cumulativeArea[middle] < weighted) low = middle + 1;
    else high = middle;
  }
  const offset = low * 9;
  let u = random();
  let v = random();
  if (u + v > 1) {
    u = 1 - u;
    v = 1 - v;
  }
  const w = 1 - u - v;
  return target.set(
    sampler.vertices[offset] * w +
      sampler.vertices[offset + 3] * u +
      sampler.vertices[offset + 6] * v,
    sampler.vertices[offset + 1] * w +
      sampler.vertices[offset + 4] * u +
      sampler.vertices[offset + 7] * v,
    sampler.vertices[offset + 2] * w +
      sampler.vertices[offset + 5] * u +
      sampler.vertices[offset + 8] * v,
  );
}

function createFidelityUniforms(settings: StudioSettings): FidelityUniforms {
  return {
    uTime: { value: 0 },
    uWindStrength: { value: settings.grassWind },
    uWindSpeed: { value: settings.grassWindSpeed },
    uWindFreq: { value: settings.grassWindFrequency },
    uWindTurb: { value: settings.grassWindTurbulence },
    uWindLean: { value: settings.grassWindLean },
    uWindDir: {
      value: new THREE.Vector2(
        Math.cos(settings.grassWindDirection),
        Math.sin(settings.grassWindDirection),
      ),
    },
    uWindFixLocal: { value: settings.grassWindFixLocal ? 1 : 0 },
    uWindStyle: { value: settings.grassWindStyle === "Rolling Field" ? 1 : 0 },
    uTouchPosition: { value: new THREE.Vector2(1000, 1000) },
    uTouchDirection: { value: new THREE.Vector2(1, 0) },
    uTouchRadius: { value: settings.grassTouchRadius },
    uTouchStrength: { value: 0 },
    uGrassBottom: { value: new THREE.Color(settings.grassBottomColor) },
    uGrassTop: { value: new THREE.Color(settings.grassTopColor) },
    uBrightness: { value: settings.grassBrightness },
    uGradStart: { value: settings.grassGradStart },
    uGradEnd: { value: settings.grassGradEnd },
    uGradPower: { value: settings.grassGradPower },
    uPatchLush: { value: new THREE.Color(settings.grassPatchLush) },
    uPatchDry: { value: new THREE.Color(settings.grassPatchDry) },
    uPatchStrength: { value: settings.grassPatchStrength },
    uPatchScale: { value: settings.grassPatchScale },
    uPatchBias: { value: settings.grassPatchBias },
    uShadowStrength: { value: settings.grassShadowStrength },
    uShadowSamples: { value: settings.grassShadowSamples },
    uShadowSampleY: { value: settings.grassShadowSampleY },
    uShadowRadius: { value: settings.grassShadowRadius },
    uDirtColor: { value: new THREE.Color(settings.grassDirtColor) },
    uDirtScale: { value: settings.grassDirtScale },
    uDirtCoverage: { value: settings.grassDirtCoverage },
    uDirtSoftness: { value: settings.grassDirtSoftness },
    uDirtWarp: { value: settings.grassDirtWarp },
    uDirtCut: { value: settings.grassDirtCut },
    uDirtBlend: { value: settings.grassDirtBlend },
    uRocks: {
      value: Array.from({ length: FIDELITY_MAX_ROCKS }, () => new THREE.Vector4()),
    },
    uRockCount: { value: 0 },
    uRockRadiusMul: { value: settings.grassRockRadiusMultiplier },
    uRockFalloff: { value: settings.grassRockFalloff },
    uRockFlatten: { value: settings.grassRockFlatten },
    uRockBend: { value: settings.grassRockBend },
    uSunDir: { value: new THREE.Vector3(-0.42, 0.84, -0.32).normalize() },
    uSunColor: { value: new THREE.Color("#fff3d2") },
    uTransColor: { value: new THREE.Color(settings.grassTransColor) },
    uTransStrength: { value: settings.grassTransStrength },
    uTransPower: { value: settings.grassTransPower },
    uTransTip: { value: settings.grassTransTip },
    uTransShadow: { value: settings.grassTransShadow },
    uDebugChannel: { value: 0 },
    uTintFloor: { value: settings.grassTintFloor ? 1 : 0 },
    uFlatFloorNormal: { value: settings.grassFlatFloorNormal },
    uGndVarColor: { value: new THREE.Color(settings.grassGroundVariationColor) },
    uGndVarScale: { value: settings.grassGroundVariationScale },
    uGndVarStrength: { value: settings.grassGroundVariationStrength },
    uGndGrainScale: { value: settings.grassGroundGrainScale },
    uGndGrainStrength: { value: settings.grassGroundGrainStrength },
    uGndReliefScale: { value: settings.grassGroundReliefScale },
    uGndReliefStrength: { value: settings.grassGroundReliefStrength },
  };
}

function makeFidelityBladeMaterial(uniforms: FidelityUniforms) {
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  material.transparent = false;
  material.depthWrite = true;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      "#include <common>\n" +
        "#define MAX_ROCKS " +
        FIDELITY_MAX_ROCKS +
        "\n#define GRASS_SHADOW_TAPS " +
        FIDELITY_SHADOW_TAPS +
        "\n" +
        FIDELITY_GROUND_MASK_UNIFORMS +
        "\n" +
        FIDELITY_GROUND_MASK_GLSL +
        `
        uniform float uTime;
        uniform float uWindStrength;
        uniform float uWindSpeed;
        uniform float uWindFreq;
        uniform float uWindTurb;
        uniform float uWindLean;
        uniform vec2 uWindDir;
        uniform float uWindFixLocal;
        uniform float uWindStyle;
        uniform vec2 uTouchPosition;
        uniform vec2 uTouchDirection;
        uniform float uTouchRadius;
        uniform float uTouchStrength;
        uniform float uPatchScale;
        uniform float uDirtCut;
        uniform float uShadowSampleY;
        uniform float uShadowRadius;
        uniform vec4 uRocks[MAX_ROCKS];
        uniform int uRockCount;
        uniform float uRockRadiusMul;
        uniform float uRockFalloff;
        uniform float uRockFlatten;
        uniform float uRockBend;
        varying float vBH;
        varying vec3 vWorldPos;
        varying vec3 vBladeN;
        varying float vDirt;
        varying float vPatch;
        varying float vRockInfl;
        varying float vWindSignal;
        #ifdef USE_SHADOWMAP
          varying vec4 vGrassShCoord[GRASS_SHADOW_TAPS];
        #endif
        `,
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      vec2 baseXZ = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;
      vDirt = groundDirt(baseXZ);
      vPatch = _gmFbm(baseXZ * uPatchScale);
      float rockInfl = 0.0;
      vec2 rockAway = vec2(1.0, 0.0);
      for (int i = 0; i < MAX_ROCKS; i++) {
        if (i >= uRockCount) break;
        vec4 rock = uRocks[i];
        vec2 delta = baseXZ - rock.xz;
        float distanceToRock = length(delta);
        float radius = rock.w * uRockRadiusMul;
        float influence = 1.0 - smoothstep(radius, radius + uRockFalloff, distanceToRock);
        if (influence > rockInfl) {
          rockInfl = influence;
          rockAway = distanceToRock > 1e-4 ? delta / distanceToRock : vec2(1.0, 0.0);
        }
      }
      vRockInfl = rockInfl;
      float shrink = (1.0 - uDirtCut * vDirt) * (1.0 - uRockFlatten * rockInfl);
      transformed.y *= shrink;
      vBH = position.y * shrink;
      float heightMask = vBH * vBH;
      float primary = sin(dot(baseXZ, uWindDir) * uWindFreq + uTime * uWindSpeed);
      float secondary = sin(dot(baseXZ, uWindDir) * uWindFreq * 2.6 + uTime * uWindSpeed * 1.8 + 1.3) * 0.35;
      vec2 perpendicular = vec2(-uWindDir.y, uWindDir.x);
      float turbulence = sin(dot(baseXZ, perpendicular) * uWindFreq * 1.9 + uTime * uWindSpeed * 0.7 + 2.6) * uWindTurb;
      float naturalWind = primary + secondary + turbulence;
      float rollingA = sin(dot(baseXZ, uWindDir) * uWindFreq * 0.44 + uTime * uWindSpeed * 0.72);
      float rollingB = sin(dot(baseXZ, perpendicular) * uWindFreq * 0.28 - uTime * uWindSpeed * 0.38 + 1.7);
      float rollingGust = smoothstep(-0.52, 0.72, rollingA * 0.82 + rollingB * 0.42);
      float rollingWind = primary * 0.3 + secondary * 0.2 + turbulence * 0.2 + (rollingGust * 2.0 - 1.0) * 0.92;
      float windSignal = mix(naturalWind, rollingWind, uWindStyle);
      vWindSignal = clamp(windSignal * 0.5 + 0.5, 0.0, 1.0);
      mat3 instanceRotation = mat3(
        normalize(vec3(instanceMatrix[0])),
        normalize(vec3(instanceMatrix[1])),
        normalize(vec3(instanceMatrix[2]))
      );
      vec3 wrongWind = vec3(uWindDir.x, 0.0, uWindDir.y);
      vec3 rightWind = transpose(instanceRotation) * wrongWind;
      vec3 localWind = mix(wrongWind, rightWind, uWindFixLocal);
      transformed += localWind * (windSignal * uWindStrength * heightMask + uWindLean * heightMask);
      vec2 touchDelta = baseXZ - uTouchPosition;
      float touchDistance = length(touchDelta);
      float touchInfluence =
        (1.0 - smoothstep(uTouchRadius * 0.16, max(uTouchRadius, 0.001), touchDistance)) *
        uTouchStrength;
      vec2 touchAway = touchDistance > 0.0001 ? touchDelta / touchDistance : uTouchDirection;
      vec2 touchFlow = mix(touchAway, uTouchDirection, 0.68);
      touchFlow = length(touchFlow) > 0.0001 ? normalize(touchFlow) : vec2(1.0, 0.0);
      transformed.y *= 1.0 - touchInfluence * 0.46;
      vec3 localTouch = transpose(instanceRotation) * vec3(touchFlow.x, 0.0, touchFlow.y);
      transformed += localTouch * (touchInfluence * heightMask * 0.72);
      if (rockInfl > 0.001) {
        vec3 awayLocal = transpose(instanceRotation) * vec3(rockAway.x, 0.0, rockAway.y);
        transformed += awayLocal * (uRockBend * rockInfl * heightMask);
      }
      vBladeN = normalize(mat3(modelMatrix) * instanceRotation * normal);
      vWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;`,
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <worldpos_vertex>",
      `#if defined(USE_ENVMAP) || defined(DISTANCE) || defined(USE_SHADOWMAP)
        vec4 worldPosition = vec4(1e6, 1e6, 1e6, 1.0);
      #endif
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        vec3 shadowBase = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 shadowTip = (modelMatrix * instanceMatrix * vec4(0.0, 1.0, 0.0, 1.0)).xyz;
        vec3 shadowCenter = mix(shadowBase, shadowTip, uShadowSampleY);
        float ringRotation = fract(sin(dot(shadowBase.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831853;
        for (int tap = 0; tap < GRASS_SHADOW_TAPS; tap++) {
          float angle = ringRotation + 6.2831853 * (float(tap) + 0.5) / float(GRASS_SHADOW_TAPS);
          vec2 offset = vec2(cos(angle), sin(angle)) * uShadowRadius;
          vGrassShCoord[tap] = directionalShadowMatrix[0] * vec4(shadowCenter + vec3(offset.x, 0.0, offset.y), 1.0);
        }
      #endif`,
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <defaultnormal_vertex>",
      `#include <defaultnormal_vertex>
      transformedNormal = normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0));`,
    );

    shader.fragmentShader =
      "#define GRASS_SHADOW_TAPS " +
      FIDELITY_SHADOW_TAPS +
      `
      varying float vBH;
      varying vec3 vWorldPos;
      varying vec3 vBladeN;
      varying float vDirt;
      varying float vPatch;
      varying float vRockInfl;
      varying float vWindSignal;
      uniform vec3 uGrassBottom;
      uniform vec3 uGrassTop;
      uniform float uBrightness;
      uniform float uGradStart;
      uniform float uGradEnd;
      uniform float uGradPower;
      uniform vec3 uDirtColor;
      uniform float uDirtBlend;
      uniform vec3 uPatchLush;
      uniform vec3 uPatchDry;
      uniform float uPatchStrength;
      uniform float uPatchBias;
      uniform int uShadowSamples;
      uniform float uShadowStrength;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uTransColor;
      uniform float uTransStrength;
      uniform float uTransPower;
      uniform float uTransTip;
      uniform float uTransShadow;
      uniform int uDebugChannel;
      #ifdef USE_SHADOWMAP
        varying vec4 vGrassShCoord[GRASS_SHADOW_TAPS];
      #endif
      ` +
      shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      `#include <normal_fragment_begin>
      normal = normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0));`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "vec4 diffuseColor = vec4( diffuse, opacity );",
      `float grassMix = clamp((vBH - uGradStart) / max(uGradEnd - uGradStart, 0.001), 0.0, 1.0);
      grassMix = pow(grassMix, uGradPower);
      vec3 bladeColor = mix(uGrassBottom, uGrassTop, grassMix);
      float patchMix = pow(clamp(vPatch, 0.0, 1.0), uPatchBias);
      bladeColor = mix(bladeColor, mix(uPatchLush, uPatchDry, patchMix), uPatchStrength);
      bladeColor = mix(bladeColor, uDirtColor, vDirt * uDirtBlend);
      vec4 diffuseColor = vec4(bladeColor * uBrightness, opacity);`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `#include <opaque_fragment>
      {
        float grassShadow = 1.0;
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          DirectionalLightShadow lightShadow = directionalLightShadows[0];
          float shadowSum = 0.0;
          int shadowCount = 0;
          for (int tap = 0; tap < GRASS_SHADOW_TAPS; tap++) {
            if (tap >= uShadowSamples) break;
            shadowSum += getShadow(
              directionalShadowMap[0],
              lightShadow.shadowMapSize,
              lightShadow.shadowIntensity,
              lightShadow.shadowBias,
              lightShadow.shadowRadius,
              vGrassShCoord[tap]
            );
            shadowCount++;
          }
          grassShadow = shadowSum / float(max(shadowCount, 1));
        #endif
        gl_FragColor.rgb *= 1.0 - uShadowStrength * (1.0 - grassShadow);
        vec3 lightDirection = normalize(uSunDir);
        vec3 viewDirection = normalize(cameraPosition - vWorldPos);
        float backlight = pow(max(dot(viewDirection, -lightDirection), 0.0), uTransPower);
        float thinness = mix(1.0, vBH, uTransTip);
        float edge = 1.0 - abs(dot(normalize(vBladeN), lightDirection));
        float transmissionShadow = mix(1.0, grassShadow, uTransShadow);
        vec3 transmission = uTransColor * uSunColor * uTransStrength *
          backlight * thinness * edge * transmissionShadow;
        gl_FragColor.rgb += transmission;
        if (uDebugChannel == 1) gl_FragColor.rgb = vec3(vBH);
        else if (uDebugChannel == 2) gl_FragColor.rgb = vec3(vDirt);
        else if (uDebugChannel == 3) gl_FragColor.rgb = vec3(vRockInfl);
        else if (uDebugChannel == 4) gl_FragColor.rgb = vec3(grassShadow);
        else if (uDebugChannel == 5) gl_FragColor.rgb = transmission;
        else if (uDebugChannel == 6) gl_FragColor.rgb = normalize(vBladeN) * 0.5 + 0.5;
        else if (uDebugChannel == 7) gl_FragColor.rgb = mix(vec3(0.08, 0.2, 0.8), vec3(1.0, 0.24, 0.08), vWindSignal);
        else if (uDebugChannel == 8) gl_FragColor.rgb = mix(uPatchLush, uPatchDry, vPatch);
      }`,
    );
  };
  material.customProgramCacheKey = () => "cortiz-fidelity-blades-v3";
  return material;
}

function makeFidelityGroundMaterial(uniforms: FidelityUniforms) {
  const material = new THREE.MeshLambertMaterial({
    color: "#4f7c13",
    side: THREE.FrontSide,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      "#define GRASS_SHADOW_TAPS " +
      FIDELITY_SHADOW_TAPS +
      `
      uniform float uFlatFloorNormal;
      uniform float uShadowRadius;
      attribute float aPathMask;
      attribute float aWaterMask;
      attribute float aShoreMask;
      attribute float aCanopyMask;
      attribute float aMeadowMask;
      varying vec2 vGndXZ;
      varying float vPathMask;
      varying float vWaterMask;
      varying float vShoreMask;
      varying float vCanopyMask;
      varying float vMeadowMask;
      #ifdef USE_SHADOWMAP
        varying vec4 vGndShCoord[GRASS_SHADOW_TAPS];
      #endif
      ` +
      shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <defaultnormal_vertex>",
      `#include <defaultnormal_vertex>
      vec3 upView = normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0));
      transformedNormal = normalize(mix(transformedNormal, upView, uFlatFloorNormal));`,
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      vGndXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
      vPathMask = aPathMask;
      vWaterMask = aWaterMask;
      vShoreMask = aShoreMask;
      vCanopyMask = aCanopyMask;
      vMeadowMask = aMeadowMask;`,
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <worldpos_vertex>",
      `#if defined(USE_ENVMAP) || defined(DISTANCE) || defined(USE_SHADOWMAP)
        vec4 worldPosition = vec4(1e6, 1e6, 1e6, 1.0);
      #endif
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        vec3 groundWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        for (int tap = 0; tap < GRASS_SHADOW_TAPS; tap++) {
          float angle = 6.2831853 * (float(tap) + 0.5) / float(GRASS_SHADOW_TAPS);
          vec2 offset = vec2(cos(angle), sin(angle)) * uShadowRadius;
          vGndShCoord[tap] = directionalShadowMatrix[0] * vec4(groundWorld + vec3(offset.x, 0.0, offset.y), 1.0);
        }
      #endif`,
    );
    shader.fragmentShader =
      "#define GRASS_SHADOW_TAPS " +
      FIDELITY_SHADOW_TAPS +
      `
      varying vec2 vGndXZ;
      varying float vPathMask;
      varying float vWaterMask;
      varying float vShoreMask;
      varying float vCanopyMask;
      varying float vMeadowMask;
      uniform vec3 uGrassBottom;
      uniform float uBrightness;
      uniform float uTintFloor;
      uniform vec3 uPatchLush;
      uniform vec3 uPatchDry;
      uniform float uPatchStrength;
      uniform float uPatchScale;
      uniform float uPatchBias;
      uniform vec3 uGndVarColor;
      uniform float uGndVarScale;
      uniform float uGndVarStrength;
      uniform float uGndGrainScale;
      uniform float uGndGrainStrength;
      uniform float uGndReliefScale;
      uniform float uGndReliefStrength;
      uniform int uShadowSamples;
      uniform float uShadowStrength;
      #ifdef USE_SHADOWMAP
        varying vec4 vGndShCoord[GRASS_SHADOW_TAPS];
      #endif
      ` +
      FIDELITY_GROUND_MASK_UNIFORMS +
      FIDELITY_GROUND_MASK_GLSL +
      shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "vec4 diffuseColor = vec4( diffuse, opacity );",
      `float microDirt = groundDirt(vGndXZ);
      float pathCore = pow(clamp(vPathMask, 0.0, 1.0), 1.45);
      float pathEdge = smoothstep(0.08, 0.72, vPathMask);
      float dirt = clamp(microDirt * 0.28 + pathEdge * 0.86 + vCanopyMask * 0.11, 0.0, 1.0);
      float patchValue = pow(clamp(_gmFbm(vGndXZ * uPatchScale), 0.0, 1.0), uPatchBias);
      float compositionalPatch = mix(patchValue, vMeadowMask, 0.64);
      vec3 grassTint = mix(uGrassBottom, mix(uPatchLush, uPatchDry, compositionalPatch), uPatchStrength * 0.62);
      vec3 groundColor = mix(diffuse, grassTint * uBrightness, uTintFloor);
      groundColor = mix(groundColor, uDirtColor * uBrightness, dirt);
      vec3 wornPath = uDirtColor * uBrightness * vec3(0.82, 0.76, 0.66);
      groundColor = mix(groundColor, wornPath, pathCore * 0.78);
      vec3 shoreSediment = mix(uDirtColor, uGndVarColor, 0.28) * uBrightness * 0.78;
      groundColor = mix(groundColor, shoreSediment, vShoreMask * 0.82);
      vec3 wetGround = shoreSediment * vec3(0.46, 0.54, 0.56);
      groundColor = mix(groundColor, wetGround, max(vWaterMask * 0.76, vShoreMask * 0.22));
      float variation = _gmFbm(vGndXZ * uGndVarScale) - 0.5;
      float grain = _gmFbm(vGndXZ * uGndGrainScale) - 0.5;
      vec3 variationColor = uGndVarColor * uBrightness;
      groundColor += (variationColor - groundColor) * variation * uGndVarStrength * 0.24;
      groundColor += (variationColor - groundColor) * grain * uGndGrainStrength * 0.12;
      vec4 diffuseColor = vec4(max(groundColor, vec3(0.0)), opacity);`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      `#include <normal_fragment_begin>
      if (uGndReliefStrength > 0.001) {
        vec2 reliefPoint = vGndXZ * uGndReliefScale;
        float epsilon = 0.5;
        float leftHeight = _gmFbm(reliefPoint - vec2(epsilon, 0.0));
        float rightHeight = _gmFbm(reliefPoint + vec2(epsilon, 0.0));
        float downHeight = _gmFbm(reliefPoint - vec2(0.0, epsilon));
        float upHeight = _gmFbm(reliefPoint + vec2(0.0, epsilon));
        vec3 worldNormal = normalize(
          vec3(-(rightHeight - leftHeight), 1.0, -(upHeight - downHeight)) *
          vec3(uGndReliefStrength, 1.0, uGndReliefStrength)
        );
        normal = normalize(mat3(viewMatrix) * worldNormal);
      }`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `#include <opaque_fragment>
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        {
          DirectionalLightShadow lightShadow = directionalLightShadows[0];
          float shadowSum = 0.0;
          int shadowCount = 0;
          for (int tap = 0; tap < GRASS_SHADOW_TAPS; tap++) {
            if (tap >= uShadowSamples) break;
            shadowSum += getShadow(
              directionalShadowMap[0],
              lightShadow.shadowMapSize,
              lightShadow.shadowIntensity,
              lightShadow.shadowBias,
              lightShadow.shadowRadius,
              vGndShCoord[tap]
            );
            shadowCount++;
          }
          float groundShadow = shadowSum / float(max(shadowCount, 1));
          gl_FragColor.rgb *= 1.0 - uShadowStrength * (1.0 - groundShadow);
        }
      #endif`,
    );
  };
  material.customProgramCacheKey = () => "cortiz-fidelity-ground-art-directed-v3";
  return material;
}

function updateFidelityUniforms(
  uniforms: FidelityUniforms,
  settings: StudioSettings,
  flags: SceneFlags,
  rocks: RockData[],
  sunDirection: THREE.Vector3,
  sunColor: THREE.Color,
) {
  const number = (name: string, value: number) => {
    uniforms[name].value = value;
  };
  const color = (name: string, value: string | THREE.Color) => {
    (uniforms[name].value as THREE.Color).set(value);
  };
  number("uWindStrength", flags.sway ? settings.grassWind : 0);
  number("uWindSpeed", settings.grassWindSpeed);
  number("uWindFreq", settings.grassWindFrequency);
  number("uWindTurb", settings.grassWindTurbulence);
  number("uWindLean", settings.grassWindLean);
  (uniforms.uWindDir.value as THREE.Vector2).set(
    Math.cos(settings.grassWindDirection),
    Math.sin(settings.grassWindDirection),
  );
  number("uWindFixLocal", settings.grassWindFixLocal ? 1 : 0);
  number("uWindStyle", settings.grassWindStyle === "Rolling Field" ? 1 : 0);
  number("uTouchRadius", settings.grassTouchRadius);
  color("uGrassBottom", settings.grassBottomColor);
  color("uGrassTop", settings.grassTopColor);
  number("uBrightness", settings.grassBrightness);
  number("uGradStart", settings.grassGradStart);
  number("uGradEnd", settings.grassGradEnd);
  number("uGradPower", settings.grassGradPower);
  color(
    "uPatchLush",
    settings.grassPatchLinkColors ? settings.grassBottomColor : settings.grassPatchLush,
  );
  color(
    "uPatchDry",
    settings.grassPatchLinkColors ? settings.grassTopColor : settings.grassPatchDry,
  );
  number("uPatchStrength", settings.grassPatchStrength);
  number("uPatchScale", settings.grassPatchScale);
  number("uPatchBias", settings.grassPatchBias);
  number(
    "uShadowStrength",
    flags.grassPerBladeShadows ? settings.grassShadowStrength : 0,
  );
  number(
    "uShadowSamples",
    Math.max(1, Math.min(FIDELITY_SHADOW_TAPS, Math.round(settings.grassShadowSamples))),
  );
  number("uShadowSampleY", settings.grassShadowSampleY);
  number("uShadowRadius", settings.grassShadowRadius);
  color("uDirtColor", settings.grassDirtColor);
  number("uDirtScale", settings.grassDirtScale);
  number("uDirtCoverage", settings.grassDirtCoverage);
  number("uDirtSoftness", settings.grassDirtSoftness);
  number("uDirtWarp", settings.grassDirtWarp);
  number("uDirtCut", settings.grassDirtCut);
  number("uDirtBlend", settings.grassDirtBlend);
  number("uRockRadiusMul", settings.grassRockRadiusMultiplier);
  number("uRockFalloff", settings.grassRockFalloff);
  number("uRockFlatten", flags.grassTrampling ? settings.grassRockFlatten : 0);
  number("uRockBend", flags.grassTrampling ? settings.grassRockBend : 0);
  const rockUniforms = uniforms.uRocks.value as THREE.Vector4[];
  const visibleRocks = rocks.slice(0, FIDELITY_MAX_ROCKS);
  visibleRocks.forEach((rock, index) => {
    rockUniforms[index].set(rock.x, rock.y, rock.z, rock.radius);
  });
  for (let index = visibleRocks.length; index < FIDELITY_MAX_ROCKS; index += 1) {
    rockUniforms[index].set(0, -1000, 0, 0);
  }
  number("uRockCount", visibleRocks.length);
  (uniforms.uSunDir.value as THREE.Vector3).copy(sunDirection).normalize();
  (uniforms.uSunColor.value as THREE.Color).copy(sunColor);
  color("uTransColor", settings.grassTransColor);
  number(
    "uTransStrength",
    flags.grassTranslucency ? settings.grassTransStrength : 0,
  );
  number("uTransPower", settings.grassTransPower);
  number("uTransTip", settings.grassTransTip);
  number("uTransShadow", settings.grassTransShadow);
  number(
    "uDebugChannel",
    [
      "Off",
      "Height mask",
      "Dirt mask",
      "Rock influence",
      "Shadow factor",
      "Translucency only",
      "Blade normals",
      "Wind field",
      "Color patches",
    ].indexOf(settings.grassDebugView),
  );
  number("uTintFloor", settings.grassTintFloor ? 1 : 0);
  number("uFlatFloorNormal", settings.grassFlatFloorNormal);
  color("uGndVarColor", settings.grassGroundVariationColor);
  number("uGndVarScale", settings.grassGroundVariationScale);
  number("uGndVarStrength", settings.grassGroundVariationStrength);
  number("uGndGrainScale", settings.grassGroundGrainScale);
  number("uGndGrainStrength", settings.grassGroundGrainStrength);
  number("uGndReliefScale", settings.grassGroundReliefScale);
  number("uGndReliefStrength", settings.grassGroundReliefStrength);
}

function CortizFidelitySystem({
  settings,
  flags,
  sunDirection,
  sunColor,
  grassTouch,
}: {
  settings: StudioSettings;
  flags: SceneFlags;
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
  grassTouch: GrassTouchState;
}) {
  const elapsed = useRef(0);
  const [uniforms] = useState(() => createFidelityUniforms(settings));
  const terrainKey =
    terrainShapeKey(settings) +
    "|" +
    settings.waterLevel +
    "|" +
    settings.waterHideDeepTerrain +
    "|" +
    settings.grassGroundReliefScale +
    "|" +
    settings.grassGroundReliefStrength;
  const terrainGeometry = useMemo(
    () => buildFidelityTerrainGeometry(settings),
    [terrainKey],
  );
  const groundMaterial = useMemo(
    () => makeFidelityGroundMaterial(uniforms),
    [uniforms],
  );
  const fieldKey = [
    terrainKey,
    settings.seed,
    settings.grassDensity,
    settings.grassMaxBlades,
    settings.grassMinWidth,
    settings.grassMaxWidth,
    settings.grassMinLength,
    settings.grassMaxLength,
    settings.grassSegments,
    settings.grassTiltMax,
    settings.structureStyle,
    settings.structureSeedOffset,
    settings.structureDensity,
    settings.structureScale,
    settings.structureVariation,
  ].join("|");
  const field = useMemo(() => {
    const sampler = buildFidelitySurfaceSampler(terrainGeometry, settings.waterLevel);
    const count = sampler.cumulativeArea.length
      ? Math.min(
          Math.max(1, Math.round(settings.grassDensity * sampler.totalArea)),
          Math.max(1, Math.round(settings.grassMaxBlades)),
        )
      : 1;
    const bladeGeometry = makeBladeGeometry(settings.grassSegments);
    const bladeMaterial = makeFidelityBladeMaterial(uniforms);
    const mesh = new THREE.InstancedMesh(bladeGeometry, bladeMaterial, count);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    const random = seededRandom(settings.seed + 4441);
    const dummy = new THREE.Object3D();
    const point = new THREE.Vector3();
    for (let index = 0; index < count; index += 1) {
      if (!sampler.cumulativeArea.length) {
        dummy.scale.setScalar(0);
      } else {
        sampleFidelitySurface(sampler, random, point);
        const composition = compositionMasksAt(point.x, point.z, settings);
        const tuft = valueNoise(
          point.x * 0.72,
          point.z * 0.72,
          settings.seed + 16091,
        );
        const disturbance = Math.max(
          composition.path * 0.86,
          composition.shore * 0.58,
          composition.primaryOpen * 0.32,
          composition.secondaryOpen * 0.24,
        );
        const structureClearing = structureClearanceAt(point.x, point.z, settings);
        const heightDistribution = THREE.MathUtils.lerp(0.62, 1.34, Math.pow(random(), 0.72));
        const tuftScale = THREE.MathUtils.lerp(0.72, 1.16, tuft);
        const environmentScale = structureClearing > 0.12
          ? 0.02
          : Math.max(0.18, 1 - disturbance);
        dummy.position.set(point.x, point.y + 0.004, point.z);
        dummy.rotation.set(
          (random() - 0.5) * settings.grassTiltMax * 2,
          random() * Math.PI * 2,
          (random() - 0.5) * settings.grassTiltMax * 0.5,
        );
        dummy.scale.set(
          (settings.grassMinWidth +
            random() * (settings.grassMaxWidth - settings.grassMinWidth)) *
            THREE.MathUtils.lerp(0.88, 1.08, tuft),
          (settings.grassMinLength +
            random() * (settings.grassMaxLength - settings.grassMinLength)) *
            heightDistribution * tuftScale * environmentScale,
          1,
        );
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    return { mesh, bladeGeometry, bladeMaterial };
  }, [fieldKey, terrainGeometry, uniforms]);
  const rocks = useMemo(
    () => buildRockData(settings),
    [
      settings.seed,
      settings.rockCount,
      settings.rockScale,
      settings.rockVariation,
      terrainKey,
    ],
  );

  useEffect(() => {
    updateFidelityUniforms(uniforms, settings, flags, rocks, sunDirection, sunColor);
    groundMaterial.wireframe = flags.wireframe;
    groundMaterial.needsUpdate = true;
  }, [flags, groundMaterial, rocks, settings, sunColor, sunDirection, uniforms]);
  useFrame((_, delta) => {
    if (!settings.paused) elapsed.current += delta;
    uniforms.uTime.value = elapsed.current;
    (uniforms.uTouchPosition.value as THREE.Vector2).copy(grassTouch.position);
    (uniforms.uTouchDirection.value as THREE.Vector2).copy(grassTouch.direction);
    uniforms.uTouchStrength.value = grassTouch.strength * settings.grassTouchStrength;
  });
  useEffect(
    () => () => {
      terrainGeometry.dispose();
    },
    [terrainGeometry],
  );
  useEffect(
    () => () => {
      groundMaterial.dispose();
    },
    [groundMaterial],
  );
  useEffect(
    () => () => {
      field.bladeGeometry.dispose();
      field.bladeMaterial.dispose();
    },
    [field],
  );

  return (
    <>
      <mesh
        geometry={terrainGeometry}
        material={groundMaterial}
        receiveShadow
        castShadow
      />
      {flags.showGrass && <primitive object={field.mesh} />}
    </>
  );
}

interface TreeSegment {
  start: THREE.Vector3;
  end: THREE.Vector3;
  radius: number;
}

interface TreeData {
  segments: TreeSegment[];
  crowns: Array<{ position: THREE.Vector3; scale: number; variant: number }>;
}

interface TreePlacement {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotation: number;
  tone: number;
}

function treeLayoutKey(settings: StudioSettings) {
  return [
    terrainShapeKey(settings),
    settings.waterLevel,
    settings.treeStyle,
    settings.treeDensity,
    settings.treeBranching,
    settings.canopySize,
    settings.treeScale,
    settings.treeVariation,
    settings.treeLayerCount,
    settings.treeClustering,
    settings.treeBranchAngle,
    settings.treeLengthRatio,
    settings.treeApicalBias,
    settings.treeVerticality,
    settings.treeDroop,
    settings.treeGirth,
    settings.treeFoliageDensity,
    settings.treeLeafSize,
    settings.treeRootCount,
    settings.treeRootSpread,
    settings.foliageRings,
    settings.foliageScale,
    settings.foliageSpread,
    settings.foliagePalette,
    settings.structureStyle,
    settings.structureSeedOffset,
    settings.structureDensity,
    settings.structureScale,
    settings.structureVariation,
    ecologyPaintSignature(settings, "Trees"),
  ].join("|");
}

function buildTreePlacements(settings: StudioSettings): TreePlacement[] {
  const random = seededRandom(settings.seed + 8971);
  const count = Math.max(2, Math.round(settings.treeDensity));
  const plan = compositionPlanFor(settings);
  const clusters = plan.treeClusters;
  const placements: TreePlacement[] = [];
  const painted = paintedEcologyCandidates(settings, "Trees");
  let attempts = 0;

  for (const candidate of painted) {
    const composition = compositionMasksAt(candidate.x, candidate.z, settings);
    if (composition.water > 0.04) continue;
    if (structureClearanceAt(candidate.x, candidate.z, settings) > 0.08) continue;
    const y = terrainHeightAt(candidate.x, candidate.z, settings);
    if (y < settings.waterLevel + 0.14) continue;
    const slope = Math.max(
      Math.abs(terrainHeightAt(candidate.x + 0.18, candidate.z, settings) - y),
      Math.abs(terrainHeightAt(candidate.x, candidate.z + 0.18, settings) - y),
    );
    if (slope > 0.42) continue;
    if (placements.some((tree) => Math.hypot(tree.x - candidate.x, tree.z - candidate.z) < 0.32)) {
      continue;
    }
    placements.push({
      x: candidate.x,
      y,
      z: candidate.z,
      scale: settings.treeScale * settings.foliageScale * candidate.scale,
      rotation: candidate.rotation,
      tone: candidate.tone,
    });
  }

  let generated = 0;
  while (generated < count && attempts < count * 80) {
    attempts += 1;
    const hero = generated < Math.min(3, count);
    const heroRetryBand = Math.floor((attempts - 1) / 14);
    const cluster = hero
      ? clusters[(generated + heroRetryBand) % clusters.length]
      : clusters[Math.floor(random() * clusters.length)];
    const angle = random() * Math.PI * 2;
    const radius = hero
      ? cluster.radius * (
          0.04 +
          random() * Math.min(0.62, 0.24 + heroRetryBand * 0.045)
        )
      : Math.pow(random(), 1.38) * cluster.radius * settings.foliageSpread;
    const x = cluster.x + Math.cos(angle) * radius;
    const z = cluster.z + Math.sin(angle) * radius;
    const composition = compositionMasksAt(x, z, settings);
    if (
      composition.water > 0.04 ||
      composition.path > 0.24 ||
      composition.primaryOpen > 0.38 ||
      composition.secondaryOpen > 0.54
    ) continue;
    if (ecologyEraseInfluenceAt(x, z, settings, "Trees") > 0.28) continue;
    if (structureClearanceAt(x, z, settings) > 0.08) continue;
    const y = terrainHeightAt(x, z, settings);
    if (y < settings.waterLevel + 0.14) continue;
    const slope = Math.max(
      Math.abs(terrainHeightAt(x + 0.18, z, settings) - y),
      Math.abs(terrainHeightAt(x, z + 0.18, settings) - y),
    );
    if (slope > 0.38) continue;
    if (placements.some((tree) => Math.hypot(tree.x - x, tree.z - z) < (hero ? 0.72 : 0.34))) {
      continue;
    }
    const background = !hero && Math.hypot(x, z) > 5.1;
    const hierarchy = hero
      ? 1.28 + random() * 0.24
      : background
        ? 0.7 + random() * 0.16
        : 0.88 + random() * 0.24;
    placements.push({
      x,
      y,
      z,
      scale: settings.treeScale
        * settings.foliageScale
        * hierarchy
        * (1 + (random() - 0.5) * settings.treeVariation * 0.72),
      rotation: random() * Math.PI * 2 + (random() - 0.5) * 0.18,
      tone: random(),
    });
    generated += 1;
  }
  return placements;
}

function buildTreeData(settings: StudioSettings): TreeData {
  const random = seededRandom(settings.seed + 9029);
  const dryad = settings.treeStyle === "Dryad Broadleaf";
  const segments: TreeSegment[] = [];
  const crowns: TreeData["crowns"] = [];

  const grow = (
    start: THREE.Vector3,
    direction: THREE.Vector3,
    length: number,
    radius: number,
    depth: number,
    treeIndex: number,
  ) => {
    // Chīsana fūkei's scraggle: walk the branch in short irregular strides,
    // adding a small level-dependent angle before the recursive fork.
    const maxDepth = dryad
      ? Math.min(5, 3 + Math.round(settings.treeBranching * 1.2))
      : settings.treeBranching > 0.78 ? 4 : 3;
    const strideCount = Math.max(2, 5 - depth);
    let cursor = start.clone();
    let nextDirection = direction.clone();
    for (let stride = 0; stride < strideCount; stride += 1) {
      const angleExtent = 0.035 * (1 + depth * 0.55);
      nextDirection = nextDirection
        .clone()
        .add(
          new THREE.Vector3(
            (random() - 0.5) * angleExtent,
            (random() - 0.46) * angleExtent * 0.35,
            (random() - 0.5) * angleExtent,
          ),
        )
        .normalize();
      const strideLength = (length / strideCount) * (0.88 + random() * 0.22);
      const end = cursor.clone().addScaledVector(nextDirection, strideLength);
      segments.push({
        start: cursor.clone(),
        end: end.clone(),
        radius: radius * (1 - (stride / strideCount) * 0.16),
      });
      cursor = end;
    }

    if (depth >= maxDepth) {
      const tuftCount = dryad
        ? Math.max(1, Math.round(1 + settings.treeFoliageDensity * 2.2 + random()))
        : 2 + Math.round(random());
      for (let tuft = 0; tuft < tuftCount; tuft += 1) {
        crowns.push({
          position: cursor.clone().add(
            new THREE.Vector3(
              (random() - 0.5) * 0.18,
              (random() - 0.2) * 0.16,
              (random() - 0.5) * 0.18,
            ),
          ),
          scale: (0.16 + random() * 0.13)
            * settings.canopySize
            * (dryad ? settings.treeLeafSize : 1),
          variant: (treeIndex + depth + tuft) % 3,
        });
      }
      return;
    }

    const forks = depth === 0
      ? 2
      : random() < settings.treeBranching * (dryad ? 0.75 + settings.treeFoliageDensity * 0.22 : 1)
        ? 2
        : 1;
    for (let fork = 0; fork < forks; fork += 1) {
      const yaw =
        random() * Math.PI * 2 + fork * (Math.PI * (0.8 + random() * 0.32));
      const spread = dryad
        ? settings.treeBranchAngle * (0.86 + random() * 0.24)
        : 0.34 + settings.treeBranching * 0.34 + random() * 0.16;
      const childDirection = new THREE.Vector3(
        Math.cos(yaw) * Math.sin(spread),
        Math.cos(spread) - (dryad ? settings.treeDroop * depth * 0.08 : 0),
        Math.sin(yaw) * Math.sin(spread),
      )
        .lerp(nextDirection, dryad ? 0.18 + settings.treeApicalBias * 0.34 : 0.3)
        .lerp(new THREE.Vector3(0, 1, 0), dryad ? settings.treeVerticality * 0.16 : 0)
        .normalize();
      grow(
        cursor,
        childDirection,
        length * (dryad ? settings.treeLengthRatio * (0.94 + random() * 0.12) : 0.59 + random() * 0.09),
        radius * 0.64,
        depth + 1,
        treeIndex,
      );
    }
  };

  buildTreePlacements(settings).forEach((placement, tree) => {
    const treeHeight = (0.58 + random() * 0.38) * placement.scale;
    const tilt = new THREE.Vector3(
      (random() - 0.5) * 0.12,
      1,
      (random() - 0.5) * 0.12,
    ).normalize();
    grow(
      new THREE.Vector3(placement.x, placement.y, placement.z),
      tilt,
      treeHeight,
      (0.045 + treeHeight * 0.026) * (dryad ? settings.treeGirth : 1),
      0,
      tree,
    );
  });
  return { segments, crowns };
}

function ProceduralTrees({ settings, flags }: { settings: StudioSettings; flags: SceneFlags }) {
  const foliage = foliageColorsFor(settings);
  const layoutKey = treeLayoutKey(settings);
  const trees = useMemo(() => buildTreeData(settings), [layoutKey]);
  const objects = useMemo(() => {
    const branchGeometry = new THREE.CylinderGeometry(1, 1.14, 1, 6, 1);
    const branchMaterial = new THREE.MeshStandardMaterial({
      color: liftedTreeColor(
        settings.biome === "Sakura" ? "#73564d" : "#725b48",
        settings.treeBrightness,
        0.05,
        "#d9bea0",
      ),
      roughness: 0.96,
    });
    const branchMesh = new THREE.InstancedMesh(
      branchGeometry,
      branchMaterial,
      Math.max(1, trees.segments.length),
    );
    const crownGeometry = new THREE.IcosahedronGeometry(1, 0);
    const crownMaterial = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      emissive: liftedTreeColor(foliage.mid, settings.treeBrightness, 0.04),
      emissiveIntensity: 0.2,
      roughness: 0.88,
      vertexColors: true,
      flatShading: true,
    });
    const crownMesh = new THREE.InstancedMesh(
      crownGeometry,
      crownMaterial,
      Math.max(1, trees.crowns.length),
    );
    const dummy = new THREE.Object3D();
    const up = new THREE.Vector3(0, 1, 0);

    trees.segments.forEach((segment, index) => {
      const delta = segment.end.clone().sub(segment.start);
      const length = delta.length();
      dummy.position.copy(segment.start).add(segment.end).multiplyScalar(0.5);
      dummy.quaternion.setFromUnitVectors(up, delta.normalize());
      dummy.scale.set(segment.radius, length, segment.radius);
      dummy.updateMatrix();
      branchMesh.setMatrixAt(index, dummy.matrix);
    });
    branchMesh.count = trees.segments.length;
    branchMesh.instanceMatrix.needsUpdate = true;
    branchMesh.castShadow = flags.foliageShadows;
    branchMesh.receiveShadow = true;

    trees.crowns.forEach((crown, index) => {
      dummy.position.copy(crown.position);
      dummy.rotation.set(crown.variant * 0.35, crown.variant * 0.71, 0);
      dummy.scale.set(
        crown.scale * (0.9 + crown.variant * 0.08),
        crown.scale * (0.78 + crown.variant * 0.08),
        crown.scale,
      );
      dummy.updateMatrix();
      crownMesh.setMatrixAt(index, dummy.matrix);
      crownMesh.setColorAt(index, liftedTreeColor(
        new THREE.Color(foliage.dark).lerp(
          new THREE.Color(crown.variant === 2 ? foliage.light : foliage.mid),
          0.58 + crown.variant * 0.14,
        ),
        settings.treeBrightness,
        0.055,
      ));
    });
    crownMesh.count = trees.crowns.length;
    crownMesh.instanceMatrix.needsUpdate = true;
    if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;
    crownMesh.castShadow = flags.foliageShadows;
    crownMesh.receiveShadow = false;
    return {
      branchGeometry,
      branchMaterial,
      branchMesh,
      crownGeometry,
      crownMaterial,
      crownMesh,
    };
  }, [
    flags.foliageShadows,
    foliage.dark,
    foliage.light,
    foliage.mid,
    settings.biome,
    settings.treeBrightness,
    trees,
  ]);

  useEffect(
    () => () => {
      objects.branchGeometry.dispose();
      objects.branchMaterial.dispose();
      objects.crownGeometry.dispose();
      objects.crownMaterial.dispose();
    },
    [objects],
  );

  return (
    <group>
      <primitive object={objects.branchMesh} />
      <primitive object={objects.crownMesh} />
    </group>
  );
}

type TreeGenStyle = Extract<StudioSettings["treeStyle"], `TreeGen ${string}`>;

interface TreeGenProfile {
  height: number;
  trunkRadius: number;
  trunkSegments: number;
  branchRings: number;
  branchesPerRing: number;
  branchStart: number;
  branchLength: number;
  branchLift: number;
  taper: number;
  droop: number;
  crownWidth: number;
  crownHeight: number;
  crownsPerBranch: number;
  lean: number;
  palm?: boolean;
  willow?: boolean;
  oak?: boolean;
  fir?: boolean;
}

// Species and silhouettes follow tree-gen's named Blender presets. This is a
// new WebGL growth implementation rather than a port of the GPL Blender code;
// the original project explicitly allows generated tree models to be used.
const TREE_GEN_PROFILES: Record<TreeGenStyle, TreeGenProfile> = {
  "TreeGen Aspen": {
    height: 2.45,
    trunkRadius: 0.052,
    trunkSegments: 6,
    branchRings: 6,
    branchesPerRing: 3,
    branchStart: 0.36,
    branchLength: 0.3,
    branchLift: 0.5,
    taper: 0.46,
    droop: 0.02,
    crownWidth: 0.19,
    crownHeight: 0.34,
    crownsPerBranch: 1.35,
    lean: 0.06,
  },
  "TreeGen Cambridge Oak": {
    height: 1.82,
    trunkRadius: 0.09,
    trunkSegments: 5,
    branchRings: 4,
    branchesPerRing: 4,
    branchStart: 0.24,
    branchLength: 0.52,
    branchLift: 0.24,
    taper: 0.24,
    droop: 0.06,
    crownWidth: 0.33,
    crownHeight: 0.25,
    crownsPerBranch: 1.8,
    lean: 0.09,
    oak: true,
  },
  "TreeGen Weeping Willow": {
    height: 2.05,
    trunkRadius: 0.085,
    trunkSegments: 6,
    branchRings: 4,
    branchesPerRing: 5,
    branchStart: 0.3,
    branchLength: 0.5,
    branchLift: 0.3,
    taper: 0.24,
    droop: 0.5,
    crownWidth: 0.19,
    crownHeight: 0.48,
    crownsPerBranch: 1.55,
    lean: 0.12,
    willow: true,
  },
  "TreeGen Fan Palm": {
    height: 2.18,
    trunkRadius: 0.075,
    trunkSegments: 7,
    branchRings: 0,
    branchesPerRing: 0,
    branchStart: 0.8,
    branchLength: 0.58,
    branchLift: 0.18,
    taper: 0,
    droop: 0.18,
    crownWidth: 0.12,
    crownHeight: 0.92,
    crownsPerBranch: 1,
    lean: 0.17,
    palm: true,
  },
  "TreeGen Balsam Fir": {
    height: 2.35,
    trunkRadius: 0.055,
    trunkSegments: 6,
    branchRings: 8,
    branchesPerRing: 5,
    branchStart: 0.12,
    branchLength: 0.42,
    branchLift: 0.1,
    taper: 0.82,
    droop: 0.12,
    crownWidth: 0.16,
    crownHeight: 0.22,
    crownsPerBranch: 1.25,
    lean: 0.035,
    fir: true,
  },
};

function isTreeGenStyle(style: StudioSettings["treeStyle"]): style is TreeGenStyle {
  return style.startsWith("TreeGen ");
}

interface TreeGenCrown {
  position: THREE.Vector3;
  direction: THREE.Vector3;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  variant: number;
  frond: boolean;
}

function buildTreeGenData(settings: StudioSettings) {
  const style = settings.treeStyle as TreeGenStyle;
  const profile = TREE_GEN_PROFILES[style];
  const random = seededRandom(settings.seed + 12841);
  const segments: TreeSegment[] = [];
  const crowns: TreeGenCrown[] = [];
  const placements = buildTreePlacements(settings);

  placements.forEach((placement, treeIndex) => {
    const treeScale = placement.scale * (0.9 + placement.tone * 0.18);
    const height = profile.height * treeScale;
    const girth = profile.trunkRadius * treeScale * settings.treeGirth;
    const rotation = placement.rotation;
    const leanAngle = (random() - 0.5) * profile.lean * 2;
    const lean = new THREE.Vector3(
      Math.cos(rotation) * leanAngle,
      0,
      Math.sin(rotation) * leanAngle,
    );
    const trunkPoints: THREE.Vector3[] = [];

    for (let section = 0; section <= profile.trunkSegments; section += 1) {
      const t = section / profile.trunkSegments;
      const curve = Math.sin(t * Math.PI) * profile.lean * height * 0.16;
      trunkPoints.push(new THREE.Vector3(
        placement.x + lean.x * height * t * t + Math.cos(rotation + 1.1) * curve,
        placement.y + height * t,
        placement.z + lean.z * height * t * t + Math.sin(rotation + 1.1) * curve,
      ));
      if (section > 0) {
        segments.push({
          start: trunkPoints[section - 1],
          end: trunkPoints[section],
          radius: girth * (1 - t * 0.72),
        });
      }
    }

    if (profile.palm) {
      const top = trunkPoints[trunkPoints.length - 1];
      const frondCount = Math.max(7, Math.round(10 * settings.treeFoliageDensity));
      for (let frond = 0; frond < frondCount; frond += 1) {
        const angle = rotation + (frond / frondCount) * Math.PI * 2 + (random() - 0.5) * 0.16;
        const ring = frond % 2;
        const direction = new THREE.Vector3(
          Math.cos(angle),
          0.24 - ring * 0.22 - settings.treeDroop * 0.26,
          Math.sin(angle),
        ).normalize();
        const frondLength = height * (0.35 + random() * 0.09) * settings.treeLengthRatio;
        const frondEnd = top.clone().addScaledVector(direction, frondLength);
        segments.push({ start: top.clone(), end: frondEnd, radius: girth * 0.18 });
        crowns.push({
          position: top.clone().lerp(frondEnd, 0.68),
          direction,
          scaleX: profile.crownWidth * treeScale * settings.treeLeafSize,
          scaleY: frondLength * 0.78,
          scaleZ: profile.crownWidth * treeScale * 0.34 * settings.treeLeafSize,
          variant: (treeIndex + frond) % 3,
          frond: true,
        });
      }
      crowns.push({
        position: top.clone().add(new THREE.Vector3(0, 0.08 * treeScale, 0)),
        direction: new THREE.Vector3(0, 1, 0),
        scaleX: 0.18 * treeScale,
        scaleY: 0.13 * treeScale,
        scaleZ: 0.18 * treeScale,
        variant: treeIndex % 3,
        frond: false,
      });
      return;
    }

    for (let ring = 0; ring < profile.branchRings; ring += 1) {
      const ringT = profile.branchRings === 1 ? 0.7 : ring / (profile.branchRings - 1);
      const trunkT = profile.branchStart + ringT * (0.9 - profile.branchStart);
      const startIndex = THREE.MathUtils.clamp(
        Math.round(trunkT * profile.trunkSegments),
        1,
        profile.trunkSegments,
      );
      const branchStart = trunkPoints[startIndex].clone();
      const branches = profile.branchesPerRing + (profile.oak && ring < 2 ? 1 : 0);
      for (let branch = 0; branch < branches; branch += 1) {
        const angle = rotation +
          (branch / branches) * Math.PI * 2 +
          ring * 1.37 +
          (random() - 0.5) * 0.28;
        const taper = Math.max(0.18, 1 - ringT * profile.taper);
        const length = height *
          profile.branchLength *
          taper *
          settings.treeLengthRatio *
          (0.82 + random() * 0.3);
        const lift = profile.branchLift +
          settings.treeVerticality * 0.2 -
          settings.treeDroop * (0.16 + ringT * 0.12) -
          profile.droop * ringT;
        const direction = new THREE.Vector3(
          Math.cos(angle),
          lift,
          Math.sin(angle),
        ).normalize();
        const branchMid = branchStart.clone().addScaledVector(direction, length * 0.54);
        const branchEnd = branchStart.clone().addScaledVector(direction, length);
        branchEnd.y -= length * profile.droop * (0.24 + ringT * 0.46);
        segments.push({
          start: branchStart.clone(),
          end: branchMid.clone(),
          radius: girth * (profile.oak ? 0.54 : 0.4) * taper,
        });
        segments.push({
          start: branchMid.clone(),
          end: branchEnd.clone(),
          radius: girth * (profile.oak ? 0.34 : 0.24) * taper,
        });

        const crownCount = Math.max(
          1,
          Math.round(profile.crownsPerBranch * settings.treeFoliageDensity * (0.8 + random() * 0.35)),
        );
        for (let crown = 0; crown < crownCount; crown += 1) {
          const along = crownCount === 1 ? 0.92 : 0.68 + (crown / (crownCount - 1)) * 0.28;
          const crownPosition = branchMid.clone().lerp(branchEnd, along);
          if (profile.willow) {
            crownPosition.y -= height * (0.09 + random() * 0.15);
          }
          const crownScale = treeScale * settings.treeLeafSize * (0.86 + random() * 0.26);
          crowns.push({
            position: crownPosition,
            direction,
            scaleX: profile.crownWidth * crownScale * (profile.oak ? 1.18 : 1),
            scaleY: profile.crownHeight * crownScale,
            scaleZ: profile.crownWidth * crownScale * (0.9 + random() * 0.2),
            variant: (treeIndex + ring + branch + crown) % 3,
            frond: false,
          });
        }

        if (profile.willow) {
          const hangingEnd = branchEnd.clone().add(new THREE.Vector3(
            (random() - 0.5) * 0.08,
            -height * (0.2 + random() * 0.12),
            (random() - 0.5) * 0.08,
          ));
          segments.push({ start: branchEnd.clone(), end: hangingEnd, radius: girth * 0.1 });
        }
      }
    }

    const top = trunkPoints[trunkPoints.length - 1];
    const topCrowns = profile.fir ? 4 : profile.oak ? 5 : 3;
    for (let crown = 0; crown < topCrowns; crown += 1) {
      const angle = rotation + (crown / topCrowns) * Math.PI * 2;
      const radius = profile.oak ? height * 0.14 : height * 0.055;
      const crownScale = treeScale * settings.treeLeafSize * (0.9 + random() * 0.22);
      crowns.push({
        position: top.clone().add(new THREE.Vector3(
          Math.cos(angle) * radius,
          (random() - 0.35) * height * 0.08,
          Math.sin(angle) * radius,
        )),
        direction: new THREE.Vector3(0, 1, 0),
        scaleX: profile.crownWidth * crownScale * (profile.oak ? 1.28 : 0.9),
        scaleY: profile.crownHeight * crownScale,
        scaleZ: profile.crownWidth * crownScale * (profile.oak ? 1.18 : 0.9),
        variant: (treeIndex + crown) % 3,
        frond: false,
      });
    }
  });

  return { segments, crowns, profile };
}

function TreeGenTrees({ settings, flags }: { settings: StudioSettings; flags: SceneFlags }) {
  const foliage = foliageColorsFor(settings);
  const layoutKey = treeLayoutKey(settings);
  const trees = useMemo(() => buildTreeGenData(settings), [layoutKey]);
  const objects = useMemo(() => {
    const palm = trees.profile.palm === true;
    const branchGeometry = new THREE.CylinderGeometry(1, 1.12, 1, palm ? 7 : 6, 1);
    const crownGeometry = palm
      ? new THREE.ConeGeometry(1, 1, 5, 1, false)
      : new THREE.IcosahedronGeometry(1, 0);
    const branchColor = settings.treeStyle === "TreeGen Aspen"
      ? "#c8c3ae"
      : settings.treeStyle === "TreeGen Fan Palm"
        ? "#8a6846"
        : settings.treeStyle === "TreeGen Weeping Willow"
          ? "#68533d"
          : "#594637";
    const branchMaterial = new THREE.MeshStandardMaterial({
      color: liftedTreeColor(branchColor, settings.treeBrightness, 0.045, "#d9bea0"),
      roughness: 0.98,
      flatShading: true,
    });
    const crownMaterial = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      emissive: liftedTreeColor(foliage.mid, settings.treeBrightness, 0.04),
      emissiveIntensity: 0.18,
      roughness: 0.94,
      metalness: 0,
      vertexColors: true,
      flatShading: true,
    });
    const branchMesh = new THREE.InstancedMesh(
      branchGeometry,
      branchMaterial,
      Math.max(1, trees.segments.length),
    );
    const crownMesh = new THREE.InstancedMesh(
      crownGeometry,
      crownMaterial,
      Math.max(1, trees.crowns.length),
    );
    const dummy = new THREE.Object3D();
    const up = new THREE.Vector3(0, 1, 0);

    trees.segments.forEach((segment, index) => {
      const delta = segment.end.clone().sub(segment.start);
      const length = delta.length();
      dummy.position.copy(segment.start).add(segment.end).multiplyScalar(0.5);
      dummy.quaternion.setFromUnitVectors(up, delta.normalize());
      dummy.scale.set(segment.radius, length, segment.radius);
      dummy.updateMatrix();
      branchMesh.setMatrixAt(index, dummy.matrix);
    });
    branchMesh.count = trees.segments.length;
    branchMesh.instanceMatrix.needsUpdate = true;
    branchMesh.castShadow = flags.foliageShadows;
    branchMesh.receiveShadow = true;

    trees.crowns.forEach((crown, index) => {
      dummy.position.copy(crown.position);
      if (crown.frond) {
        dummy.quaternion.setFromUnitVectors(up, crown.direction);
      } else {
        dummy.rotation.set(crown.variant * 0.29, crown.variant * 0.67, crown.variant * 0.13);
      }
      dummy.scale.set(crown.scaleX, crown.scaleY, crown.scaleZ);
      dummy.updateMatrix();
      crownMesh.setMatrixAt(index, dummy.matrix);
      const color = liftedTreeColor(
        new THREE.Color(foliage.dark).lerp(
          new THREE.Color(crown.variant === 2 ? foliage.light : foliage.mid),
          0.55 + crown.variant * 0.16,
        ),
        settings.treeBrightness,
        0.055,
      );
      if (settings.treeStyle === "TreeGen Weeping Willow") color.offsetHSL(0.025, -0.04, 0.04);
      if (settings.treeStyle === "TreeGen Fan Palm") color.offsetHSL(-0.02, 0.05, 0.02);
      crownMesh.setColorAt(index, color);
    });
    crownMesh.count = trees.crowns.length;
    crownMesh.instanceMatrix.needsUpdate = true;
    if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;
    crownMesh.castShadow = flags.foliageShadows;
    crownMesh.receiveShadow = false;
    return {
      branchGeometry,
      crownGeometry,
      branchMaterial,
      crownMaterial,
      branchMesh,
      crownMesh,
    };
  }, [
    flags.foliageShadows,
    foliage.dark,
    foliage.light,
    foliage.mid,
    settings.treeBrightness,
    settings.treeStyle,
    trees,
  ]);

  useEffect(() => () => {
    objects.branchGeometry.dispose();
    objects.crownGeometry.dispose();
    objects.branchMaterial.dispose();
    objects.crownMaterial.dispose();
  }, [objects]);

  return (
    <group>
      <primitive object={objects.branchMesh} />
      <primitive object={objects.crownMesh} />
    </group>
  );
}

interface ConiferData extends TreePlacement {
  form: "layered" | "spire";
  height: number;
  width: number;
  layers: number;
}

function buildConiferData(settings: StudioSettings): ConiferData[] {
  const random = seededRandom(settings.seed + 9473);
  return buildTreePlacements(settings).map((placement) => {
    const form = settings.treeStyle === "Spire Fir"
      ? "spire"
      : settings.treeStyle === "Mixed Conifers" && random() > 0.62
        ? "spire"
        : "layered";
    const baseHeight = form === "spire" ? 1.58 + random() * 0.92 : 1.34 + random() * 0.74;
    const height = baseHeight * placement.scale;
    const widthRatio = form === "spire" ? 0.235 : 0.34;
    return {
      ...placement,
      form,
      height,
      width: height * widthRatio * settings.canopySize,
      layers: THREE.MathUtils.clamp(
        Math.round(settings.treeLayerCount + (random() - 0.5) * settings.treeVariation * 2),
        3,
        7,
      ),
    };
  });
}

function ConiferTrees({ settings, flags }: { settings: StudioSettings; flags: SceneFlags }) {
  const foliage = foliageColorsFor(settings);
  const layoutKey = treeLayoutKey(settings);
  const trees = useMemo(() => buildConiferData(settings), [layoutKey]);
  const objects = useMemo(() => {
    const maxLayers = 7;
    const trunkGeometry = new THREE.CylinderGeometry(0.72, 1, 1, 6, 1);
    const foliageGeometry = new THREE.ConeGeometry(1, 1, 7, 1, false);
    const trunkMaterial = new THREE.MeshStandardMaterial({
      color: liftedTreeColor(
        settings.biome === "Twilight" ? "#403d3c" : "#584838",
        settings.treeBrightness,
        0.045,
        "#d1b696",
      ),
      roughness: 1,
      flatShading: true,
    });
    const foliageMaterial = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      emissive: liftedTreeColor(foliage.mid, settings.treeBrightness, 0.045),
      emissiveIntensity: settings.biome === "Twilight" ? 0.12 : settings.biome === "Alpine" ? 0.34 : 0.18,
      roughness: 0.96,
      metalness: 0,
      vertexColors: true,
      flatShading: true,
    });
    const capacity = Math.max(1, trees.length);
    const trunkMesh = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, capacity);
    const tierMeshes = Array.from(
      { length: maxLayers },
      () => new THREE.InstancedMesh(foliageGeometry, foliageMaterial, capacity),
    );
    const dummy = new THREE.Object3D();
    const dark = liftedTreeColor(
      new THREE.Color(foliage.dark).lerp(
        new THREE.Color(foliage.mid),
        settings.biome === "Twilight" ? 0.16 : 0.3,
      ),
      settings.treeBrightness,
      settings.biome === "Twilight" ? 0.055 : 0.1,
    );
    const light = liftedTreeColor(
      new THREE.Color(foliage.mid).lerp(
        new THREE.Color(foliage.light),
        settings.biome === "Twilight" ? 0.24 : 0.42,
      ),
      settings.treeBrightness,
      0.045,
    );

    trees.forEach((tree, treeIndex) => {
      const trunkHeight = tree.height * (tree.form === "spire" ? 0.39 : 0.34);
      dummy.position.set(tree.x, tree.y + trunkHeight * 0.5, tree.z);
      dummy.rotation.set(0, tree.rotation, 0);
      dummy.scale.set(tree.width * 0.11, trunkHeight, tree.width * 0.11);
      dummy.updateMatrix();
      trunkMesh.setMatrixAt(treeIndex, dummy.matrix);

      for (let layer = 0; layer < maxLayers; layer += 1) {
        if (layer >= tree.layers) {
          dummy.position.set(tree.x, tree.y, tree.z);
          dummy.scale.setScalar(0.0001);
          dummy.updateMatrix();
          tierMeshes[layer].setMatrixAt(treeIndex, dummy.matrix);
          tierMeshes[layer].setColorAt(treeIndex, dark);
          continue;
        }
        const t = tree.layers === 1 ? 0 : layer / (tree.layers - 1);
        const center = tree.form === "spire"
          ? 0.26 + t * 0.58
          : 0.25 + t * 0.6;
        const tierHeight = tree.height * (
          tree.form === "spire" ? 0.43 - t * 0.11 : 0.36 - t * 0.08
        );
        const taper = tree.form === "spire" ? 0.76 : 0.68;
        const irregularity = 1 + Math.sin(tree.tone * 19 + layer * 2.37) * 0.055;
        const radius = tree.width * (1 - t * taper) * irregularity;
        dummy.position.set(tree.x, tree.y + tree.height * center, tree.z);
        dummy.rotation.set(
          Math.sin(tree.tone * 13 + layer) * 0.015,
          tree.rotation + layer * 0.43,
          Math.cos(tree.tone * 17 + layer) * 0.015,
        );
        dummy.scale.set(radius, tierHeight, radius * (0.94 + tree.tone * 0.12));
        dummy.updateMatrix();
        tierMeshes[layer].setMatrixAt(treeIndex, dummy.matrix);
        tierMeshes[layer].setColorAt(
          treeIndex,
          dark.clone().lerp(light, 0.14 + t * 0.36 + tree.tone * 0.12),
        );
      }
    });

    trunkMesh.count = trees.length;
    trunkMesh.instanceMatrix.needsUpdate = true;
    trunkMesh.castShadow = flags.foliageShadows;
    trunkMesh.receiveShadow = true;
    tierMeshes.forEach((mesh) => {
      mesh.count = trees.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = flags.foliageShadows;
      mesh.receiveShadow = false;
    });
    return {
      trunkGeometry,
      foliageGeometry,
      trunkMaterial,
      foliageMaterial,
      trunkMesh,
      tierMeshes,
    };
  }, [
    flags.foliageShadows,
    foliage.dark,
    foliage.light,
    foliage.mid,
    layoutKey,
    settings.biome,
    settings.treeBrightness,
    trees,
  ]);

  useEffect(
    () => () => {
      objects.trunkGeometry.dispose();
      objects.foliageGeometry.dispose();
      objects.trunkMaterial.dispose();
      objects.foliageMaterial.dispose();
    },
    [objects],
  );

  return (
    <group>
      <primitive object={objects.trunkMesh} />
      {objects.tierMeshes.map((mesh, index) => (
        <primitive key={index} object={mesh} />
      ))}
    </group>
  );
}

interface CortizTreePrototype {
  trunk: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
  leafMap: THREE.Texture | null;
}

function extractCortizTreePrototypes(scene: THREE.Group): CortizTreePrototype[] {
  scene.updateMatrixWorld(true);
  const trunks: THREE.Mesh[] = [];
  const leaves: THREE.Mesh[] = [];
  scene.traverse((object) => {
    if (!(object as THREE.Mesh).isMesh) return;
    const mesh = object as THREE.Mesh;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (materials.some((material) => material.name === "Material.011")) trunks.push(mesh);
    if (materials.some((material) => material.name === "2237f4d60830642a24d65276e7abe1e6")) leaves.push(mesh);
  });

  const prototypes = new Map<number, CortizTreePrototype>();
  trunks.forEach((trunk) => {
    const trunkPosition = trunk.getWorldPosition(new THREE.Vector3());
    const leaf = leaves.reduce<THREE.Mesh | null>((best, candidate) => {
      if (!best) return candidate;
      const bestPosition = best.getWorldPosition(new THREE.Vector3());
      const candidatePosition = candidate.getWorldPosition(new THREE.Vector3());
      const bestDistance = Math.hypot(bestPosition.x - trunkPosition.x, bestPosition.z - trunkPosition.z);
      const candidateDistance = Math.hypot(candidatePosition.x - trunkPosition.x, candidatePosition.z - trunkPosition.z);
      return candidateDistance < bestDistance ? candidate : best;
    }, null);
    if (!leaf) return;
    const key = (leaf.geometry.attributes.position as THREE.BufferAttribute).count;
    if (prototypes.has(key)) return;

    const trunkGeometry = trunk.geometry.clone().applyMatrix4(trunk.matrixWorld);
    const leafGeometry = leaf.geometry.clone().applyMatrix4(leaf.matrixWorld);
    trunkGeometry.computeBoundingBox();
    leafGeometry.computeBoundingBox();
    const bounds = trunkGeometry.boundingBox!.clone().union(leafGeometry.boundingBox!);
    const center = bounds.getCenter(new THREE.Vector3());
    const height = Math.max(0.001, bounds.max.y - bounds.min.y);
    const normalize = new THREE.Matrix4()
      .makeTranslation(-center.x, -bounds.min.y, -center.z)
      .premultiply(new THREE.Matrix4().makeScale(1 / height, 1 / height, 1 / height));
    trunkGeometry.applyMatrix4(normalize).computeVertexNormals();
    leafGeometry.applyMatrix4(normalize).computeVertexNormals();
    const material = (Array.isArray(leaf.material) ? leaf.material[0] : leaf.material) as THREE.MeshStandardMaterial;
    prototypes.set(key, { trunk: trunkGeometry, leaves: leafGeometry, leafMap: material.map });
  });

  return Array.from(prototypes.values()).slice(0, 4);
}

function makeCortizBarkMaterial(
  textures: THREE.Texture[],
  settings: StudioSettings,
) {
  const [colorMap, aoMap, heightMap] = textures;
  const material = new THREE.MeshLambertMaterial({ side: THREE.FrontSide });
  const uniforms = {
    uBarkColorMap: { value: colorMap },
    uBarkAOMap: { value: aoMap },
    uBarkHeightMap: { value: heightMap },
    uBarkScale: { value: settings.barkScale },
    uBarkTint: { value: new THREE.Color(settings.barkTint) },
    uBarkTintStrength: { value: settings.barkTintStrength },
    uBarkSaturation: { value: settings.barkSaturation },
    uBarkBrightness: { value: settings.barkBrightness },
    uBarkAOStrength: { value: settings.barkAOStrength },
    uBarkRelief: { value: settings.barkRelief },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `varying vec2 vBarkUv;\n${shader.vertexShader}`.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\n vBarkUv = uv;",
    );
    shader.fragmentShader = `
      varying vec2 vBarkUv;
      uniform sampler2D uBarkColorMap;
      uniform sampler2D uBarkAOMap;
      uniform sampler2D uBarkHeightMap;
      uniform float uBarkScale;
      uniform vec3 uBarkTint;
      uniform float uBarkTintStrength;
      uniform float uBarkSaturation;
      uniform float uBarkBrightness;
      uniform float uBarkAOStrength;
      uniform float uBarkRelief;
    ${shader.fragmentShader}`;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      `#include <normal_fragment_begin>
       if (uBarkRelief > 0.001) {
         float barkHeight = texture2D(uBarkHeightMap, vBarkUv * uBarkScale).r;
         normal = normalize(normal - uBarkRelief * vec3(dFdx(barkHeight), dFdy(barkHeight), 0.0));
       }`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
       vec2 barkUv = vBarkUv * uBarkScale;
       vec3 bark = texture2D(uBarkColorMap, barkUv).rgb;
       float luminance = dot(bark, vec3(0.2126, 0.7152, 0.0722));
       bark = mix(vec3(luminance), bark, uBarkSaturation);
       bark = mix(bark, bark * uBarkTint, uBarkTintStrength);
       bark *= mix(1.0, texture2D(uBarkAOMap, barkUv).r, uBarkAOStrength);
       diffuseColor.rgb = bark * uBarkBrightness;`,
    );
  };
  material.customProgramCacheKey = () => "cortiz-bark-v1";
  return material;
}

function makeCortizLeafMaterial(
  map: THREE.Texture | null,
  settings: StudioSettings,
  moving: boolean,
) {
  const material = new THREE.MeshLambertMaterial({
    map,
    alphaTest: 0.42,
    transparent: false,
    side: THREE.DoubleSide,
    emissive: liftedTreeColor(
      new THREE.Color(settings.pineLeafBottom).lerp(
        new THREE.Color(settings.pineLeafTop),
        0.42,
      ),
      settings.treeBrightness,
      0.05,
    ),
    emissiveIntensity: Math.min(0.24, 0.14 * settings.treeBrightness),
  });
  const uniforms = {
    uTime: { value: 0 },
    uWindSpeed: { value: settings.grassWindSpeed },
    uWindFrequency: { value: settings.grassWindFrequency },
    uWindDirection: {
      value: new THREE.Vector2(
        Math.cos(settings.grassWindDirection),
        Math.sin(settings.grassWindDirection),
      ),
    },
    uLeafWindStrength: { value: moving ? settings.pineLeafWindStrength * 0.08 : 0 },
    uLeafFlutterAmount: { value: settings.pineLeafFlutterAmount },
    uLeafFlutterSpeed: { value: settings.pineLeafFlutterSpeed },
    uLeafDip: { value: settings.pineLeafDip },
    uLeafBottom: { value: new THREE.Color(settings.pineLeafBottom) },
    uLeafTop: { value: new THREE.Color(settings.pineLeafTop) },
    uLeafGradPower: { value: settings.pineLeafGradPower },
    uLeafBrightness: { value: settings.pineLeafBrightness * settings.treeBrightness },
    uLeafVariationColor: { value: new THREE.Color(settings.pineLeafVariationColor) },
    uLeafVariationStrength: { value: settings.pineLeafVariationStrength },
    uLeafVariationScale: { value: settings.pineLeafVariationScale },
  };
  material.onBeforeCompile = (shader) => {
    material.userData.shader = shader;
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `
      uniform float uTime;
      uniform float uWindSpeed;
      uniform float uWindFrequency;
      uniform vec2 uWindDirection;
      uniform float uLeafWindStrength;
      uniform float uLeafFlutterAmount;
      uniform float uLeafFlutterSpeed;
      uniform float uLeafDip;
      varying float vLeafHeight;
      varying vec3 vLeafWorld;
    ${shader.vertexShader}`;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
       float leafMask = clamp(position.y, 0.0, 1.0);
       leafMask *= leafMask;
       vec3 leafWorldBase = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
       mat3 leafRotation = mat3(
         normalize(vec3(instanceMatrix[0])),
         normalize(vec3(instanceMatrix[1])),
         normalize(vec3(instanceMatrix[2]))
       );
       vec3 leafWind = transpose(leafRotation) * vec3(uWindDirection.x, 0.0, uWindDirection.y);
       float leafSway = sin(dot(leafWorldBase.xz, uWindDirection) * uWindFrequency + uTime * uWindSpeed);
       float leafFlutter = sin(uTime * uWindSpeed * uLeafFlutterSpeed + leafWorldBase.y * 2.3 + leafWorldBase.x) * uLeafFlutterAmount;
       float leafWave = leafSway + leafFlutter;
       transformed += leafWind * leafWave * uLeafWindStrength * leafMask;
       transformed.y -= abs(leafWave) * uLeafWindStrength * leafMask * uLeafDip;
       vLeafHeight = clamp(position.y, 0.0, 1.0);
       vLeafWorld = leafWorldBase;`,
    );
    shader.fragmentShader = `
      uniform vec3 uLeafBottom;
      uniform vec3 uLeafTop;
      uniform float uLeafGradPower;
      uniform float uLeafBrightness;
      uniform vec3 uLeafVariationColor;
      uniform float uLeafVariationStrength;
      uniform float uLeafVariationScale;
      varying float vLeafHeight;
      varying vec3 vLeafWorld;
      float cortizLeafHash(vec3 p) {
        p = fract(p * vec3(127.1, 311.7, 74.7));
        p += dot(p, p.yzx + 19.19);
        return fract((p.x + p.y) * p.z);
      }
    ${shader.fragmentShader}`;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
       float leafGradient = pow(vLeafHeight, uLeafGradPower);
       vec3 leafColor = mix(uLeafBottom, uLeafTop, leafGradient);
       float leafNoise = cortizLeafHash(floor(vLeafWorld * uLeafVariationScale)) - 0.5;
       leafColor += (uLeafVariationColor - leafColor) * leafNoise * uLeafVariationStrength;
       diffuseColor.rgb = max(leafColor, vec3(0.0)) * uLeafBrightness;`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `#include <opaque_fragment>
       vec3 leafFillSource = max(leafColor, vec3(0.0));
       vec3 leafFill = mix(leafFillSource, sqrt(leafFillSource), 0.3)
         * uLeafBrightness * 0.34;
       gl_FragColor.rgb = max(gl_FragColor.rgb, leafFill);`,
    );
  };
  material.customProgramCacheKey = () => "cortiz-pine-leaf-v2";
  return material;
}

function CortizPineTrees({ settings, flags }: { settings: StudioSettings; flags: SceneFlags }) {
  const elapsed = useRef(0);
  const { scene } = useGLTF(CORTIZ_GRASS_SCENE_URL);
  const barkTextures = useTexture([...CORTIZ_BARK_TEXTURES]) as THREE.Texture[];
  useEffect(() => {
    barkTextures.forEach((texture, index) => {
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.colorSpace = index === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      texture.needsUpdate = true;
    });
  }, [barkTextures]);
  const prototypes = useMemo(() => extractCortizTreePrototypes(scene), [scene]);
  const layoutKey = treeLayoutKey(settings);
  const placements = useMemo(() => buildTreePlacements(settings), [layoutKey]);
  const materialKey = [
    "cortiz-pine-leaf-v2",
    settings.barkScale,
    settings.barkTint,
    settings.barkTintStrength,
    settings.barkSaturation,
    settings.barkBrightness,
    settings.barkAOStrength,
    settings.barkRelief,
    settings.pineLeafBottom,
    settings.pineLeafTop,
    settings.treeBrightness,
    settings.pineLeafGradPower,
    settings.pineLeafBrightness,
    settings.pineLeafVariationColor,
    settings.pineLeafVariationStrength,
    settings.pineLeafVariationScale,
    settings.pineLeafWindStrength,
    settings.pineLeafFlutterAmount,
    settings.pineLeafFlutterSpeed,
    settings.pineLeafDip,
    settings.grassWindSpeed,
    settings.grassWindFrequency,
    settings.grassWindDirection,
    flags.sway,
  ].join("|");
  const materials = useMemo(() => {
    const bark = makeCortizBarkMaterial(barkTextures, settings);
    const leaves = makeCortizLeafMaterial(prototypes[0]?.leafMap ?? null, settings, flags.sway);
    const depth = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: prototypes[0]?.leafMap ?? null,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
    });
    return { bark, leaves, depth };
  }, [barkTextures, materialKey, prototypes]);
  const objects = useMemo(() => prototypes.map((prototype, prototypeIndex) => {
    const variantPlacements = placements.filter((_, index) => index % prototypes.length === prototypeIndex);
    const trunk = new THREE.InstancedMesh(prototype.trunk, materials.bark, Math.max(1, variantPlacements.length));
    const leaves = new THREE.InstancedMesh(prototype.leaves, materials.leaves, Math.max(1, variantPlacements.length));
    leaves.customDepthMaterial = materials.depth;
    const dummy = new THREE.Object3D();
    variantPlacements.forEach((tree, index) => {
      const size = 2.25 * tree.scale;
      const heroWidth = tree.scale > settings.treeScale * settings.foliageScale * 1.16 ? 1.1 : 0.94 + tree.tone * 0.1;
      dummy.position.set(tree.x, tree.y, tree.z);
      dummy.rotation.set((tree.tone - 0.5) * 0.035, tree.rotation, (0.5 - tree.tone) * 0.045);
      dummy.scale.set(size * heroWidth, size * (0.92 + tree.tone * 0.16), size * heroWidth);
      dummy.updateMatrix();
      trunk.setMatrixAt(index, dummy.matrix);
      leaves.setMatrixAt(index, dummy.matrix);
    });
    trunk.count = variantPlacements.length;
    leaves.count = variantPlacements.length;
    trunk.instanceMatrix.needsUpdate = true;
    leaves.instanceMatrix.needsUpdate = true;
    trunk.castShadow = flags.foliageShadows;
    trunk.receiveShadow = true;
    leaves.castShadow = flags.foliageShadows;
    leaves.receiveShadow = false;
    return { trunk, leaves };
  }), [flags.foliageShadows, materials, placements, prototypes]);

  useFrame((_, delta) => {
    if (!settings.paused) elapsed.current += delta;
    const shader = materials.leaves.userData.shader as
      | { uniforms?: Record<string, { value: unknown }> }
      | undefined;
    if (shader?.uniforms?.uTime) shader.uniforms.uTime.value = elapsed.current;
  });
  useEffect(() => () => {
    prototypes.forEach((prototype) => {
      prototype.trunk.dispose();
      prototype.leaves.dispose();
    });
  }, [prototypes]);
  useEffect(() => () => {
    materials.bark.dispose();
    materials.leaves.dispose();
    materials.depth.dispose();
  }, [materials]);

  return (
    <group>
      {objects.map((object, index) => (
        <group key={index}>
          <primitive object={object.trunk} />
          <primitive object={object.leaves} />
        </group>
      ))}
    </group>
  );
}

function ForestTrees({ settings, flags }: { settings: StudioSettings; flags: SceneFlags }) {
  if (settings.treeStyle === "Structured Ash") {
    return <StructuredAshTrees settings={settings} flags={flags} />;
  }
  if (settings.treeStyle === "Cortiz Pines") {
    return <CortizPineTrees settings={settings} flags={flags} />;
  }
  if (isTreeGenStyle(settings.treeStyle)) {
    return <TreeGenTrees settings={settings} flags={flags} />;
  }
  return settings.treeStyle === "Branching Grove" || settings.treeStyle === "Dryad Broadleaf" ? (
    <ProceduralTrees settings={settings} flags={flags} />
  ) : (
    <ConiferTrees settings={settings} flags={flags} />
  );
}

/** Builds a broad alpine ridge as a set of fractured front and rear rock slabs. */
function buildAlpineMountainGeometry(seed: number) {
  const random = seededRandom(seed);
  const acrossSegments = 15;
  const slopeBands = 9;
  const peakCenter = -0.3 + random() * 0.54;
  const peakWidth = 0.5 + random() * 0.18;
  const shoulderCenter = peakCenter + (random() > 0.5 ? -1 : 1) * (0.42 + random() * 0.19);
  const ridgeHeights = Array.from({ length: acrossSegments }, (_, index) => {
    const x = -1 + (index / (acrossSegments - 1)) * 2;
    const primary = Math.exp(-Math.pow(Math.abs((x - peakCenter) / peakWidth), 1.42));
    const shoulder = Math.exp(-Math.pow(Math.abs((x - shoulderCenter) / 0.39), 1.55));
    const edgeDrop = THREE.MathUtils.smoothstep(1 - Math.abs(x), 0, 0.38);
    return THREE.MathUtils.clamp(
      0.14 + primary * 0.79 + shoulder * 0.31 + edgeDrop * 0.08 + (random() - 0.5) * 0.1,
      0.12,
      1.04,
    );
  });
  const summitIndex = ridgeHeights.reduce(
    (best, height, index) => height > ridgeHeights[best] ? index : best,
    0,
  );
  ridgeHeights[summitIndex] = Math.min(1.06, ridgeHeights[summitIndex] + 0.075);
  if (summitIndex > 0) ridgeHeights[summitIndex - 1] *= 0.94;
  if (summitIndex < acrossSegments - 1) ridgeHeights[summitIndex + 1] *= 0.96;
  const ridgeDepths = ridgeHeights.map((height, index) =>
    -0.08 +
    (valueNoise(index * 0.71, height * 2.7, seed + 7) - 0.5) * 0.18,
  );
  const front: THREE.Vector3[][] = [];
  const rear: THREE.Vector3[][] = [];
  const buttressA = -0.58 + random() * 0.4;
  const buttressB = 0.18 + random() * 0.55;

  for (let band = 0; band < slopeBands; band += 1) {
    const down = band / (slopeBands - 1);
    front.push([]);
    rear.push([]);
    for (let segment = 0; segment < acrossSegments; segment += 1) {
      const x = -1 + (segment / (acrossSegments - 1)) * 2;
      const ridgeHeight = ridgeHeights[segment];
      const y = ridgeHeight * (1 - Math.pow(down, 0.9));
      const buttress =
        Math.exp(-Math.pow((x - buttressA) / 0.2, 2)) * 0.18 +
        Math.exp(-Math.pow((x - buttressB) / 0.25, 2)) * 0.14;
      const faceNoise =
        (valueNoise(x * 3.2 + band * 0.31, band * 0.7, seed + 83) - 0.5) *
        0.13 *
        Math.sin(down * Math.PI);
      const ledge =
        (band % 3 === 1 ? -0.065 : band % 3 === 2 ? 0.025 : -0.018) *
        Math.sin(down * Math.PI);
      const lateralFracture =
        (valueNoise(segment * 0.9, band * 1.1, seed + 113) - 0.5) *
        0.055 *
        Math.sin(down * Math.PI);
      front[band].push(
        new THREE.Vector3(
          x + lateralFracture,
          y,
          ridgeDepths[segment] -
            Math.pow(down, 0.74) * (0.74 + ridgeHeight * 0.47) -
            buttress * Math.sin(down * Math.PI) +
            ledge +
            faceNoise,
        ),
      );
      rear[band].push(
        new THREE.Vector3(
          x - lateralFracture * 0.45,
          y,
          ridgeDepths[segment] + Math.pow(down, 0.82) * (0.44 + ridgeHeight * 0.3) - faceNoise * 0.4,
        ),
      );
    }
  }

  const positions: number[] = [];
  const colors: number[] = [];
  const stoneDark = new THREE.Color("#596a74");
  const stoneMid = new THREE.Color("#7e8d96");
  const stoneLight = new THREE.Color("#b4c0c3");
  const snow = new THREE.Color("#edf3f0");
  const lightDirection = new THREE.Vector3(-0.55, 0.78, -0.3).normalize();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const center = new THREE.Vector3();
  const faceColor = new THREE.Color();

  const pushFace = (
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    outward: THREE.Vector3,
  ) => {
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    normal.crossVectors(ab, ac).normalize();
    const second = normal.dot(outward) < 0 ? c : b;
    const third = normal.dot(outward) < 0 ? b : c;
    positions.push(a.x, a.y, a.z, second.x, second.y, second.z, third.x, third.y, third.z);
    ab.subVectors(second, a);
    ac.subVectors(third, a);
    normal.crossVectors(ab, ac).normalize();
    center.copy(a).add(second).add(third).multiplyScalar(1 / 3);
    const height = THREE.MathUtils.clamp(center.y, 0, 1);
    const rockNoise = valueNoise(center.x * 3.7 + height, center.z * 3.7, seed + 41);
    const strata = Math.sin(height * 46 + rockNoise * 5.2 + seed * 0.017) * 0.5 + 0.5;
    const sun = THREE.MathUtils.clamp(normal.dot(lightDirection) * 0.34 + 0.86, 0.68, 1.16);
    const crevice = THREE.MathUtils.smoothstep(rockNoise, 0.13, 0.34);
    faceColor
      .copy(stoneDark)
      .lerp(stoneMid, THREE.MathUtils.clamp(0.24 + height * 0.48 + rockNoise * 0.18, 0, 1))
      .lerp(stoneLight, strata * 0.24 + Math.max(0, normal.y) * 0.13)
      .multiplyScalar(sun * THREE.MathUtils.lerp(0.77, 1, crevice));
    const snowPatch = valueNoise(
      center.x * 7.3 + center.y * 2.1,
      center.z * 7.3 - center.y * 1.7,
      seed + 197,
    );
    const snowSeam = Math.pow(
      Math.max(0, Math.sin(center.x * 8.2 - center.y * 16.5 + seed * 0.031)),
      5,
    );
    const snowAmount =
      THREE.MathUtils.smoothstep(height, 0.68, 0.98) *
      THREE.MathUtils.smoothstep(snowPatch + snowSeam * 0.42, 0.44, 0.76) *
      THREE.MathUtils.clamp(normal.y * 1.55 + 0.12, 0, 1) *
      THREE.MathUtils.lerp(0.3, 0.82, snowSeam);
    faceColor.lerp(snow, snowAmount);
    for (let vertex = 0; vertex < 3; vertex += 1) {
      colors.push(faceColor.r, faceColor.g, faceColor.b);
    }
  };

  const frontOut = new THREE.Vector3(0, 0.25, -1).normalize();
  const rearOut = new THREE.Vector3(0, 0.18, 1).normalize();
  for (let band = 0; band < slopeBands - 1; band += 1) {
    for (let segment = 0; segment < acrossSegments - 1; segment += 1) {
      const next = segment + 1;
      if ((band + segment) % 2 === 0) {
        pushFace(front[band][segment], front[band + 1][segment], front[band][next], frontOut);
        pushFace(front[band][next], front[band + 1][segment], front[band + 1][next], frontOut);
        pushFace(rear[band][segment], rear[band][next], rear[band + 1][segment], rearOut);
        pushFace(rear[band][next], rear[band + 1][next], rear[band + 1][segment], rearOut);
      } else {
        pushFace(front[band][segment], front[band + 1][segment], front[band + 1][next], frontOut);
        pushFace(front[band][segment], front[band + 1][next], front[band][next], frontOut);
        pushFace(rear[band][segment], rear[band][next], rear[band + 1][next], rearOut);
        pushFace(rear[band][segment], rear[band + 1][next], rear[band + 1][segment], rearOut);
      }
    }
  }
  const leftOut = new THREE.Vector3(-1, 0.1, 0).normalize();
  const rightOut = new THREE.Vector3(1, 0.1, 0).normalize();
  for (let band = 0; band < slopeBands - 1; band += 1) {
    pushFace(front[band][0], rear[band][0], front[band + 1][0], leftOut);
    pushFace(front[band + 1][0], rear[band][0], rear[band + 1][0], leftOut);
    const right = acrossSegments - 1;
    pushFace(front[band][right], front[band + 1][right], rear[band][right], rightOut);
    pushFace(front[band + 1][right], rear[band + 1][right], rear[band][right], rightOut);
  }
  for (let segment = 0; segment < acrossSegments - 1; segment += 1) {
    const next = segment + 1;
    pushFace(front[0][segment], front[0][next], rear[0][segment], new THREE.Vector3(0, 1, 0));
    pushFace(front[0][next], rear[0][next], rear[0][segment], new THREE.Vector3(0, 1, 0));
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function AlpineScenicLayers({ settings, flags }: { settings: StudioSettings; flags: SceneFlags }) {
  const layoutKey = [
    settings.seed,
    settings.waterSeed,
    settings.waterPattern,
    settings.islandSize,
    settings.terrainHeight,
    settings.treeBrightness,
    settings.cameraMode,
  ].join("|");
  const field = useMemo(() => {
    const random = seededRandom(settings.seed + 81283);
    const shot = findCompositionShot(settings, false);
    const target = new THREE.Vector2(shot.target.x, shot.target.z);
    const towardCamera = new THREE.Vector2(
      shot.position.x - shot.target.x,
      shot.position.z - shot.target.z,
    ).normalize();
    const towardMountains = towardCamera.clone().multiplyScalar(-1);
    const across = new THREE.Vector2(-towardMountains.y, towardMountains.x);
    const baseY = settings.waterLevel - 4.05;

    const mountainMaterial = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      vertexColors: true,
      emissive: "#4b5d65",
      emissiveIntensity: 0.28,
      metalness: 0,
      roughness: 1,
      flatShading: true,
      fog: false,
      toneMapped: true,
    });
    const mountainCount = 7;
    const mountainGeometries: THREE.BufferGeometry[] = [];
    const mountainPieces: THREE.Mesh[] = [];
    const dummy = new THREE.Object3D();
    const mountainRotation =
      -Math.atan2(towardMountains.y, towardMountains.x) + Math.PI / 2;
    const placeMountainPiece = (
      pieceSeed: number,
      x: number,
      z: number,
      width: number,
      height: number,
      depth: number,
      rotationOffset: number,
    ) => {
      const geometry = buildAlpineMountainGeometry(pieceSeed);
      const mesh = new THREE.Mesh(geometry, mountainMaterial);
      mesh.position.set(x, baseY, z);
      mesh.rotation.y = mountainRotation + rotationOffset;
      mesh.scale.set(width, height, depth);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mountainGeometries.push(geometry);
      mountainPieces.push(mesh);
    };
    for (let index = 0; index < mountainCount; index += 1) {
      const centered = index - (mountainCount - 1) / 2;
      const centrality = 1 - Math.min(1, Math.abs(centered) / 3.5);
      const acrossDistance = centered * 3.55 + (random() - 0.5) * 0.72;
      const depthDistance = 20.4 + random() * 3.1 + (centered + 3) * 0.3;
      const descendingBias = THREE.MathUtils.lerp(1.08, 0.7, index / (mountainCount - 1));
      const height = (3.15 + random() * 0.72 + centrality * 0.82) * descendingBias;
      const width = 3.7 + random() * 0.78 + centrality * 0.62;
      const depth = 2.3 + random() * 0.72;
      const x = target.x + towardMountains.x * depthDistance + across.x * acrossDistance;
      const z = target.y + towardMountains.y * depthDistance + across.y * acrossDistance;
      placeMountainPiece(
        settings.seed + 9011 + index * 131,
        x,
        z,
        width,
        height,
        depth,
        (random() - 0.5) * 0.22,
      );

      if (Math.abs(centered) <= 2 && index % 2 === 1) {
        const shoulderSide = index % 4 === 0 ? -1 : 1;
        const shoulderAcross = acrossDistance + shoulderSide * width * (0.44 + random() * 0.12);
        const shoulderDepth = depthDistance - 0.28 - random() * 0.45;
        placeMountainPiece(
          settings.seed + 12647 + index * 173,
          target.x + towardMountains.x * shoulderDepth + across.x * shoulderAcross,
          target.y + towardMountains.y * shoulderDepth + across.y * shoulderAcross,
          width * (0.46 + random() * 0.09),
          height * (0.42 + random() * 0.08),
          depth * (0.58 + random() * 0.14),
          shoulderSide * (0.12 + random() * 0.12),
        );
      }
    }

    const trunkGeometry = new THREE.CylinderGeometry(0.11, 0.16, 1, 6, 1);
    const tierGeometry = new THREE.ConeGeometry(1, 1, 7, 1, false);
    const trunkMaterial = new THREE.MeshStandardMaterial({
      color: "#4c3e32",
      roughness: 1,
      flatShading: true,
    });
    const evergreenMaterial = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      emissive: "#376348",
      emissiveIntensity: 0.48,
      roughness: 1,
      metalness: 0,
      vertexColors: true,
      flatShading: true,
    });
    const beltCount = 48;
    const foregroundCount = 8;
    const treeCount = beltCount + foregroundCount;
    const trunks = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, treeCount);
    const treeTiers = Array.from(
      { length: 3 },
      () => new THREE.InstancedMesh(tierGeometry, evergreenMaterial, treeCount),
    );
    const deepGreen = new THREE.Color("#23523c");
    const midGreen = new THREE.Color("#4c7850");
    const sunGreen = new THREE.Color("#86a66e");
    const placeTree = (
      index: number,
      x: number,
      z: number,
      height: number,
      width: number,
      tone: number,
    ) => {
      const y = Math.max(settings.waterLevel + 0.04, terrainHeightAt(x, z, settings));
      const trunkHeight = height * 0.42;
      dummy.position.set(x, y + trunkHeight * 0.5, z);
      dummy.rotation.set(0, tone * Math.PI * 2, 0);
      dummy.scale.set(width * 0.09, trunkHeight, width * 0.09);
      dummy.updateMatrix();
      trunks.setMatrixAt(index, dummy.matrix);
      treeTiers.forEach((mesh, tier) => {
        const t = tier / 2;
        dummy.position.set(x, y + height * (0.34 + t * 0.24), z);
        dummy.rotation.set(0, tone * Math.PI * 2 + tier * 0.41, 0);
        dummy.scale.set(
          width * (1 - t * 0.54),
          height * (0.36 - t * 0.055),
          width * (0.94 + tone * 0.08) * (1 - t * 0.54),
        );
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
        mesh.setColorAt(
          index,
          deepGreen.clone().lerp(tier === 2 ? sunGreen : midGreen, 0.28 + t * 0.4 + tone * 0.08),
        );
      });
    };

    for (let index = 0; index < beltCount; index += 1) {
      const t = index / Math.max(1, beltCount - 1);
      const acrossDistance = THREE.MathUtils.lerp(-9.2, 9.2, t) + (random() - 0.5) * 0.85;
      const depthDistance = 5.9 + (random() - 0.5) * 1.5 + Math.sin(t * Math.PI * 5) * 0.24;
      const x = target.x + towardMountains.x * depthDistance + across.x * acrossDistance;
      const z = target.y + towardMountains.y * depthDistance + across.y * acrossDistance;
      const height = 1.2 + random() * 1.05;
      placeTree(index, x, z, height, height * (0.25 + random() * 0.045), random());
    }
    for (let index = 0; index < foregroundCount; index += 1) {
      const side = index % 2 === 0 ? -1 : 1;
      const row = Math.floor(index / 2);
      const cameraDistance = 2.15 + row * 0.34 + random() * 0.3;
      const acrossDistance = side * (4.15 + row * 0.42 + random() * 0.44);
      const x = target.x + towardCamera.x * cameraDistance + across.x * acrossDistance;
      const z = target.y + towardCamera.y * cameraDistance + across.y * acrossDistance;
      const height = 1.7 + random() * 0.86;
      placeTree(
        beltCount + index,
        x,
        z,
        height,
        height * (0.27 + random() * 0.055),
        random(),
      );
    }
    trunks.instanceMatrix.needsUpdate = true;
    trunks.castShadow = flags.foliageShadows;
    trunks.receiveShadow = true;
    treeTiers.forEach((mesh) => {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = flags.foliageShadows;
      mesh.receiveShadow = false;
    });

    const rockGeometry = new THREE.DodecahedronGeometry(1, 0);
    const rockMaterial = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      emissive: "#525a55",
      emissiveIntensity: 0.48,
      roughness: 1,
      metalness: 0,
      vertexColors: true,
      flatShading: true,
    });
    const rockCount = 30;
    const rocks = new THREE.InstancedMesh(rockGeometry, rockMaterial, rockCount);
    const rockDark = new THREE.Color("#58615c");
    const rockLight = new THREE.Color("#909890");
    for (let index = 0; index < rockCount; index += 1) {
      const side = index % 2 === 0 ? -1 : 1;
      const cameraDistance = 3.2 + random() * 3.5;
      const acrossDistance = side * (2.7 + random() * 3.1);
      const x = target.x + towardCamera.x * cameraDistance + across.x * acrossDistance;
      const z = target.y + towardCamera.y * cameraDistance + across.y * acrossDistance;
      const scale = 0.22 + random() * 0.54;
      const y = terrainHeightAt(x, z, settings) + scale * 0.38;
      dummy.position.set(x, y, z);
      dummy.rotation.set(random() * 0.46, random() * Math.PI * 2, random() * 0.35);
      dummy.scale.set(scale * (1.1 + random() * 0.75), scale * (0.58 + random() * 0.48), scale);
      dummy.updateMatrix();
      rocks.setMatrixAt(index, dummy.matrix);
      rocks.setColorAt(index, rockDark.clone().lerp(rockLight, random() * 0.72));
    }
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    rocks.castShadow = flags.foliageShadows;
    rocks.receiveShadow = true;

    return {
      mountainGeometries,
      mountainMaterial,
      mountainPieces,
      trunkGeometry,
      trunkMaterial,
      trunks,
      tierGeometry,
      evergreenMaterial,
      treeTiers,
      rockGeometry,
      rockMaterial,
      rocks,
    };
  }, [flags.foliageShadows, layoutKey]);

  useEffect(() => () => {
    field.mountainGeometries.forEach((geometry) => geometry.dispose());
    field.mountainMaterial.dispose();
    field.trunkGeometry.dispose();
    field.trunkMaterial.dispose();
    field.tierGeometry.dispose();
    field.evergreenMaterial.dispose();
    field.rockGeometry.dispose();
    field.rockMaterial.dispose();
  }, [field]);

  return (
    <group name="Alpine Serenity scenic layers">
      {field.mountainPieces.map((mesh, index) => <primitive key={`mountain-${index}`} object={mesh} />)}
      <primitive object={field.trunks} />
      {field.treeTiers.map((mesh, index) => <primitive key={index} object={mesh} />)}
      <primitive object={field.rocks} />
    </group>
  );
}

function buildRootSegments(settings: StudioSettings) {
  const random = seededRandom(settings.seed + 10903);
  const segments: TreeSegment[] = [];
  buildTreePlacements(settings).forEach((tree) => {
    const rootCount = Math.max(2, Math.round(settings.treeRootCount));
    for (let root = 0; root < rootCount; root += 1) {
      const angle = (root / rootCount) * Math.PI * 2 + (random() - 0.5) * 0.46;
      const totalLength = settings.treeRootSpread
        * settings.foliageScale
        * tree.scale
        * (0.72 + random() * 0.48);
      let start = new THREE.Vector3(tree.x, tree.y + 0.035, tree.z);
      for (let step = 1; step <= 3; step += 1) {
        const distance = (totalLength * step) / 3;
        const x = tree.x + Math.cos(angle + Math.sin(step + tree.tone * 8) * 0.1) * distance;
        const z = tree.z + Math.sin(angle + Math.cos(step + tree.tone * 8) * 0.1) * distance;
        const ground = terrainHeightAt(x, z, settings);
        if (ground < settings.waterLevel - 0.05) break;
        const end = new THREE.Vector3(x, ground + Math.max(0.008, 0.035 - step * 0.007), z);
        segments.push({
          start,
          end,
          radius: (0.045 - step * 0.008) * settings.treeGirth * tree.scale,
        });
        start = end;
      }
    }
  });
  return segments;
}

function TreeRoots({ settings, flags }: { settings: StudioSettings; flags: SceneFlags }) {
  const layoutKey = treeLayoutKey(settings);
  const field = useMemo(() => {
    const segments = buildRootSegments(settings);
    const geometry = new THREE.CylinderGeometry(1, 1.14, 1, 6, 1);
    const material = new THREE.MeshStandardMaterial({
      color: settings.biome === "Twilight" ? "#3c3436" : "#6b503b",
      roughness: 1,
      flatShading: true,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, segments.length));
    const dummy = new THREE.Object3D();
    const up = new THREE.Vector3(0, 1, 0);
    segments.forEach((segment, index) => {
      const delta = segment.end.clone().sub(segment.start);
      const length = delta.length();
      dummy.position.copy(segment.start).add(segment.end).multiplyScalar(0.5);
      dummy.quaternion.setFromUnitVectors(up, delta.normalize());
      dummy.scale.set(segment.radius, length, segment.radius);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    });
    mesh.count = segments.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = flags.foliageShadows;
    mesh.receiveShadow = true;
    return { geometry, material, mesh };
  }, [flags.foliageShadows, layoutKey, settings.biome]);
  useEffect(
    () => () => {
      field.geometry.dispose();
      field.material.dispose();
    },
    [field],
  );
  return <primitive object={field.mesh} />;
}

function Shrubs({ settings, flags }: { settings: StudioSettings; flags: SceneFlags }) {
  const foliage = foliageColorsFor(settings);
  const layoutKey = [
    terrainShapeKey(settings),
    settings.waterLevel,
    settings.shrubDensity,
    settings.foliageRings,
    settings.foliageScale,
    settings.foliageSpread,
    settings.treeVariation,
    settings.foliagePalette,
    settings.structureStyle,
    settings.structureSeedOffset,
    settings.structureDensity,
    settings.structureScale,
    settings.structureVariation,
  ].join("|");
  const field = useMemo(() => {
    const shrubCount = Math.round(settings.shrubDensity * 34);
    const lobeCount = shrubCount * 3;
    const geometry = new THREE.IcosahedronGeometry(1, 1);
    const material = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      vertexColors: true,
      roughness: 0.96,
      flatShading: true,
      emissive: foliage.dark,
      emissiveIntensity: 0.08,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, lobeCount));
    const random = seededRandom(settings.seed + 13337);
    const dummy = new THREE.Object3D();
    const span = settings.terrainStyle === "Infinite Terrain" ? settings.infiniteChunkSize * 2.55 : 15.4;
    let placed = 0;
    let attempts = 0;
    while (placed < shrubCount && attempts < shrubCount * 50) {
      attempts += 1;
      const ring = Math.floor(random() * Math.max(1, Math.round(settings.foliageRings)));
      const angle = random() * Math.PI * 2;
      const radius = span * (0.24 + ring * 0.075 + random() * 0.18) * settings.foliageSpread;
      const x = Math.cos(angle) * radius + (random() - 0.5) * 1.2;
      const z = Math.sin(angle) * radius + (random() - 0.5) * 1.2;
      const y = terrainHeightAt(x, z, settings);
      if (y < settings.waterLevel + 0.08) continue;
      if (structureClearanceAt(x, z, settings) > 0.08) continue;
      const baseSize = (0.18 + random() * 0.16)
        * settings.foliageScale
        * (1 + (random() - 0.5) * settings.treeVariation);
      for (let lobe = 0; lobe < 3; lobe += 1) {
        const index = placed * 3 + lobe;
        const lobeAngle = angle + (lobe / 3) * Math.PI * 2;
        dummy.position.set(
          x + Math.cos(lobeAngle) * baseSize * 0.48,
          y + baseSize * (0.6 + (lobe === 0 ? 0.18 : 0)),
          z + Math.sin(lobeAngle) * baseSize * 0.48,
        );
        dummy.rotation.set(random() * 0.3, random() * Math.PI, random() * 0.2);
        dummy.scale.set(baseSize, baseSize * (0.72 + random() * 0.3), baseSize);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
        mesh.setColorAt(
          index,
          new THREE.Color(lobe === 0 ? foliage.light : foliage.mid).lerp(
            new THREE.Color(foliage.dark),
            random() * 0.42,
          ),
        );
      }
      placed += 1;
    }
    mesh.count = placed * 3;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = flags.foliageShadows;
    mesh.receiveShadow = true;
    return { geometry, material, mesh };
  }, [flags.foliageShadows, foliage.dark, foliage.light, foliage.mid, layoutKey]);
  useEffect(
    () => () => {
      field.geometry.dispose();
      field.material.dispose();
    },
    [field],
  );
  return <primitive object={field.mesh} />;
}

function OuterGrass({ settings }: { settings: StudioSettings }) {
  const layoutKey = [
    terrainShapeKey(settings),
    settings.waterLevel,
    settings.foliageScale,
    settings.foliageSpread,
    settings.outerGrassTint,
    settings.grassTopColor,
  ].join("|");
  const field = useMemo(() => {
    const count = 240;
    const geometry = new THREE.ConeGeometry(0.07, 0.32, 3, 1, false);
    geometry.translate(0, 0.16, 0);
    const tint = new THREE.Color(settings.grassTopColor).multiply(
      new THREE.Color(settings.outerGrassTint),
    );
    const material = new THREE.MeshStandardMaterial({
      color: tint,
      roughness: 0.96,
      flatShading: true,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    const random = seededRandom(settings.seed + 15541);
    const dummy = new THREE.Object3D();
    const radiusBase = settings.terrainStyle === "Infinite Terrain"
      ? settings.infiniteChunkSize * 0.9
      : settings.islandSize * 0.73;
    let placed = 0;
    let attempts = 0;
    while (placed < count && attempts < count * 12) {
      attempts += 1;
      const angle = random() * Math.PI * 2;
      const radius = radiusBase * settings.foliageSpread * (0.78 + random() * 0.28);
      const x = Math.cos(angle) * radius + (random() - 0.5) * 0.5;
      const z = Math.sin(angle) * radius + (random() - 0.5) * 0.5;
      const y = terrainHeightAt(x, z, settings);
      if (y < settings.waterLevel + 0.04) continue;
      const scale = settings.foliageScale * (0.58 + random() * 0.8);
      dummy.position.set(x, y + 0.008, z);
      dummy.rotation.set((random() - 0.5) * 0.15, random() * Math.PI * 2, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(placed, dummy.matrix);
      placed += 1;
    }
    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.receiveShadow = true;
    return { geometry, material, mesh };
  }, [layoutKey]);
  useEffect(
    () => () => {
      field.geometry.dispose();
      field.material.dispose();
    },
    [field],
  );
  return <primitive object={field.mesh} />;
}

const FLOWER_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uWindStrength;
  uniform float uWindSpeed;
  uniform float uWindFrequency;
  uniform float uWindTurbulence;
  uniform float uWindLean;
  uniform vec2 uWindDirection;
  uniform float uBend;
  uniform float uBendFrequency;
  varying vec2 vFlowerUv;
  void main() {
    vFlowerUv = uv;
    vec3 transformed = position;
    vec3 worldBase = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    float heightMask = transformed.y * transformed.y;
    float primary = sin(dot(worldBase.xz, uWindDirection) * uWindFrequency + uTime * uWindSpeed);
    float secondary = sin(dot(worldBase.xz, uWindDirection) * uWindFrequency * 2.6 + uTime * uWindSpeed * 1.8 + 1.3) * 0.35;
    vec2 perpendicular = vec2(-uWindDirection.y, uWindDirection.x);
    float turbulence = sin(dot(worldBase.xz, perpendicular) * uWindFrequency * 1.9 + uTime * uWindSpeed * 0.7 + 2.6) * uWindTurbulence;
    mat3 instanceRotation = mat3(
      normalize(vec3(instanceMatrix[0])),
      normalize(vec3(instanceMatrix[1])),
      normalize(vec3(instanceMatrix[2]))
    );
    vec3 localWind = transpose(instanceRotation) * vec3(uWindDirection.x, 0.0, uWindDirection.y);
    transformed += localWind * ((primary + secondary + turbulence) * uWindStrength * heightMask + uWindLean * heightMask);
    transformed.x += sin(transformed.y * uBendFrequency + uTime * uWindSpeed * 0.4 + worldBase.x * 0.7) * uBend * heightMask;
    vec4 worldPosition = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const FLOWER_FRAGMENT = /* glsl */ `
  uniform sampler2D uFlowerMask;
  uniform sampler2D uFlowerRGB;
  uniform sampler2D uFlowerGradient;
  uniform vec3 uColorR;
  uniform vec3 uColorG;
  uniform vec3 uColorB;
  uniform vec3 uStemColor;
  uniform vec3 uGrassColor;
  uniform float uBrightness;
  varying vec2 vFlowerUv;
  void main() {
    if (texture2D(uFlowerMask, vFlowerUv).r < 0.5) discard;
    float gradient = smoothstep(0.0, 0.7, texture2D(uFlowerGradient, vFlowerUv).r);
    vec3 zones = texture2D(uFlowerRGB, vFlowerUv).rgb;
    float isR = max(0.0, zones.r - max(zones.g, zones.b));
    float isG = max(0.0, zones.g - max(zones.r, zones.b));
    float isB = max(0.0, zones.b - max(zones.r, zones.g));
    float isNeutral = min(zones.r, min(zones.g, zones.b));
    float total = isR + isG + isB + isNeutral;
    vec3 flowerColor = total < 0.01
      ? uStemColor
      : (isR * uColorR + isG * uColorG + isB * uColorB + isNeutral * uStemColor) / total;
    vec3 color = mix(uGrassColor, flowerColor, gradient) * uBrightness;
    gl_FragColor = vec4(color, 1.0);
  }
`;

const FLOWER_DEPTH_FRAGMENT = /* glsl */ `
  #include <packing>
  uniform sampler2D uFlowerMask;
  varying vec2 vFlowerUv;
  void main() {
    if (texture2D(uFlowerMask, vFlowerUv).r < 0.5) discard;
    gl_FragColor = packDepthToRGBA(gl_FragCoord.z);
  }
`;

function Flowers({ settings, flags }: { settings: StudioSettings; flags: SceneFlags }) {
  const elapsed = useRef(0);
  const textures = useTexture([...CORTIZ_FLOWER_TEXTURES]) as THREE.Texture[];
  useEffect(() => {
    textures.forEach((texture) => {
      texture.colorSpace = THREE.NoColorSpace;
      texture.wrapS = THREE.ClampToEdgeWrapping;
      texture.wrapT = THREE.ClampToEdgeWrapping;
      texture.needsUpdate = true;
    });
  }, [textures]);
  const layoutKey = [
    dirtShapeKey(settings),
    settings.waterLevel,
    settings.flowerDensity,
    settings.flowerMaxCount,
    settings.flowerMix,
    settings.flowerSize,
    settings.flowerDirtMax,
    settings.structureStyle,
    settings.structureSeedOffset,
    settings.structureDensity,
    settings.structureScale,
    settings.structureVariation,
    ecologyPaintSignature(settings, "Flowers"),
  ].join("|");
  const field = useMemo(() => {
    const estimatedLandArea = settings.terrainStyle === "Infinite Terrain"
      ? settings.infiniteChunkSize * settings.infiniteChunkSize * 5.4
      : 182;
    const count = Math.round(Math.min(
      Math.max(1, Math.round(settings.flowerMaxCount)),
      Math.max(0, Math.round(settings.flowerDensity * estimatedLandArea)),
    ) * 0.58);
    const painted = paintedEcologyCandidates(settings, "Flowers");
    const geometry = new THREE.PlaneGeometry(1, 1);
    geometry.translate(0, 0.5, 0);
    const makeUniforms = (offset: number) => ({
      uTime: { value: 0 },
      uWindStrength: { value: settings.flowerWindStrength },
      uWindSpeed: { value: settings.flowerWindSpeed },
      uWindFrequency: { value: settings.flowerWindFrequency },
      uWindTurbulence: { value: settings.flowerWindTurbulence },
      uWindLean: { value: settings.flowerWindLean },
      uWindDirection: {
        value: new THREE.Vector2(
          Math.cos(settings.grassWindDirection),
          Math.sin(settings.grassWindDirection),
        ),
      },
      uBend: { value: settings.flowerBend },
      uBendFrequency: { value: settings.flowerBendFrequency },
      uFlowerMask: { value: textures[offset] },
      uFlowerRGB: { value: textures[offset + 1] },
      uFlowerGradient: { value: textures[offset + 2] },
      uColorR: { value: new THREE.Color(settings.flowerColorA) },
      uColorG: { value: new THREE.Color(settings.flowerColorB) },
      uColorB: { value: new THREE.Color(settings.flowerColorC) },
      uStemColor: { value: new THREE.Color(settings.flowerStemColor) },
      uGrassColor: { value: new THREE.Color(settings.grassBottomColor) },
      uBrightness: { value: settings.flowerBrightness },
    });
    const uniformsA = makeUniforms(0);
    const uniformsB = makeUniforms(3);
    const makeMaterial = (uniforms: typeof uniformsA, depth = false) => new THREE.ShaderMaterial({
      vertexShader: FLOWER_VERTEX,
      fragmentShader: depth ? FLOWER_DEPTH_FRAGMENT : FLOWER_FRAGMENT,
      uniforms,
      side: THREE.DoubleSide,
    });
    const materials = [makeMaterial(uniformsA), makeMaterial(uniformsB)];
    const depthMaterials = [makeMaterial(uniformsA, true), makeMaterial(uniformsB, true)];
    const meshes = materials.map((material, index) => {
      const mesh = new THREE.InstancedMesh(
        geometry,
        material,
        Math.max(1, (count + painted.length) * 2),
      );
      mesh.customDepthMaterial = depthMaterials[index];
      mesh.castShadow = flags.foliageShadows;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      return mesh;
    });
    const random = seededRandom(settings.seed + 11939);
    const compositionPlan = compositionPlanFor(settings);
    const dummy = new THREE.Object3D();
    const placed = [0, 0];
    const placeFlower = (
      x: number,
      z: number,
      patchIndex: number,
      manual: boolean,
      candidate?: (typeof painted)[number],
    ) => {
      const composition = compositionMasksAt(x, z, settings);
      const y = terrainHeightAt(x, z, settings);
      if (y < settings.waterLevel + 0.1) return false;
      if (composition.water > 0.03 || composition.path > (manual ? 0.72 : 0.32)) return false;
      if (structureClearanceAt(x, z, settings) > 0.08) return false;
      if (!manual && composition.flowers < 0.16) return false;
      if (!manual && groundDirtAt(x, z, settings) > settings.flowerDirtMax) return false;
      if (ecologyEraseInfluenceAt(x, z, settings, "Flowers") > 0.28) return false;
      const rotation = candidate?.rotation ?? random() * Math.PI * 2;
      const size = settings.flowerSize * (candidate?.scale ?? (0.78 + random() * 0.48));
      const variant = manual
        ? ((candidate?.tone ?? 0) < settings.flowerMix ? 1 : 0)
        : patchIndex % 2 === 0
          ? (random() < 0.78 ? 0 : 1)
          : (random() < 0.28 ? 0 : 1);
      const slot = placed[variant];
      const mesh = meshes[variant];
      dummy.position.set(x, y + 0.005, z);
      dummy.rotation.set(0, rotation, 0);
      dummy.scale.set(size, size * 1.35, size);
      dummy.updateMatrix();
      mesh.setMatrixAt(slot * 2, dummy.matrix);
      dummy.rotation.set(0, rotation + Math.PI * 0.5, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(slot * 2 + 1, dummy.matrix);
      placed[variant] += 1;
      return true;
    };

    painted.forEach((candidate, index) => {
      placeFlower(candidate.x, candidate.z, index, true, candidate);
    });
    let attempts = 0;
    let generated = 0;
    while (generated < count && attempts < Math.max(1, count) * 20) {
      attempts += 1;
      const patchIndex = generated % compositionPlan.flowerPatches.length;
      const patch = compositionPlan.flowerPatches[patchIndex];
      const angle = random() * Math.PI * 2;
      const radius = Math.sqrt(random()) * patch.radius;
      const x = patch.x + Math.cos(angle) * radius;
      const z = patch.z + Math.sin(angle) * radius;
      if (placeFlower(x, z, patchIndex, false)) generated += 1;
    }
    meshes.forEach((mesh, index) => {
      mesh.count = placed[index] * 2;
      mesh.instanceMatrix.needsUpdate = true;
    });
    return { meshes, geometry, materials, depthMaterials, uniforms: [uniformsA, uniformsB] };
  }, [flags.foliageShadows, layoutKey, textures]);

  useEffect(() => {
    field.meshes.forEach((mesh) => {
      mesh.castShadow = flags.foliageShadows;
    });
    field.uniforms.forEach((uniforms) => {
      uniforms.uWindStrength.value = flags.sway ? settings.flowerWindStrength : 0;
      uniforms.uWindSpeed.value = settings.flowerWindSpeed;
      uniforms.uWindFrequency.value = settings.flowerWindFrequency;
      uniforms.uWindTurbulence.value = settings.flowerWindTurbulence;
      uniforms.uWindLean.value = settings.flowerWindLean;
      uniforms.uWindDirection.value.set(
        Math.cos(settings.grassWindDirection),
        Math.sin(settings.grassWindDirection),
      );
      uniforms.uBend.value = settings.flowerBend;
      uniforms.uBendFrequency.value = settings.flowerBendFrequency;
      uniforms.uColorR.value.set(settings.flowerColorA);
      uniforms.uColorG.value.set(settings.flowerColorB);
      uniforms.uColorB.value.set(settings.flowerColorC);
      uniforms.uStemColor.value.set(settings.flowerStemColor);
      uniforms.uGrassColor.value.set(settings.grassBottomColor);
      const nightFlowers = settings.timeOfDay < 6.25 || settings.timeOfDay >= 18.5;
      uniforms.uBrightness.value = settings.flowerBrightness * (nightFlowers ? 0.38 : 0.92);
    });
  }, [field, flags.foliageShadows, flags.sway, settings]);

  useFrame((_, delta) => {
    if (!settings.paused) elapsed.current += delta;
    field.uniforms.forEach((uniforms) => {
      uniforms.uTime.value = elapsed.current;
    });
  });

  useEffect(
    () => () => {
      field.geometry.dispose();
      field.materials.forEach((material) => material.dispose());
      field.depthMaterials.forEach((material) => material.dispose());
    },
    [field],
  );
  return (
    <group>
      {field.meshes.map((mesh, index) => <primitive key={index} object={mesh} />)}
    </group>
  );
}

interface CortizRockPrototype {
  geometry: THREE.BufferGeometry;
  map: THREE.Texture | null;
  roughness: number;
  metalness: number;
}

function extractCortizRockPrototypes(scene: THREE.Group): CortizRockPrototype[] {
  scene.updateMatrixWorld(true);
  const prototypes = new Map<number, CortizRockPrototype>();
  scene.traverse((object) => {
    if (!(object as THREE.Mesh).isMesh) return;
    const mesh = object as THREE.Mesh;
    const sourceMaterial = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    if (sourceMaterial.name !== "RocksStylized_M") return;
    const key = (mesh.geometry.attributes.position as THREE.BufferAttribute).count;
    if (prototypes.has(key)) return;
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox!;
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const normalization = 1 / Math.max(size.x, size.y, size.z, 0.001);
    geometry.translate(-center.x, -bounds.min.y, -center.z);
    geometry.scale(normalization, normalization, normalization);
    geometry.computeVertexNormals();
    prototypes.set(key, {
      geometry,
      map: sourceMaterial.map,
      roughness: sourceMaterial.roughness,
      metalness: sourceMaterial.metalness,
    });
  });
  return Array.from(prototypes.values());
}

function Rocks({ settings }: { settings: StudioSettings }) {
  const { scene } = useGLTF(CORTIZ_GRASS_SCENE_URL);
  const prototypes = useMemo(() => extractCortizRockPrototypes(scene), [scene]);
  const layoutKey = [
    terrainShapeKey(settings),
    settings.waterLevel,
    settings.rockCount,
    settings.rockScale,
    settings.rockVariation,
    settings.rockTint,
    settings.rockAccent,
    settings.stylizedMaterialOverride,
    settings.stylizedRoughness,
    settings.stylizedMetalness,
    settings.stylizedEnvIntensity,
    settings.stylizedFlatShading,
    settings.structureStyle,
    settings.structureSeedOffset,
    settings.structureDensity,
    settings.structureScale,
    settings.structureVariation,
  ].join("|");
  const field = useMemo(() => {
    const rocks = buildRockData(settings);
    const material = new THREE.MeshStandardMaterial({
      map:
        settings.grassRenderMode === "Cortiz Fidelity"
          ? null
          : prototypes[0]?.map ?? null,
      color: "#ffffff",
      roughness: settings.stylizedMaterialOverride
        ? settings.stylizedRoughness
        : prototypes[0]?.roughness ?? 1,
      metalness: settings.stylizedMaterialOverride
        ? settings.stylizedMetalness
        : prototypes[0]?.metalness ?? 0,
      envMapIntensity: settings.stylizedEnvIntensity,
      flatShading: settings.stylizedMaterialOverride && settings.stylizedFlatShading,
      vertexColors: true,
      emissive:
        settings.grassRenderMode === "Cortiz Fidelity"
          ? new THREE.Color(settings.rockTint).multiplyScalar(settings.biome === "Alpine" ? 0.42 : 0.08)
          : new THREE.Color("#000000"),
      emissiveIntensity: settings.biome === "Alpine" ? 1.15 : 1,
    });
    const base = new THREE.Color(settings.rockTint);
    const accent = new THREE.Color(settings.rockAccent);
    const meshes = prototypes.map((prototype, prototypeIndex) => {
      const variantRocks = rocks.filter((_, index) => index % prototypes.length === prototypeIndex);
      const mesh = new THREE.InstancedMesh(prototype.geometry, material, Math.max(1, variantRocks.length));
      const dummy = new THREE.Object3D();
      variantRocks.forEach((rock, index) => {
        dummy.position.set(rock.x, rock.y, rock.z);
        dummy.rotation.set(rock.rotationX, rock.rotationY, rock.rotationZ);
        dummy.scale.set(rock.scaleX, rock.scaleY, rock.scaleZ);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
        mesh.setColorAt(index, base.clone().lerp(accent, (index % 4) * 0.12 + prototypeIndex * 0.08));
      });
      mesh.count = variantRocks.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    });
    return { meshes, material };
  }, [layoutKey, prototypes]);

  useEffect(() => () => {
    prototypes.forEach((prototype) => prototype.geometry.dispose());
  }, [prototypes]);
  useEffect(() => () => field.material.dispose(), [field]);
  return (
    <group>
      {field.meshes.map((mesh, index) => <primitive key={index} object={mesh} />)}
    </group>
  );
}

function CloudLayer({ settings, flags }: { settings: StudioSettings; flags: SceneFlags }) {
  const elapsedRef = useRef(0);
  const field = useMemo(() => {
    const count = Math.max(4, settings.cloudLayers * 3);
    const geometry = new THREE.IcosahedronGeometry(1, 1);
    const material = new THREE.MeshStandardMaterial({
      color: flags.cloudMask ? "#ffffff" : settings.cloudTopColor,
      transparent: true,
      opacity: settings.cloudOpacity * 0.2,
      roughness: 1,
      depthWrite: false,
      emissive: settings.cloudBottomColor,
      emissiveIntensity: settings.cloudRim * 0.16,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    const random = seededRandom(settings.seed + 30103);
    const dummy = new THREE.Object3D();
    for (let index = 0; index < count; index += 1) {
      const ring = 18 + random() * 14;
      const angle = random() * Math.PI * 2;
      dummy.position.set(
        Math.cos(angle) * ring,
        21 + settings.cloudHeight * 8 + (index % settings.cloudLayers) * settings.cloudSpacing * 5,
        Math.sin(angle) * ring,
      );
      dummy.rotation.set(random(), random(), random());
      const scale = 0.55 + settings.cloudScale * 2.2 + random() * 0.9;
      dummy.scale.set(scale * (1.5 + random()), scale * 0.5, scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    return { mesh, geometry, material };
  }, [flags.cloudMask, settings]);

  useFrame((_, delta) => {
    if (!settings.paused) elapsedRef.current += delta;
    field.mesh.rotation.y = elapsedRef.current * 0.006 * (0.4 + settings.fogSpeed);
  });

  useEffect(
    () => () => {
      field.geometry.dispose();
      field.material.dispose();
    },
    [field],
  );

  return <primitive object={field.mesh} />;
}

function BirdFlock({ settings }: { settings: StudioSettings }) {
  const group = useRef<THREE.Group>(null);
  const birds = useMemo(() => {
    const random = seededRandom(settings.seed + 4021);
    return Array.from({ length: 9 }, (_, index) => ({
      position: new THREE.Vector3(
        (random() - 0.5) * 9,
        4.5 + settings.birdHeight * 8 + random() * 1.8,
        (random() - 0.5) * 9,
      ),
      scale: 0.42 + random() * 0.42,
      phase: index * 0.7 + random(),
    }));
  }, [settings.birdHeight, settings.seed]);

  useFrame(({ clock }) => {
    if (!group.current || settings.paused) return;
    group.current.rotation.y = clock.getElapsedTime() * 0.055;
  });

  return (
    <group ref={group}>
      {birds.map((bird, index) => (
        <group key={index} position={bird.position} scale={bird.scale} rotation-y={bird.phase}>
          <mesh rotation-z={0.38} position-x={-0.07}>
            <coneGeometry args={[0.05, 0.26, 3]} />
            <meshBasicMaterial color="#55716b" side={THREE.DoubleSide} />
          </mesh>
          <mesh rotation-z={-0.38} position-x={0.07}>
            <coneGeometry args={[0.05, 0.26, 3]} />
            <meshBasicMaterial color="#55716b" side={THREE.DoubleSide} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Comet({ settings }: { settings: StudioSettings }) {
  const comet = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!comet.current || settings.paused) return;
    const time = clock.getElapsedTime() * 0.08;
    comet.current.position.x = ((time % 1) - 0.5) * 34;
    comet.current.position.y = 12 + Math.sin(time * Math.PI * 2) * 1.2;
  });
  return (
    <group ref={comet} position={[-17, 12, -16]} rotation-z={-0.32}>
      <mesh rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[0.018, 0.12, 4.5, 8]} />
        <meshBasicMaterial color="#d9edff" transparent opacity={0.45} />
      </mesh>
      <mesh position-x={2.2}>
        <sphereGeometry args={[0.12, 12, 12]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
    </group>
  );
}

function CelestialBody({
  position,
  color,
  size,
  opacity,
}: {
  position: [number, number, number];
  color: string;
  size: number;
  opacity: number;
}) {
  return (
    <group position={position}>
      <mesh>
        <sphereGeometry args={[size, 24, 24]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={opacity}
          toneMapped={false}
          depthWrite={false}
        />
      </mesh>
      <mesh scale={1.8}>
        <sphereGeometry args={[size, 20, 20]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={opacity * 0.08}
          toneMapped={false}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

const FIDELITY_SKY_VERTEX = `
  varying vec3 vSkyDirection;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vSkyDirection = normalize(world.xyz - cameraPosition);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FIDELITY_SKY_FRAGMENT = `
  uniform float uTime;
  uniform vec3 uSkyLow;
  uniform vec3 uSkyHigh;
  uniform vec3 uCloudCore;
  uniform vec3 uCloudEdge;
  uniform vec3 uCloudRim;
  uniform float uCloudOpacity;
  uniform float uCloudScale;
  uniform float uCloudCoverage;
  uniform float uStarStrength;
  uniform vec3 uCelestialDirection;
  uniform vec3 uCelestialColor;
  uniform vec3 uCelestialGlowColor;
  uniform vec3 uFogColor;
  uniform float uHazeStrength;
  varying vec3 vSkyDirection;

  float skyHash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float skyNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(
        mix(skyHash(i), skyHash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(skyHash(i + vec3(0.0, 1.0, 0.0)), skyHash(i + vec3(1.0, 1.0, 0.0)), f.x),
        f.y
      ),
      mix(
        mix(skyHash(i + vec3(0.0, 0.0, 1.0)), skyHash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(skyHash(i + vec3(0.0, 1.0, 1.0)), skyHash(i + vec3(1.0, 1.0, 1.0)), f.x),
        f.y
      ),
      f.z
    );
  }

  float skyFbm(vec3 p) {
    float value = 0.0;
    float amplitude = 0.5;
    float normalization = 0.0;
    for (int octave = 0; octave < 5; octave++) {
      value += skyNoise(p) * amplitude;
      normalization += amplitude;
      p = p * 2.03 + vec3(4.7, 8.2, 2.9);
      amplitude *= 0.5;
    }
    return value / normalization;
  }

  void main() {
    vec3 direction = normalize(vSkyDirection);
    float height = clamp(direction.y * 1.35 + 0.08, 0.0, 1.0);
    vec3 color = mix(uSkyLow, uSkyHigh, pow(height, 0.62));

    float horizonHaze = 1.0 - smoothstep(-0.03, 0.34, direction.y);
    color = mix(color, uFogColor, horizonHaze * uHazeStrength * 0.72);

    vec3 cloudPoint = direction * uCloudScale;
    cloudPoint.xz += vec2(uTime * 0.006, -uTime * 0.004);
    float cloudBase = skyFbm(cloudPoint);
    float cloudDetail = skyFbm(cloudPoint * 2.8 + vec3(11.0));
    float cloudDensity = cloudBase * 0.76 + cloudDetail * 0.24;
    float cloud = smoothstep(uCloudCoverage, uCloudCoverage + 0.13, cloudDensity);
    vec3 highCloudPoint = direction * (uCloudScale * 1.72) + vec3(-7.0, 4.0, 9.0);
    highCloudPoint.xz += vec2(-uTime * 0.003, uTime * 0.002);
    float highCloud = smoothstep(
      uCloudCoverage + 0.035,
      uCloudCoverage + 0.17,
      skyFbm(highCloudPoint)
    ) * 0.48;
    cloud = max(cloud, highCloud);
    cloud *= smoothstep(-0.06, 0.14, direction.y)
      * (1.0 - smoothstep(0.82, 1.0, direction.y));
    vec3 cloudColor = mix(uCloudCore, uCloudEdge, height);
    cloudColor = mix(cloudColor, uCloudRim, smoothstep(0.58, 0.78, cloudDetail) * 0.42);
    color = mix(color, cloudColor, cloud * uCloudOpacity);

    float celestialDot = dot(direction, normalize(uCelestialDirection));
    float celestialDisc = smoothstep(0.99990, 0.999975, celestialDot);
    float celestialGlow = pow(max(celestialDot, 0.0), 140.0);
    color += uCelestialGlowColor * celestialGlow * 0.46;
    color = mix(color, uCelestialColor, celestialDisc);

    float starCell = skyHash(floor(direction * 680.0));
    float stars = step(0.995, starCell) * pow(max(direction.y, 0.0), 0.35) * uStarStrength;
    color += vec3(0.72, 0.8, 1.0) * stars;

    gl_FragColor = vec4(color, 1.0);
  }
`;

function FidelitySkyDome({
  settings,
  profile,
  celestialDirection,
  cloudsEnabled,
  starsEnabled,
}: {
  settings: StudioSettings;
  profile: CortizSkyVisualProfile;
  celestialDirection: THREE.Vector3;
  cloudsEnabled: boolean;
  starsEnabled: boolean;
}) {
  const elapsed = useRef(0);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: FIDELITY_SKY_VERTEX,
        fragmentShader: FIDELITY_SKY_FRAGMENT,
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        fog: false,
        toneMapped: false,
        uniforms: {
          uTime: { value: 0 },
          uSkyLow: { value: new THREE.Color(profile.skyLow) },
          uSkyHigh: { value: new THREE.Color(profile.skyHigh) },
          uCloudCore: { value: new THREE.Color(profile.cloudCore) },
          uCloudEdge: { value: new THREE.Color(profile.cloudEdge) },
          uCloudRim: { value: new THREE.Color(profile.cloudRim) },
          uCloudOpacity: {
            value: cloudsEnabled
              ? profile.cloudOpacity * (0.58 + settings.cloudOpacity * 0.82)
              : 0,
          },
          uCloudScale: { value: 3.4 + settings.cloudScale * 5.2 },
          uCloudCoverage: {
            value: THREE.MathUtils.clamp(0.6 - settings.cloudLayers * 0.016, 0.46, 0.59),
          },
          uStarStrength: { value: starsEnabled ? profile.starStrength : 0 },
          uCelestialDirection: { value: celestialDirection.clone() },
          uCelestialColor: { value: new THREE.Color(profile.celestialColor) },
          uCelestialGlowColor: { value: new THREE.Color(profile.celestialGlowColor) },
          uFogColor: { value: new THREE.Color(profile.fogColor) },
          uHazeStrength: {
            value: settings.cameraMode === "Scenic"
              ? Math.max(0.34, settings.fog)
              : settings.fog * 0.72,
          },
        },
      }),
    [],
  );
  useEffect(() => {
    material.uniforms.uSkyLow.value.set(profile.skyLow);
    material.uniforms.uSkyHigh.value.set(profile.skyHigh);
    material.uniforms.uCloudCore.value.set(profile.cloudCore);
    material.uniforms.uCloudEdge.value.set(profile.cloudEdge);
    material.uniforms.uCloudRim.value.set(profile.cloudRim);
    material.uniforms.uCloudOpacity.value = cloudsEnabled
      ? profile.cloudOpacity * (0.58 + settings.cloudOpacity * 0.82)
      : 0;
    material.uniforms.uCloudScale.value = 3.4 + settings.cloudScale * 5.2;
    material.uniforms.uCloudCoverage.value = THREE.MathUtils.clamp(
      0.6 - settings.cloudLayers * 0.016,
      0.46,
      0.59,
    );
    material.uniforms.uStarStrength.value = starsEnabled ? profile.starStrength : 0;
    material.uniforms.uCelestialDirection.value.copy(celestialDirection);
    material.uniforms.uCelestialColor.value.set(profile.celestialColor);
    material.uniforms.uCelestialGlowColor.value.set(profile.celestialGlowColor);
    material.uniforms.uFogColor.value.set(profile.fogColor);
    material.uniforms.uHazeStrength.value = settings.cameraMode === "Scenic"
      ? Math.max(0.34, settings.fog)
      : settings.fog * 0.72;
  }, [celestialDirection, cloudsEnabled, material, profile, settings, starsEnabled]);
  useFrame((_, delta) => {
    if (!settings.paused) elapsed.current += delta;
    material.uniforms.uTime.value = elapsed.current;
  });
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh material={material} renderOrder={-20}>
      <sphereGeometry args={[78, 48, 28]} />
    </mesh>
  );
}

function RendererSettings({
  settings,
  daylight,
  twilight,
  fidelity,
}: {
  settings: StudioSettings;
  daylight: number;
  twilight: number;
  fidelity: boolean;
}) {
  const { gl } = useThree();
  useEffect(() => {
    const naturalExposure = fidelity
      ? 0.82 + daylight * 0.18 + twilight * 0.04
      : 0.68 + daylight * 0.32 + twilight * 0.08;
    gl.toneMappingExposure = settings.exposure * naturalExposure;
  }, [daylight, fidelity, gl, settings.exposure, twilight]);
  return null;
}

function StylizedMaterialCohesion() {
  const { scene } = useThree();
  const processed = useRef(new WeakSet<THREE.Material>());
  const frame = useRef(0);
  useFrame(() => {
    frame.current += 1;
    if (frame.current !== 1 && frame.current % 30 !== 0) return;
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => {
        if (processed.current.has(material) || material instanceof THREE.ShaderMaterial) return;
        processed.current.add(material);
        material.toneMapped = true;
        material.dithering = true;
        if (material instanceof THREE.MeshStandardMaterial) {
          material.metalness = 0;
          material.roughness = THREE.MathUtils.clamp(Math.max(material.roughness, 0.84), 0.84, 1);
          material.envMapIntensity = Math.min(material.envMapIntensity, 0.32);
        }
        material.needsUpdate = true;
      });
    });
  });
  return null;
}

function findCompositionShot(settings: StudioSettings, close = false) {
  const plan = compositionPlanFor(settings);
  const treePlacements = buildTreePlacements(settings);
  const targetPoint = close
    ? plan.rockAnchors[0]
    : settings.biome === "Alpine"
      ? { x: plan.lake.x, z: plan.lake.z }
    : {
        x: THREE.MathUtils.lerp(plan.primary.x, plan.pathBend.x, 0.42),
        z: THREE.MathUtils.lerp(plan.primary.z, plan.pathBend.z, 0.42),
      };
  const distance = close
    ? 4.35
    : settings.biome === "Alpine"
      ? 9.55
      : settings.terrainStyle === "Infinite Terrain"
        ? 9.4
        : 8.45;
  let bestPosition = { x: targetPoint.x + Math.cos(plan.scenicAngle) * distance, z: targetPoint.z + Math.sin(plan.scenicAngle) * distance };
  let bestScore = Number.NEGATIVE_INFINITY;
  for (let candidate = 0; candidate < 18; candidate += 1) {
    const angleOffset = ((candidate - 8.5) / 8.5) * (close ? 0.72 : 1.08);
    const angle = plan.scenicAngle + angleOffset;
    const x = targetPoint.x + Math.cos(angle) * distance;
    const z = targetPoint.z + Math.sin(angle) * distance;
    const height = terrainHeightAt(x, z, settings);
    const masks = compositionMasksAt(x, z, settings);
    if (height < settings.waterLevel + 0.12 || masks.water > 0.08) continue;
    const nearestTree = treePlacements.reduce(
      (nearest, tree) => Math.min(nearest, Math.hypot(x - tree.x, z - tree.z)),
      Number.POSITIVE_INFINITY,
    );
    if (nearestTree < (close ? 1.1 : 1.45) || masks.canopy > 0.62) continue;
    const nearestRock = Math.min(
      ...plan.rockAnchors.map((rock) => Math.hypot(x - rock.x, z - rock.z)),
    );
    if (nearestRock < (close ? 1.35 : 1.8)) continue;
    const slope = Math.max(
      Math.abs(terrainHeightAt(x + 0.22, z, settings) - height),
      Math.abs(terrainHeightAt(x, z + 0.22, settings) - height),
    );
    const midpointMasks = compositionMasksAt(
      THREE.MathUtils.lerp(x, targetPoint.x, 0.52),
      THREE.MathUtils.lerp(z, targetPoint.z, 0.52),
      settings,
    );
    const viewX = targetPoint.x - x;
    const viewZ = targetPoint.z - z;
    const viewLengthSquared = Math.max(0.001, viewX * viewX + viewZ * viewZ);
    const sightlineBlock = treePlacements.reduce((block, tree) => {
      const along = THREE.MathUtils.clamp(
        ((tree.x - x) * viewX + (tree.z - z) * viewZ) / viewLengthSquared,
        0,
        1,
      );
      if (along < 0.12 || along > 0.84) return block;
      const lineX = x + viewX * along;
      const lineZ = z + viewZ * along;
      return Math.max(block, 1 - THREE.MathUtils.smoothstep(Math.hypot(tree.x - lineX, tree.z - lineZ), 0.42, 1.1));
    }, 0);
    const viewToLake = 1 / (0.5 + Math.hypot(targetPoint.x - plan.lake.x, targetPoint.z - plan.lake.z));
    const score =
      -slope * 8.5 -
      midpointMasks.canopy * 1.15 -
      masks.canopy * 0.42 +
      Math.min(nearestRock, 3.2) * 0.18 +
      Math.min(nearestTree, 3.4) * 0.24 -
      sightlineBlock * 3.1 +
      midpointMasks.path * 0.72 +
      viewToLake * 0.55 -
      Math.abs(angleOffset) * 0.18 +
      valueNoise(x * 0.31, z * 0.31, settings.seed + 719) * 0.16;
    if (score > bestScore) {
      bestScore = score;
      bestPosition = { x, z };
    }
  }
  const targetHeight = terrainHeightAt(targetPoint.x, targetPoint.z, settings);
  const cameraGround = terrainHeightAt(bestPosition.x, bestPosition.z, settings);
  const alpineScenic = settings.biome === "Alpine" && !close;
  return {
    position: new THREE.Vector3(
      bestPosition.x,
      Math.max(
        targetHeight + (close ? 2.45 : alpineScenic ? 4.72 : 6.15),
        cameraGround + (close ? 2.1 : alpineScenic ? 4.18 : 5.55),
        settings.waterLevel + (close ? 2.35 : alpineScenic ? 4.55 : 5.95),
      ),
      bestPosition.z,
    ),
    target: new THREE.Vector3(
      targetPoint.x,
      targetHeight + (close ? 0.34 : alpineScenic ? 0.42 : 0.26),
      targetPoint.z,
    ),
  };
}

const CAMERA_MOVE_KEYS = new Set([
  "KeyW",
  "KeyD",
  "KeyS",
  "KeyA",
]);
const CAMERA_ROTATE_KEYS = new Set([
  "ArrowUp",
  "ArrowRight",
  "ArrowDown",
  "ArrowLeft",
]);
const CAMERA_CONTROL_KEYS = new Set([...CAMERA_MOVE_KEYS, ...CAMERA_ROTATE_KEYS]);

function isCameraTextEntry(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

function dampAngle(current: number, target: number, smoothing: number, delta: number) {
  const difference = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + difference * (1 - Math.exp(-smoothing * delta));
}

function LuckyExplorer({
  actor,
  enabled,
  paused,
}: {
  actor: ExploreActorStore;
  enabled: boolean;
  paused: boolean;
}) {
  const group = useRef<THREE.Group>(null);
  const modelRoot = useRef<THREE.Group>(null);
  const wasMoving = useRef(false);
  const { scene: sourceModel } = useGLTF(LUCKY_MODEL_URL);
  const { animations } = useGLTF(LUCKY_WALK_URL);
  const model = useMemo(() => {
    const nextModel = cloneSkeleton(sourceModel);
    nextModel.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = true;
      object.receiveShadow = false;
      const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
      const materials = sourceMaterials.map((sourceMaterial) => {
        const material = sourceMaterial.clone();
        if (material instanceof THREE.MeshStandardMaterial) {
          material.metalness = 0;
          material.roughness = Math.max(0.82, material.roughness);
          material.envMapIntensity = Math.min(material.envMapIntensity, 0.28);
        }
        material.side = THREE.FrontSide;
        material.toneMapped = true;
        material.dithering = true;
        return material;
      });
      object.material = Array.isArray(object.material) ? materials : materials[0];
    });
    return nextModel;
  }, [sourceModel]);
  const { actions } = useAnimations(animations, modelRoot);
  const walkAction = actions["preset:quadruped:walk"];

  useEffect(() => {
    if (!walkAction) return;
    walkAction.enabled = true;
    walkAction.setLoop(THREE.LoopRepeat, Number.POSITIVE_INFINITY);
    walkAction.clampWhenFinished = false;
    walkAction.play();
    walkAction.setEffectiveWeight(0);
    return () => {
      walkAction.stop();
    };
  }, [walkAction]);

  useEffect(
    () => () => {
      model.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => material.dispose());
      });
    },
    [model],
  );

  useFrame((_, delta) => {
    if (!group.current || !enabled) return;
    const frameStep = Math.min(delta, 0.05);
    const state = actor.current;
    group.current.position.copy(state.position);
    group.current.rotation.y = dampAngle(
      group.current.rotation.y,
      state.heading,
      state.moving ? 13 : 8,
      frameStep,
    );
    if (!walkAction) return;
    walkAction.timeScale = THREE.MathUtils.damp(
      walkAction.timeScale,
      paused ? 0 : THREE.MathUtils.clamp(state.speed / 2.65, 0.72, 1.65),
      9,
      frameStep,
    );
    const shouldWalk = state.moving && !paused;
    if (shouldWalk === wasMoving.current) return;
    wasMoving.current = shouldWalk;
    if (shouldWalk) {
      walkAction.reset().fadeIn(0.16).play();
    } else {
      walkAction.fadeOut(0.22);
    }
  });

  return (
    <group
      ref={group}
      visible={enabled}
      scale={LUCKY_SCALE}
      name="Lucky explorer"
    >
      <group ref={modelRoot}>
        <primitive object={model} />
      </group>
    </group>
  );
}

function ExploreCameraRig({
  resetKey,
  enabled,
  phoneMotionEnabled,
  exploreControls,
  actor,
  blockWater,
  settings,
  onSceneEvent,
}: {
  resetKey: number;
  enabled: boolean;
  phoneMotionEnabled: boolean;
  exploreControls?: ExploreControlStore;
  actor: ExploreActorStore;
  blockWater: boolean;
  settings: StudioSettings;
  onSceneEvent: (message: string) => void;
}) {
  const { camera, gl } = useThree();
  const internalControls = useRef<ExploreControlState>({
    mode: "Follow",
    moveX: 0,
    moveY: 0,
    sprint: false,
  });
  const controlsRef = exploreControls ?? internalControls;
  const pressedKeys = useRef(new Set<string>());
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const activePointer = useRef<number | null>(null);
  const pointerPosition = useRef({ x: 0, y: 0 });
  const pinchDistance = useRef(0);
  const rotation = useRef({ yaw: 0, pitch: 0.22 });
  const orbitDistance = useRef(3.6);
  const anchor = useRef(new THREE.Vector3());
  const desiredCamera = useRef(new THREE.Vector3());
  const smoothedCamera = useRef(new THREE.Vector3());
  const desiredLookAt = useRef(new THREE.Vector3());
  const smoothedLookAt = useRef(new THREE.Vector3());
  const movement = useRef(new THREE.Vector3());
  const forward = useRef(new THREE.Vector3());
  const right = useRef(new THREE.Vector3());
  const motionBaseline = useRef<{ beta: number; gamma: number; screenAngle: number } | null>(null);
  const motionTarget = useRef({ yaw: 0, pitch: 0 });
  const motionCurrent = useRef({ yaw: 0, pitch: 0 });
  const shotKey = terrainShapeKey(settings) + "|" + settings.waterLevel;
  const shot = useMemo(() => findCompositionShot(settings, false), [shotKey]);

  useEffect(() => {
    const controlState = controlsRef.current;
    const halfSpan = settings.terrainStyle === "Infinite Terrain"
      ? settings.infiniteChunkSize * 1.25
      : settings.islandSize * 0.68;
    const towardFocus = shot.target.clone().sub(shot.position).setY(0);
    if (towardFocus.lengthSq() < 0.0001) towardFocus.set(0, 0, -1);
    towardFocus.normalize();
    let spawnX = THREE.MathUtils.clamp(
      shot.position.x + towardFocus.x * 0.68,
      -halfSpan,
      halfSpan,
    );
    let spawnZ = THREE.MathUtils.clamp(
      shot.position.z + towardFocus.z * 0.68,
      -halfSpan,
      halfSpan,
    );

    if (blockWater) {
      const baseAngle = Math.atan2(towardFocus.z, towardFocus.x);
      const directionOffsets = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, Math.PI, Math.PI * 0.75, -Math.PI * 0.75];
      let bestSpawn: { x: number; z: number; directionX: number; directionZ: number; score: number } | null = null;
      for (const distance of [0.72, 1.02, 1.34, 1.68]) {
        for (const directionOffset of directionOffsets) {
          const angle = baseAngle + directionOffset;
          const directionX = Math.cos(angle);
          const directionZ = Math.sin(angle);
          const candidateX = THREE.MathUtils.clamp(
            shot.position.x + directionX * distance,
            -halfSpan,
            halfSpan,
          );
          const candidateZ = THREE.MathUtils.clamp(
            shot.position.z + directionZ * distance,
            -halfSpan,
            halfSpan,
          );
          const candidateGround = terrainHeightAt(candidateX, candidateZ, settings);
          const candidateWater = compositionMasksAt(candidateX, candidateZ, settings).water;
          if (candidateGround <= settings.waterLevel + 0.075 || candidateWater >= 0.22) continue;

          let runway = 0;
          let previousGround = candidateGround;
          for (let sample = 1; sample <= 8; sample += 1) {
            const sampleDistance = sample * 0.24;
            const x = candidateX + directionX * sampleDistance;
            const z = candidateZ + directionZ * sampleDistance;
            if (Math.abs(x) >= halfSpan || Math.abs(z) >= halfSpan) break;
            const ground = terrainHeightAt(x, z, settings);
            const water = compositionMasksAt(x, z, settings).water;
            if (
              ground <= settings.waterLevel + 0.065 ||
              water >= 0.28 ||
              Math.abs(ground - previousGround) >= 0.34
            ) break;
            runway += 1;
            previousGround = ground;
          }
          const score = runway * 4 - Math.abs(directionOffset) * 0.18 - distance * 0.12;
          if (!bestSpawn || score > bestSpawn.score) {
            bestSpawn = { x: candidateX, z: candidateZ, directionX, directionZ, score };
          }
        }
      }
      if (bestSpawn) {
        spawnX = bestSpawn.x;
        spawnZ = bestSpawn.z;
        towardFocus.set(bestSpawn.directionX, 0, bestSpawn.directionZ);
      }
    }

    anchor.current.set(spawnX, 0, spawnZ);
    const ground = terrainHeightAt(anchor.current.x, anchor.current.z, settings);
    anchor.current.y = Math.max(ground, settings.waterLevel) + 0.06;
    actor.current.position.set(anchor.current.x, ground + 0.025, anchor.current.z);
    actor.current.direction.set(towardFocus.x, towardFocus.z).normalize();
    actor.current.heading = Math.atan2(towardFocus.x, towardFocus.z) - Math.PI / 2;
    actor.current.speed = 0;
    actor.current.moving = false;
    actor.current.blockedByWater = false;
    const offsetX = shot.position.x - anchor.current.x;
    const offsetZ = shot.position.z - anchor.current.z;
    rotation.current.yaw = Math.atan2(offsetX, offsetZ);
    rotation.current.pitch = 0.22;
    orbitDistance.current = 3.6;
    desiredLookAt.current.set(anchor.current.x, anchor.current.y + 0.82, anchor.current.z);
    const horizontalDistance = Math.cos(rotation.current.pitch) * orbitDistance.current;
    desiredCamera.current.set(
      anchor.current.x + Math.sin(rotation.current.yaw) * horizontalDistance,
      anchor.current.y + 1.2 + Math.sin(rotation.current.pitch) * orbitDistance.current,
      anchor.current.z + Math.cos(rotation.current.yaw) * horizontalDistance,
    );
    smoothedCamera.current.copy(desiredCamera.current);
    smoothedLookAt.current.copy(desiredLookAt.current);
    camera.position.copy(smoothedCamera.current);
    camera.lookAt(smoothedLookAt.current);
    controlState.moveX = 0;
    controlState.moveY = 0;
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = 58;
      camera.near = 0.03;
      camera.updateProjectionMatrix();
    }
  }, [
    camera,
    controlsRef,
    resetKey,
    settings.infiniteChunkSize,
    settings.islandSize,
    settings.terrainStyle,
    settings.waterLevel,
    shot,
    actor,
  ]);

  useEffect(() => {
    const controlState = controlsRef.current;
    const canvas = gl.domElement;
    pressedKeys.current.clear();
    pointers.current.clear();
    activePointer.current = null;
    pinchDistance.current = 0;
    if (!enabled) return;

    canvas.style.cursor = "grab";

    const toggleMode = () => {
      controlState.mode = controlState.mode === "Follow" ? "Orbit" : "Follow";
      onSceneEvent(`Explore camera · ${controlState.mode}`);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (isCameraTextEntry(event.target)) return;
      if (event.code === "KeyC") {
        event.preventDefault();
        if (!event.repeat) toggleMode();
        return;
      }
      const isCameraKey = CAMERA_CONTROL_KEYS.has(event.code);
      const isBoostKey = event.code === "ShiftLeft" || event.code === "ShiftRight";
      if (!isCameraKey && !isBoostKey) return;
      if (isCameraKey) event.preventDefault();
      pressedKeys.current.add(event.code);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      pressedKeys.current.delete(event.code);
      if (!isCameraTextEntry(event.target) && CAMERA_CONTROL_KEYS.has(event.code)) {
        event.preventDefault();
      }
    };
    const pointerDistance = () => {
      const [first, second] = [...pointers.current.values()];
      return first && second ? Math.hypot(second.x - first.x, second.y - first.y) : 0;
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 && event.pointerType !== "touch") return;
      event.preventDefault();
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      canvas.setPointerCapture?.(event.pointerId);
      if (pointers.current.size === 1) {
        activePointer.current = event.pointerId;
        pointerPosition.current = { x: event.clientX, y: event.clientY };
        canvas.style.cursor = "grabbing";
      } else {
        activePointer.current = null;
        pinchDistance.current = pointerDistance();
      }
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!pointers.current.has(event.pointerId)) return;
      event.preventDefault();
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.current.size > 1) {
        const nextDistance = pointerDistance();
        if (pinchDistance.current > 0) {
          orbitDistance.current = THREE.MathUtils.clamp(
            orbitDistance.current - (nextDistance - pinchDistance.current) * 0.012,
            1.9,
            6.4,
          );
        }
        pinchDistance.current = nextDistance;
        return;
      }
      if (activePointer.current !== event.pointerId) return;
      const deltaX = event.clientX - pointerPosition.current.x;
      const deltaY = event.clientY - pointerPosition.current.y;
      pointerPosition.current = { x: event.clientX, y: event.clientY };
      rotation.current.yaw -= deltaX * 0.0042;
      rotation.current.pitch = THREE.MathUtils.clamp(
        rotation.current.pitch + deltaY * 0.0034,
        -0.08,
        0.72,
      );
    };
    const releasePointer = (event: PointerEvent) => {
      if (!pointers.current.has(event.pointerId)) return;
      pointers.current.delete(event.pointerId);
      if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      const remaining = [...pointers.current.entries()][0];
      if (remaining) {
        activePointer.current = remaining[0];
        pointerPosition.current = remaining[1];
      } else {
        activePointer.current = null;
        pinchDistance.current = 0;
        canvas.style.cursor = "grab";
      }
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      orbitDistance.current = THREE.MathUtils.clamp(
        orbitDistance.current + event.deltaY * 0.003,
        1.9,
        6.4,
      );
    };
    const clearInput = () => {
      pressedKeys.current.clear();
      pointers.current.clear();
      activePointer.current = null;
      controlState.moveX = 0;
      controlState.moveY = 0;
      canvas.style.cursor = "grab";
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", clearInput);
    canvas.addEventListener("pointerdown", onPointerDown, { passive: false });
    canvas.addEventListener("pointermove", onPointerMove, { passive: false });
    canvas.addEventListener("pointerup", releasePointer);
    canvas.addEventListener("pointercancel", releasePointer);
    canvas.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clearInput);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", releasePointer);
      canvas.removeEventListener("pointercancel", releasePointer);
      canvas.removeEventListener("wheel", onWheel);
      pressedKeys.current.clear();
      controlState.moveX = 0;
      controlState.moveY = 0;
      canvas.style.cursor = "";
    };
  }, [controlsRef, enabled, gl, onSceneEvent]);

  useEffect(() => {
    motionBaseline.current = null;
    motionTarget.current = { yaw: 0, pitch: 0 };
    motionCurrent.current = { yaw: 0, pitch: 0 };
    if (!phoneMotionEnabled) return;
    const screenAngle = () => {
      const orientationAngle = window.screen.orientation?.angle;
      if (typeof orientationAngle === "number") return orientationAngle;
      const legacyAngle = (window as Window & { orientation?: number }).orientation;
      return typeof legacyAngle === "number" ? legacyAngle : 0;
    };
    const normalizedScreenAngle = (value: number) => ((Math.round(value / 90) * 90) % 360 + 360) % 360;
    const onDeviceOrientation = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.gamma === null) return;
      const angle = normalizedScreenAngle(screenAngle());
      const baseline = motionBaseline.current;
      if (!baseline || baseline.screenAngle !== angle) {
        motionBaseline.current = { beta: event.beta, gamma: event.gamma, screenAngle: angle };
        return;
      }
      const betaDelta = THREE.MathUtils.clamp(event.beta - baseline.beta, -45, 45);
      const gammaDelta = THREE.MathUtils.clamp(event.gamma - baseline.gamma, -45, 45);
      let horizontal = gammaDelta;
      let vertical = betaDelta;
      if (angle === 90) {
        horizontal = betaDelta;
        vertical = -gammaDelta;
      } else if (angle === 180) {
        horizontal = -gammaDelta;
        vertical = -betaDelta;
      } else if (angle === 270) {
        horizontal = -betaDelta;
        vertical = gammaDelta;
      }
      motionTarget.current.yaw = THREE.MathUtils.clamp(THREE.MathUtils.degToRad(horizontal), -0.62, 0.62);
      motionTarget.current.pitch = THREE.MathUtils.clamp(THREE.MathUtils.degToRad(vertical) * 0.5, -0.24, 0.24);
    };
    window.addEventListener("deviceorientation", onDeviceOrientation, true);
    return () => window.removeEventListener("deviceorientation", onDeviceOrientation, true);
  }, [phoneMotionEnabled]);

  useFrame((_, delta) => {
    if (!enabled) return;
    const controlState = controlsRef.current;
    const keys = pressedKeys.current;
    const step = Math.min(delta, 0.05);
    const boosted = keys.has("ShiftLeft") || keys.has("ShiftRight") || controlState.sprint;
    const rotationStep = (boosted ? 1.8 : 0.95) * step;
    const yawAmount = (keys.has("ArrowLeft") ? 1 : 0) - (keys.has("ArrowRight") ? 1 : 0);
    const pitchAmount = (keys.has("ArrowUp") ? 1 : 0) - (keys.has("ArrowDown") ? 1 : 0);
    rotation.current.yaw += yawAmount * rotationStep;
    rotation.current.pitch = THREE.MathUtils.clamp(
      rotation.current.pitch - pitchAmount * rotationStep,
      -0.08,
      0.72,
    );

    const keyboardForward = (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0);
    const keyboardRight = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
    const forwardAmount = THREE.MathUtils.clamp(keyboardForward + controlState.moveY, -1, 1);
    const rightAmount = THREE.MathUtils.clamp(keyboardRight + controlState.moveX, -1, 1);
    const yaw = rotation.current.yaw;
    forward.current.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    right.current.set(Math.cos(yaw), 0, -Math.sin(yaw));
    movement.current
      .copy(forward.current)
      .multiplyScalar(forwardAmount)
      .addScaledVector(right.current, rightAmount);

    const halfSpan = settings.terrainStyle === "Infinite Terrain"
      ? settings.infiniteChunkSize * 1.32
      : settings.islandSize * 0.72;
    const previousX = anchor.current.x;
    const previousZ = anchor.current.z;
    const currentGround = terrainHeightAt(previousX, previousZ, settings);
    let blockedByWater = false;
    if (movement.current.lengthSq() > 0.0001) {
      if (movement.current.lengthSq() > 1) movement.current.normalize();
      const travel = (boosted ? 5.2 : 2.65) * step;
      const candidateX = THREE.MathUtils.clamp(previousX + movement.current.x * travel, -halfSpan, halfSpan);
      const candidateZ = THREE.MathUtils.clamp(previousZ + movement.current.z * travel, -halfSpan, halfSpan);
      const canOccupy = (x: number, z: number) => {
        const groundHeight = terrainHeightAt(x, z, settings);
        const waterMask = blockWater ? compositionMasksAt(x, z, settings).water : 0;
        const dryEnough = !blockWater || (
          groundHeight > settings.waterLevel + 0.055 &&
          waterMask < 0.32
        );
        const climbable = Math.abs(groundHeight - currentGround) < 0.46;
        return { allowed: dryEnough && climbable, dryEnough };
      };
      const direct = canOccupy(candidateX, candidateZ);
      if (direct.allowed) {
        anchor.current.x = candidateX;
        anchor.current.z = candidateZ;
      } else {
        blockedByWater = !direct.dryEnough;
        const xOnly = canOccupy(candidateX, previousZ);
        const zOnly = canOccupy(previousX, candidateZ);
        if (xOnly.allowed && (!zOnly.allowed || Math.abs(movement.current.x) >= Math.abs(movement.current.z))) {
          anchor.current.x = candidateX;
        } else if (zOnly.allowed) {
          anchor.current.z = candidateZ;
        }
      }
    }

    const actualX = anchor.current.x - previousX;
    const actualZ = anchor.current.z - previousZ;
    const actualDistance = Math.hypot(actualX, actualZ);
    const moving = actualDistance > 0.00001;
    if (moving) {
      actor.current.direction.set(actualX / actualDistance, actualZ / actualDistance);
      actor.current.heading = Math.atan2(
        actor.current.direction.x,
        actor.current.direction.y,
      ) - Math.PI / 2;
      if (controlState.mode === "Follow") {
        const followYaw = Math.atan2(-actor.current.direction.x, -actor.current.direction.y);
        const yawDelta = Math.atan2(
          Math.sin(followYaw - rotation.current.yaw),
          Math.cos(followYaw - rotation.current.yaw),
        );
        rotation.current.yaw += yawDelta * (1 - Math.exp(-3.4 * step));
      }
    }
    if (blockedByWater && !actor.current.blockedByWater) {
      onSceneEvent("Shoreline · Lucky stays on land");
    }
    actor.current.speed = step > 0 ? actualDistance / step : 0;
    actor.current.moving = moving;
    actor.current.blockedByWater = blockedByWater;

    const ground = terrainHeightAt(anchor.current.x, anchor.current.z, settings);
    const anchorHeight = (blockWater ? ground : Math.max(ground, settings.waterLevel)) + 0.06;
    anchor.current.y = THREE.MathUtils.damp(anchor.current.y, anchorHeight, 12, step);
    actor.current.position.set(anchor.current.x, ground + 0.025, anchor.current.z);

    motionCurrent.current.yaw = THREE.MathUtils.damp(
      motionCurrent.current.yaw,
      phoneMotionEnabled ? motionTarget.current.yaw : 0,
      8.5,
      step,
    );
    motionCurrent.current.pitch = THREE.MathUtils.damp(
      motionCurrent.current.pitch,
      phoneMotionEnabled ? motionTarget.current.pitch : 0,
      8.5,
      step,
    );
    const effectiveYaw = rotation.current.yaw + motionCurrent.current.yaw;
    const effectivePitch = THREE.MathUtils.clamp(
      rotation.current.pitch + motionCurrent.current.pitch,
      -0.08,
      0.72,
    );
    const horizontalDistance = Math.cos(effectivePitch) * orbitDistance.current;
    desiredCamera.current.set(
      anchor.current.x + Math.sin(effectiveYaw) * horizontalDistance,
      anchor.current.y + 1.2 + Math.sin(effectivePitch) * orbitDistance.current,
      anchor.current.z + Math.cos(effectiveYaw) * horizontalDistance,
    );
    const cameraGround = terrainHeightAt(desiredCamera.current.x, desiredCamera.current.z, settings);
    desiredCamera.current.y = Math.max(
      desiredCamera.current.y,
      cameraGround + 0.48,
      settings.waterLevel + 0.42,
    );
    desiredLookAt.current.set(anchor.current.x, anchor.current.y + 0.82, anchor.current.z);
    const followSpeed = controlState.mode === "Follow" ? 5.6 : 8.5;
    smoothedCamera.current.lerp(desiredCamera.current, 1 - Math.exp(-followSpeed * step));
    smoothedLookAt.current.lerp(desiredLookAt.current, 1 - Math.exp(-9.5 * step));
    camera.position.copy(smoothedCamera.current);
    camera.lookAt(smoothedLookAt.current);
  });

  return null;
}

function OrbitCameraRig({
  resetKey,
  enabled,
  keyboardEnabled,
  phoneMotionEnabled,
  settings,
  onSceneEvent,
}: {
  resetKey: number;
  enabled: boolean;
  keyboardEnabled: boolean;
  phoneMotionEnabled: boolean;
  settings: StudioSettings;
  onSceneEvent: (message: string) => void;
}) {
  const controls = useRef<OrbitControlsImpl | null>(null);
  const pressedKeys = useRef(new Set<string>());
  const forward = useRef(new THREE.Vector3());
  const right = useRef(new THREE.Vector3());
  const movement = useRef(new THREE.Vector3());
  const orbitOffset = useRef(new THREE.Vector3());
  const orbitSpherical = useRef(new THREE.Spherical());
  const motionBaseline = useRef<{ beta: number; gamma: number; screenAngle: number } | null>(null);
  const motionTarget = useRef({ yaw: 0, pitch: 0 });
  const motionCurrent = useRef({ yaw: 0, pitch: 0 });
  const motionApplied = useRef({ yaw: 0, pitch: 0 });
  const { camera } = useThree();
  const shotKey = terrainShapeKey(settings) + "|" + settings.waterLevel + "|" + settings.cameraMode;
  const shot = useMemo(
    () =>
      settings.cameraMode !== "Overview"
        ? findCompositionShot(settings, settings.cameraMode === "Close")
        : {
            position: new THREE.Vector3(18.8, 23.8, 20.2),
            target: new THREE.Vector3(0, 0, 0),
          },
    [shotKey],
  );

  useEffect(() => {
    camera.position.copy(shot.position);
    camera.lookAt(shot.target);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = settings.cameraMode === "Scenic" ? 48 : settings.cameraMode === "Close" ? 48 : 33;
      camera.near = settings.cameraMode === "Overview" ? 0.1 : 0.035;
      camera.updateProjectionMatrix();
    }
    if (controls.current) {
      controls.current.target.copy(shot.target);
      controls.current.update();
    }
  }, [camera, resetKey, settings.cameraMode, shot]);

  useEffect(() => {
    pressedKeys.current.clear();
    if (!keyboardEnabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isCameraTextEntry(event.target)) return;
      const isCameraKey = CAMERA_CONTROL_KEYS.has(event.code);
      const isBoostKey = event.code === "ShiftLeft" || event.code === "ShiftRight";
      if (!isCameraKey && !isBoostKey) return;
      if (isCameraKey) {
        event.preventDefault();
        if (!event.repeat && !pressedKeys.current.has(event.code)) {
          onSceneEvent(
            CAMERA_MOVE_KEYS.has(event.code)
              ? `${settings.cameraMode} camera moving with WASD`
              : `${settings.cameraMode} camera rotating with arrow keys`,
          );
        }
      }
      pressedKeys.current.add(event.code);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      pressedKeys.current.delete(event.code);
      if (!isCameraTextEntry(event.target) && CAMERA_CONTROL_KEYS.has(event.code)) {
        event.preventDefault();
      }
    };
    const clearInput = () => pressedKeys.current.clear();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", clearInput);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clearInput);
      pressedKeys.current.clear();
    };
  }, [keyboardEnabled, settings.cameraMode]);

  useEffect(() => {
    motionBaseline.current = null;
    motionTarget.current = { yaw: 0, pitch: 0 };
    motionCurrent.current = { yaw: 0, pitch: 0 };
    motionApplied.current = { yaw: 0, pitch: 0 };
    if (!phoneMotionEnabled) return;

    const screenAngle = () => {
      const orientationAngle = window.screen.orientation?.angle;
      if (typeof orientationAngle === "number") return orientationAngle;
      const legacyAngle = (window as Window & { orientation?: number }).orientation;
      return typeof legacyAngle === "number" ? legacyAngle : 0;
    };
    const normalizedScreenAngle = (value: number) => ((Math.round(value / 90) * 90) % 360 + 360) % 360;

    const onDeviceOrientation = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.gamma === null) return;
      const angle = normalizedScreenAngle(screenAngle());
      const baseline = motionBaseline.current;
      if (!baseline || baseline.screenAngle !== angle) {
        motionBaseline.current = { beta: event.beta, gamma: event.gamma, screenAngle: angle };
        motionTarget.current = { yaw: 0, pitch: 0 };
        motionCurrent.current = { yaw: 0, pitch: 0 };
        motionApplied.current = { yaw: 0, pitch: 0 };
        return;
      }

      const betaDelta = THREE.MathUtils.clamp(event.beta - baseline.beta, -55, 55);
      const gammaDelta = THREE.MathUtils.clamp(event.gamma - baseline.gamma, -55, 55);
      let horizontal = gammaDelta;
      let vertical = betaDelta;
      if (angle === 90) {
        horizontal = betaDelta;
        vertical = -gammaDelta;
      } else if (angle === 180) {
        horizontal = -gammaDelta;
        vertical = -betaDelta;
      } else if (angle === 270) {
        horizontal = -betaDelta;
        vertical = gammaDelta;
      }

      motionTarget.current.yaw = THREE.MathUtils.clamp(
        THREE.MathUtils.degToRad(horizontal) * 1.25,
        -0.86,
        0.86,
      );
      motionTarget.current.pitch = THREE.MathUtils.clamp(
        THREE.MathUtils.degToRad(vertical) * 0.72,
        -0.42,
        0.42,
      );
    };

    window.addEventListener("deviceorientation", onDeviceOrientation, true);
    return () => window.removeEventListener("deviceorientation", onDeviceOrientation, true);
  }, [phoneMotionEnabled]);

  useFrame((_, delta) => {
    const orbit = controls.current;
    if (!orbit) return;
    const frameStep = Math.min(delta, 0.05);
    let cameraChanged = false;

    if (phoneMotionEnabled) {
      motionCurrent.current.yaw = THREE.MathUtils.damp(
        motionCurrent.current.yaw,
        motionTarget.current.yaw,
        8.5,
        frameStep,
      );
      motionCurrent.current.pitch = THREE.MathUtils.damp(
        motionCurrent.current.pitch,
        motionTarget.current.pitch,
        8.5,
        frameStep,
      );
      const yawDelta = motionCurrent.current.yaw - motionApplied.current.yaw;
      const pitchDelta = motionCurrent.current.pitch - motionApplied.current.pitch;
      motionApplied.current = { ...motionCurrent.current };
      if (Math.abs(yawDelta) > 0.000001 || Math.abs(pitchDelta) > 0.000001) {
        orbitOffset.current.copy(camera.position).sub(orbit.target);
        orbitSpherical.current.setFromVector3(orbitOffset.current);
        orbitSpherical.current.theta += yawDelta;
        orbitSpherical.current.phi = THREE.MathUtils.clamp(
          orbitSpherical.current.phi - pitchDelta,
          0.16,
          settings.cameraMode === "Overview" ? Math.PI * 0.48 : Math.PI * 0.52,
        );
        orbitSpherical.current.makeSafe();
        orbitOffset.current.setFromSpherical(orbitSpherical.current);
        camera.position.copy(orbit.target).add(orbitOffset.current);
        camera.lookAt(orbit.target);
        cameraChanged = true;
      }
    }

    if (!keyboardEnabled) {
      if (cameraChanged) orbit.update();
      return;
    }
    const keys = pressedKeys.current;
    const forwardAmount =
      (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0);
    const rightAmount =
      (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
    const yawAmount =
      (keys.has("ArrowLeft") ? 1 : 0) - (keys.has("ArrowRight") ? 1 : 0);
    const pitchAmount =
      (keys.has("ArrowUp") ? 1 : 0) - (keys.has("ArrowDown") ? 1 : 0);
    if (
      forwardAmount === 0 &&
      rightAmount === 0 &&
      yawAmount === 0 &&
      pitchAmount === 0
    ) return;

    const boosted = keys.has("ShiftLeft") || keys.has("ShiftRight");
    if (yawAmount !== 0 || pitchAmount !== 0) {
      orbitOffset.current.copy(camera.position).sub(orbit.target);
      orbitSpherical.current.setFromVector3(orbitOffset.current);
      const rotationStep = (boosted ? 1.8 : 0.95) * frameStep;
      orbitSpherical.current.theta += yawAmount * rotationStep;
      orbitSpherical.current.phi = THREE.MathUtils.clamp(
        orbitSpherical.current.phi - pitchAmount * rotationStep,
        0.16,
        settings.cameraMode === "Overview" ? Math.PI * 0.48 : Math.PI * 0.52,
      );
      orbitSpherical.current.makeSafe();
      orbitOffset.current.setFromSpherical(orbitSpherical.current);
      camera.position.copy(orbit.target).add(orbitOffset.current);
      camera.lookAt(orbit.target);
    }

    if (forwardAmount === 0 && rightAmount === 0) {
      orbit.update();
      return;
    }

    camera.getWorldDirection(forward.current);
    forward.current.y = 0;
    if (forward.current.lengthSq() < 0.0001) forward.current.set(0, 0, -1);
    forward.current.normalize();
    right.current.set(-forward.current.z, 0, forward.current.x).normalize();
    movement.current
      .copy(forward.current)
      .multiplyScalar(forwardAmount)
      .addScaledVector(right.current, rightAmount)
      .normalize();

    const panSpeed = settings.cameraMode === "Overview" ? 8.4 : settings.cameraMode === "Close" ? 2.8 : 4.2;
    const step = frameStep * panSpeed * (boosted ? 2 : 1);
    const halfSpan = settings.terrainStyle === "Infinite Terrain"
      ? settings.infiniteChunkSize * 1.24
      : Math.min(8, settings.islandSize * 0.82);
    const nextX = THREE.MathUtils.clamp(
      orbit.target.x + movement.current.x * step,
      -halfSpan,
      halfSpan,
    );
    const nextZ = THREE.MathUtils.clamp(
      orbit.target.z + movement.current.z * step,
      -halfSpan,
      halfSpan,
    );
    const offsetX = nextX - orbit.target.x;
    const offsetZ = nextZ - orbit.target.z;
    orbit.target.x = nextX;
    orbit.target.z = nextZ;
    camera.position.x += offsetX;
    camera.position.z += offsetZ;
    orbit.update();
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enabled={enabled}
      enableDamping
      dampingFactor={0.07}
      minDistance={settings.cameraMode === "Overview" ? 10 : 0.8}
      maxDistance={settings.cameraMode === "Overview" ? 34 : 18}
      maxPolarAngle={settings.cameraMode === "Overview" ? Math.PI * 0.48 : Math.PI * 0.52}
    />
  );
}

function CameraRig({
  resetKey,
  enabled,
  keyboardEnabled,
  phoneMotionEnabled,
  exploreControls,
  actor,
  blockWater,
  settings,
  onSceneEvent,
}: {
  resetKey: number;
  enabled: boolean;
  keyboardEnabled: boolean;
  phoneMotionEnabled: boolean;
  exploreControls?: ExploreControlStore;
  actor: ExploreActorStore;
  blockWater: boolean;
  settings: StudioSettings;
  onSceneEvent: (message: string) => void;
}) {
  return settings.cameraMode === "Explore" ? (
    <ExploreCameraRig
      resetKey={resetKey}
      enabled={enabled}
      phoneMotionEnabled={phoneMotionEnabled}
      exploreControls={exploreControls}
      actor={actor}
      blockWater={blockWater}
      settings={settings}
      onSceneEvent={onSceneEvent}
    />
  ) : (
    <OrbitCameraRig
      resetKey={resetKey}
      enabled={enabled}
      keyboardEnabled={keyboardEnabled}
      phoneMotionEnabled={phoneMotionEnabled}
      settings={settings}
      onSceneEvent={onSceneEvent}
    />
  );
}

function ShadowMapController({
  fidelity,
  refreshKey,
  warmupFrameCount = 10,
}: {
  fidelity: boolean;
  refreshKey: string;
  warmupFrameCount?: number;
}) {
  const { gl } = useThree();
  const warmupFrames = useRef(0);
  useEffect(() => {
    if (fidelity) {
      gl.shadowMap.autoUpdate = false;
      gl.shadowMap.needsUpdate = true;
      warmupFrames.current = warmupFrameCount;
    } else {
      gl.shadowMap.autoUpdate = true;
      warmupFrames.current = 0;
    }
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [fidelity, gl, refreshKey, warmupFrameCount]);
  useFrame(() => {
    if (!fidelity || warmupFrames.current <= 0) return;
    gl.shadowMap.needsUpdate = true;
    warmupFrames.current -= 1;
  });
  return null;
}

const WIND_LINE_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uSpan;
  uniform vec2 uDirection;
  attribute float aPhase;
  varying float vAlpha;
  void main() {
    vec3 transformed = position;
    float travel = fract(uTime * 0.11 + aPhase) * uSpan - uSpan * 0.5;
    transformed.xz += uDirection * travel;
    transformed.xz = mod(transformed.xz + uSpan * 0.5, uSpan) - uSpan * 0.5;
    vAlpha = sin(fract(uTime * 0.11 + aPhase) * 3.14159265);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
  }
`;

const WIND_LINE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uStrength;
  varying float vAlpha;
  void main() {
    gl_FragColor = vec4(uColor, vAlpha * uStrength * 0.42);
  }
`;

function InfiniteWindLines({ settings }: { settings: StudioSettings }) {
  const elapsed = useRef(0);
  const layoutKey = [
    terrainShapeKey(settings),
    settings.waterLevel,
    settings.infiniteChunkSize,
  ].join("|");
  const field = useMemo(() => {
    const count = 36;
    const positions = new Float32Array(count * 2 * 3);
    const phases = new Float32Array(count * 2);
    const random = seededRandom(settings.seed + 89311);
    const span = settings.infiniteChunkSize * 2.8;
    for (let index = 0; index < count; index += 1) {
      const x = (random() - 0.5) * span;
      const z = (random() - 0.5) * span;
      const y = Math.max(settings.waterLevel + 0.35, terrainHeightAt(x, z, settings) + 0.65 + random() * 1.8);
      const length = 0.7 + random() * 1.8;
      const base = index * 6;
      positions.set([x - length * 0.5, y, z, x + length * 0.5, y + 0.04, z + length * 0.22], base);
      phases[index * 2] = random();
      phases[index * 2 + 1] = phases[index * 2];
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: WIND_LINE_VERTEX,
      fragmentShader: WIND_LINE_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uSpan: { value: span },
        uDirection: {
          value: new THREE.Vector2(
            Math.cos(settings.grassWindDirection),
            Math.sin(settings.grassWindDirection),
          ).normalize(),
        },
        uColor: { value: new THREE.Color("#efffd8") },
        uStrength: { value: settings.infiniteWindLineStrength },
      },
    });
    return { geometry, material };
  }, [layoutKey]);
  useEffect(() => {
    field.material.uniforms.uStrength.value = settings.infiniteWindLineStrength;
    field.material.uniforms.uDirection.value.set(
      Math.cos(settings.grassWindDirection),
      Math.sin(settings.grassWindDirection),
    );
  }, [field, settings.grassWindDirection, settings.infiniteWindLineStrength]);
  useFrame((_, delta) => {
    if (!settings.paused) elapsed.current += delta;
    field.material.uniforms.uTime.value = elapsed.current;
  });
  useEffect(
    () => () => {
      field.geometry.dispose();
      field.material.dispose();
    },
    [field],
  );
  return <lineSegments geometry={field.geometry} material={field.material} frustumCulled={false} />;
}

function World({
  settings,
  flags,
  onSceneEvent,
  paintTarget,
  paintMode,
  onLandscapePaint,
  grassTouchEnabled = true,
  phoneMotionEnabled = false,
  exploreControls,
  exploreAvatar = "None",
  performanceProfile = "Studio",
  resetKey,
}: SceneProps & { resetKey: number }) {
  const fidelity = settings.grassRenderMode === "Cortiz Fidelity";
  const renderProfile = sceneRenderProfile(performanceProfile);
  const grassTouch = useMemo<GrassTouchState>(
    () => ({
      position: new THREE.Vector2(1000, 1000),
      direction: new THREE.Vector2(1, 0),
      strength: 0,
      active: false,
      pointerId: null,
    }),
    [],
  );
  const exploreActor = useMemo<ExploreActorStore>(
    () => ({
      current: {
        position: new THREE.Vector3(),
        direction: new THREE.Vector2(0, -1),
        heading: -Math.PI / 2,
        speed: 0,
        moving: false,
        blockedByWater: false,
      },
    }),
    [],
  );
  const luckyExploring = exploreAvatar === "Lucky" && settings.cameraMode === "Explore";
  const [grassTouching, setGrassTouching] = useState(false);
  const [landscapePainting, setLandscapePainting] = useState(false);
  const cameraLockedByPaint = paintTarget !== null;
  useFrame((_, delta) => {
    if (luckyExploring) {
      grassTouch.active = true;
      grassTouch.pointerId = null;
      grassTouch.position.set(
        exploreActor.current.position.x,
        exploreActor.current.position.z,
      );
      grassTouch.direction.copy(exploreActor.current.direction);
      grassTouch.strength = THREE.MathUtils.damp(
        grassTouch.strength,
        exploreActor.current.moving ? 0.86 : 0.26,
        settings.grassTouchSpring,
        delta,
      );
      return;
    }
    if (grassTouch.active && grassTouch.pointerId === null) grassTouch.active = false;
    if (!grassTouch.active) {
      grassTouch.strength = THREE.MathUtils.damp(
        grassTouch.strength,
        0,
        settings.grassTouchSpring,
        delta,
      );
    }
  });
  const sunAngle = ((settings.timeOfDay - 6) / 24) * Math.PI * 2;
  const solarElevation = Math.sin(sunAngle);
  const daylight = THREE.MathUtils.smoothstep(solarElevation, -0.12, 0.2);
  const sunStrength = THREE.MathUtils.smoothstep(solarElevation, -0.06, 0.32);
  const nightStrength = 1 - THREE.MathUtils.smoothstep(solarElevation, -0.22, 0.06);
  const twilight = Math.pow(Math.max(0, 1 - Math.abs(solarElevation) * 4.2), 2);
  const skyProfile = settings.biome === "Alpine" && settings.grassSkyPreset === "Day"
    ? ALPINE_SKY_PROFILE
    : CORTIZ_SKY_PRESETS[settings.grassSkyPreset].visual;
  const fidelitySun = new THREE.Vector3(-55, 21.5, -11.5)
    .normalize()
    .multiplyScalar(12)
    .applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      ((settings.timeOfDay - 12) / 24) * Math.PI * 2,
    );
  fidelitySun.y = Math.max(0.2, solarElevation * 4.45);
  const sunPosition: [number, number, number] = fidelity
    ? [fidelitySun.x, fidelitySun.y, fidelitySun.z]
    : [
        Math.cos(sunAngle) * 24,
        solarElevation * 22,
        Math.sin(sunAngle - 0.5) * 9,
      ];
  const moonPosition: [number, number, number] = fidelity
    ? [
        -sunPosition[0],
        Math.max(3.5, -solarElevation * 7),
        -sunPosition[2],
      ]
    : [
        -sunPosition[0],
        -sunPosition[1],
        -sunPosition[2],
      ];
  const skyColor = new THREE.Color(skyProfile.skyLow).lerp(
    new THREE.Color(skyProfile.skyHigh),
    0.58,
  );
  const fogColor = new THREE.Color(skyProfile.fogColor);
  const fogDistance = THREE.MathUtils.lerp(
    settings.nightMaxDistance,
    settings.dayMaxDistance,
    daylight,
  );
  const scenicAtmosphere = settings.cameraMode === "Scenic";
  const scenicFogStrength = scenicAtmosphere
    ? Math.max(settings.fog, 0.28)
    : settings.fog;
  const fogNear = scenicAtmosphere
    ? 8.5 + (1 - scenicFogStrength) * 4.5
    : 12 + (1 - scenicFogStrength) * 10;
  const fogFar = scenicAtmosphere
    ? Math.min(fogDistance, 28 + (1 - scenicFogStrength) * 7)
    : fogDistance;
  const sunColor = new THREE.Color(skyProfile.directionalColor);
  const moonColor = new THREE.Color(skyProfile.directionalColor);
  const celestialDirection = new THREE.Vector3(
    ...(settings.grassSkyPreset === "Night" ? moonPosition : sunPosition),
  ).normalize();
  const sunIsKeyLight = sunStrength > 0.015;
  const keyLightPosition = sunIsKeyLight ? sunPosition : moonPosition;
  const keyLightColor = sunIsKeyLight ? sunColor : moonColor;
  const keyLightIntensity = sunIsKeyLight
    ? (0.18 + (fidelity ? 2.2 : 1.32) * sunStrength) * settings.sunGlow * settings.sunIntensity
    : (fidelity ? 0.56 : 0.28) * nightStrength;
  const grassSunDirection = new THREE.Vector3(...keyLightPosition).normalize();
  const grassSunColor = keyLightColor.clone().multiplyScalar(keyLightIntensity);
  const ambientLightIntensity =
    settings.ambientIntensity *
    (fidelity
      ? 1.05 + daylight * 0.41 + twilight * 0.1
      : 0.48 + daylight * 0.82 + twilight * 0.1);
  const vegetationAmbientColor = new THREE.Color(skyProfile.ambientColor)
    .multiplyScalar(ambientLightIntensity * 0.52);
  const isNight = nightStrength > 0.45;

  return (
    <>
      <color attach="background" args={[flags.aoBuffer ? "#101513" : skyColor]} />
      {fidelity && !flags.aoBuffer && (
        <FidelitySkyDome
          settings={settings}
          profile={skyProfile}
          celestialDirection={celestialDirection}
          cloudsEnabled={flags.clouds}
          starsEnabled={flags.stars}
        />
      )}
      <fog
        attach="fog"
        args={[
          fogColor,
          fogNear,
          fogFar,
        ]}
      />
      <RendererSettings
        settings={settings}
        daylight={daylight}
        twilight={twilight}
        fidelity={fidelity}
      />
      <StylizedMaterialCohesion />
      <ShadowMapController
        fidelity={fidelity}
        warmupFrameCount={performanceProfile === "Studio" ? 10 : 6}
        refreshKey={[
          settings.seed,
          settings.timeOfDay,
          settings.treeStyle,
          settings.treeDensity,
          settings.rockCount,
          settings.cameraMode,
          flags.shadows,
          performanceProfile,
        ].join("|")}
      />
      <hemisphereLight
        color={skyProfile.ambientColor}
        groundColor={new THREE.Color("#162433").lerp(new THREE.Color("#2f493e"), daylight)}
        intensity={ambientLightIntensity}
      />
      {flags.sunLight && (sunStrength > 0.015 || nightStrength > 0.04) && (
        <directionalLight
          castShadow={flags.shadows}
          position={keyLightPosition}
          color={keyLightColor}
          intensity={keyLightIntensity}
          shadow-radius={flags.softShadows ? renderProfile.shadowRadius : 1}
          shadow-mapSize-width={renderProfile.shadowMapSize}
          shadow-mapSize-height={renderProfile.shadowMapSize}
          shadow-camera-left={fidelity ? -10 : -12}
          shadow-camera-right={fidelity ? 10 : 12}
          shadow-camera-top={fidelity ? 10 : 12}
          shadow-camera-bottom={fidelity ? -10 : -12}
          shadow-bias={-0.00018}
          shadow-normalBias={fidelity ? 0.08 : 0.025}
        />
      )}
      {!fidelity && sunStrength > 0.015 && (
        <CelestialBody
          position={sunPosition}
          color={skyProfile.celestialColor}
          size={0.74}
          opacity={Math.min(1, sunStrength + twilight * 0.45)}
        />
      )}
      {!fidelity && nightStrength > 0.04 && (
        <CelestialBody
          position={moonPosition}
          color={skyProfile.celestialColor}
          size={0.48}
          opacity={nightStrength * 0.92}
        />
      )}
      {!fidelity && isNight && flags.stars && (
        <Stars radius={45} depth={20} count={900} factor={2.2} fade speed={0.18} />
      )}
      {isNight && flags.comet && <Comet settings={settings} />}
      {!fidelity && flags.clouds && <CloudLayer settings={settings} flags={flags} />}
      {flags.birds && <BirdFlock settings={settings} />}
      {flags.showWater && (
        <AnimeWaterSystem
          settings={settings}
          flags={flags}
          onSceneEvent={onSceneEvent}
          paintTarget={paintTarget}
          paintMode={paintMode}
          onLandscapePaint={onLandscapePaint}
        />
      )}
      {settings.terrainStyle === "Little Landscapes" && settings.cameraMode === "Overview" && (
        <DioramaBase settings={settings} flags={flags} />
      )}
      {fidelity ? (
        <CortizFidelitySystem
          settings={settings}
          flags={flags}
          sunDirection={grassSunDirection}
          sunColor={grassSunColor}
          grassTouch={grassTouch}
        />
      ) : (
        <>
          <Terrain settings={settings} flags={flags} />
          {flags.showGrass && (
            <MiniGrass settings={settings} flags={flags} grassTouch={grassTouch} />
          )}
        </>
      )}
      {grassTouchEnabled && flags.showGrass && settings.waterPaintMode === "Off" && (
        <GrassTouchSurface
          settings={settings}
          brush={grassTouch}
          onActiveChange={setGrassTouching}
          onSceneEvent={onSceneEvent}
        />
      )}
      {paintTarget && (
        <LandscapePaintSurface
          settings={settings}
          paintTarget={paintTarget}
          paintMode={paintMode}
          onLandscapePaint={onLandscapePaint}
          onActiveChange={setLandscapePainting}
        />
      )}
      <Suspense fallback={null}>
        {flags.showGrass && flags.grassFlowers && (
          settings.flowerStyle === "Atlas Flower Field"
            ? (
                <AtlasFlowerField
                  settings={settings}
                  flags={flags}
                  grassTouch={grassTouch}
                  sunDirection={grassSunDirection}
                  sunColor={grassSunColor}
                  ambientColor={vegetationAmbientColor}
                />
              )
            : <Flowers settings={settings} flags={flags} />
        )}
      </Suspense>
      {flags.showGrass && flags.outerGrass && <OuterGrass settings={settings} />}
      {settings.terrainStyle === "Infinite Terrain" && flags.infiniteWindLines && (
        <InfiniteWindLines settings={settings} />
      )}
      <Suspense fallback={null}>
        {flags.showModels && <Rocks settings={settings} />}
      </Suspense>
      {flags.showModels && !fidelity && <Shrubs settings={settings} flags={flags} />}
      <Suspense fallback={null}>
        {flags.showModels &&
          settings.structureStyle !== "Off" &&
          settings.terrainStyle === "Little Landscapes" && (
            <ProceduralVillage settings={settings} performanceProfile={performanceProfile} />
          )}
      </Suspense>
      {flags.showModels && flags.treeRoots && <TreeRoots settings={settings} flags={flags} />}
      <Suspense fallback={null}>
        {flags.showModels && <ForestTrees settings={settings} flags={flags} />}
      </Suspense>
      {flags.showModels && settings.biome === "Alpine" && (
        <AlpineScenicLayers settings={settings} flags={flags} />
      )}
      <Suspense fallback={null}>
        {luckyExploring && (
          <LuckyExplorer
            actor={exploreActor}
            enabled={luckyExploring}
            paused={settings.paused}
          />
        )}
      </Suspense>
      {flags.grid && (
        <Grid
          args={[18, 18]}
          position-y={0.025}
          cellSize={0.5}
          cellThickness={0.5}
          cellColor="#39584f"
          sectionSize={2}
          sectionThickness={1}
          sectionColor="#8ac7a9"
          fadeDistance={22}
          infiniteGrid={false}
        />
      )}
      {flags.rayDebug && <axesHelper args={[5]} position={[0, 0.06, 0]} />}
      <CameraRig
        resetKey={resetKey}
        enabled={
          flags.orbit &&
          !cameraLockedByPaint &&
          !grassTouching &&
          !landscapePainting
        }
        keyboardEnabled={flags.orbit && !cameraLockedByPaint}
        phoneMotionEnabled={phoneMotionEnabled && !cameraLockedByPaint}
        exploreControls={exploreControls}
        actor={exploreActor}
        blockWater={luckyExploring && flags.showWater}
        settings={settings}
        onSceneEvent={onSceneEvent}
      />
    </>
  );
}

export const LandscapeScene = forwardRef<SceneHandle, SceneProps>(
  function LandscapeScene(
    {
      settings,
      flags,
      onSceneEvent,
      paintTarget,
      paintMode,
      onLandscapePaint,
      grassTouchEnabled = true,
      phoneMotionEnabled = false,
      exploreControls,
      exploreAvatar = "None",
      performanceProfile = "Studio",
      suspended = false,
    },
    ref,
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [resetKey, setResetKey] = useState(0);
    const renderProfile = sceneRenderProfile(performanceProfile);

    useImperativeHandle(
      ref,
      () => ({
        capture: () => canvasRef.current?.toDataURL("image/png") ?? null,
        resetCamera: () => setResetKey((value) => value + 1),
      }),
      [],
    );

    return (
      <Canvas
        shadows={flags.shadows}
        dpr={renderProfile.dpr}
        frameloop={suspended ? "never" : "always"}
        camera={{ position: [18.8, 23.8, 20.2], fov: 33, near: 0.1, far: 130 }}
        gl={{
          antialias: renderProfile.antialias,
          alpha: false,
          preserveDrawingBuffer: renderProfile.preserveDrawingBuffer,
          powerPreference: "high-performance",
          stencil: false,
        }}
        onCreated={({ gl }) => {
          canvasRef.current = gl.domElement;
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.05;
        }}
      >
        <World
          settings={settings}
          flags={flags}
          onSceneEvent={onSceneEvent}
          paintTarget={paintTarget}
          paintMode={paintMode}
          onLandscapePaint={onLandscapePaint}
          grassTouchEnabled={grassTouchEnabled}
          phoneMotionEnabled={phoneMotionEnabled}
          exploreControls={exploreControls}
          exploreAvatar={exploreAvatar}
          performanceProfile={performanceProfile}
          suspended={suspended}
          resetKey={resetKey}
        />
      </Canvas>
    );
  },
);
