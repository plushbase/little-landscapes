/* eslint-disable react/no-unknown-property */
"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { compositionMasksAt, compositionPathPoint, compositionPlanFor } from "./composition";
import { seededRandom, terrainHeightAt } from "./noise";
import type { StudioSettings } from "./types";

interface HouseSite {
  x: number;
  y: number;
  z: number;
  rotation: number;
  scale: number;
  variant: number;
}

interface PathTile {
  x: number;
  y: number;
  z: number;
  rotation: number;
  bridge: boolean;
}

function makeRoofGeometry() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [
        -0.5, 0, -0.5,
        0.5, 0, -0.5,
        0, 0.5, -0.5,
        -0.5, 0, 0.5,
        0.5, 0, 0.5,
        0, 0.5, 0.5,
      ],
      3,
    ),
  );
  geometry.setIndex([
    0, 1, 2,
    5, 4, 3,
    0, 3, 4,
    0, 4, 1,
    0, 2, 5,
    0, 5, 3,
    1, 4, 5,
    1, 5, 2,
  ]);
  geometry.computeVertexNormals();
  return geometry;
}

function buildVillage(settings: StudioSettings) {
  const random = seededRandom(settings.seed + 16411);
  const composition = compositionPlanFor(settings);
  const sites: HouseSite[] = [];
  const targetCount = settings.biome === "Alpine" ? 4 : 5;
  let attempts = 0;

  while (sites.length < targetCount && attempts < 500) {
    attempts += 1;
    const angle = random() * Math.PI * 2;
    const radius = 0.58 + Math.sqrt(random()) * 1.05;
    const x = composition.primary.x + Math.cos(angle) * radius;
    const z = composition.primary.z + Math.sin(angle) * radius;
    const masks = compositionMasksAt(x, z, settings);
    const y = terrainHeightAt(x, z, settings);
    const slope = Math.max(
      Math.abs(terrainHeightAt(x + 0.28, z, settings) - y),
      Math.abs(terrainHeightAt(x, z + 0.28, settings) - y),
    );
    if (
      y < settings.waterLevel + 0.16 ||
      y > settings.terrainHeight * 0.8 ||
      slope > 0.19 ||
      masks.water > 0.02 ||
      masks.path > 0.62
    ) {
      continue;
    }
    if (sites.some((site) => Math.hypot(site.x - x, site.z - z) < 0.92)) continue;
    sites.push({
      x,
      y,
      z,
      rotation: Math.atan2(composition.lake.x - x, composition.lake.z - z) + (random() - 0.5) * 0.18,
      scale: 0.82 + random() * 0.24,
      variant: Math.floor(random() * 3),
    });
  }

  const paths: PathTile[] = [];
  const segments = 34;
  for (let step = 1; step < segments; step += 1) {
    const point = compositionPathPoint(composition, step / segments);
    const previous = compositionPathPoint(composition, (step - 1) / segments);
    const next = compositionPathPoint(composition, (step + 1) / segments);
    const terrainY = terrainHeightAt(point.x, point.z, settings);
    const bridge = terrainY < settings.waterLevel + 0.04;
    paths.push({
      x: point.x,
      y: bridge ? settings.waterLevel + 0.055 : terrainY + 0.015,
      z: point.z,
      rotation: Math.atan2(next.x - previous.x, next.z - previous.z),
      bridge,
    });
  }

  return { sites, paths };
}

export function ProceduralVillage({ settings }: { settings: StudioSettings }) {
  const village = useMemo(() => buildVillage(settings), [settings]);
  const roofGeometry = useMemo(() => makeRoofGeometry(), []);

  useEffect(() => () => roofGeometry.dispose(), [roofGeometry]);

  const wallColors = settings.biome === "Twilight"
    ? ["#b7aea0", "#c3b7aa", "#a8a79c"]
    : ["#d9c4a4", "#e2d2b8", "#cdbb9e"];
  const roofColors = settings.biome === "Sakura"
    ? ["#a96c67", "#bd7d72", "#98605b"]
    : ["#b97055", "#a9634d", "#c17d5b"];

  return (
    <group>
      {village.paths.map((tile, index) => (
        <mesh
          key={`path-${index}`}
          position={[tile.x, tile.y, tile.z]}
          rotation={[0, tile.rotation, 0]}
          receiveShadow
        >
          <boxGeometry args={tile.bridge ? [0.28, 0.045, 0.38] : [0.2, 0.022, 0.3]} />
          <meshStandardMaterial
            color={tile.bridge ? "#876d50" : "#b89668"}
            roughness={0.98}
          />
        </mesh>
      ))}

      {village.sites.map((site, index) => (
        <group
          key={`house-${index}`}
          position={[site.x, site.y + 0.025, site.z]}
          rotation-y={site.rotation}
          scale={site.scale}
        >
          <mesh position-y={0.25} castShadow receiveShadow>
            <boxGeometry args={[0.66, 0.5, 0.58]} />
            <meshStandardMaterial color={wallColors[site.variant]} roughness={0.92} />
          </mesh>
          <mesh
            geometry={roofGeometry}
            position-y={0.5}
            scale={[0.82, 0.74, 0.72]}
            castShadow
          >
            <meshStandardMaterial color={roofColors[site.variant]} roughness={0.86} />
          </mesh>
          <mesh position={[0, 0.155, 0.302]} castShadow>
            <boxGeometry args={[0.13, 0.27, 0.025]} />
            <meshStandardMaterial color="#665243" roughness={0.94} />
          </mesh>
          {[-0.19, 0.19].map((windowX) => (
            <mesh key={windowX} position={[windowX, 0.305, 0.304]}>
              <boxGeometry args={[0.115, 0.12, 0.022]} />
              <meshStandardMaterial
                color="#d8eff0"
                emissive="#87b9bf"
                emissiveIntensity={0.12}
                roughness={0.35}
              />
            </mesh>
          ))}
          {site.variant === 1 && (
            <mesh position={[0.21, 0.83, -0.08]} castShadow>
              <boxGeometry args={[0.11, 0.34, 0.11]} />
              <meshStandardMaterial color="#806a59" roughness={0.95} />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
}
