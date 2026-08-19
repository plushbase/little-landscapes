/* eslint-disable react/no-unknown-property, react-hooks/exhaustive-deps, react-hooks/immutability */
"use client";

import { useEffect, useMemo, useRef } from "react";
import { useTexture } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { compositionMasksAt } from "../composition";
import {
  ecologyEraseInfluenceAt,
  ecologyPaintSignature,
  paintedEcologyCandidates,
} from "../ecologyPaint";
import { groundDirtAt, seededRandom, terrainHeightAt, valueNoise } from "../noise";
import { structureClearanceAt } from "../structureGrammar";
import type { SceneFlags, StudioSettings } from "../types";

const FLOWER_ATLAS = "/assets/procedural-vegetation/gpu-flower-field/flower-petal-variants.png";

interface FlowerTouchState {
  position: THREE.Vector2;
  direction: THREE.Vector2;
  strength: number;
}

interface FlowerPlacement {
  x: number;
  y: number;
  z: number;
  rotation: number;
  size: number;
  species: number;
  variant: number;
  phase: number;
}

function smoothstep(edge0: number, edge1: number, value: number) {
  const t = THREE.MathUtils.clamp((value - edge0) / Math.max(edge1 - edge0, 0.0001), 0, 1);
  return t * t * (3 - 2 * t);
}

function speciesFor(value: number) {
  const cutoffs = [0.25, 0.41, 0.45, 0.56, 0.74, 0.89, 0.93];
  const index = cutoffs.findIndex((cutoff) => value < cutoff);
  return index === -1 ? 7 : index;
}

function ecologyPatch(x: number, z: number, seed: number) {
  const rotateA = { x: x * 0.82 + z * 0.57, z: -x * 0.57 + z * 0.82 };
  const rotateB = { x: x * 0.41 - z * 0.91, z: x * 0.91 + z * 0.41 };
  const broad =
    valueNoise(rotateA.x * 0.44, rotateA.z * 0.44, seed + 307) * 0.56 +
    valueNoise(rotateB.x * 0.91, rotateB.z * 0.91, seed + 401) * 0.29 +
    valueNoise(x * 1.74, z * 1.74, seed + 557) * 0.15;
  const detail =
    valueNoise(rotateB.x * 1.2, rotateB.z * 1.2, seed + 719) * 0.72 +
    valueNoise(rotateA.x * 2.35, rotateA.z * 2.35, seed + 863) * 0.28;
  return THREE.MathUtils.lerp(0.1, 0.92, smoothstep(0.31, 0.73, broad * 0.78 + detail * 0.22));
}

function buildFlowerPlacements(settings: StudioSettings): FlowerPlacement[] {
  const random = seededRandom(settings.seed + 4177);
  const estimatedLandArea = settings.terrainStyle === "Infinite Terrain"
    ? settings.infiniteChunkSize * settings.infiniteChunkSize * 5.4
    : 182;
  const requested = Math.round(settings.flowerDensity * estimatedLandArea * 1.24);
  const count = Math.min(5000, Math.max(0, Math.min(settings.flowerMaxCount, requested)));
  const extent = settings.terrainStyle === "Infinite Terrain"
    ? settings.infiniteChunkSize * 1.05
    : settings.islandSize * 0.68;
  const placements: FlowerPlacement[] = [];
  const painted = paintedEcologyCandidates(settings, "Flowers");
  for (const candidate of painted) {
    const masks = compositionMasksAt(candidate.x, candidate.z, settings);
    if (masks.water > 0.025 || masks.path > 0.72) continue;
    if (structureClearanceAt(candidate.x, candidate.z, settings) > 0.08) continue;
    const y = terrainHeightAt(candidate.x, candidate.z, settings);
    if (y < settings.waterLevel + 0.1) continue;
    placements.push({
      x: candidate.x,
      y: y + 0.006,
      z: candidate.z,
      rotation: candidate.rotation,
      size: settings.flowerSize * candidate.scale,
      species: speciesFor(candidate.tone),
      variant: candidate.tone < settings.flowerMix
        ? Math.floor(candidate.tone * 997) % 5
        : 0,
      phase: candidate.rotation,
    });
  }
  let attempts = 0;
  let generated = 0;
  while (generated < count && attempts < Math.max(1, count) * 75) {
    attempts += 1;
    const x = (random() * 2 - 1) * extent;
    const z = (random() * 2 - 1) * extent;
    const masks = compositionMasksAt(x, z, settings);
    if (masks.water > 0.025 || masks.path > 0.3 || masks.meadow < 0.14) continue;
    if (structureClearanceAt(x, z, settings) > 0.08) continue;
    if (ecologyEraseInfluenceAt(x, z, settings, "Flowers") > 0.28) continue;
    if (groundDirtAt(x, z, settings) > settings.flowerDirtMax) continue;
    const patch = ecologyPatch(x, z, settings.seed);
    if (random() > patch * THREE.MathUtils.clamp(settings.flowerDensity / 1.3, 0.22, 1)) continue;
    const y = terrainHeightAt(x, z, settings);
    if (y < settings.waterLevel + 0.1) continue;
    const species = speciesFor(random());
    placements.push({
      x,
      y: y + 0.006,
      z,
      rotation: random() * Math.PI * 2,
      size: settings.flowerSize * (0.74 + random() * 0.55),
      species,
      variant: random() < settings.flowerMix ? Math.floor(random() * 5) : 0,
      phase: random() * Math.PI * 2,
    });
    generated += 1;
  }
  return placements;
}

function createPetalGeometry() {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const slots: number[] = [];
  const indices: number[] = [];
  const petals = 9;
  const lengthSegments = 3;
  for (let petal = 0; petal < petals; petal += 1) {
    const angle = (petal / petals) * Math.PI * 2;
    const direction = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const across = new THREE.Vector3(-direction.z, 0, direction.x);
    const baseIndex = positions.length / 3;
    for (let segment = 0; segment <= lengthSegments; segment += 1) {
      const along = segment / lengthSegments;
      const distance = 0.035 + along * 0.43;
      const lift = 1.0 + Math.sin(along * Math.PI) * 0.11 - along * along * 0.1;
      const width = 0.018 + Math.sin(along * Math.PI) * 0.15;
      for (let side = 0; side < 2; side += 1) {
        const sideAmount = side === 0 ? -width : width;
        const position = direction.clone().multiplyScalar(distance)
          .addScaledVector(across, sideAmount);
        positions.push(position.x, lift, position.z);
        const normal = new THREE.Vector3(-direction.x * 0.22, 1, -direction.z * 0.22).normalize();
        normals.push(normal.x, normal.y, normal.z);
        uvs.push(side, along);
        slots.push(petal);
      }
    }
    for (let segment = 0; segment < lengthSegments; segment += 1) {
      const a = baseIndex + segment * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const centerSegments = 12;
  const centerIndex = positions.length / 3;
  positions.push(0, 1.035, 0);
  normals.push(0, 1, 0);
  uvs.push(0.5, 0.5);
  slots.push(-1);
  for (let index = 0; index <= centerSegments; index += 1) {
    const angle = (index / centerSegments) * Math.PI * 2;
    positions.push(Math.cos(angle) * 0.095, 1.025, Math.sin(angle) * 0.095);
    normals.push(0, 1, 0);
    uvs.push(Math.cos(angle) * 0.5 + 0.5, Math.sin(angle) * 0.5 + 0.5);
    slots.push(-1);
    if (index < centerSegments) indices.push(centerIndex, centerIndex + index + 1, centerIndex + index + 2);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("aPetalSlot", new THREE.Float32BufferAttribute(slots, 1));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

function createFogUniforms() {
  // ShaderMaterial does not add these automatically when `fog` is enabled.
  // Clone them per material because Uber water re-renders the scene into
  // refraction, reflection, and environment-probe targets every frame.
  return THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
}

const FLOWER_COMMON_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uWindStrength;
  uniform float uWindSpeed;
  uniform float uWindFrequency;
  uniform float uWindTurbulence;
  uniform float uWindLean;
  uniform float uBend;
  uniform float uBendFrequency;
  uniform vec2 uWindDirection;
  uniform vec2 uTouchPosition;
  uniform vec2 uTouchDirection;
  uniform float uTouchRadius;
  uniform float uTouchStrength;
  attribute float aPhase;

  vec3 bendFlowerVertex(vec3 source, out vec3 worldRoot) {
    worldRoot = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    float along = clamp(source.y, 0.0, 1.0);
    float rootMask = along * along;
    float wind =
      sin(uTime * uWindSpeed * 1.10 + aPhase + dot(worldRoot.xz, uWindDirection) * uWindFrequency) +
      0.32 * sin(uTime * uWindSpeed * 0.63 + aPhase * 0.40) +
      uWindTurbulence * sin(uTime * uWindSpeed * 1.73 + dot(worldRoot.zx, uWindDirection) * 1.91);
    vec2 touchDelta = worldRoot.xz - uTouchPosition;
    float touchDistance = length(touchDelta);
    float touchInfluence =
      (1.0 - smoothstep(uTouchRadius * 0.12, max(uTouchRadius, 0.001), touchDistance)) *
      uTouchStrength;
    vec2 touchAway = touchDistance > 0.0001 ? touchDelta / touchDistance : uTouchDirection;
    mat3 instanceRotation = mat3(
      normalize(vec3(instanceMatrix[0])),
      normalize(vec3(instanceMatrix[1])),
      normalize(vec3(instanceMatrix[2]))
    );
    vec3 localWind = transpose(instanceRotation) * vec3(uWindDirection.x, 0.0, uWindDirection.y);
    vec3 localTouch = transpose(instanceRotation) * vec3(touchAway.x, 0.0, touchAway.y);
    vec3 transformed = source;
    transformed += localWind * (wind * uWindStrength + uWindLean) * rootMask;
    transformed.x += sin(source.y * uBendFrequency + aPhase) * uBend * 0.12 * rootMask;
    transformed += localTouch * touchInfluence * rootMask * 0.52;
    transformed.y -= touchInfluence * rootMask * 0.12;
    return transformed;
  }
`;

const PETAL_VERTEX = /* glsl */ `
  ${FLOWER_COMMON_VERTEX}
  attribute float aSpecies;
  attribute float aVariant;
  attribute float aPetalSlot;
  varying vec2 vAtlasUv;
  varying float vPetalSlot;
  varying float vSpecies;
  varying vec3 vWorldNormal;
  varying float vCameraDistance;
  #include <fog_pars_vertex>
  void main() {
    vec3 worldRoot;
    vec3 transformed = bendFlowerVertex(position, worldRoot);
    vec4 worldPosition = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
    vec4 mvPosition = viewMatrix * worldPosition;
    gl_Position = projectionMatrix * mvPosition;
    vAtlasUv = vec2((uv.x + aSpecies) / 8.0, (uv.y + aVariant) / 5.0);
    vPetalSlot = aPetalSlot;
    vSpecies = aSpecies;
    vWorldNormal = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    vCameraDistance = distance(cameraPosition, worldRoot);
    #include <fog_vertex>
  }
`;

const PETAL_FRAGMENT = /* glsl */ `
  uniform sampler2D uPetalAtlas;
  uniform float uBrightness;
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform vec3 uAmbientColor;
  varying vec2 vAtlasUv;
  varying float vPetalSlot;
  varying float vSpecies;
  varying vec3 vWorldNormal;
  varying float vCameraDistance;
  #include <fog_pars_fragment>
  float petalCountForSpecies(float species) {
    if (species < 0.5) return 8.0;
    if (species < 1.5) return 6.0;
    if (species < 2.5) return 5.0;
    if (species < 3.5) return 6.0;
    if (species < 4.5) return 5.0;
    if (species < 5.5) return 9.0;
    return 6.0;
  }
  void main() {
    vec3 color;
    if (vPetalSlot < -0.5) {
      color = vec3(0.94, 0.68, 0.16);
    } else {
      float tierCap = vCameraDistance < 10.0 ? 9.0 : vCameraDistance < 19.0 ? 6.0 : 4.0;
      if (vPetalSlot >= min(petalCountForSpecies(vSpecies), tierCap)) discard;
      vec4 atlas = texture2D(uPetalAtlas, vAtlasUv);
      if (atlas.a < 0.26) discard;
      color = atlas.rgb;
    }
    float diffuse = max(dot(normalize(vWorldNormal), normalize(uSunDirection)), 0.0);
    color *= (uAmbientColor + uSunColor * diffuse * 0.72) * uBrightness;
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

const PETAL_DEPTH_FRAGMENT = /* glsl */ `
  #include <packing>
  uniform sampler2D uPetalAtlas;
  varying vec2 vAtlasUv;
  varying float vPetalSlot;
  varying float vSpecies;
  varying float vCameraDistance;
  float petalCountForSpecies(float species) {
    if (species < 0.5) return 8.0;
    if (species < 1.5) return 6.0;
    if (species < 2.5) return 5.0;
    if (species < 3.5) return 6.0;
    if (species < 4.5) return 5.0;
    if (species < 5.5) return 9.0;
    return 6.0;
  }
  void main() {
    if (vPetalSlot >= -0.5) {
      float tierCap = vCameraDistance < 10.0 ? 9.0 : vCameraDistance < 19.0 ? 6.0 : 4.0;
      if (vPetalSlot >= min(petalCountForSpecies(vSpecies), tierCap)) discard;
      if (texture2D(uPetalAtlas, vAtlasUv).a < 0.26) discard;
    }
    gl_FragColor = packDepthToRGBA(gl_FragCoord.z);
  }
`;

const STEM_VERTEX = /* glsl */ `
  ${FLOWER_COMMON_VERTEX}
  varying vec3 vWorldNormal;
  #include <fog_pars_vertex>
  void main() {
    vec3 worldRoot;
    vec3 transformed = bendFlowerVertex(position, worldRoot);
    vec4 worldPosition = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
    vec4 mvPosition = viewMatrix * worldPosition;
    gl_Position = projectionMatrix * mvPosition;
    vWorldNormal = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    #include <fog_vertex>
  }
`;

const STEM_FRAGMENT = /* glsl */ `
  uniform vec3 uStemColor;
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform vec3 uAmbientColor;
  uniform float uBrightness;
  varying vec3 vWorldNormal;
  #include <fog_pars_fragment>
  void main() {
    float diffuse = max(dot(normalize(vWorldNormal), normalize(uSunDirection)), 0.0);
    vec3 color = uStemColor * (uAmbientColor + uSunColor * diffuse * 0.62) * uBrightness;
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export function AtlasFlowerField({
  settings,
  flags,
  grassTouch,
  sunDirection,
  sunColor,
  ambientColor,
}: {
  settings: StudioSettings;
  flags: SceneFlags;
  grassTouch: FlowerTouchState;
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
  ambientColor: THREE.Color;
}) {
  const elapsed = useRef(0);
  const atlas = useTexture(FLOWER_ATLAS);
  useEffect(() => {
    atlas.colorSpace = THREE.SRGBColorSpace;
    atlas.wrapS = THREE.ClampToEdgeWrapping;
    atlas.wrapT = THREE.ClampToEdgeWrapping;
    atlas.minFilter = THREE.LinearMipmapLinearFilter;
    atlas.magFilter = THREE.LinearFilter;
    atlas.needsUpdate = true;
  }, [atlas]);

  const layoutKey = [
    settings.seed,
    settings.waterSeed,
    settings.waterPattern,
    settings.terrainStyle,
    settings.islandSize,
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
  const placements = useMemo(() => buildFlowerPlacements(settings), [layoutKey]);
  const field = useMemo(() => {
    const petalGeometry = createPetalGeometry();
    const stemGeometry = new THREE.CylinderGeometry(0.022, 0.032, 1, 5, 3, false);
    stemGeometry.translate(0, 0.5, 0);
    const count = Math.max(1, placements.length);
    const species = new Float32Array(count);
    const variants = new Float32Array(count);
    const phases = new Float32Array(count);
    placements.forEach((placement, index) => {
      species[index] = placement.species;
      variants[index] = placement.variant;
      phases[index] = placement.phase;
    });
    petalGeometry.setAttribute("aSpecies", new THREE.InstancedBufferAttribute(species, 1));
    petalGeometry.setAttribute("aVariant", new THREE.InstancedBufferAttribute(variants, 1));
    petalGeometry.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phases, 1));
    stemGeometry.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phases.slice(), 1));

    const windUniforms = {
      uTime: { value: 0 },
      uWindStrength: { value: flags.sway ? settings.flowerWindStrength * 0.34 : 0 },
      uWindSpeed: { value: settings.flowerWindSpeed },
      uWindFrequency: { value: settings.flowerWindFrequency },
      uWindTurbulence: { value: settings.flowerWindTurbulence },
      uWindLean: { value: settings.flowerWindLean * 0.08 },
      uBend: { value: settings.flowerBend },
      uBendFrequency: { value: settings.flowerBendFrequency },
      uWindDirection: {
        value: new THREE.Vector2(
          Math.cos(settings.grassWindDirection),
          Math.sin(settings.grassWindDirection),
        ),
      },
      uTouchPosition: { value: new THREE.Vector2(1000, 1000) },
      uTouchDirection: { value: new THREE.Vector2(1, 0) },
      uTouchRadius: { value: settings.grassTouchRadius },
      uTouchStrength: { value: 0 },
    };
    const lightUniforms = {
      uSunDirection: { value: sunDirection.clone() },
      uSunColor: { value: sunColor.clone() },
      uAmbientColor: { value: ambientColor.clone() },
      uBrightness: { value: settings.flowerBrightness },
    };
    const petalMaterial = new THREE.ShaderMaterial({
      vertexShader: PETAL_VERTEX,
      fragmentShader: PETAL_FRAGMENT,
      uniforms: {
        ...createFogUniforms(),
        ...windUniforms,
        ...lightUniforms,
        uPetalAtlas: { value: atlas },
      },
      side: THREE.DoubleSide,
      fog: true,
    });
    const petalDepthMaterial = new THREE.ShaderMaterial({
      vertexShader: PETAL_VERTEX,
      fragmentShader: PETAL_DEPTH_FRAGMENT,
      uniforms: {
        ...windUniforms,
        uPetalAtlas: { value: atlas },
      },
      side: THREE.DoubleSide,
    });
    const stemMaterial = new THREE.ShaderMaterial({
      vertexShader: STEM_VERTEX,
      fragmentShader: STEM_FRAGMENT,
      uniforms: {
        ...createFogUniforms(),
        ...windUniforms,
        ...lightUniforms,
        uStemColor: { value: new THREE.Color(settings.flowerStemColor) },
      },
      side: THREE.DoubleSide,
      fog: true,
    });
    const petalMesh = new THREE.InstancedMesh(petalGeometry, petalMaterial, count);
    const stemMesh = new THREE.InstancedMesh(stemGeometry, stemMaterial, count);
    petalMesh.customDepthMaterial = petalDepthMaterial;
    const dummy = new THREE.Object3D();
    placements.forEach((placement, index) => {
      dummy.position.set(placement.x, placement.y, placement.z);
      dummy.rotation.set(0, placement.rotation, 0);
      dummy.scale.set(placement.size, placement.size * 1.25, placement.size);
      dummy.updateMatrix();
      petalMesh.setMatrixAt(index, dummy.matrix);
      stemMesh.setMatrixAt(index, dummy.matrix);
    });
    petalMesh.count = placements.length;
    stemMesh.count = placements.length;
    petalMesh.instanceMatrix.needsUpdate = true;
    stemMesh.instanceMatrix.needsUpdate = true;
    petalMesh.castShadow = flags.foliageShadows;
    stemMesh.castShadow = flags.foliageShadows;
    petalMesh.frustumCulled = false;
    stemMesh.frustumCulled = false;
    return {
      petalGeometry,
      stemGeometry,
      petalMaterial,
      petalDepthMaterial,
      stemMaterial,
      petalMesh,
      stemMesh,
      windUniforms,
      lightUniforms,
    };
  }, [atlas, flags.foliageShadows, placements]);

  useEffect(() => {
    field.petalMesh.castShadow = flags.foliageShadows;
    field.stemMesh.castShadow = flags.foliageShadows;
    field.windUniforms.uWindStrength.value = flags.sway ? settings.flowerWindStrength * 0.34 : 0;
    field.windUniforms.uWindSpeed.value = settings.flowerWindSpeed;
    field.windUniforms.uWindFrequency.value = settings.flowerWindFrequency;
    field.windUniforms.uWindTurbulence.value = settings.flowerWindTurbulence;
    field.windUniforms.uWindLean.value = settings.flowerWindLean * 0.08;
    field.windUniforms.uBend.value = settings.flowerBend;
    field.windUniforms.uBendFrequency.value = settings.flowerBendFrequency;
    field.windUniforms.uWindDirection.value.set(
      Math.cos(settings.grassWindDirection),
      Math.sin(settings.grassWindDirection),
    );
    field.windUniforms.uTouchRadius.value = settings.grassTouchRadius;
    field.lightUniforms.uSunDirection.value.copy(sunDirection);
    field.lightUniforms.uSunColor.value.copy(sunColor);
    field.lightUniforms.uAmbientColor.value.copy(ambientColor);
    field.lightUniforms.uBrightness.value = settings.flowerBrightness;
    field.stemMaterial.uniforms.uStemColor.value.set(settings.flowerStemColor);
  }, [ambientColor, field, flags, settings, sunColor, sunDirection]);

  useFrame((_, delta) => {
    if (!settings.paused) elapsed.current += delta;
    field.windUniforms.uTime.value = elapsed.current;
    field.windUniforms.uTouchPosition.value.copy(grassTouch.position);
    field.windUniforms.uTouchDirection.value.copy(grassTouch.direction);
    field.windUniforms.uTouchStrength.value = grassTouch.strength * settings.grassTouchStrength;
  });

  useEffect(() => () => {
    field.petalGeometry.dispose();
    field.stemGeometry.dispose();
    field.petalMaterial.dispose();
    field.petalDepthMaterial.dispose();
    field.stemMaterial.dispose();
  }, [field]);

  return (
    <group>
      <primitive object={field.stemMesh} />
      <primitive object={field.petalMesh} />
    </group>
  );
}
