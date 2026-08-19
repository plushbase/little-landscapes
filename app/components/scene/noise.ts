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

function infiniteTerrainHeightAt(x: number, z: number, settings: StudioSettings) {
  const offset = seedDomain(settings.seed);
  // mesqme/infinite-terrain samples one deterministic world-space noise field
  // continuously across every chunk. A restrained second octave keeps that
  // unbounded character while remaining smooth in this editor preview.
  const px = x * settings.infiniteScale + offset[0];
  const pz = z * settings.infiniteScale + offset[1];
  const broad = vnoise2(px, pz) * 2 - 1;
  const detail = vnoise2(px * 2.04 + 31.7, pz * 2.04 - 19.3) * 2 - 1;
  return (broad * 0.82 + detail * 0.18) * settings.infiniteAmplitude;
}

/** Macro terrain before filters, sculpting, water, shore and path carving. */
function littleTerrainBaseHeightAt(x: number, z: number, settings: StudioSettings) {
  const offset = seedDomain(settings.seed);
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

  return Math.max(
    -0.46,
    Math.min(
      heightScale * 1.15,
      crown + rollingHeight + ridgeHeight + fineHeight - channelDepth - 0.27,
    ),
  );
}

function terrainRecipeHeightAt(
  baseHeight: number,
  x: number,
  z: number,
  settings: StudioSettings,
) {
  if (settings.terrainRecipe === "Original") return baseHeight;
  const heightScale = settings.terrainHeight;
  const broad = fbm(x, z, settings.seed + 13031, {
    octaves: 3,
    persistence: 0.48,
    lacunarity: 1.92,
    frequency: 0.095,
  });
  switch (settings.terrainRecipe) {
    case "Rolling Hills": {
      const rollingTarget = -0.2 + (broad - 0.34) * heightScale * 0.92;
      return baseHeight * 0.42 + rollingTarget * 0.58;
    }
    case "Archipelago": {
      const islandField = fbm(x, z, settings.seed + 27109, {
        octaves: 3,
        persistence: 0.54,
        lacunarity: 2.08,
        frequency: 0.19,
      });
      const islandMask = smoothstep(0.37, 0.69, islandField + (broad - 0.5) * 0.22);
      const floor = settings.waterLevel - 0.3;
      return floor + (baseHeight - floor) * (0.16 + islandMask * 0.98);
    }
    case "River Valley": {
      const composition = compositionMasksAt(x, z, settings);
      const valley = Math.max(composition.stream, composition.water * 0.58);
      return baseHeight - valley * heightScale * 0.22;
    }
    case "Canyon": {
      const composition = compositionMasksAt(x, z, settings);
      const channel = Math.max(composition.stream, composition.water * 0.46);
      const shoulder = smoothstep(0.08, 0.38, channel) - smoothstep(0.54, 0.9, channel);
      return baseHeight - channel * heightScale * 0.38 + shoulder * heightScale * 0.1;
    }
    case "Plateau": {
      const stepSize = Math.max(0.16, heightScale * 0.14);
      const normalized = (baseHeight + 0.62) / stepSize;
      const lower = Math.floor(normalized);
      const fraction = normalized - lower;
      const softStep = lower + smoothstep(0.32, 0.68, fraction);
      const plateau = softStep * stepSize - 0.62;
      return baseHeight * 0.3 + plateau * 0.7;
    }
    default:
      return baseHeight;
  }
}

function applyHydrologyAndPaths(
  sourceHeight: number,
  x: number,
  z: number,
  settings: StudioSettings,
) {
  let directedHeight = sourceHeight;
  const heightScale = settings.terrainHeight;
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

interface TerrainField {
  halfSize: number;
  segments: number;
  width: number;
  shaped: Float32Array;
  height: Float32Array;
  elevation: Float32Array;
  slope: Float32Array;
  roughness: Float32Array;
}

const LITTLE_TERRAIN_SIZE = 18;
const terrainFieldCache = new WeakMap<StudioSettings, TerrainField>();

function gridIndex(x: number, z: number, width: number) {
  return z * width + x;
}

function boxSmooth(source: Float32Array, width: number, mix: number) {
  const result = new Float32Array(source.length);
  const height = source.length / width;
  for (let z = 0; z < height; z += 1) {
    for (let x = 0; x < width; x += 1) {
      let total = 0;
      let count = 0;
      for (let dz = -1; dz <= 1; dz += 1) {
        const sampleZ = z + dz;
        if (sampleZ < 0 || sampleZ >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const sampleX = x + dx;
          if (sampleX < 0 || sampleX >= width) continue;
          total += source[gridIndex(sampleX, sampleZ, width)];
          count += 1;
        }
      }
      const index = gridIndex(x, z, width);
      const average = total / Math.max(1, count);
      result[index] = source[index] + (average - source[index]) * mix;
    }
  }
  return result;
}

function medianSmooth(source: Float32Array, width: number, mix: number) {
  const result = new Float32Array(source.length);
  const height = source.length / width;
  const neighbors: number[] = [];
  for (let z = 0; z < height; z += 1) {
    for (let x = 0; x < width; x += 1) {
      neighbors.length = 0;
      for (let dz = -1; dz <= 1; dz += 1) {
        const sampleZ = z + dz;
        if (sampleZ < 0 || sampleZ >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const sampleX = x + dx;
          if (sampleX < 0 || sampleX >= width) continue;
          neighbors.push(source[gridIndex(sampleX, sampleZ, width)]);
        }
      }
      neighbors.sort((a, b) => a - b);
      const middle = Math.floor(neighbors.length / 2);
      const median = neighbors.length % 2
        ? neighbors[middle]
        : (neighbors[middle - 1] + neighbors[middle]) * 0.5;
      const index = gridIndex(x, z, width);
      result[index] = source[index] + (median - source[index]) * mix;
    }
  }
  return result;
}

function conservativeSmooth(source: Float32Array, width: number, strength: number) {
  const result = new Float32Array(source);
  const height = source.length / width;
  const rangeMultiplier = 1.45 - strength * 0.72;
  for (let z = 1; z < height - 1; z += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      let minimum = Number.POSITIVE_INFINITY;
      let maximum = Number.NEGATIVE_INFINITY;
      for (let dz = -1; dz <= 1; dz += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dz === 0) continue;
          const value = source[gridIndex(x + dx, z + dz, width)];
          minimum = Math.min(minimum, value);
          maximum = Math.max(maximum, value);
        }
      }
      const middle = (minimum + maximum) * 0.5;
      const halfRange = (maximum - minimum) * 0.5 * rangeMultiplier;
      const index = gridIndex(x, z, width);
      result[index] = Math.max(middle - halfRange, Math.min(middle + halfRange, source[index]));
    }
  }
  return result;
}

function applyTerrainSmoothing(source: Float32Array, width: number, settings: StudioSettings) {
  const strength = clamp01(settings.terrainSmoothingStrength);
  if (strength <= 0.001) return source;
  switch (settings.terrainSmoothing) {
    case "Soft": {
      const first = boxSmooth(source, width, 0.32 + strength * 0.42);
      return boxSmooth(first, width, 0.24 + strength * 0.36);
    }
    case "Preserve Ridges": {
      const conserved = conservativeSmooth(source, width, strength);
      return boxSmooth(conserved, width, 0.05 + strength * 0.1);
    }
    case "Cleanup Spikes": {
      const median = medianSmooth(source, width, 0.38 + strength * 0.58);
      return boxSmooth(median, width, 0.04 + strength * 0.08);
    }
    case "Natural":
    default:
      return boxSmooth(source, width, 0.1 + strength * 0.26);
  }
}

function sculptInfluence(distance: number, radius: number, strength: number) {
  if (distance >= radius) return 0;
  const normalized = distance / Math.max(radius, 0.001);
  return (1 - normalized * normalized * (3 - 2 * normalized)) * clamp01(strength);
}

function applyTerrainSculpting(
  source: Float32Array,
  width: number,
  segments: number,
  settings: StudioSettings,
) {
  const strokes = settings.terrainPaintStrokes ?? [];
  if (!strokes.length) return source;
  const result = new Float32Array(source);
  const step = LITTLE_TERRAIN_SIZE / segments;
  const half = LITTLE_TERRAIN_SIZE * 0.5;
  for (const stroke of strokes) {
    const radius = Math.max(stroke.radius, step * 1.25);
    const minX = Math.max(0, Math.floor((stroke.x - radius + half) / step));
    const maxX = Math.min(segments, Math.ceil((stroke.x + radius + half) / step));
    const minZ = Math.max(0, Math.floor((stroke.z - radius + half) / step));
    const maxZ = Math.min(segments, Math.ceil((stroke.z + radius + half) / step));
    const smoothingSource = stroke.mode === "Smooth" ? boxSmooth(result, width, 1) : null;
    for (let zIndex = minZ; zIndex <= maxZ; zIndex += 1) {
      const worldZ = -half + zIndex * step;
      for (let xIndex = minX; xIndex <= maxX; xIndex += 1) {
        const worldX = -half + xIndex * step;
        const influence = sculptInfluence(
          Math.hypot(worldX - stroke.x, worldZ - stroke.z),
          radius,
          stroke.strength,
        );
        if (influence <= 0) continue;
        const index = gridIndex(xIndex, zIndex, width);
        const displacement = settings.terrainHeight * 0.12 * influence;
        if (stroke.mode === "Raise") result[index] += displacement;
        else if (stroke.mode === "Lower") result[index] -= displacement;
        else if (stroke.mode === "Flatten") {
          const target = stroke.targetHeight ?? settings.waterLevel + 0.28;
          result[index] += (target - result[index]) * influence * 0.72;
        } else if (smoothingSource) {
          result[index] += (smoothingSource[index] - result[index]) * influence * 0.86;
        }
      }
    }
  }
  return result;
}

function buildTerrainField(settings: StudioSettings): TerrainField {
  const segments = Math.max(48, Math.min(160, Math.round(settings.terrainFieldSegments || 144)));
  const width = segments + 1;
  const halfSize = LITTLE_TERRAIN_SIZE * 0.5;
  const step = LITTLE_TERRAIN_SIZE / segments;
  const source = new Float32Array(width * width);
  for (let zIndex = 0; zIndex <= segments; zIndex += 1) {
    const z = -halfSize + zIndex * step;
    for (let xIndex = 0; xIndex <= segments; xIndex += 1) {
      const x = -halfSize + xIndex * step;
      const base = littleTerrainBaseHeightAt(x, z, settings);
      source[gridIndex(xIndex, zIndex, width)] = terrainRecipeHeightAt(base, x, z, settings);
    }
  }
  const smoothed = applyTerrainSmoothing(source, width, settings);
  const shaped = applyTerrainSculpting(smoothed, width, segments, settings);
  const height = new Float32Array(shaped.length);
  let minimum = Number.POSITIVE_INFINITY;
  let maximum = Number.NEGATIVE_INFINITY;
  for (let zIndex = 0; zIndex <= segments; zIndex += 1) {
    const z = -halfSize + zIndex * step;
    for (let xIndex = 0; xIndex <= segments; xIndex += 1) {
      const x = -halfSize + xIndex * step;
      const index = gridIndex(xIndex, zIndex, width);
      const value = applyHydrologyAndPaths(shaped[index], x, z, settings);
      height[index] = value;
      minimum = Math.min(minimum, value);
      maximum = Math.max(maximum, value);
    }
  }
  const elevation = new Float32Array(height.length);
  const slope = new Float32Array(height.length);
  const roughness = new Float32Array(height.length);
  const range = Math.max(0.001, maximum - minimum);
  for (let zIndex = 0; zIndex <= segments; zIndex += 1) {
    for (let xIndex = 0; xIndex <= segments; xIndex += 1) {
      const index = gridIndex(xIndex, zIndex, width);
      const left = height[gridIndex(Math.max(0, xIndex - 1), zIndex, width)];
      const right = height[gridIndex(Math.min(segments, xIndex + 1), zIndex, width)];
      const top = height[gridIndex(xIndex, Math.max(0, zIndex - 1), width)];
      const bottom = height[gridIndex(xIndex, Math.min(segments, zIndex + 1), width)];
      const localSlope = Math.hypot((right - left) / (step * 2), (bottom - top) / (step * 2));
      const average = (left + right + top + bottom) * 0.25;
      elevation[index] = clamp01((height[index] - minimum) / range);
      slope[index] = smoothstep(0.03, 0.82, localSlope);
      roughness[index] = smoothstep(0.006, 0.12, Math.abs(height[index] - average));
    }
  }
  return { halfSize, segments, width, shaped, height, elevation, slope, roughness };
}

function terrainFieldFor(settings: StudioSettings) {
  const cached = terrainFieldCache.get(settings);
  if (cached) return cached;
  const field = buildTerrainField(settings);
  terrainFieldCache.set(settings, field);
  return field;
}

function sampleTerrainGrid(field: TerrainField, values: Float32Array, x: number, z: number) {
  const normalizedX = clamp01((x + field.halfSize) / (field.halfSize * 2)) * field.segments;
  const normalizedZ = clamp01((z + field.halfSize) / (field.halfSize * 2)) * field.segments;
  const x0 = Math.floor(normalizedX);
  const z0 = Math.floor(normalizedZ);
  const x1 = Math.min(field.segments, x0 + 1);
  const z1 = Math.min(field.segments, z0 + 1);
  const blendX = normalizedX - x0;
  const blendZ = normalizedZ - z0;
  const top = values[gridIndex(x0, z0, field.width)] * (1 - blendX) +
    values[gridIndex(x1, z0, field.width)] * blendX;
  const bottom = values[gridIndex(x0, z1, field.width)] * (1 - blendX) +
    values[gridIndex(x1, z1, field.width)] * blendX;
  return top * (1 - blendZ) + bottom * blendZ;
}

export interface TerrainDiagnostics {
  elevation: number;
  slope: number;
  roughness: number;
  shapedHeight: number;
  finalHeight: number;
}

/** Shared cached field sampled by geometry, ecology, water, camera and collision. */
export function terrainHeightAt(x: number, z: number, settings: StudioSettings) {
  if (settings.terrainStyle === "Infinite Terrain") {
    return infiniteTerrainHeightAt(x, z, settings);
  }
  const field = terrainFieldFor(settings);
  return sampleTerrainGrid(field, field.height, x, z);
}

export function terrainDiagnosticsAt(
  x: number,
  z: number,
  settings: StudioSettings,
): TerrainDiagnostics {
  if (settings.terrainStyle === "Infinite Terrain") {
    const finalHeight = infiniteTerrainHeightAt(x, z, settings);
    const step = 0.16;
    const slope = Math.hypot(
      infiniteTerrainHeightAt(x + step, z, settings) - finalHeight,
      infiniteTerrainHeightAt(x, z + step, settings) - finalHeight,
    ) / step;
    return {
      elevation: clamp01(finalHeight / Math.max(0.01, settings.infiniteAmplitude) * 0.5 + 0.5),
      slope: smoothstep(0.03, 0.82, slope),
      roughness: 0,
      shapedHeight: finalHeight,
      finalHeight,
    };
  }
  const field = terrainFieldFor(settings);
  return {
    elevation: sampleTerrainGrid(field, field.elevation, x, z),
    slope: sampleTerrainGrid(field, field.slope, x, z),
    roughness: sampleTerrainGrid(field, field.roughness, x, z),
    shapedHeight: sampleTerrainGrid(field, field.shaped, x, z),
    finalHeight: sampleTerrainGrid(field, field.height, x, z),
  };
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
