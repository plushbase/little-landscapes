import type { StudioSettings } from "./types";
import {
  compositionMasksAt,
  compositionPlanFor,
  compositionWaterBodyDistance,
} from "./composition";

// Direct TypeScript ports of the deterministic CPU noise stack in
// ZyFou/ProceduralTerrains: Dave Hoskins hash, quintic value noise,
// rotated-domain FBM and the weighted ridged multifractal.
function fract(value: number) {
  return value - Math.floor(value);
}

function clamp01(value: number) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function smoothstep(edge0: number, edge1: number, value: number) {
  const t = clamp01((value - edge0) / Math.max(edge1 - edge0, 0.0001));
  return t * t * (3 - 2 * t);
}

function hash12(px: number, py: number) {
  let p3x = fract(px * 0.1031);
  let p3y = fract(py * 0.1031);
  const p3z = p3x;
  const dot =
    p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33);
  p3x += dot;
  p3y += dot;
  return fract((p3x + p3y) * (p3z + dot));
}

export function hash2(x: number, z: number, seed = 0) {
  return hash12(x + seed * 0.013, z - seed * 0.017);
}

function quintic(value: number) {
  return value * value * value * (value * (value * 6 - 15) + 10);
}

function vnoise2(px: number, py: number) {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const ux = quintic(px - ix);
  const uy = quintic(py - iy);
  const a = hash12(ix, iy);
  const b = hash12(ix + 1, iy);
  const c = hash12(ix, iy + 1);
  const d = hash12(ix + 1, iy + 1);
  const top = a + (b - a) * ux;
  const bottom = c + (d - c) * ux;
  return top + (bottom - top) * uy;
}

function rotateDomain(x: number, z: number) {
  return [0.8 * x + 0.6 * z, -0.6 * x + 0.8 * z] as const;
}

export function fbm2(
  px: number,
  py: number,
  octaves: number,
  persistence: number,
  lacunarity: number,
) {
  let amplitude = 0.5;
  let sum = 0;
  let norm = 0;
  let x = px;
  let z = py;
  const count = Math.max(1, Math.min(9, Math.round(octaves)));

  for (let octave = 0; octave < count; octave += 1) {
    sum += amplitude * vnoise2(x, z);
    norm += amplitude;
    amplitude *= persistence;
    const rotated = rotateDomain(x, z);
    x = rotated[0] * lacunarity;
    z = rotated[1] * lacunarity;
  }
  return sum / Math.max(norm, 0.0001);
}

export function ridged2(
  px: number,
  py: number,
  octaves: number,
  persistence: number,
  lacunarity: number,
  sharpness = 2,
) {
  let amplitude = 0.5;
  let sum = 0;
  let norm = 0;
  let carry = 1;
  let x = px;
  let z = py;
  const count = Math.max(1, Math.min(9, Math.round(octaves)));

  for (let octave = 0; octave < count; octave += 1) {
    const ridge = 1 - Math.abs(vnoise2(x, z) * 2 - 1);
    const value = Math.pow(Math.max(0, ridge), sharpness);
    sum += amplitude * value * carry;
    carry = clamp01(value * 1.4);
    norm += amplitude;
    amplitude *= persistence;
    const rotated = rotateDomain(x, z);
    x = rotated[0] * lacunarity;
    z = rotated[1] * lacunarity;
  }
  return sum / Math.max(norm, 0.0001);
}

function mulberry32(seed: number) {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const domainCache = new Map<number, readonly [number, number]>();

function seedDomain(seed: number) {
  const key = seed >>> 0;
  const cached = domainCache.get(key);
  if (cached) return cached;
  const random = mulberry32(key);
  const offset = [random() * 2048 - 1024, random() * 2048 - 1024] as const;
  domainCache.set(key, offset);
  return offset;
}

export function valueNoise(x: number, z: number, seed: number) {
  const offset = seedDomain(seed);
  return vnoise2(x + offset[0], z + offset[1]);
}

interface FractalOptions {
  octaves?: number;
  persistence?: number;
  lacunarity?: number;
  frequency?: number;
}

export function fbm(
  x: number,
  z: number,
  seed: number,
  {
    octaves = 5,
    persistence = 0.5,
    lacunarity = 2.03,
    frequency = 0.32,
  }: FractalOptions = {},
) {
  const offset = seedDomain(seed);
  return fbm2(
    x * frequency + offset[0],
    z * frequency + offset[1],
    octaves,
    persistence,
    lacunarity,
  );
}

export function terrainHeightAt(
  x: number,
  z: number,
  settings: StudioSettings,
) {
  const offset = seedDomain(settings.seed);
  if (settings.terrainStyle === "Infinite Terrain") {
    // mesqme/infinite-terrain samples one deterministic world-space noise field
    // continuously across every chunk. A restrained second octave keeps that
    // unbounded character while remaining smooth in this editor preview.
    const px = x * settings.infiniteScale + offset[0];
    const pz = z * settings.infiniteScale + offset[1];
    const broad = vnoise2(px, pz) * 2 - 1;
    const detail = vnoise2(px * 2.04 + 31.7, pz * 2.04 - 19.3) * 2 - 1;
    return (broad * 0.82 + detail * 0.18) * settings.infiniteAmplitude;
  }
  // Sample the source-derived fractals over a broader domain so hills roll
  // into one another instead of exposing small, choppy elevation changes.
  const frequency = (settings.terrainNoiseScale * 0.1) / 21;
  const pX = x * frequency + offset[0];
  const pZ = z * frequency + offset[1];
  const octaves = settings.terrainOctaves;
  const persistence = settings.terrainPersistence;
  const lacunarity = settings.terrainLacunarity;

  // ProceduralTerrains' two-axis low-cost FBM domain warp.
  const warpX = fbm2(pX + 13.7, pZ + 41.3, 4, persistence, lacunarity);
  const warpZ = fbm2(pX + 87.2, pZ + 9.1, 4, persistence, lacunarity);
  const qX = pX + (warpX - 0.5) * settings.terrainWarp;
  const qZ = pZ + (warpZ - 0.5) * settings.terrainWarp;

  const rolling = fbm2(qX, qZ, octaves, persistence, lacunarity);
  const ridges = ridged2(
    qX * 1.7 + 31.4,
    qZ * 1.7 + 27.2,
    octaves,
    persistence,
    lacunarity,
  );
  const chain = smoothstep(
    0.34,
    0.66,
    fbm2(qX * 0.35 + 5.1, qZ * 0.35 + 17.7, 4, persistence, lacunarity),
  );
  const fine = fbm2(qX * 2.7 + 113.2, qZ * 2.7 - 51.7, 2, 0.44, 2.02);

  // A second low-frequency field cuts rivers and lakes through the rolling
  // base instead of producing the old single central mound.
  const channelField = Math.abs(
    fbm2(qX * 0.62 - 71.3, qZ * 0.62 + 96.1, 4, 0.52, 2.04) - 0.5,
  );
  const channel = 1 - smoothstep(0.035, 0.12, channelField);

  const radius = Math.pow(Math.pow(Math.abs(x * 0.96), 4) + Math.pow(Math.abs(z), 4), 0.25);
  const distanceFromEdge = Math.max(0, 1 - radius / settings.islandSize);
  const rim = smoothstep(
    0,
    1,
    clamp01(distanceFromEdge / Math.max(settings.terrainFalloff, 0.01)),
  );
  const heightScale = settings.terrainHeight;
  const crown = rim * heightScale * 0.33;
  const rollingHeight =
    (rolling - 0.4) * settings.terrainRoughness * heightScale * 0.78 * Math.pow(rim, 0.62);
  const ridgeHeight =
    ridges * chain * settings.terrainRidge * heightScale * 0.48 * Math.pow(rim, 0.76);
  const fineHeight =
    (fine - 0.5) * settings.terrainRoughness * heightScale * 0.025 * rim;
  const channelDepth =
    channel * heightScale * (0.04 + settings.terrainRoughness * 0.018) * rim;

  let directedHeight = Math.max(
    -0.46,
    Math.min(
      heightScale * 1.15,
      crown + rollingHeight + ridgeHeight + fineHeight - channelDepth - 0.27,
    ),
  );
  const composition = compositionMasksAt(x, z, settings);
  const plan = compositionPlanFor(settings);
  const bodyDepth = plan.waterBodies.reduce((depth, body) => {
    const center = 1 - smoothstep(0.08, 0.78, compositionWaterBodyDistance(x, z, body));
    return Math.max(depth, center * body.depth);
  }, 0);
  const basinDepth = Math.max(
    bodyDepth,
    composition.stream * 0.22,
    composition.paintDepth * settings.waterBasinDepth,
  );
  const waterTarget = settings.waterLevel - 0.15 - basinDepth;
  const waterBlend = smoothstep(0.05, 0.82, composition.water);
  directedHeight += (waterTarget - directedHeight) * waterBlend;
  const shoreTarget = settings.waterLevel + 0.035;
  directedHeight += (shoreTarget - directedHeight) * composition.shore * 0.58;
  directedHeight -= composition.path * (0.045 + settings.terrainRoughness * 0.02);
  return Math.max(-1.18, Math.min(heightScale * 1.15, directedHeight));
}

/** Shared Stylized Components dirt mask for terrain, blades and flowers. */
export function groundDirtAt(x: number, z: number, settings: StudioSettings) {
  if (settings.grassDirtCoverage <= 0) return 0;
  const offset = seedDomain(settings.seed + 7741);
  let px = x * settings.grassDirtScale + offset[0];
  let pz = z * settings.grassDirtScale + offset[1];
  if (settings.grassDirtWarp > 0.001) {
    const warpX = fbm2(px + 11.3, pz + 2.7, 3, 0.5, 2.03);
    const warpZ = fbm2(px + 5.9, pz + 17.1, 3, 0.5, 2.03);
    px += (warpX - 0.5) * settings.grassDirtWarp;
    pz += (warpZ - 0.5) * settings.grassDirtWarp;
  }
  const field = fbm2(px, pz, 4, 0.5, 2.03);
  const threshold = 1 - settings.grassDirtCoverage;
  return smoothstep(
    threshold - settings.grassDirtSoftness,
    threshold + settings.grassDirtSoftness,
    field,
  );
}

export function seededRandom(seed: number) {
  let state = (seed * 1664525 + 1013904223) >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}
