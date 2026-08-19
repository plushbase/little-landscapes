/* eslint-disable react/no-unknown-property, react-hooks/exhaustive-deps, react-hooks/immutability */
"use client";

import { useEffect, useMemo, useRef } from "react";
import { useTexture } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { compositionMasksAt, compositionPlanFor } from "../composition";
import {
  ecologyEraseInfluenceAt,
  ecologyPaintSignature,
  paintedEcologyCandidates,
} from "../ecologyPaint";
import { FOLIAGE_PALETTES } from "../environment";
import { seededRandom, terrainHeightAt } from "../noise";
import { structureClearanceAt } from "../structureGrammar";
import type { SceneFlags, StudioSettings } from "../types";
import { compileAshTree } from "./structuredAshGenerator";

const ASH_TEXTURES = [
  "/assets/procedural-vegetation/structured-ash-growth/ash.png",
  "/assets/procedural-vegetation/structured-ash-growth/bark-color.jpg",
  "/assets/procedural-vegetation/structured-ash-growth/bark-normal.jpg",
  "/assets/procedural-vegetation/structured-ash-growth/bark-roughness.jpg",
] as const;

const ASH_MEDIUM = {
  seed: 36330,
  branchLevels: 3,
  bark: { tint: 13552830, textureScaleX: 0.5, textureScaleY: 5 },
  branch: {
    angle: [0, 48, 75, 60],
    children: [7, 4, 3, 0],
    forceDirection: [0, 1, 0],
    forceStrength: 0.01,
    gnarliness: [0.03, 0.25, 0.2, 0.09],
    length: [43.47, 27.14, 9.51, 4.6],
    radius: [2, 0.63, 0.76, 0.7],
    sections: [12, 8, 6, 4],
    segments: [12, 6, 4, 3],
    start: [0, 0.23, 0.33, 0],
    taper: [0.7, 0.7, 0.7, 0.7],
    twist: [0.09, -0.07, 0, 0],
  },
  leaves: {
    angle: 55,
    count: 16,
    start: 0,
    size: 2.67,
    sizeVariance: 0.72,
    alphaTest: 0.5,
  },
};

interface AshPlacement {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotation: number;
}

function ashPlacements(settings: StudioSettings): AshPlacement[] {
  const random = seededRandom(settings.seed + 23891);
  const plan = compositionPlanFor(settings);
  const count = Math.max(2, Math.round(settings.treeDensity));
  const placements: AshPlacement[] = [];
  const painted = paintedEcologyCandidates(settings, "Trees");
  for (const candidate of painted) {
    const masks = compositionMasksAt(candidate.x, candidate.z, settings);
    if (masks.water > 0.035) continue;
    if (structureClearanceAt(candidate.x, candidate.z, settings) > 0.08) continue;
    const y = terrainHeightAt(candidate.x, candidate.z, settings);
    if (y < settings.waterLevel + 0.14) continue;
    const slope = Math.max(
      Math.abs(terrainHeightAt(candidate.x + 0.18, candidate.z, settings) - y),
      Math.abs(terrainHeightAt(candidate.x, candidate.z + 0.18, settings) - y),
    );
    if (slope > 0.4) continue;
    if (placements.some((tree) => Math.hypot(tree.x - candidate.x, tree.z - candidate.z) < 0.42)) {
      continue;
    }
    placements.push({
      x: candidate.x,
      y,
      z: candidate.z,
      scale: settings.treeScale * settings.foliageScale * candidate.scale,
      rotation: candidate.rotation,
    });
  }
  let attempts = 0;
  let generated = 0;
  while (generated < count && attempts < count * 90) {
    attempts += 1;
    const cluster = plan.treeClusters[generated < 3
      ? generated % plan.treeClusters.length
      : Math.floor(random() * plan.treeClusters.length)];
    const angle = random() * Math.PI * 2;
    const radius = Math.pow(random(), 1.34) * cluster.radius * settings.foliageSpread;
    const x = cluster.x + Math.cos(angle) * radius;
    const z = cluster.z + Math.sin(angle) * radius;
    const masks = compositionMasksAt(x, z, settings);
    if (
      masks.water > 0.035 ||
      masks.path > 0.24 ||
      masks.primaryOpen > 0.42 ||
      masks.secondaryOpen > 0.55
    ) continue;
    if (ecologyEraseInfluenceAt(x, z, settings, "Trees") > 0.28) continue;
    if (structureClearanceAt(x, z, settings) > 0.08) continue;
    const y = terrainHeightAt(x, z, settings);
    if (y < settings.waterLevel + 0.14) continue;
    const slope = Math.max(
      Math.abs(terrainHeightAt(x + 0.18, z, settings) - y),
      Math.abs(terrainHeightAt(x, z + 0.18, settings) - y),
    );
    if (slope > 0.36) continue;
    if (placements.some((tree) => Math.hypot(tree.x - x, tree.z - z) < 0.48)) continue;
    const sizeVariation = 1 + (random() - 0.5) * settings.treeVariation * 0.66;
    placements.push({
      x,
      y,
      z,
      scale: settings.treeScale * settings.foliageScale * sizeVariation,
      rotation: random() * Math.PI * 2,
    });
    generated += 1;
  }
  return placements;
}

function addRootedLeafWind(
  material: THREE.MeshStandardMaterial | THREE.MeshDepthMaterial,
  uniforms: Record<string, THREE.IUniform>,
  cacheKey: string,
) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    material.userData.shader = shader;
    shader.vertexShader = `
      uniform float uAshTime;
      uniform float uAshWindStrength;
      uniform float uAshWindSpeed;
      uniform vec2 uAshWindDirection;
    ${shader.vertexShader}`;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
       vec3 ashRoot = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
       float ashRootWeight = uv.y * uv.y;
       float ashPhase = dot(ashRoot.xz, vec2(0.073, 0.119));
       float ashWind =
         0.50 * sin(uAshTime * uAshWindSpeed * 0.50 + ashPhase) +
         0.30 * sin(uAshTime * uAshWindSpeed + ashPhase * 1.30) +
         0.20 * sin(uAshTime * uAshWindSpeed * 2.50 + ashPhase * 1.50);
       transformed.xz += uAshWindDirection * ashWind * uAshWindStrength * ashRootWeight;
       transformed.y -= abs(ashWind) * uAshWindStrength * 0.18 * ashRootWeight;`,
    );
  };
  material.customProgramCacheKey = () => cacheKey;
}

export function StructuredAshTrees({
  settings,
  flags,
}: {
  settings: StudioSettings;
  flags: SceneFlags;
}) {
  const elapsed = useRef(0);
  const textures = useTexture([...ASH_TEXTURES]) as THREE.Texture[];
  useEffect(() => {
    const [leaf, barkColor, barkNormal, barkRoughness] = textures;
    leaf.colorSpace = THREE.SRGBColorSpace;
    barkColor.colorSpace = THREE.SRGBColorSpace;
    barkNormal.colorSpace = THREE.NoColorSpace;
    barkRoughness.colorSpace = THREE.NoColorSpace;
    for (const texture of [barkColor, barkNormal, barkRoughness]) {
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.needsUpdate = true;
    }
    leaf.wrapS = THREE.ClampToEdgeWrapping;
    leaf.wrapT = THREE.ClampToEdgeWrapping;
    leaf.needsUpdate = true;
  }, [textures]);

  const layoutKey = [
    settings.seed,
    settings.waterSeed,
    settings.waterPattern,
    settings.treeDensity,
    settings.treeScale,
    settings.treeVariation,
    settings.foliageScale,
    settings.foliageSpread,
    settings.islandSize,
    settings.terrainStyle,
    settings.structureStyle,
    settings.structureSeedOffset,
    settings.structureDensity,
    settings.structureScale,
    settings.structureVariation,
    ecologyPaintSignature(settings, "Trees"),
  ].join("|");
  const placements = useMemo(() => ashPlacements(settings), [layoutKey]);
  const compiled = useMemo(() => compileAshTree({
    ...ASH_MEDIUM,
    seed: ASH_MEDIUM.seed + (settings.seed % 997),
  }), [settings.seed]);
  const foliage = FOLIAGE_PALETTES[settings.foliagePalette];
  const objects = useMemo(() => {
    const [leafTexture, barkColor, barkNormal, barkRoughness] = textures;
    const barkTint = new THREE.Color("#cdbba7").multiplyScalar(
      THREE.MathUtils.clamp(settings.treeBrightness, 0.72, 1.45),
    );
    const leafTint = new THREE.Color("#ffffff")
      .lerp(new THREE.Color(foliage.mid), 0.28)
      .lerp(new THREE.Color(foliage.light), 0.08)
      .multiplyScalar(THREE.MathUtils.clamp(settings.treeBrightness, 0.72, 1.5));
    const barkMaterial = new THREE.MeshStandardMaterial({
      map: barkColor,
      normalMap: barkNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: barkRoughness,
      color: barkTint,
      roughness: 0.96,
      metalness: 0,
    });
    const windUniforms = {
      uAshTime: { value: 0 },
      uAshWindStrength: { value: flags.sway ? settings.grassWind * 1.9 : 0 },
      uAshWindSpeed: { value: settings.grassWindSpeed },
      uAshWindDirection: {
        value: new THREE.Vector2(
          Math.cos(settings.grassWindDirection),
          Math.sin(settings.grassWindDirection),
        ),
      },
    };
    const leafMaterial = new THREE.MeshStandardMaterial({
      map: leafTexture,
      alphaTest: ASH_MEDIUM.leaves.alphaTest,
      side: THREE.DoubleSide,
      color: leafTint,
      roughness: 0.88,
      metalness: 0,
      emissive: new THREE.Color(foliage.mid).multiplyScalar(0.08),
      emissiveIntensity: 0.2,
    });
    const leafDepthMaterial = new THREE.MeshDepthMaterial({
      map: leafTexture,
      alphaTest: ASH_MEDIUM.leaves.alphaTest,
      side: THREE.DoubleSide,
      depthPacking: THREE.RGBADepthPacking,
    });
    addRootedLeafWind(leafMaterial, windUniforms, "structured-ash-leaf-v1");
    addRootedLeafWind(leafDepthMaterial, windUniforms, "structured-ash-depth-v1");

    const branchMesh = new THREE.InstancedMesh(
      compiled.branchGeometry,
      barkMaterial,
      Math.max(1, placements.length),
    );
    const leafMesh = new THREE.InstancedMesh(
      compiled.leafGeometry,
      leafMaterial,
      Math.max(1, placements.length),
    );
    leafMesh.customDepthMaterial = leafDepthMaterial;
    const dummy = new THREE.Object3D();
    placements.forEach((placement, index) => {
      const normalizedScale = placement.scale * 0.032;
      dummy.position.set(placement.x, placement.y, placement.z);
      dummy.rotation.set(0, placement.rotation, 0);
      dummy.scale.setScalar(normalizedScale);
      dummy.updateMatrix();
      branchMesh.setMatrixAt(index, dummy.matrix);
      leafMesh.setMatrixAt(index, dummy.matrix);
    });
    branchMesh.count = placements.length;
    leafMesh.count = placements.length;
    branchMesh.instanceMatrix.needsUpdate = true;
    leafMesh.instanceMatrix.needsUpdate = true;
    branchMesh.castShadow = flags.foliageShadows;
    branchMesh.receiveShadow = true;
    leafMesh.castShadow = flags.foliageShadows;
    leafMesh.receiveShadow = false;
    return {
      branchMesh,
      leafMesh,
      barkMaterial,
      leafMaterial,
      leafDepthMaterial,
      windUniforms,
    };
  }, [
    compiled,
    flags.foliageShadows,
    foliage.light,
    foliage.mid,
    placements,
    settings.treeBrightness,
    textures,
  ]);

  useEffect(() => {
    objects.branchMesh.castShadow = flags.foliageShadows;
    objects.leafMesh.castShadow = flags.foliageShadows;
    objects.windUniforms.uAshWindStrength.value = flags.sway ? settings.grassWind * 1.9 : 0;
    objects.windUniforms.uAshWindSpeed.value = settings.grassWindSpeed;
    objects.windUniforms.uAshWindDirection.value.set(
      Math.cos(settings.grassWindDirection),
      Math.sin(settings.grassWindDirection),
    );
  }, [flags.foliageShadows, flags.sway, objects, settings]);

  useFrame((_, delta) => {
    if (!settings.paused) elapsed.current += delta;
    objects.windUniforms.uAshTime.value = elapsed.current;
  });

  useEffect(() => () => {
    compiled.branchGeometry.dispose();
    compiled.leafGeometry.dispose();
    compiled.leafOrigins.dispose();
  }, [compiled]);

  useEffect(() => () => {
    objects.barkMaterial.dispose();
    objects.leafMaterial.dispose();
    objects.leafDepthMaterial.dispose();
  }, [objects]);

  return (
    <group>
      <primitive object={objects.branchMesh} />
      <primitive object={objects.leafMesh} />
    </group>
  );
}
