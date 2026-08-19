import { compositionMasksAt, compositionPathPoint, compositionPlanFor } from "./composition";
import { seededRandom, terrainHeightAt } from "./noise";
import type { StructureStyle, StudioSettings } from "./types";

export type StructureArchetype =
  | "Cottage"
  | "Longhouse"
  | "Chapel"
  | "Watchtower"
  | "Pavilion";

export interface StructureSite {
  id: string;
  archetype: StructureArchetype;
  x: number;
  y: number;
  z: number;
  rotation: number;
  width: number;
  depth: number;
  scale: number;
  variant: number;
  pathX: number;
  pathZ: number;
}

export interface StructureRuleTrace {
  rule: string;
  matches: number;
  applied: number;
}

export interface SettlementPlan {
  seed: number;
  style: StructureStyle;
  sites: StructureSite[];
  rules: StructureRuleTrace[];
  diagnostics: {
    requestedSites: number;
    rejectedWater: number;
    rejectedSlope: number;
    rejectedOverlap: number;
    rejectedEdge: number;
    landmark: StructureArchetype | null;
  };
}

interface CandidateSite {
  x: number;
  y: number;
  z: number;
  pathX: number;
  pathZ: number;
  rotation: number;
  width: number;
  depth: number;
  scale: number;
  variant: number;
  slope: number;
  water: number;
}

const STYLE_SEQUENCE: Record<Exclude<StructureStyle, "Off">, StructureArchetype[]> = {
  "Cottage Hamlet": ["Cottage", "Cottage", "Longhouse", "Cottage", "Cottage"],
  "Lakeside Villas": ["Longhouse", "Cottage", "Pavilion", "Longhouse", "Cottage"],
  "Woodland Chapel": ["Cottage", "Chapel", "Cottage", "Longhouse", "Cottage"],
  "Watchtower Outpost": ["Cottage", "Watchtower", "Longhouse", "Cottage"],
  "Mixed Village": ["Cottage", "Longhouse", "Pavilion", "Chapel", "Cottage", "Watchtower"],
};

const LANDMARK_BY_STYLE: Partial<Record<StructureStyle, StructureArchetype>> = {
  "Lakeside Villas": "Pavilion",
  "Woodland Chapel": "Chapel",
  "Watchtower Outpost": "Watchtower",
};

const settlementPlanCache = new WeakMap<StudioSettings, SettlementPlan>();

function dimensionsFor(archetype: StructureArchetype, scale: number) {
  switch (archetype) {
    case "Longhouse":
      return { width: 0.96 * scale, depth: 0.62 * scale };
    case "Chapel":
      return { width: 0.72 * scale, depth: 0.94 * scale };
    case "Watchtower":
      return { width: 0.6 * scale, depth: 0.6 * scale };
    case "Pavilion":
      return { width: 0.78 * scale, depth: 0.78 * scale };
    default:
      return { width: 0.7 * scale, depth: 0.58 * scale };
  }
}

function terrainSlopeAt(x: number, z: number, settings: StudioSettings) {
  const center = terrainHeightAt(x, z, settings);
  const distance = 0.2;
  return Math.max(
    Math.abs(terrainHeightAt(x + distance, z, settings) - center),
    Math.abs(terrainHeightAt(x - distance, z, settings) - center),
    Math.abs(terrainHeightAt(x, z + distance, settings) - center),
    Math.abs(terrainHeightAt(x, z - distance, settings) - center),
  );
}

function candidateSites(settings: StudioSettings, requestedSites: number) {
  const random = seededRandom(settings.seed + settings.structureSeedOffset * 7919 + 46271);
  const composition = compositionPlanFor(settings);
  const candidates: CandidateSite[] = [];
  const candidateCount = Math.max(28, requestedSites * 10);

  for (let index = 0; index < candidateCount; index += 1) {
    const pathT = 0.12 + ((index + random() * 0.8) / candidateCount) * 0.78;
    const path = compositionPathPoint(composition, Math.min(0.94, pathT));
    const before = compositionPathPoint(composition, Math.max(0, pathT - 0.025));
    const after = compositionPathPoint(composition, Math.min(1, pathT + 0.025));
    const tangentX = after.x - before.x;
    const tangentZ = after.z - before.z;
    const tangentLength = Math.hypot(tangentX, tangentZ) || 1;
    const normalX = -tangentZ / tangentLength;
    const normalZ = tangentX / tangentLength;
    const side = index % 2 === 0 ? -1 : 1;
    const setback = 0.48 + random() * 0.54;
    const drift = (random() - 0.5) * 0.26;
    const x = path.x + normalX * setback * side + tangentX / tangentLength * drift;
    const z = path.z + normalZ * setback * side + tangentZ / tangentLength * drift;
    const y = terrainHeightAt(x, z, settings);
    const scale = settings.structureScale * (0.9 + (random() - 0.5) * settings.structureVariation * 0.24);
    const provisional = dimensionsFor("Cottage", scale);

    candidates.push({
      x,
      y,
      z,
      pathX: path.x,
      pathZ: path.z,
      rotation: Math.atan2(path.x - x, path.z - z) + (random() - 0.5) * 0.14,
      width: provisional.width,
      depth: provisional.depth,
      scale,
      variant: Math.floor(random() * 4),
      slope: terrainSlopeAt(x, z, settings),
      water: compositionMasksAt(x, z, settings).water,
    });
  }

  return candidates;
}

function selectArchetype(style: Exclude<StructureStyle, "Off">, index: number) {
  const sequence = STYLE_SEQUENCE[style];
  return sequence[index % sequence.length];
}

/**
 * A compact browser-side adaptation of MarkovJunior's ordered rewrite model:
 * rules run in order, consume matching plot candidates, and never use randomness
 * to repair an invalid placement. The serializable plan is compiled separately.
 */
export function createSettlementPlan(settings: StudioSettings): SettlementPlan {
  const cached = settlementPlanCache.get(settings);
  if (cached) return cached;
  if (settings.structureStyle === "Off" || settings.terrainStyle !== "Little Landscapes") {
    const emptyPlan: SettlementPlan = {
      seed: settings.seed,
      style: settings.structureStyle,
      sites: [],
      rules: [],
      diagnostics: {
        requestedSites: 0,
        rejectedWater: 0,
        rejectedSlope: 0,
        rejectedOverlap: 0,
        rejectedEdge: 0,
        landmark: null,
      },
    };
    settlementPlanCache.set(settings, emptyPlan);
    return emptyPlan;
  }

  const style = settings.structureStyle;
  const requestedSites = Math.max(2, Math.round(2 + settings.structureDensity * 7));
  const candidates = candidateSites(settings, requestedSites);
  const rules: StructureRuleTrace[] = [];
  const diagnostics = {
    requestedSites,
    rejectedWater: 0,
    rejectedSlope: 0,
    rejectedOverlap: 0,
    rejectedEdge: 0,
    landmark: LANDMARK_BY_STYLE[style] ?? null,
  };

  const dryCandidates = candidates.filter((candidate) => {
    const valid = candidate.water < 0.08 && candidate.y > settings.waterLevel + 0.11;
    if (!valid) diagnostics.rejectedWater += 1;
    return valid;
  });
  rules.push({ rule: "water -> reserved", matches: candidates.length, applied: diagnostics.rejectedWater });

  const gentleCandidates = dryCandidates.filter((candidate) => {
    const valid = candidate.slope < 0.17;
    if (!valid) diagnostics.rejectedSlope += 1;
    return valid;
  });
  rules.push({ rule: "steep -> reserved", matches: dryCandidates.length, applied: diagnostics.rejectedSlope });

  const boundedCandidates = gentleCandidates.filter((candidate) => {
    const valid = Math.hypot(candidate.x, candidate.z) < settings.islandSize * 0.78;
    if (!valid) diagnostics.rejectedEdge += 1;
    return valid;
  });
  rules.push({ rule: "edge -> landscape", matches: gentleCandidates.length, applied: diagnostics.rejectedEdge });

  const sites: StructureSite[] = [];
  for (const candidate of boundedCandidates) {
    if (sites.length >= requestedSites) break;
    const archetype = selectArchetype(style, sites.length);
    const dimensions = dimensionsFor(archetype, candidate.scale);
    const clearance = Math.max(dimensions.width, dimensions.depth) * 0.78 + 0.34;
    if (sites.some((site) => Math.hypot(site.x - candidate.x, site.z - candidate.z) < clearance)) {
      diagnostics.rejectedOverlap += 1;
      continue;
    }
    sites.push({
      id: `structure-${sites.length}`,
      archetype,
      x: candidate.x,
      y: candidate.y,
      z: candidate.z,
      rotation: candidate.rotation,
      width: dimensions.width,
      depth: dimensions.depth,
      scale: candidate.scale,
      variant: candidate.variant,
      pathX: candidate.pathX,
      pathZ: candidate.pathZ,
    });
  }
  rules.push({ rule: "clear + path -> plot", matches: boundedCandidates.length, applied: sites.length });
  rules.push({ rule: "plot + plot -> spacing", matches: boundedCandidates.length, applied: diagnostics.rejectedOverlap });

  const landmark = diagnostics.landmark;
  if (landmark && sites.length > 0 && !sites.some((site) => site.archetype === landmark)) {
    const site = sites[Math.min(1, sites.length - 1)];
    const dimensions = dimensionsFor(landmark, site.scale);
    site.archetype = landmark;
    site.width = dimensions.width;
    site.depth = dimensions.depth;
    rules.push({ rule: `plot -> ${landmark.toLowerCase()}`, matches: 1, applied: 1 });
  }

  const plan: SettlementPlan = {
    seed: settings.seed + settings.structureSeedOffset,
    style,
    sites,
    rules,
    diagnostics,
  };
  settlementPlanCache.set(settings, plan);
  return plan;
}

/** Shared clearing mask so grass, trees, rocks, and flowers respect compiled plots. */
export function structureClearanceAt(x: number, z: number, settings: StudioSettings) {
  let influence = 0;
  for (const site of createSettlementPlan(settings).sites) {
    const dx = x - site.x;
    const dz = z - site.z;
    const cosine = Math.cos(site.rotation);
    const sine = Math.sin(site.rotation);
    const localX = dx * cosine - dz * sine;
    const localZ = dx * sine + dz * cosine;
    const halfWidth = site.width * 0.5 + 0.16;
    const halfDepth = site.depth * 0.5 + 0.16;
    const normalized = Math.max(Math.abs(localX) / halfWidth, Math.abs(localZ) / halfDepth);
    const siteInfluence = 1 - Math.min(1, Math.max(0, (normalized - 0.88) / 0.48));
    influence = Math.max(influence, siteInfluence);
  }
  return influence;
}
