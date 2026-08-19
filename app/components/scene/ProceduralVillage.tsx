/* eslint-disable react/no-unknown-property */
"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { createSettlementPlan, type SettlementPlan, type StructureSite } from "./structureGrammar";
import type { ScenePerformanceProfile, StructurePalette, StudioSettings } from "./types";

type PartKind = "box" | "gable" | "pyramid" | "foliage";
type MaterialSlot =
  | "foundation"
  | "stone"
  | "wall"
  | "roof"
  | "timber"
  | "trim"
  | "foliage"
  | "glass"
  | "door"
  | "plan";

interface StructurePart {
  kind: PartKind;
  slot: MaterialSlot;
  color: string;
  position: [number, number, number];
  scale: [number, number, number];
  rotation: number;
  localRotation: [number, number, number];
}

interface StructureColors {
  foundation: string;
  stone: string;
  stoneAlt: string;
  wall: string;
  wallAlt: string;
  roof: string;
  roofAlt: string;
  timber: string;
  trim: string;
  foliage: string;
  glass: string;
  door: string;
}

const PALETTES: Record<Exclude<StructurePalette, "Landscape Match">, StructureColors> = {
  "Warm Plaster": {
    foundation: "#716c5f",
    stone: "#938d7c",
    stoneAlt: "#afa691",
    wall: "#c9ba91",
    wallAlt: "#bca879",
    roof: "#6d7150",
    roofAlt: "#80634f",
    timber: "#604b39",
    trim: "#d7cba8",
    foliage: "#547442",
    glass: "#a9d4d0",
    door: "#71523d",
  },
  "Forest Timber": {
    foundation: "#62665b",
    stone: "#818477",
    stoneAlt: "#a09f8d",
    wall: "#a89570",
    wallAlt: "#8f7e60",
    roof: "#4f6652",
    roofAlt: "#6e5946",
    timber: "#47392b",
    trim: "#b8aa84",
    foliage: "#4f7649",
    glass: "#a7ceca",
    door: "#59412f",
  },
  "Sakura Clay": {
    foundation: "#746b68",
    stone: "#958a85",
    stoneAlt: "#b0a19b",
    wall: "#c8aaa1",
    wallAlt: "#b9938c",
    roof: "#795961",
    roofAlt: "#5b6852",
    timber: "#5d4744",
    trim: "#dac4b5",
    foliage: "#687f51",
    glass: "#b5d6d4",
    door: "#704d50",
  },
  "Alpine Stone": {
    foundation: "#676c68",
    stone: "#8f9289",
    stoneAlt: "#b0afa1",
    wall: "#b7b09d",
    wallAlt: "#9da08e",
    roof: "#5d6d72",
    roofAlt: "#4c5c59",
    timber: "#57483b",
    trim: "#d2cab3",
    foliage: "#526a4c",
    glass: "#accfd5",
    door: "#624b3d",
  },
};

function adaptivePalette(settings: StudioSettings): StructureColors {
  if (settings.structurePalette !== "Landscape Match") return PALETTES[settings.structurePalette];
  if (settings.biome === "Sakura") return PALETTES["Sakura Clay"];
  if (settings.biome === "Alpine") return PALETTES["Alpine Stone"];
  if (settings.biome === "Twilight") return PALETTES["Forest Timber"];
  return PALETTES["Warm Plaster"];
}

function variantColor(primary: string, alternate: string, variant: number) {
  if (variant % 3 === 0) return primary;
  if (variant % 3 === 1) return alternate;
  const color = new THREE.Color(primary);
  color.offsetHSL(0, -0.025, 0.045);
  return `#${color.getHexString()}`;
}

function worldPosition(site: StructureSite, x: number, y: number, z: number): [number, number, number] {
  const cosine = Math.cos(site.rotation);
  const sine = Math.sin(site.rotation);
  return [
    site.x + x * cosine + z * sine,
    site.y + y,
    site.z - x * sine + z * cosine,
  ];
}

function addPart(
  parts: StructurePart[],
  site: StructureSite,
  kind: PartKind,
  slot: MaterialSlot,
  color: string,
  position: [number, number, number],
  scale: [number, number, number],
  localRotation: [number, number, number] = [0, 0, 0],
) {
  parts.push({
    kind,
    slot,
    color,
    position: worldPosition(site, ...position),
    scale,
    rotation: site.rotation,
    localRotation,
  });
}

function addFrontWindow(
  parts: StructurePart[],
  site: StructureSite,
  colors: StructureColors,
  x: number,
  y: number,
  front: number,
  width: number,
  height: number,
) {
  const frame = 0.018 * site.scale;
  addPart(parts, site, "box", "glass", colors.glass, [x, y, front], [width, height, 0.024]);
  for (const edge of [-1, 1]) {
    addPart(parts, site, "box", "timber", colors.timber, [x + edge * width * 0.5, y, front + 0.018], [frame, height + frame, 0.022]);
    addPart(parts, site, "box", "timber", colors.timber, [x, y + edge * height * 0.5, front + 0.018], [width + frame, frame, 0.022]);
  }
  addPart(parts, site, "box", "timber", colors.timber, [x, y, front + 0.021], [frame * 0.72, height, 0.018]);
  addPart(parts, site, "box", "trim", colors.trim, [x, y - height * 0.61, front + 0.008], [width * 1.2, frame * 1.4, 0.045]);
}

function addSideWindow(
  parts: StructurePart[],
  site: StructureSite,
  colors: StructureColors,
  side: -1 | 1,
  y: number,
  z: number,
  houseWidth: number,
  width: number,
  height: number,
) {
  const frame = 0.018 * site.scale;
  const x = side * (houseWidth * 0.5 + 0.014);
  addPart(parts, site, "box", "glass", colors.glass, [x, y, z], [0.024, height, width]);
  for (const edge of [-1, 1]) {
    addPart(parts, site, "box", "timber", colors.timber, [x + side * 0.018, y, z + edge * width * 0.5], [0.022, height + frame, frame]);
    addPart(parts, site, "box", "timber", colors.timber, [x + side * 0.018, y + edge * height * 0.5, z], [0.022, frame, width + frame]);
  }
}

function addLayeredGableRoof(
  parts: StructurePart[],
  site: StructureSite,
  colors: StructureColors,
  baseY: number,
  width: number,
  height: number,
  depth: number,
  roofColor: string,
) {
  const beam = 0.028 * site.scale;
  const underWidth = width * 1.2;
  const underDepth = depth * 1.18;
  addPart(parts, site, "gable", "trim", colors.trim, [0, baseY, 0], [underWidth, height * 1.02, underDepth]);
  addPart(parts, site, "gable", "roof", roofColor, [0, baseY + 0.015 * site.scale, 0], [width * 1.13, height * 0.94, depth * 1.11]);
  addPart(parts, site, "box", "timber", colors.timber, [0, baseY + height * 0.99, 0], [beam * 1.4, beam * 1.35, depth * 1.13]);
  for (const side of [-1, 1]) {
    addPart(parts, site, "box", "timber", colors.timber, [side * underWidth * 0.5, baseY + beam * 0.55, 0], [beam, beam * 1.4, underDepth]);
  }

  const slope = Math.atan2(height, underWidth * 0.5);
  const braceLength = Math.hypot(underWidth * 0.5, height);
  const front = underDepth * 0.5 + 0.012;
  addPart(parts, site, "box", "timber", colors.timber, [-underWidth * 0.25, baseY + height * 0.5, front], [braceLength, beam, beam], [0, 0, slope]);
  addPart(parts, site, "box", "timber", colors.timber, [underWidth * 0.25, baseY + height * 0.5, front], [braceLength, beam, beam], [0, 0, -slope]);
}

function addGroundingPlants(
  parts: StructurePart[],
  site: StructureSite,
  colors: StructureColors,
  width: number,
  depth: number,
) {
  const front = depth * 0.57;
  const side = site.variant % 2 === 0 ? -1 : 1;
  addPart(parts, site, "foliage", "foliage", colors.foliage, [side * width * 0.38, 0.055 * site.scale, front], [0.13 * site.scale, 0.08 * site.scale, 0.1 * site.scale]);
  addPart(parts, site, "foliage", "foliage", colors.foliage, [side * width * 0.27, 0.04 * site.scale, front + 0.025], [0.09 * site.scale, 0.06 * site.scale, 0.075 * site.scale]);
}

function addCottageFacade(
  parts: StructurePart[],
  site: StructureSite,
  colors: StructureColors,
  wallBase: number,
  wallHeight: number,
  width: number,
  depth: number,
) {
  const front = depth * 0.5 + 0.016;
  const windowY = wallBase + wallHeight * 0.55;
  const windowWidth = width * 0.145;
  const windowHeight = wallHeight * 0.27;
  addFrontWindow(parts, site, colors, -width * 0.27, windowY, front + 0.018, windowWidth, windowHeight);
  addFrontWindow(parts, site, colors, width * 0.27, windowY, front + 0.018, windowWidth, windowHeight);

  const doorHeight = wallHeight * 0.58;
  addPart(parts, site, "box", "door", colors.door, [0, wallBase + wallHeight * 0.34, front + 0.018], [width * 0.17, doorHeight, 0.03]);
  addPart(parts, site, "box", "trim", colors.trim, [0, wallBase + wallHeight * 0.66, front + 0.024], [width * 0.22, 0.026 * site.scale, 0.042]);

  const porchWidth = width * 0.42;
  const porchDepth = depth * 0.3;
  const canopyBase = wallBase + wallHeight * 0.76;
  addPart(parts, site, "box", "stone", colors.stoneAlt, [0, wallBase * 0.34, depth * 0.58], [porchWidth * 0.92, 0.055 * site.scale, porchDepth * 0.78]);
  addPart(parts, site, "gable", "roof", colors.roofAlt, [0, canopyBase, depth * 0.5 + porchDepth * 0.48], [porchWidth, 0.12 * site.scale, porchDepth]);
  const postHeight = canopyBase - wallBase * 0.25;
  for (const x of [-porchWidth * 0.39, porchWidth * 0.39]) {
    addPart(parts, site, "box", "timber", colors.timber, [x, wallBase * 0.25 + postHeight * 0.5, depth * 0.5 + porchDepth * 0.74], [0.024 * site.scale, postHeight, 0.024 * site.scale]);
  }
}

function compileCottage(parts: StructurePart[], site: StructureSite, colors: StructureColors, longhouse = false) {
  const width = site.width;
  const depth = site.depth;
  const foundationHeight = 0.08 * site.scale;
  const wallHeight = (longhouse ? 0.46 : 0.43) * site.scale;
  const skirtHeight = wallHeight * 0.27;
  const upperHeight = wallHeight - skirtHeight;
  const roofHeight = (longhouse ? 0.23 : 0.27) * site.scale;
  const wallColor = variantColor(colors.wall, colors.wallAlt, site.variant);
  const roofColor = variantColor(colors.roof, colors.roofAlt, site.variant + 1);

  addPart(parts, site, "box", "foundation", colors.foundation, [0, foundationHeight * 0.5 - 0.025, 0], [width * 1.12, foundationHeight, depth * 1.12]);
  addPart(parts, site, "box", "stone", variantColor(colors.stone, colors.stoneAlt, site.variant), [0, foundationHeight + skirtHeight * 0.5, 0], [width * 1.03, skirtHeight, depth * 1.03]);
  addPart(parts, site, "box", "wall", wallColor, [0, foundationHeight + skirtHeight + upperHeight * 0.5, 0], [width, upperHeight, depth]);
  addPart(parts, site, "box", "trim", colors.trim, [0, foundationHeight + skirtHeight, 0], [width * 1.035, 0.026 * site.scale, depth * 1.035]);

  const post = 0.033 * site.scale;
  for (const x of [-width * 0.47, width * 0.47]) {
    for (const z of [-depth * 0.49, depth * 0.49]) {
      addPart(parts, site, "box", "timber", colors.timber, [x, foundationHeight + skirtHeight + upperHeight * 0.5, z], [post, upperHeight, post]);
    }
  }

  const roofBase = foundationHeight + wallHeight;
  addLayeredGableRoof(parts, site, colors, roofBase, width, roofHeight, depth, roofColor);
  addCottageFacade(parts, site, colors, foundationHeight, wallHeight, width, depth);
  for (const side of [-1, 1] as const) {
    addSideWindow(parts, site, colors, side, foundationHeight + wallHeight * 0.57, 0, width, depth * 0.2, wallHeight * 0.24);
  }

  if (site.variant % 2 === 1) {
    const chimneyHeight = 0.31 * site.scale;
    addPart(parts, site, "box", "stone", colors.stone, [width * 0.28, roofBase + roofHeight * 0.58, -depth * 0.12], [0.085 * site.scale, chimneyHeight, 0.085 * site.scale]);
    addPart(parts, site, "box", "trim", colors.stoneAlt, [width * 0.28, roofBase + roofHeight * 0.58 + chimneyHeight * 0.5, -depth * 0.12], [0.105 * site.scale, 0.035 * site.scale, 0.105 * site.scale]);
  }
  addGroundingPlants(parts, site, colors, width, depth);
}

function compileChapel(parts: StructurePart[], site: StructureSite, colors: StructureColors) {
  const width = site.width;
  const depth = site.depth;
  const foundation = 0.09 * site.scale;
  const wallHeight = 0.61 * site.scale;
  const stoneHeight = wallHeight * 0.28;
  const roofHeight = 0.32 * site.scale;
  const roofBase = foundation + wallHeight;
  addPart(parts, site, "box", "foundation", colors.foundation, [0, foundation * 0.5 - 0.025, 0], [width * 1.13, foundation, depth * 1.1]);
  addPart(parts, site, "box", "stone", colors.stone, [0, foundation + stoneHeight * 0.5, 0], [width * 1.04, stoneHeight, depth * 1.04]);
  addPart(parts, site, "box", "wall", colors.wall, [0, foundation + stoneHeight + (wallHeight - stoneHeight) * 0.5, 0], [width, wallHeight - stoneHeight, depth]);
  addLayeredGableRoof(parts, site, colors, roofBase, width, roofHeight, depth, colors.roofAlt);
  addCottageFacade(parts, site, colors, foundation, wallHeight, width, depth);

  const buttressHeight = wallHeight * 0.58;
  for (const x of [-width * 0.52, width * 0.52]) {
    for (const z of [-depth * 0.37, depth * 0.37]) {
      addPart(parts, site, "box", "stone", colors.stoneAlt, [x, foundation + buttressHeight * 0.5, z], [0.075 * site.scale, buttressHeight, 0.095 * site.scale]);
    }
  }

  const towerZ = depth * 0.26;
  const towerWidth = width * 0.34;
  const towerBase = foundation + wallHeight * 0.7;
  const towerHeight = wallHeight * 0.78;
  addPart(parts, site, "box", "wall", colors.wallAlt, [0, towerBase + towerHeight * 0.5, towerZ], [towerWidth, towerHeight, towerWidth]);
  for (const x of [-towerWidth * 0.42, towerWidth * 0.42]) {
    addPart(parts, site, "box", "timber", colors.timber, [x, towerBase + towerHeight * 0.5, towerZ + towerWidth * 0.48], [0.022 * site.scale, towerHeight, 0.022 * site.scale]);
  }
  addPart(parts, site, "box", "glass", colors.glass, [0, towerBase + towerHeight * 0.54, towerZ + towerWidth * 0.51], [towerWidth * 0.28, towerHeight * 0.22, 0.022]);
  addPart(parts, site, "pyramid", "trim", colors.trim, [0, towerBase + towerHeight, towerZ], [towerWidth * 1.48, roofHeight * 1.18, towerWidth * 1.48]);
  addPart(parts, site, "pyramid", "roof", colors.roof, [0, towerBase + towerHeight + 0.012, towerZ], [towerWidth * 1.34, roofHeight * 1.1, towerWidth * 1.34]);
  addPart(parts, site, "box", "timber", colors.timber, [0, towerBase + towerHeight + roofHeight * 1.32, towerZ], [0.022, roofHeight * 0.5, 0.022]);
  addPart(parts, site, "box", "timber", colors.timber, [0, towerBase + towerHeight + roofHeight * 1.42, towerZ], [0.11 * site.scale, 0.022, 0.022]);
  addGroundingPlants(parts, site, colors, width, depth);
}

function compileWatchtower(parts: StructurePart[], site: StructureSite, colors: StructureColors) {
  const width = site.width;
  const depth = site.depth;
  const baseHeight = 0.5 * site.scale;
  const upperHeight = 0.31 * site.scale;
  const roofHeight = 0.31 * site.scale;
  addPart(parts, site, "box", "foundation", colors.foundation, [0, 0.035 * site.scale, 0], [width * 1.05, 0.09 * site.scale, depth * 1.05]);
  addPart(parts, site, "box", "stone", colors.stone, [0, baseHeight * 0.5, 0], [width * 0.82, baseHeight, depth * 0.82]);
  addPart(parts, site, "box", "trim", colors.stoneAlt, [0, baseHeight * 0.74, 0], [width * 0.88, 0.045 * site.scale, depth * 0.88]);
  addPart(parts, site, "box", "wall", colors.wallAlt, [0, baseHeight + upperHeight * 0.5, 0], [width, upperHeight, depth]);
  const post = 0.04 * site.scale;
  for (const x of [-width * 0.46, width * 0.46]) {
    for (const z of [-depth * 0.46, depth * 0.46]) {
      addPart(parts, site, "box", "timber", colors.timber, [x, baseHeight + upperHeight * 0.5, z], [post, upperHeight, post]);
    }
  }
  for (const x of [-width * 0.24, width * 0.24]) {
    addFrontWindow(parts, site, colors, x, baseHeight + upperHeight * 0.55, depth * 0.5 + 0.02, width * 0.16, upperHeight * 0.22);
  }
  addPart(parts, site, "box", "door", colors.door, [0, baseHeight * 0.3, depth * 0.42 + 0.015], [width * 0.18, baseHeight * 0.5, 0.028]);
  addPart(parts, site, "pyramid", "trim", colors.trim, [0, baseHeight + upperHeight, 0], [width * 1.34, roofHeight * 1.05, depth * 1.34]);
  addPart(parts, site, "pyramid", "roof", colors.roofAlt, [0, baseHeight + upperHeight + 0.014, 0], [width * 1.23, roofHeight, depth * 1.23]);
  addGroundingPlants(parts, site, colors, width, depth);
}

function compilePavilion(parts: StructurePart[], site: StructureSite, colors: StructureColors) {
  const width = site.width;
  const depth = site.depth;
  const deckHeight = 0.1 * site.scale;
  const postHeight = 0.44 * site.scale;
  const roofHeight = 0.27 * site.scale;
  addPart(parts, site, "box", "foundation", colors.foundation, [0, deckHeight * 0.35 - 0.01, 0], [width * 1.08, deckHeight * 0.7, depth * 1.08]);
  addPart(parts, site, "box", "stone", colors.stoneAlt, [0, deckHeight, 0], [width, deckHeight, depth]);
  for (const x of [-width * 0.4, width * 0.4]) {
    for (const z of [-depth * 0.4, depth * 0.4]) {
      addPart(parts, site, "box", "timber", colors.timber, [x, deckHeight + postHeight * 0.5, z], [0.05 * site.scale, postHeight, 0.05 * site.scale]);
    }
  }
  const railHeight = deckHeight + postHeight * 0.28;
  for (const z of [-depth * 0.41, depth * 0.41]) {
    addPart(parts, site, "box", "timber", colors.timber, [0, railHeight, z], [width * 0.82, 0.025 * site.scale, 0.025 * site.scale]);
  }
  for (const x of [-width * 0.41, width * 0.41]) {
    addPart(parts, site, "box", "timber", colors.timber, [x, railHeight, 0], [0.025 * site.scale, 0.025 * site.scale, depth * 0.82]);
  }
  addPart(parts, site, "pyramid", "trim", colors.trim, [0, deckHeight + postHeight, 0], [width * 1.32, roofHeight * 1.08, depth * 1.32]);
  addPart(parts, site, "pyramid", "roof", colors.roof, [0, deckHeight + postHeight + 0.014, 0], [width * 1.22, roofHeight, depth * 1.22]);
  addPart(parts, site, "foliage", "foliage", colors.foliage, [width * 0.34, deckHeight + 0.055 * site.scale, depth * 0.34], [0.1 * site.scale, 0.07 * site.scale, 0.1 * site.scale]);
}

function compileSettlement(plan: SettlementPlan, settings: StudioSettings) {
  const colors = adaptivePalette(settings);
  const parts: StructurePart[] = [];
  for (const site of plan.sites) {
    if (settings.structureDebugView === "Rule Plan") {
      addPart(parts, site, "box", "plan", "#8ef0c2", [0, 0.035, 0], [site.width, 0.07, site.depth]);
      continue;
    }
    if (site.archetype === "Longhouse") compileCottage(parts, site, colors, true);
    else if (site.archetype === "Chapel") compileChapel(parts, site, colors);
    else if (site.archetype === "Watchtower") compileWatchtower(parts, site, colors);
    else if (site.archetype === "Pavilion") compilePavilion(parts, site, colors);
    else compileCottage(parts, site, colors);
  }
  return parts;
}

function makeGableGeometry() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([
    -0.5, 0, -0.5, 0.5, 0, -0.5, 0, 1, -0.5,
    -0.5, 0, 0.5, 0, 1, 0.5, 0.5, 0, 0.5,
    -0.5, 0, -0.5, -0.5, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5,
    0, 1, -0.5, 0, 1, 0.5, 0.5, 0, 0.5, 0.5, 0, -0.5,
  ], 3));
  geometry.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8, 6, 8, 9, 10, 11, 12, 10, 12, 13]);
  geometry.computeVertexNormals();
  return geometry;
}

function makePyramidGeometry() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([
    -0.5, 0, 0.5, 0.5, 0, 0.5, 0, 1, 0,
    0.5, 0, 0.5, 0.5, 0, -0.5, 0, 1, 0,
    0.5, 0, -0.5, -0.5, 0, -0.5, 0, 1, 0,
    -0.5, 0, -0.5, -0.5, 0, 0.5, 0, 1, 0,
  ], 3));
  geometry.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  geometry.computeVertexNormals();
  return geometry;
}

function InstanceBatch({
  parts,
  geometry,
  slot,
  color,
  castShadow,
  warmWindows,
}: {
  parts: StructurePart[];
  geometry: THREE.BufferGeometry;
  slot: MaterialSlot;
  color: string;
  castShadow: boolean;
  warmWindows: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const transform = new THREE.Object3D();
    const siteRotation = new THREE.Quaternion();
    const localRotation = new THREE.Quaternion();
    const localEuler = new THREE.Euler();
    const up = new THREE.Vector3(0, 1, 0);
    parts.forEach((part, index) => {
      transform.position.set(...part.position);
      siteRotation.setFromAxisAngle(up, part.rotation);
      localRotation.setFromEuler(localEuler.set(...part.localRotation));
      transform.quaternion.copy(siteRotation).multiply(localRotation);
      transform.scale.set(...part.scale);
      transform.updateMatrix();
      mesh.setMatrixAt(index, transform.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [parts]);

  const transparent = slot === "glass" || slot === "plan";
  const roughness = slot === "glass" ? 0.24 : slot === "roof" ? 0.8 : slot === "foliage" ? 0.96 : 0.92;
  return (
    <instancedMesh
      ref={ref}
      args={[geometry, undefined, parts.length]}
      castShadow={castShadow && slot !== "glass" && slot !== "plan"}
      receiveShadow={slot !== "glass" && slot !== "plan"}
        >
          <meshStandardMaterial
            color={color}
        flatShading
        roughness={roughness}
        metalness={slot === "glass" ? 0.05 : 0}
        transparent={transparent}
        opacity={slot === "plan" ? 0.48 : slot === "glass" ? 0.9 : 1}
        emissive={slot === "glass" && warmWindows ? "#f2b75f" : "#000000"}
        emissiveIntensity={slot === "glass" && warmWindows ? 0.34 : 0}
        depthWrite={slot !== "plan"}
      />
    </instancedMesh>
  );
}

export function ProceduralVillage({
  settings,
  performanceProfile = "Studio",
}: {
  settings: StudioSettings;
  performanceProfile?: ScenePerformanceProfile;
}) {
  const fullPlan = useMemo(() => createSettlementPlan(settings), [settings]);
  const plan = useMemo<SettlementPlan>(() => {
    const limit = performanceProfile === "Mobile Saver"
      ? 3
      : performanceProfile === "Mobile Balanced"
        ? 5
        : performanceProfile === "Mobile Detailed"
          ? 7
          : fullPlan.sites.length;
    return { ...fullPlan, sites: fullPlan.sites.slice(0, limit) };
  }, [fullPlan, performanceProfile]);
  const parts = useMemo(() => compileSettlement(plan, settings), [plan, settings]);
  const geometries = useMemo(() => ({
    box: new THREE.BoxGeometry(1, 1, 1),
    gable: makeGableGeometry(),
    pyramid: makePyramidGeometry(),
    foliage: new THREE.IcosahedronGeometry(0.5, 0),
  }), []);

  useEffect(() => () => {
    geometries.box.dispose();
    geometries.gable.dispose();
    geometries.pyramid.dispose();
    geometries.foliage.dispose();
  }, [geometries]);

  const batches = useMemo(() => {
    const grouped = new Map<string, StructurePart[]>();
    for (const part of parts) {
      const key = `${part.kind}:${part.slot}:${part.color}`;
      grouped.set(key, [...(grouped.get(key) ?? []), part]);
    }
    return [...grouped.entries()].map(([key, groupedParts]) => {
      const [kind, slot] = key.split(":") as [PartKind, MaterialSlot];
      return { key, kind, slot, color: groupedParts[0].color, parts: groupedParts };
    });
  }, [parts]);

  const castShadow = performanceProfile === "Studio" || performanceProfile === "Mobile Detailed";
  return (
    <group name={`markov-settlement:${plan.style}`}>
      {batches.map((batch) => (
        <InstanceBatch
          key={batch.key}
          parts={batch.parts}
              geometry={geometries[batch.kind]}
              slot={batch.slot}
              color={batch.color}
          castShadow={castShadow}
          warmWindows={settings.structureWarmWindows}
        />
      ))}
    </group>
  );
}
