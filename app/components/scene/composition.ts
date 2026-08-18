import type { StudioSettings, WaterPaintStroke } from "./types";

export interface CompositionPoint {
  x: number;
  z: number;
}

export interface CompositionLake extends CompositionPoint {
  radiusX: number;
  radiusZ: number;
  depth: number;
  angle: number;
}

export interface CompositionWaterChannel {
  start: CompositionPoint;
  end: CompositionPoint;
  width: number;
}

export interface CompositionCluster extends CompositionPoint {
  radius: number;
  weight: number;
}

export interface CompositionPlan {
  primary: CompositionPoint;
  secondary: CompositionPoint;
  lake: CompositionLake;
  pond: CompositionLake;
  waterBodies: CompositionLake[];
  waterChannels: CompositionWaterChannel[];
  streamEnd: CompositionPoint;
  streamWidth: number;
  pathBend: CompositionPoint;
  treeClusters: CompositionCluster[];
  rockAnchors: CompositionPoint[];
  flowerPatches: CompositionCluster[];
  scenicAngle: number;
}

export interface CompositionMasks {
  water: number;
  lake: number;
  stream: number;
  painted: number;
  paintDepth: number;
  shore: number;
  wet: number;
  path: number;
  primaryOpen: number;
  secondaryOpen: number;
  canopy: number;
  flowers: number;
  meadow: number;
}

export function waterPaintStrokeConnects(
  strokes: WaterPaintStroke[],
  index: number,
) {
  if (index <= 0) return false;
  const stroke = strokes[index];
  const previous = strokes[index - 1];
  if (stroke.connectFromPrevious !== undefined) return stroke.connectFromPrevious;
  // Legacy saved points predate explicit stroke connections. Join nearby,
  // same-action samples so existing painted channels heal after refresh.
  return (
    stroke.mode === previous.mode &&
    Math.hypot(stroke.x - previous.x, stroke.z - previous.z) <=
      Math.max(stroke.radius, previous.radius) * 2.75
  );
}

function clamp01(value: number) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function smoothstep(edge0: number, edge1: number, value: number) {
  const t = clamp01((value - edge0) / Math.max(edge1 - edge0, 0.0001));
  return t * t * (3 - 2 * t);
}

function organicWaterEdge(
  x: number,
  z: number,
  seed: number,
  scale: number,
) {
  const phase = seed * 0.017;
  return (
    Math.sin((x + phase) * scale * 1.37) * 0.48 +
    Math.sin((z - phase * 0.7) * scale * 2.11) * 0.32 +
    Math.sin((x + z + phase * 0.23) * scale * 0.73) * 0.2
  );
}

function seeded(seed: number) {
  let state = (seed * 1664525 + 1013904223) >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function pointAlongQuadratic(
  start: CompositionPoint,
  bend: CompositionPoint,
  end: CompositionPoint,
  t: number,
) {
  const inverse = 1 - t;
  return {
    x: inverse * inverse * start.x + 2 * inverse * t * bend.x + t * t * end.x,
    z: inverse * inverse * start.z + 2 * inverse * t * bend.z + t * t * end.z,
  };
}

export function compositionPathPoint(plan: CompositionPlan, t: number) {
  return pointAlongQuadratic(plan.primary, plan.pathBend, plan.secondary, clamp01(t));
}

function distanceToSegment(
  x: number,
  z: number,
  start: CompositionPoint,
  end: CompositionPoint,
) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const lengthSquared = dx * dx + dz * dz;
  const t = lengthSquared > 0.0001
    ? clamp01(((x - start.x) * dx + (z - start.z) * dz) / lengthSquared)
    : 0;
  return Math.hypot(x - (start.x + dx * t), z - (start.z + dz * t));
}

export function distanceToCompositionPath(
  x: number,
  z: number,
  start: CompositionPoint,
  bend: CompositionPoint,
  end: CompositionPoint,
) {
  let distance = Number.POSITIVE_INFINITY;
  let previous = start;
  for (let step = 1; step <= 14; step += 1) {
    const point = pointAlongQuadratic(start, bend, end, step / 14);
    distance = Math.min(distance, distanceToSegment(x, z, previous, point));
    previous = point;
  }
  return distance;
}

export function compositionWaterBodyDistance(x: number, z: number, lake: CompositionLake) {
  const deltaX = x - lake.x;
  const deltaZ = z - lake.z;
  const cosine = Math.cos(lake.angle);
  const sine = Math.sin(lake.angle);
  const localX = deltaX * cosine + deltaZ * sine;
  const localZ = -deltaX * sine + deltaZ * cosine;
  return Math.hypot(
    localX / Math.max(lake.radiusX, 0.01),
    localZ / Math.max(lake.radiusZ, 0.01),
  );
}

const planCache = new Map<string, CompositionPlan>();

export function waterSeedFor(settings: StudioSettings) {
  return settings.separateWaterSeed ? settings.waterSeed : settings.seed;
}

export function compositionPlanFor(settings: StudioSettings): CompositionPlan {
  const effectiveWaterSeed = waterSeedFor(settings);
  const key = `${settings.seed}|${effectiveWaterSeed}|${settings.waterPattern}|${settings.terrainStyle}|${settings.islandSize}|${settings.infiniteChunkSize}`;
  const cached = planCache.get(key);
  if (cached) return cached;
  const random = seeded(settings.seed + 19021);
  const waterRandom = seeded(effectiveWaterSeed + 47311);
  const extent = settings.terrainStyle === "Infinite Terrain"
    ? settings.infiniteChunkSize * 1.05
    : Math.min(6.6, settings.islandSize * 0.72);
  const landscapeHalfSize = settings.terrainStyle === "Infinite Terrain"
    ? settings.infiniteChunkSize * 1.5
    : 9;
  // Boundary outlets continue beyond the rendered plane. This lets rivers
  // leave the landscape as an intentional open channel instead of exposing a
  // rounded shader cap at the edge of the canvas.
  const boundaryReach = (landscapeHalfSize + 0.85) / Math.max(extent, 0.01);
  const axis = random() * Math.PI * 2;
  const primaryRadius = extent * (0.18 + random() * 0.08);
  const primary = {
    x: Math.cos(axis) * primaryRadius,
    z: Math.sin(axis) * primaryRadius,
  };
  const secondaryAngle = axis + Math.PI * (0.76 + random() * 0.22);
  const secondaryRadius = extent * (0.32 + random() * 0.08);
  const secondary = {
    x: Math.cos(secondaryAngle) * secondaryRadius,
    z: Math.sin(secondaryAngle) * secondaryRadius,
  };
  const waterAngle = waterRandom() * Math.PI * 2;
  const along = { x: Math.cos(waterAngle), z: Math.sin(waterAngle) };
  const across = { x: -along.z, z: along.x };
  const waterPoint = (alongAmount: number, acrossAmount: number): CompositionPoint => ({
    x: along.x * alongAmount * extent + across.x * acrossAmount * extent,
    z: along.z * alongAmount * extent + across.z * acrossAmount * extent,
  });
  const boundaryWaterPoint = (
    direction: -1 | 1,
    acrossAmount: number,
  ): CompositionPoint => waterPoint(direction * boundaryReach, acrossAmount);
  const waterBody = (
    alongAmount: number,
    acrossAmount: number,
    radiusX: number,
    radiusZ: number,
    depth: number,
    angleOffset = 0,
  ): CompositionLake => ({
    ...waterPoint(alongAmount, acrossAmount),
    radiusX,
    radiusZ,
    depth,
    angle: waterAngle + angleOffset,
  });
  const channel = (
    start: CompositionPoint,
    end: CompositionPoint,
    width: number,
  ): CompositionWaterChannel => ({ start, end, width });

  const littleLandscapesNetwork = () => {
    // The reference generator gets its water variety from a seeded river spine
    // plus WFC water-edge growth. Here we recreate that topology with smooth
    // ellipses and reaches: every seed changes the spine, basin count, branches,
    // widths, and which reaches reconnect around pockets of land.
    const topology = Math.floor(waterRandom() * 3);
    const mainCount = topology === 1 ? 6 : 5;
    const phase = waterRandom() * Math.PI * 2;
    const bendFrequency = topology === 0 ? 1.35 : topology === 1 ? 2.45 : 1.8;
    const bendAmount = topology === 0 ? 0.16 : topology === 1 ? 0.22 : 0.19;
    const mainPoints: CompositionPoint[] = [];
    const bodies: CompositionLake[] = [];

    for (let index = 0; index < mainCount; index += 1) {
      const t = index / (mainCount - 1);
      const alongAmount = -0.84 + t * 1.68 + (waterRandom() - 0.5) * 0.055;
      const acrossAmount =
        Math.sin(t * Math.PI * bendFrequency + phase) * bendAmount +
        (waterRandom() - 0.5) * 0.09;
      const point = waterPoint(alongAmount, acrossAmount);
      const centrality = 1 - Math.abs(t - 0.5) * 1.25;
      mainPoints.push(point);
      bodies.push({
        ...point,
        radiusX: 0.48 + waterRandom() * 0.42 + centrality * (topology === 0 ? 0.42 : 0.2),
        radiusZ: 0.36 + waterRandom() * 0.3 + centrality * (topology === 2 ? 0.3 : 0.16),
        depth: 0.38 + waterRandom() * 0.42 + centrality * 0.14,
        angle: waterAngle + (waterRandom() - 0.5) * 0.9,
      });
    }

    const channels: CompositionWaterChannel[] = mainPoints
      .slice(0, -1)
      .map((point, index) =>
        channel(
          point,
          mainPoints[index + 1],
          (topology === 1 ? 0.18 : 0.22) + waterRandom() * 0.13,
        ));

    // Reserve two of the eight shader channel slots for true inlet/outlet
    // reaches that cross the landscape boundary.
    const sideCount = topology === 1 ? 1 : 2;
    const sideBodies: CompositionLake[] = [];
    for (let index = 0; index < sideCount; index += 1) {
      const anchorIndex = 1 + ((index * 2 + topology) % (mainCount - 2));
      const anchorT = anchorIndex / (mainCount - 1);
      const side = (index + topology) % 2 === 0 ? 1 : -1;
      const alongAmount = -0.84 + anchorT * 1.68 + (waterRandom() - 0.5) * 0.16;
      const spineAcross = Math.sin(anchorT * Math.PI * bendFrequency + phase) * bendAmount;
      const acrossAmount = spineAcross + side * (0.25 + waterRandom() * 0.16);
      const point = waterPoint(alongAmount, acrossAmount);
      const basin: CompositionLake = {
        ...point,
        radiusX: 0.48 + waterRandom() * (topology === 2 ? 0.58 : 0.4),
        radiusZ: 0.36 + waterRandom() * (topology === 0 ? 0.46 : 0.34),
        depth: 0.3 + waterRandom() * 0.42,
        angle: waterAngle + side * (0.45 + waterRandom() * 0.5),
      };
      sideBodies.push(basin);
      bodies.push(basin);
      channels.push(channel(mainPoints[anchorIndex], basin, 0.13 + waterRandom() * 0.1));
    }

    channels.push(
      channel(
        boundaryWaterPoint(-1, -0.02 + Math.sin(phase) * 0.08),
        mainPoints[0],
        0.24 + waterRandom() * 0.09,
      ),
      channel(
        mainPoints[mainPoints.length - 1],
        boundaryWaterPoint(1, 0.02 + Math.sin(phase + 1.7) * 0.08),
        0.28 + waterRandom() * 0.1,
      ),
    );
    return { bodies, channels };
  };

  let waterBodies: CompositionLake[];
  let waterChannels: CompositionWaterChannel[];
  switch (settings.waterPattern) {
    case "Glacial Lake": {
      const mainLake = waterBody(
        0.02 + (waterRandom() - 0.5) * 0.05,
        (waterRandom() - 0.5) * 0.04,
        4.15 + waterRandom() * 0.42,
        2.15 + waterRandom() * 0.28,
        0.9 + waterRandom() * 0.14,
        (waterRandom() - 0.5) * 0.16,
      );
      const headwater = waterBody(
        -0.64,
        0.02 + (waterRandom() - 0.5) * 0.08,
        0.66 + waterRandom() * 0.18,
        0.46 + waterRandom() * 0.14,
        0.48 + waterRandom() * 0.12,
        (waterRandom() - 0.5) * 0.34,
      );
      const outlet = boundaryWaterPoint(1, (waterRandom() - 0.5) * 0.05);
      waterBodies = [mainLake, headwater];
      waterChannels = [
        channel(headwater, mainLake, 0.22 + waterRandom() * 0.05),
        channel(mainLake, outlet, 0.28 + waterRandom() * 0.06),
      ];
      break;
    }
    case "Little Landscapes Network": {
      const network = littleLandscapesNetwork();
      waterBodies = network.bodies;
      waterChannels = network.channels;
      break;
    }
    case "Meandering River": {
      const points = [
        boundaryWaterPoint(-1, -0.02 - waterRandom() * 0.06),
        waterPoint(-0.76, -0.08 - waterRandom() * 0.08),
        waterPoint(-0.28, 0.18 + waterRandom() * 0.08),
        waterPoint(0.24, -0.2 - waterRandom() * 0.08),
        waterPoint(0.76, 0.08 + waterRandom() * 0.08),
        boundaryWaterPoint(1, 0.02 + waterRandom() * 0.06),
      ];
      waterBodies = points.map((point, index) => ({
        ...point,
        radiusX: 0.48 + waterRandom() * 0.22 + (index === 2 ? 0.16 : 0),
        radiusZ: 0.34 + waterRandom() * 0.15,
        depth: 0.38 + waterRandom() * 0.24,
        angle: waterAngle + (index % 2 ? 0.32 : -0.25),
      }));
      waterChannels = points.slice(0, -1).map((point, index) =>
        channel(
          point,
          points[index + 1],
          (index === 0 || index === points.length - 2 ? 0.28 : 0.2) + waterRandom() * 0.08,
        ));
      break;
    }
    case "Wetland Chain": {
      waterBodies = [
        waterBody(-0.42, -0.08, 0.92, 0.62, 0.48, -0.28),
        waterBody(-0.12, 0.2, 0.76, 0.58, 0.42, 0.34),
        waterBody(0.2, -0.13, 1.02, 0.68, 0.54, -0.22),
        waterBody(0.45, 0.15, 0.68, 0.5, 0.36, 0.4),
      ];
      waterChannels = waterBodies.slice(0, -1).map((body, index) =>
        channel(body, waterBodies[index + 1], 0.14 + waterRandom() * 0.07));
      break;
    }
    case "Delta Fan": {
      const head = waterBody(-0.44, 0, 0.9, 0.66, 0.58, -0.12);
      const upperMouth = waterBody(0.58, 0.3, 0.52, 0.38, 0.32, 0.36);
      const middleMouth = waterBody(0.66, -0.02, 0.48, 0.34, 0.3, -0.08);
      const lowerMouth = waterBody(0.56, -0.31, 0.54, 0.4, 0.32, -0.38);
      waterBodies = [head, upperMouth, middleMouth, lowerMouth];
      waterChannels = [
        channel(head, middleMouth, 0.28 + waterRandom() * 0.06),
        channel(middleMouth, upperMouth, 0.18 + waterRandom() * 0.05),
        channel(middleMouth, lowerMouth, 0.16 + waterRandom() * 0.05),
        channel(upperMouth, boundaryWaterPoint(1, 0.36), 0.22 + waterRandom() * 0.06),
        channel(middleMouth, boundaryWaterPoint(1, 0), 0.28 + waterRandom() * 0.07),
        channel(lowerMouth, boundaryWaterPoint(1, -0.36), 0.22 + waterRandom() * 0.06),
      ];
      break;
    }
    case "Twin Coves": {
      const coveA = waterBody(-0.22, 0.26, 1.42, 0.9, 0.78, 0.36);
      const coveB = waterBody(0.22, -0.24, 1.18, 0.78, 0.66, -0.32);
      const tidePool = waterBody(0.52, 0.02, 0.58, 0.4, 0.34, 0.18);
      const outerPool = waterBody(-0.48, -0.2, 0.48, 0.34, 0.3, -0.16);
      waterBodies = [coveA, coveB, tidePool, outerPool];
      waterChannels = [
        channel(coveA, coveB, 0.22 + waterRandom() * 0.06),
        channel(coveB, tidePool, 0.16 + waterRandom() * 0.05),
      ];
      break;
    }
    case "Lake & Outlet":
    default: {
      const mainLake = waterBody(
        0.24 + waterRandom() * 0.05,
        (waterRandom() - 0.5) * 0.1,
        1.85 + waterRandom() * 0.7,
        1.25 + waterRandom() * 0.55,
        0.68 + waterRandom() * 0.24,
        (waterRandom() - 0.5) * 0.55,
      );
      const pond = waterBody(
        -0.3 - waterRandom() * 0.08,
        0.12 + waterRandom() * 0.12,
        0.72 + waterRandom() * 0.32,
        0.52 + waterRandom() * 0.26,
        0.34 + waterRandom() * 0.18,
        (waterRandom() - 0.5) * 0.7,
      );
      const outlet = boundaryWaterPoint(1, (waterRandom() - 0.5) * 0.18);
      const backwater = waterBody(
        -0.05 + (waterRandom() - 0.5) * 0.12,
        -0.3 - waterRandom() * 0.13,
        0.46 + waterRandom() * 0.34,
        0.34 + waterRandom() * 0.2,
        0.28 + waterRandom() * 0.18,
        (waterRandom() - 0.5) * 1.1,
      );
      const springPool = waterBody(
        -0.58 + (waterRandom() - 0.5) * 0.12,
        -0.05 + (waterRandom() - 0.5) * 0.25,
        0.4 + waterRandom() * 0.28,
        0.3 + waterRandom() * 0.22,
        0.24 + waterRandom() * 0.18,
        (waterRandom() - 0.5) * 1.2,
      );
      waterBodies = [mainLake, pond, backwater, springPool];
      waterChannels = [
        channel(mainLake, outlet, 0.22 + waterRandom() * 0.12),
        channel(mainLake, backwater, 0.13 + waterRandom() * 0.08),
        channel(pond, springPool, 0.11 + waterRandom() * 0.07),
      ];
      break;
    }
  }
  const lake = waterBodies[0];
  const pond = waterBodies[1] ?? waterBodies[0];
  const lakeAngle = Math.atan2(lake.z, lake.x);
  const streamEnd = waterChannels[waterChannels.length - 1]?.end ?? lake;
  const streamWidth = waterChannels[0]?.width ?? 0.22;
  const midpoint = {
    x: (primary.x + secondary.x) * 0.5,
    z: (primary.z + secondary.z) * 0.5,
  };
  const pathDirectionX = secondary.x - primary.x;
  const pathDirectionZ = secondary.z - primary.z;
  const pathLength = Math.max(0.001, Math.hypot(pathDirectionX, pathDirectionZ));
  const bendSign = (midpoint.x - lake.x) * (-pathDirectionZ) + (midpoint.z - lake.z) * pathDirectionX > 0 ? 1 : -1;
  const pathBend = {
    x: midpoint.x + (-pathDirectionZ / pathLength) * bendSign * (0.7 + random() * 0.55),
    z: midpoint.z + (pathDirectionX / pathLength) * bendSign * (0.7 + random() * 0.55),
  };
  const treeClusters: CompositionCluster[] = [];
  for (let index = 0; index < 6; index += 1) {
    const angle = axis + index * (Math.PI * 2 / 6) + (random() - 0.5) * 0.45;
    const radius = extent * (0.48 + random() * 0.22);
    treeClusters.push({
      x: Math.cos(angle) * radius,
      z: Math.sin(angle) * radius,
      radius: 0.8 + random() * 0.75,
      weight: index === 0 || index === 4 ? 1.3 : 0.75 + random() * 0.4,
    });
  }
  treeClusters.push({
    x: lake.x + Math.cos(lakeAngle + Math.PI * 0.65) * lake.radiusX * 0.9,
    z: lake.z + Math.sin(lakeAngle + Math.PI * 0.65) * lake.radiusZ * 0.9,
    radius: 1.05,
    weight: 1.25,
  });
  const rockAnchors = [
    {
      x: lake.x + Math.cos(lakeAngle + 0.7) * lake.radiusX * 1.06,
      z: lake.z + Math.sin(lakeAngle + 0.7) * lake.radiusZ * 1.06,
    },
    {
      x: pathBend.x + (-pathDirectionZ / pathLength) * 0.48,
      z: pathBend.z + (pathDirectionX / pathLength) * 0.48,
    },
    {
      x: secondary.x + Math.cos(secondaryAngle + 1.1) * 0.72,
      z: secondary.z + Math.sin(secondaryAngle + 1.1) * 0.72,
    },
  ];
  const flowerPatches = [
    { x: pathBend.x, z: pathBend.z, radius: 0.85, weight: 1 },
    {
      x: primary.x + Math.cos(axis + 1.2) * 0.9,
      z: primary.z + Math.sin(axis + 1.2) * 0.9,
      radius: 0.72,
      weight: 0.9,
    },
    {
      x: lake.x + Math.cos(lakeAngle - 0.8) * lake.radiusX,
      z: lake.z + Math.sin(lakeAngle - 0.8) * lake.radiusZ,
      radius: 0.65,
      weight: 0.8,
    },
  ];
  const plan: CompositionPlan = {
    primary,
    secondary,
    lake,
    pond,
    waterBodies,
    waterChannels,
    streamEnd,
    streamWidth,
    pathBend,
    treeClusters,
    rockAnchors,
    flowerPatches,
    scenicAngle: axis + Math.PI * (1.05 + random() * 0.16),
  };
  planCache.set(key, plan);
  return plan;
}

export function compositionMasksAt(
  x: number,
  z: number,
  settings: StudioSettings,
): CompositionMasks {
  const plan = compositionPlanFor(settings);
  const effectiveWaterSeed = waterSeedFor(settings);
  const edgeNoise = organicWaterEdge(
    x,
    z,
    effectiveWaterSeed,
    settings.waterShoreScale,
  );
  const edgeWobble = edgeNoise * settings.waterShoreIrregularity * 0.17;
  const bodyDistances = plan.waterBodies.map((body) =>
    compositionWaterBodyDistance(x, z, body) + edgeWobble);
  const lake = bodyDistances.reduce(
    (shape, distance) => Math.max(shape, 1 - smoothstep(0.71, 1.02, distance)),
    0,
  );
  const channelMetrics = plan.waterChannels.map((waterChannel) => {
    const distance = distanceToSegment(x, z, waterChannel.start, waterChannel.end);
    const width = waterChannel.width * Math.max(
      0.62,
      1 - edgeNoise * settings.waterShoreIrregularity * 0.28,
    );
    return { distance, width };
  });
  const stream = channelMetrics.reduce(
    (shape, metric) => Math.max(
      shape,
      1 - smoothstep(metric.width * 0.55, metric.width * 1.45, metric.distance),
    ),
    0,
  );
  let water = Math.max(lake, stream);
  let painted = 0;
  let paintDepth = 0;
  let paintReach = 0;
  let erased = 0;
  const softness = settings.waterPaintSoftness;
  const paintStrokes = settings.waterPaintStrokes ?? [];
  for (let strokeIndex = 0; strokeIndex < paintStrokes.length; strokeIndex += 1) {
    const stroke = paintStrokes[strokeIndex];
    const previousStroke = strokeIndex > 0 ? paintStrokes[strokeIndex - 1] : undefined;
    const connectsToPrevious = waterPaintStrokeConnects(paintStrokes, strokeIndex);
    const strokeNoise = organicWaterEdge(
      x + stroke.x * 0.17 + 1.31,
      z + stroke.z * 0.17 - 0.77,
      effectiveWaterSeed,
      settings.waterShoreScale,
    );
    const strokeDistance = connectsToPrevious && previousStroke
      ? distanceToSegment(x, z, previousStroke, stroke)
      : Math.hypot(x - stroke.x, z - stroke.z);
    const strokeRadius = connectsToPrevious && previousStroke
      ? Math.max(stroke.radius, previousStroke.radius)
      : stroke.radius;
    const normalizedDistance =
      strokeDistance / Math.max(strokeRadius, 0.01) +
      strokeNoise * settings.waterShoreIrregularity * 0.16;
    const influence =
      (1 - smoothstep(1 - softness * 0.72, 1 + softness * 0.42, normalizedDistance)) *
      stroke.strength;
    const reach =
      (1 - smoothstep(1, 1.34 + softness * 0.62, normalizedDistance)) *
      stroke.strength;
    if (stroke.mode === "Erase") {
      water *= 1 - influence;
      painted *= 1 - influence;
      paintDepth *= 1 - influence;
      paintReach *= 1 - reach;
      erased = Math.max(erased, influence);
    } else {
      water = Math.max(water, influence);
      painted = Math.max(painted, influence);
      paintReach = Math.max(paintReach, reach);
      paintDepth = Math.max(
        paintDepth,
        influence * (stroke.mode === "Deepen" ? 1 : 0.54),
      );
    }
  }
  const lakeShore = bodyDistances.reduce(
    (shape, distance) => Math.max(shape, 1 - smoothstep(0.95, 1.34, distance)),
    0,
  );
  const streamShore = channelMetrics.reduce(
    (shape, metric) => Math.max(
      shape,
      1 - smoothstep(metric.width * 1.1, metric.width * 2.5, metric.distance),
    ),
    0,
  );
  const generatedShore = Math.max(lakeShore, streamShore) * (1 - erased);
  const paintedShore = Math.max(0, paintReach - painted * 0.74);
  const shore = clamp01(Math.max(generatedShore, paintedShore) - water * 0.78);
  const pathDistance = distanceToCompositionPath(
    x,
    z,
    plan.primary,
    plan.pathBend,
    plan.secondary,
  );
  const path = 1 - smoothstep(0.18, 0.48, pathDistance);
  const primaryOpen = 1 - smoothstep(0.62, 1.52, Math.hypot(x - plan.primary.x, z - plan.primary.z));
  const secondaryOpen = 1 - smoothstep(0.48, 1.1, Math.hypot(x - plan.secondary.x, z - plan.secondary.z));
  let canopy = 0;
  for (const cluster of plan.treeClusters) {
    canopy = Math.max(
      canopy,
      (1 - smoothstep(cluster.radius * 0.25, cluster.radius * 1.15, Math.hypot(x - cluster.x, z - cluster.z))) * cluster.weight,
    );
  }
  let flowers = 0;
  for (const patch of plan.flowerPatches) {
    flowers = Math.max(
      flowers,
      (1 - smoothstep(patch.radius * 0.25, patch.radius * 1.1, Math.hypot(x - patch.x, z - patch.z))) * patch.weight,
    );
  }
  const meadowCenter = {
    x: (plan.primary.x + plan.pathBend.x) * 0.5,
    z: (plan.primary.z + plan.pathBend.z) * 0.5,
  };
  const meadow = 1 - smoothstep(1.1, 3.7, Math.hypot(x - meadowCenter.x, z - meadowCenter.z));
  return {
    water,
    lake,
    stream,
    painted,
    paintDepth,
    shore,
    wet: clamp01(shore * 0.88 + water * 0.35),
    path,
    primaryOpen,
    secondaryOpen,
    canopy: clamp01(canopy),
    flowers: clamp01(flowers),
    meadow,
  };
}
