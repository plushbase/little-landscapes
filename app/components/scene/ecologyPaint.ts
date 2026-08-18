import type {
  EcologyPaintTarget,
  StudioSettings,
} from "./types";

export interface PaintedEcologyCandidate {
  x: number;
  z: number;
  rotation: number;
  tone: number;
  scale: number;
}

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

function smoothstep(edge0: number, edge1: number, value: number) {
  const t = clamp01((value - edge0) / Math.max(edge1 - edge0, 0.0001));
  return t * t * (3 - 2 * t);
}

function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

export function ecologyPaintSignature(
  settings: StudioSettings,
  target: EcologyPaintTarget,
) {
  return JSON.stringify(
    (settings.ecologyPaintStrokes ?? []).filter((stroke) => stroke.target === target),
  );
}

export function ecologyEraseInfluenceAt(
  x: number,
  z: number,
  settings: StudioSettings,
  target: EcologyPaintTarget,
) {
  let influence = 0;
  for (const stroke of settings.ecologyPaintStrokes ?? []) {
    if (stroke.target !== target || stroke.mode !== "Erase") continue;
    const normalized = Math.hypot(x - stroke.x, z - stroke.z) /
      Math.max(stroke.radius, 0.01);
    influence = Math.max(
      influence,
      (1 - smoothstep(0.62, 1.08, normalized)) * stroke.strength,
    );
  }
  return clamp01(influence);
}

export function paintedEcologyCandidates(
  settings: StudioSettings,
  target: EcologyPaintTarget,
) {
  const candidates: PaintedEcologyCandidate[] = [];
  const minimumSpacing = target === "Trees" ? 0.34 : 0.085;
  const maximum = target === "Trees" ? 160 : 1600;

  (settings.ecologyPaintStrokes ?? []).forEach((stroke, strokeIndex) => {
    if (stroke.target !== target || stroke.mode !== "Add") return;
    const area = Math.PI * stroke.radius * stroke.radius;
    const desired = target === "Trees"
      ? Math.max(1, Math.round(stroke.strength * (0.7 + area * 0.34)))
      : Math.max(2, Math.round(stroke.strength * (2.4 + area * 4.8)));
    const coordinateSeed = Math.round(
      Math.abs(stroke.x * 73856093 + stroke.z * 19349663),
    );
    const random = seeded(
      settings.seed + strokeIndex * 83492791 + coordinateSeed +
      (target === "Trees" ? 14011 : 31013),
    );

    for (let index = 0; index < desired && candidates.length < maximum; index += 1) {
      const angle = random() * Math.PI * 2;
      const radius = Math.sqrt(random()) * stroke.radius * 0.86;
      const x = stroke.x + Math.cos(angle) * radius;
      const z = stroke.z + Math.sin(angle) * radius;
      if (
        candidates.some((candidate) =>
          Math.hypot(candidate.x - x, candidate.z - z) < minimumSpacing)
      ) continue;
      if (ecologyEraseInfluenceAt(x, z, settings, target) > 0.28) continue;
      const tone = random();
      candidates.push({
        x,
        z,
        rotation: random() * Math.PI * 2,
        tone,
        scale: 0.82 + tone * 0.34,
      });
    }
  });

  return candidates;
}
