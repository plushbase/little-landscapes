/* eslint-disable react/no-unknown-property, react-hooks/immutability, react-hooks/exhaustive-deps */
"use client";

import { useEffect, useMemo, useRef } from "react";
import { useTexture } from "@react-three/drei";
import { type ThreeEvent, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  compositionPlanFor,
  waterPaintStrokeConnects,
  waterSeedFor,
  type CompositionPlan,
} from "../composition";
import type { SceneFlags, StudioSettings } from "../types";
import {
  resolveUberWaterPreset,
  uberColorForShader,
  uberTextureUrl,
  UBER_WATER_TEXTURE_SLOTS,
  type UberWaterPreset,
} from "./uberWaterPresets";

interface UberStylizedWaterProps {
  settings: StudioSettings;
  flags: SceneFlags;
  onSceneEvent: (message: string) => void;
}

interface RippleEvent {
  x: number;
  z: number;
  time: number;
}

const UBER_WATER_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float _ENABLEWAVE;
  uniform float _1st_Wave_Length;
  uniform float _1st_Wave_Height;
  uniform float _1st_Wave_Speed;
  uniform vec4 _1st_Wave_Direction;
  uniform float _1st_Wave_Sharpness;
  uniform float _2nd_Wave_Length;
  uniform float _2nd_Wave_Height;
  uniform float _2nd_Wave_Speed;
  uniform vec4 _2nd_Wave_Direction;
  uniform float _2nd_Wave_Sharpness;

  varying vec2 vWorldPos;
  varying vec3 vWorldPosition;
  varying vec3 vWaterNormal;
  varying float vWaveHeight;

  void addWave(
    vec2 point,
    vec2 rawDirection,
    float wavelength,
    float amplitude,
    float speed,
    float sharpness,
    inout vec2 horizontal,
    inout float height,
    inout vec2 slope
  ) {
    vec2 direction = normalize(rawDirection + vec2(0.0001, 0.0));
    float waveNumber = 6.2831853 / max(abs(wavelength), 0.05);
    float phase = dot(direction, point) * waveNumber + uTime * speed;
    float wave = sin(phase);
    float crest = mix(wave, sign(wave) * pow(abs(wave), max(0.18, 1.0 - sharpness * 0.75)), clamp(sharpness, 0.0, 1.0));
    height += crest * amplitude;
    horizontal += direction * cos(phase) * amplitude * clamp(sharpness, 0.0, 1.0);
    slope += direction * cos(phase) * waveNumber * amplitude;
  }

  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vec2 originalWorld = worldPosition.xz;
    vec2 horizontal = vec2(0.0);
    vec2 slope = vec2(0.0);
    float waveHeight = 0.0;
    if (_ENABLEWAVE > 0.5) {
      addWave(
        originalWorld,
        _1st_Wave_Direction.xz,
        _1st_Wave_Length,
        _1st_Wave_Height,
        _1st_Wave_Speed,
        _1st_Wave_Sharpness,
        horizontal,
        waveHeight,
        slope
      );
      addWave(
        originalWorld,
        _2nd_Wave_Direction.xz,
        _2nd_Wave_Length,
        _2nd_Wave_Height,
        _2nd_Wave_Speed,
        _2nd_Wave_Sharpness,
        horizontal,
        waveHeight,
        slope
      );
    }
    worldPosition.xz += horizontal;
    worldPosition.y += waveHeight;
    vWorldPos = originalWorld;
    vWorldPosition = worldPosition.xyz;
    vWaveHeight = waveHeight;
    vWaterNormal = normalize(vec3(-slope.x, 1.0, -slope.y));
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const UBER_WATER_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uDeepOpacity;
  uniform float uFadeDistance;
  uniform float uFadeStrength;
  uniform float uSeed;
  uniform float uNaturalBlend;
  uniform float uShoreIrregularity;
  uniform float uShoreScale;
  uniform float uPaintSoftness;
  uniform float uWaterNoise;
  uniform vec3 uSkyColor;
  uniform vec3 uTerrainTint;
  uniform vec3 uSunDirection;
  uniform sampler2D uSceneColor;
  uniform sampler2D uSceneDepth;
  uniform sampler2D uPlanarReflection;
  uniform samplerCube uEnvironmentProbe;
  uniform vec2 uViewportSize;
  uniform mat4 uInverseProjectionMatrix;
  uniform mat4 uInverseViewMatrix;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform float uHasSceneBuffers;
  uniform float uHasPlanarReflection;
  uniform vec4 uWaterBodies[8];
  uniform float uWaterBodyAngles[8];
  uniform int uWaterBodyCount;
  uniform vec2 uWaterChannelStarts[8];
  uniform vec2 uWaterChannelEnds[8];
  uniform float uWaterChannelWidths[8];
  uniform int uWaterChannelCount;
  uniform vec4 uPaintPoints[64];
  uniform float uPaintModes[64];
  uniform float uPaintConnections[64];
  uniform int uPaintCount;
  uniform vec2 uRippleCenters[8];
  uniform float uRippleTimes[8];
  uniform int uRippleCount;
  uniform float uRippleSpeed;
  uniform float uRippleWidth;
  uniform float uRippleStrength;
  uniform float uRippleDecay;
  uniform int uRippleRings;
  uniform float uRippleSpacing;

  uniform vec4 _Color_Shallow;
  uniform vec4 _Color_Deep;
  uniform float _Water_Depth;
  uniform float _WorldSpaceDepth;
  uniform float _DistanceMask_Start;
  uniform float _DistanceMask_Fade;
  uniform float _ShoreFade;
  uniform float _ShoreFade_Smoothness;

  uniform float _Enable_SurfaceFoam;
  uniform vec4 _SurfFoam_Color;
  uniform sampler2D _SurfFoam_Map;
  uniform float _SurfFoam_AlphaBlend;
  uniform float _Invert_SurfFoam;
  uniform vec4 _SurfFoam_Pan;
  uniform float _SurfFoam_Scale;
  uniform vec4 _SurfFoam_Tile;
  uniform float _SurfFoam_Edge;
  uniform float _SurfFoam_EdgeSmooth;
  uniform sampler2D _SurfaceDistortion_Map;
  uniform float _SurfaceDistortion_Scale;
  uniform float _SurfaceDistortion_Strength;
  uniform vec4 _SurfaceDistortion_Pan;

  uniform float _Enable_Intersection;
  uniform vec4 _InterSec_Color;
  uniform float _InterSec_Width;
  uniform sampler2D _InterSec_Foam_Mask;
  uniform float _InterSec_Dissolve;
  uniform float _InterSec_Foam_Invert;
  uniform float _InterSec_Foam_Scale;
  uniform vec4 _InterSec_Foam_Tile;
  uniform vec4 _InterSec_Foam_Pan;
  uniform float _InterSec_Foam_Distortion;
  uniform float _InterSec_Foam_Smooth;
  uniform float _InterSec_GradientDissolve;
  uniform float _InterSec_Edge_Fade;

  uniform float _ENABLESHORELINE;
  uniform vec4 _SL_Color;
  uniform float _SL_WaterDepth;
  uniform float _SL_Speed;
  uniform float _SL_Ammount;
  uniform float _SL_Thickness;
  uniform float _SL_CenterMask;
  uniform float _SL_CenterMaskFade;
  uniform sampler2D _SL_Dissolve_Mask;
  uniform float _SL_Dissolve;
  uniform float _SL_GradientDissolve;
  uniform vec4 _SL_MaskPan;
  uniform float _SL_MaskScale;
  uniform vec4 _SL_MaskTile;
  uniform float _SL_EnableTrail;
  uniform float _SL_Trail_Fade;

  uniform float _ENABLE_UNDERWATERLAYER;
  uniform float _UnderWater_Depth;
  uniform float _ConformToGeometry;
  uniform vec4 _Underwater_Color;
  uniform float _UnderWater_ScaleModifier;
  uniform float _UnderWater_Start;
  uniform float _Underwater_Fade;

  uniform float _ENABLENORMAL;
  uniform sampler2D _Normal_Map;
  uniform float _Normal_Strength;
  uniform float _Normal_Pan;
  uniform float _Normal_Scale;
  uniform float _Normal_DistanceStrength;

  uniform vec4 _ShadowColor;
  uniform vec4 _Specular_Color;
  uniform float _Specular_Spread;
  uniform float _Specular_Hardness;
  uniform float _Specular_Size;

  uniform float _ENABLEPLANERREFLECTION;
  uniform float _Reflection_Strength;
  uniform float _Reflection_Fresnel;
  uniform float _Reflection_Distortion;
  uniform float _ENABLEREFRACTION;
  uniform float _Refraction_Strength;
  uniform float _Refraction_Distance_Strength;
  uniform float _Refraction_Distance_Fade;

  uniform float _ENABLECAUSTICS;
  uniform float _Caustics_Depth;
  uniform sampler2D _Caustics_Map;
  uniform float _Caustics_Pan;
  uniform float _Caustics_Scale;
  uniform float _Caustics_Strength;
  uniform sampler2D _Caustics_Distortion_Map;
  uniform float _Caustics_Distortion_Strength;
  uniform float _Caustics_Distortion_Scale;
  uniform float _Caustics_Start;
  uniform float _Caustics_Fade;

  uniform float _ENABLEWAVE;
  uniform vec4 _Wave_Top_Color;

  varying vec2 vWorldPos;
  varying vec3 vWorldPosition;
  varying vec3 vWaterNormal;
  varying float vWaveHeight;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
      mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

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

  float segmentDistance(vec2 point, vec2 start, vec2 end) {
    vec2 delta = end - start;
    float along = clamp(dot(point - start, delta) / max(dot(delta, delta), 0.0001), 0.0, 1.0);
    return length(point - (start + delta * along));
  }

  vec3 unpackNormal(vec3 sampleColor) {
    vec3 normal = sampleColor * 2.0 - 1.0;
    return normalize(vec3(normal.x, max(normal.z, 0.12), normal.y));
  }

  float linearizeDepth(float depthSample) {
    float ndcDepth = depthSample * 2.0 - 1.0;
    return (2.0 * uCameraNear * uCameraFar) /
      max(uCameraFar + uCameraNear - ndcDepth * (uCameraFar - uCameraNear), 0.0001);
  }

  vec3 reconstructWorldPosition(vec2 screenUv, float depthSample) {
    vec4 clipPosition = vec4(screenUv * 2.0 - 1.0, depthSample * 2.0 - 1.0, 1.0);
    vec4 viewPosition = uInverseProjectionMatrix * clipPosition;
    viewPosition /= max(viewPosition.w, 0.0001);
    return (uInverseViewMatrix * viewPosition).xyz;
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
      float organicWidth = uWaterChannelWidths[channelIndex] * max(
        0.62,
        1.0 - organicWaterEdge(vWorldPos) * uShoreIrregularity * 0.28
      );
      float channelShape = 1.0 - smoothstep(
        organicWidth * 0.55,
        organicWidth * 1.45,
        segmentDistance(
          vWorldPos,
          uWaterChannelStarts[channelIndex],
          uWaterChannelEnds[channelIndex]
        )
      );
      streamShape = max(streamShape, channelShape);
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
      float strokeNoise = organicWaterEdge(vWorldPos + stroke.xy * 0.17 + vec2(1.31, -0.77));
      float normalizedDistance =
        segmentDistance(vWorldPos, strokeStart, stroke.xy) / max(strokeRadius, 0.001) +
        strokeNoise * uShoreIrregularity * 0.16;
      float influence = (1.0 - smoothstep(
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

    vec3 viewDirection = normalize(cameraPosition - vWorldPosition);
    vec2 screenUv = gl_FragCoord.xy / max(uViewportSize, vec2(1.0));
    float sceneDepthSample = texture2D(uSceneDepth, screenUv).r;
    float surfaceLinearDepth = linearizeDepth(gl_FragCoord.z);
    float sceneLinearDepth = linearizeDepth(sceneDepthSample);
    float viewThickness = max(sceneLinearDepth - surfaceLinearDepth, 0.0);
    vec3 sceneWorldPosition = reconstructWorldPosition(screenUv, sceneDepthSample);
    float worldThickness = max(vWorldPosition.y - sceneWorldPosition.y, 0.0);
    float realThickness = mix(viewThickness, worldThickness, step(0.5, _WorldSpaceDepth));
    float cameraDistance = length(cameraPosition.xz - vWorldPos);
    float distanceMask = smoothstep(
      _DistanceMask_Start,
      _DistanceMask_Start + max(_DistanceMask_Fade, 0.001),
      cameraDistance
    );
    float organicFallback = clamp(pow(waterShape, 0.72) + paintedDeep * 0.48, 0.0, 1.0);
    float normalizedRealDepth = 1.0 - exp(-realThickness / max(abs(_Water_Depth), 0.02));
    float depth = mix(organicFallback, normalizedRealDepth, uHasSceneBuffers);
    depth = max(depth, paintedDeep * 0.72);

    vec2 distortionUv = vWorldPos * max(_SurfaceDistortion_Scale, 0.001) * 0.08
      + _SurfaceDistortion_Pan.xy * uTime * 0.025;
    vec2 distortionPair = vec2(
      texture2D(_SurfaceDistortion_Map, distortionUv).r,
      texture2D(_SurfaceDistortion_Map, distortionUv.yx + vec2(0.37, -0.19)).r
    ) * 2.0 - 1.0;
    vec2 distortion = distortionPair * _SurfaceDistortion_Strength * uWaterNoise;

    float normalStrength = mix(_Normal_Strength, _Normal_DistanceStrength, distanceMask);
    vec2 normalUv = vWorldPos * max(_Normal_Scale, 0.001) * 0.08;
    vec3 normalA = unpackNormal(texture2D(
      _Normal_Map,
      normalUv + vec2(_Normal_Pan, _Normal_Pan * 0.63) * uTime * 0.035
    ).rgb);
    vec3 normalB = unpackNormal(texture2D(
      _Normal_Map,
      normalUv * 0.73 - vec2(_Normal_Pan * 0.41, _Normal_Pan) * uTime * 0.028
    ).rgb);
    vec3 textureNormal = normalize(normalA + normalB);
    vec3 waterNormal = normalize(mix(vWaterNormal, textureNormal, step(0.5, _ENABLENORMAL) * normalStrength));

    vec4 baseColor = mix(_Color_Shallow, _Color_Deep, depth);
    float naturalVariation = valueNoise(vWorldPos * 0.22 + vec2(uSeed * 0.003));
    baseColor.rgb = mix(
      baseColor.rgb,
      mix(_Color_Shallow.rgb, _Color_Deep.rgb, naturalVariation),
      uNaturalBlend * 0.18
    );
    vec3 color = baseColor.rgb;

    if (_ENABLECAUSTICS > 0.5) {
      float causticDepth = clamp(depth / max(abs(_Caustics_Depth) * 0.25, 0.12), 0.0, 1.0);
      vec2 causticDistortionUv = vWorldPos * max(_Caustics_Distortion_Scale, 0.001) * 0.08;
      vec2 causticDistortion = vec2(
        texture2D(_Caustics_Distortion_Map, causticDistortionUv + uTime * 0.018).r,
        texture2D(_Caustics_Distortion_Map, causticDistortionUv.yx - uTime * 0.014).r
      ) * 2.0 - 1.0;
      vec2 causticUv = vWorldPos * max(_Caustics_Scale, 0.001) * 0.1
        + causticDistortion * _Caustics_Distortion_Strength * 0.08;
      float causticA = texture2D(_Caustics_Map, causticUv + uTime * _Caustics_Pan * 0.03).r;
      float causticB = texture2D(_Caustics_Map, causticUv.yx - uTime * _Caustics_Pan * 0.025).r;
      float causticDistance = 1.0 - smoothstep(
        _Caustics_Start,
        _Caustics_Start + max(_Caustics_Fade, 0.001),
        cameraDistance
      );
      float caustics = min(causticA, causticB) * (1.0 - causticDepth) * causticDistance;
      color += caustics * _Caustics_Strength * vec3(0.5, 0.72, 0.63);
    }

    if (_ENABLE_UNDERWATERLAYER > 0.5) {
      float underwaterDepth = clamp(depth / max(abs(_UnderWater_Depth) * 0.22, 0.1), 0.0, 1.0);
      vec2 parallax = (cameraPosition.xz - vWorldPos)
        * _UnderWater_ScaleModifier * underwaterDepth * 0.004;
      float layerTexture = texture2D(
        _SurfFoam_Map,
        vWorldPos * (0.14 + _UnderWater_ScaleModifier * 0.015) + parallax
      ).r;
      float layerDistance = 1.0 - smoothstep(
        _UnderWater_Start,
        _UnderWater_Start + max(_Underwater_Fade, 0.001),
        cameraDistance
      );
      float conform = mix(1.0, waterShape, step(0.5, _ConformToGeometry));
      color = mix(
        color,
        _Underwater_Color.rgb,
        _Underwater_Color.a * underwaterDepth * layerTexture * layerDistance * conform
      );
    }

    if (_Enable_Intersection > 0.5) {
      float intersectionDepth = 1.0 - smoothstep(0.0, max(_InterSec_Width, 0.001) * 0.26, depth);
      vec2 intersectionUv = (
        vWorldPos * max(_InterSec_Foam_Scale, 0.001) * 0.12 * _InterSec_Foam_Tile.xy
        + _InterSec_Foam_Pan.xy * uTime * 0.035
        + distortion * _InterSec_Foam_Distortion
      );
      float intersectionTexture = texture2D(_InterSec_Foam_Mask, intersectionUv).r;
      intersectionTexture = mix(intersectionTexture, 1.0 - intersectionTexture, step(0.5, _InterSec_Foam_Invert));
      float gradientDissolve = mix(1.0, intersectionDepth, step(0.5, _InterSec_GradientDissolve));
      float foam = smoothstep(
        _InterSec_Dissolve - max(_InterSec_Foam_Smooth, 0.001),
        _InterSec_Dissolve + max(_InterSec_Foam_Smooth, 0.001),
        intersectionTexture + intersectionDepth * gradientDissolve
      );
      foam *= intersectionDepth * (1.0 - distanceMask * clamp(_InterSec_Edge_Fade, 0.0, 1.0));
      color = mix(color, _InterSec_Color.rgb, foam * _InterSec_Color.a);
    }

    if (_ENABLESHORELINE > 0.5) {
      float shorelineDepth = clamp(depth / max(abs(_SL_WaterDepth), 0.01), 0.0, 1.0);
      float travelling = fract(shorelineDepth * _SL_Ammount - uTime * _SL_Speed);
      float centered = 1.0 - smoothstep(
        max(_SL_Thickness, 0.001),
        max(_SL_Thickness, 0.001) + max(_SL_CenterMaskFade, 0.001),
        abs(travelling - _SL_CenterMask)
      );
      float trail = (1.0 - smoothstep(0.0, max(_SL_Trail_Fade, 0.001), travelling))
        * step(0.5, _SL_EnableTrail);
      vec2 shorelineUv = vWorldPos * max(_SL_MaskScale, 0.001) * 0.1 * _SL_MaskTile.xy
        + _SL_MaskPan.xy * uTime * 0.035;
      float shorelineMask = texture2D(_SL_Dissolve_Mask, shorelineUv).r;
      float gradient = clamp(shorelineDepth + _SL_GradientDissolve, 0.0, 1.0);
      float dissolve = smoothstep(_SL_Dissolve - 0.08, _SL_Dissolve + 0.08, shorelineMask + gradient);
      float shoreline = clamp(centered + trail, 0.0, 1.0) * dissolve * (1.0 - shorelineDepth);
      color = mix(color, _SL_Color.rgb, shoreline * _SL_Color.a);
    }

    if (_ENABLEWAVE > 0.5) {
      float crest = smoothstep(0.0, 0.035, vWaveHeight);
      color = mix(color, _Wave_Top_Color.rgb, crest * _Wave_Top_Color.a);
    }

    if (_Enable_SurfaceFoam > 0.5) {
      vec2 foamUv = vWorldPos * max(_SurfFoam_Scale, 0.001) * 0.1 * _SurfFoam_Tile.xy
        + _SurfFoam_Pan.xy * uTime * 0.035 + distortion;
      float foamTexture = texture2D(_SurfFoam_Map, foamUv).r;
      foamTexture = mix(foamTexture, 1.0 - foamTexture, step(0.5, _Invert_SurfFoam));
      float hardFoam = smoothstep(
        _SurfFoam_Edge,
        _SurfFoam_Edge + max(_SurfFoam_EdgeSmooth, 0.001),
        foamTexture
      );
      float foam = mix(hardFoam, foamTexture, clamp(_SurfFoam_AlphaBlend, 0.0, 1.0));
      color = mix(color, _SurfFoam_Color.rgb, foam * _SurfFoam_Color.a);
    }

    float fresnel = pow(
      1.0 - clamp(dot(waterNormal, viewDirection), 0.0, 1.0),
      max(_Reflection_Fresnel, 0.05)
    );
    if (_ENABLEREFRACTION > 0.5 && uHasSceneBuffers > 0.5) {
      float refractionDistance = 1.0 - smoothstep(
        max(_Refraction_Distance_Fade, 0.0),
        max(_Refraction_Distance_Fade, 0.0) + max(_Refraction_Distance_Strength, 0.001),
        cameraDistance
      );
      vec2 refractionOffset =
        (waterNormal.xz + distortion * 0.7) *
        _Refraction_Strength * 0.018 * refractionDistance;
      vec2 refractedUv = clamp(screenUv + refractionOffset, vec2(0.001), vec2(0.999));
      float refractedDepthSample = texture2D(uSceneDepth, refractedUv).r;
      // Keep foreground objects and shoreline silhouettes from leaking into water.
      float refractedBehindSurface = step(gl_FragCoord.z + 0.00035, refractedDepthSample);
      vec2 guardedUv = mix(screenUv, refractedUv, refractedBehindSurface);
      vec3 refractedScene = texture2D(uSceneColor, guardedUv).rgb;
      float refractionAmount = clamp(_Refraction_Strength, 0.0, 2.0) *
        refractionDistance * (1.0 - fresnel * 0.55);
      color = mix(color, refractedScene, clamp(refractionAmount, 0.0, 0.92));
    }
    if (_ENABLEPLANERREFLECTION > 0.5) {
      vec2 reflectionUv = clamp(
        screenUv + (waterNormal.xz + distortion) * _Reflection_Distortion * 0.012,
        vec2(0.001),
        vec2(0.999)
      );
      vec3 planarReflection = texture2D(uPlanarReflection, reflectionUv).rgb;
      vec3 reflectionDirection = reflect(-viewDirection, waterNormal);
      vec3 probeReflection = textureCube(uEnvironmentProbe, reflectionDirection).rgb;
      vec3 reflectionColor = mix(probeReflection, planarReflection, uHasPlanarReflection);
      color = mix(
        color,
        reflectionColor,
        fresnel * clamp(_Reflection_Strength, 0.0, 1.0)
      );
    }

    float diffuse = clamp(dot(waterNormal, normalize(uSunDirection)) * 0.5 + 0.5, 0.0, 1.0);
    color = mix(color, color * _ShadowColor.rgb, _ShadowColor.a * (1.0 - diffuse) * 0.42);
    vec3 halfDirection = normalize(normalize(uSunDirection) + viewDirection);
    float specPower = mix(12.0, 420.0, clamp(_Specular_Hardness, 0.0, 1.0));
    float specular = pow(max(dot(waterNormal, halfDirection), 0.0), specPower);
    specular = smoothstep(_Specular_Size, max(_Specular_Size + 0.001, 1.0), specular + _Specular_Spread);
    color += _Specular_Color.rgb * specular * _Specular_Color.a;

    float rippleAmount = 0.0;
    for (int rippleIndex = 0; rippleIndex < 8; rippleIndex++) {
      float rippleActive = step(float(rippleIndex), float(uRippleCount) - 0.5);
      float elapsed = max(uTime - uRippleTimes[rippleIndex], 0.0);
      float distanceToRipple = length(vWorldPos - uRippleCenters[rippleIndex]);
      for (int ringIndex = 0; ringIndex < 4; ringIndex++) {
        float ringActive = step(float(ringIndex), float(uRippleRings) - 0.5);
        float ringElapsed = max(elapsed - float(ringIndex) * uRippleSpacing, 0.0);
        float ringDistance = abs(distanceToRipple - ringElapsed * uRippleSpeed);
        float ring = 1.0 - smoothstep(0.0, uRippleWidth, ringDistance);
        rippleAmount += ring * exp(-ringElapsed * uRippleDecay) * rippleActive * ringActive;
      }
    }
    color = mix(color, vec3(0.94, 1.0, 0.99), clamp(rippleAmount * uRippleStrength, 0.0, 0.86));

    float shoreAlpha = mix(
      1.0,
      smoothstep(0.0, max(_ShoreFade_Smoothness, 0.001), depth),
      step(0.5, _ShoreFade)
    );
    float distanceFade = 1.0 - pow(
      clamp(cameraDistance / max(uFadeDistance, 0.001), 0.0, 1.0),
      uFadeStrength
    );
    float sourceAlpha = mix(_Color_Shallow.a, _Color_Deep.a, depth);
    float alpha = mix(uDeepOpacity, 1.0, sourceAlpha) * uOpacity * shoreAlpha * distanceFade;
    alpha *= smoothstep(0.0, 0.2, waterShape);
    gl_FragColor = vec4(color, alpha);
  }
`;

function initialUniforms(preset: UberWaterPreset, textures: THREE.Texture[]) {
  const uniforms: Record<string, THREE.IUniform> = {};
  for (const [key, value] of Object.entries(preset.floats)) {
    uniforms[key] = { value };
  }
  for (const [key, value] of Object.entries(preset.vectors)) {
    uniforms[key] = { value: new THREE.Vector4(value[0] ?? 0, value[1] ?? 0, value[2] ?? 0, value[3] ?? 0) };
  }
  for (const [key, sourceColor] of Object.entries(preset.colors)) {
    const value = uberColorForShader(key, sourceColor);
    uniforms[key] = { value: new THREE.Vector4(value[0], value[1], value[2], value[3]) };
  }
  UBER_WATER_TEXTURE_SLOTS.forEach((slot, index) => {
    uniforms[slot] = { value: textures[index] };
  });
  return uniforms;
}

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
    const channel = composition.waterChannels[index];
    starts[index].set(channel?.start.x ?? 0, channel?.start.z ?? 0);
    ends[index].set(channel?.end.x ?? 0, channel?.end.z ?? 0);
    widths[index] = channel?.width ?? 0;
  }
  uniforms.uWaterChannelCount.value = composition.waterChannels.length;
}

const SCENE_BUFFER_PIXEL_CAP = 1_600_000;
const PLANAR_BUFFER_PIXEL_CAP = 420_000;

function createSceneBufferTarget() {
  const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  depthTexture.name = "UberWater.SceneDepth";
  depthTexture.format = THREE.DepthFormat;
  depthTexture.minFilter = THREE.NearestFilter;
  depthTexture.magFilter = THREE.NearestFilter;

  const target = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
    stencilBuffer: false,
    depthTexture,
  });
  target.texture.name = "UberWater.SceneColor";
  target.texture.generateMipmaps = false;
  return target;
}

function createPlanarReflectionTarget() {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
    stencilBuffer: false,
  });
  target.texture.name = "UberWater.PlanarReflection";
  target.texture.generateMipmaps = false;
  return target;
}

function createEnvironmentProbeTarget() {
  const target = new THREE.WebGLCubeRenderTarget(192, {
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
    generateMipmaps: true,
  });
  target.texture.name = "UberWater.EnvironmentProbe";
  return target;
}

function scaledTargetSize(width: number, height: number, desiredScale: number, pixelCap: number) {
  const cappedScale = Math.min(desiredScale, Math.sqrt(pixelCap / Math.max(width * height, 1)));
  return {
    width: Math.max(1, Math.floor(width * cappedScale)),
    height: Math.max(1, Math.floor(height * cappedScale)),
  };
}

export function UberStylizedWater({ settings, flags, onSceneEvent }: UberStylizedWaterProps) {
  const preset = useMemo(
    () => resolveUberWaterPreset(settings.uberWaterPreset, settings.uberWaterOverrides),
    [settings.uberWaterPreset, settings.uberWaterOverrides],
  );
  const textureUrls = UBER_WATER_TEXTURE_SLOTS.map((slot) =>
    uberTextureUrl(preset.textures[slot] ?? null, slot === "_Normal_Map"),
  );
  const textures = useTexture(textureUrls) as THREE.Texture[];
  const { gl } = useThree();
  const composition = compositionPlanFor(settings);
  const meshRef = useRef<THREE.Mesh>(null);
  const elapsedRef = useRef(0);
  const ripplesRef = useRef<RippleEvent[]>([]);
  const probeDirtyRef = useRef(true);
  const probeChangedAtRef = useRef(0);
  const sceneBufferTarget = useMemo(() => createSceneBufferTarget(), []);
  const planarReflectionTarget = useMemo(() => createPlanarReflectionTarget(), []);
  const environmentProbeTarget = useMemo(() => createEnvironmentProbeTarget(), []);
  const environmentProbeCamera = useMemo(
    () => new THREE.CubeCamera(0.15, 160, environmentProbeTarget),
    [environmentProbeTarget],
  );
  const planarCamera = useMemo(() => new THREE.PerspectiveCamera(), []);
  const drawingBufferSize = useMemo(() => new THREE.Vector2(), []);
  const reflectedLookDirection = useMemo(() => new THREE.Vector3(), []);
  const reflectedTarget = useMemo(() => new THREE.Vector3(), []);
  const waterClipPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0)), []);

  useEffect(() => {
    const anisotropy = Math.min(16, gl.capabilities.getMaxAnisotropy());
    textures.forEach((texture) => {
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.colorSpace = THREE.NoColorSpace;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.anisotropy = anisotropy;
      texture.needsUpdate = true;
    });
  }, [gl, textures]);

  const material = useMemo(() => {
    const sourceUniforms = initialUniforms(preset, textures);
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: UBER_WATER_VERTEX,
      fragmentShader: UBER_WATER_FRAGMENT,
      uniforms: {
        ...sourceUniforms,
        uTime: { value: 0 },
        uOpacity: { value: settings.waterOpacity },
        uDeepOpacity: { value: settings.waterDeepOpacity },
        uFadeDistance: { value: settings.waterFadeDistance },
        uFadeStrength: { value: settings.waterFadeStrength },
        uSeed: { value: waterSeedFor(settings) },
        uNaturalBlend: { value: settings.waterNaturalBlend },
        uShoreIrregularity: { value: settings.waterShoreIrregularity },
        uShoreScale: { value: settings.waterShoreScale },
        uPaintSoftness: { value: settings.waterPaintSoftness },
        uWaterNoise: { value: flags.waterNoise ? 1 : 0 },
        uSkyColor: { value: new THREE.Color("#8dcbe4") },
        uTerrainTint: { value: new THREE.Color(settings.terrainFinishTint) },
        uSunDirection: { value: new THREE.Vector3(0.45, 0.8, 0.35).normalize() },
        uSceneColor: { value: sceneBufferTarget.texture },
        uSceneDepth: { value: sceneBufferTarget.depthTexture },
        uPlanarReflection: { value: planarReflectionTarget.texture },
        uEnvironmentProbe: { value: environmentProbeTarget.texture },
        uViewportSize: { value: new THREE.Vector2(1, 1) },
        uInverseProjectionMatrix: { value: new THREE.Matrix4() },
        uInverseViewMatrix: { value: new THREE.Matrix4() },
        uCameraNear: { value: 0.1 },
        uCameraFar: { value: 160 },
        uHasSceneBuffers: { value: 0 },
        uHasPlanarReflection: { value: 0 },
        ...createWaterShapeUniforms(composition),
        uPaintPoints: { value: Array.from({ length: 64 }, () => new THREE.Vector4(0, 0, 0.01, 0)) },
        uPaintModes: { value: new Array(64).fill(0) },
        uPaintConnections: { value: new Array(64).fill(0) },
        uPaintCount: { value: 0 },
        uRippleCenters: { value: Array.from({ length: 8 }, () => new THREE.Vector2()) },
        uRippleTimes: { value: new Array(8).fill(-20) },
        uRippleCount: { value: 0 },
        uRippleSpeed: { value: settings.rippleSpeed },
        uRippleWidth: { value: settings.rippleWidth },
        uRippleStrength: { value: settings.rippleStrength * 4.2 },
        uRippleDecay: { value: settings.rippleDecay },
        uRippleRings: { value: settings.rippleRings },
        uRippleSpacing: { value: settings.rippleSpacing },
      },
    });
  }, []);

  useEffect(() => {
    probeDirtyRef.current = true;
    probeChangedAtRef.current = performance.now();
  }, [settings, flags]);

  useEffect(() => {
    for (const [key, value] of Object.entries(preset.floats)) {
      if (material.uniforms[key]) material.uniforms[key].value = value;
    }
    for (const [key, value] of Object.entries(preset.vectors)) {
      (material.uniforms[key]?.value as THREE.Vector4 | undefined)?.set(
        value[0] ?? 0,
        value[1] ?? 0,
        value[2] ?? 0,
        value[3] ?? 0,
      );
    }
    for (const [key, sourceColor] of Object.entries(preset.colors)) {
      const value = uberColorForShader(key, sourceColor);
      (material.uniforms[key]?.value as THREE.Vector4 | undefined)?.set(
        value[0], value[1], value[2], value[3],
      );
    }
    UBER_WATER_TEXTURE_SLOTS.forEach((slot, index) => {
      material.uniforms[slot].value = textures[index];
    });
    material.uniforms.uOpacity.value = settings.waterOpacity;
    material.uniforms.uDeepOpacity.value = settings.waterDeepOpacity;
    material.uniforms.uFadeDistance.value = settings.waterFadeDistance;
    material.uniforms.uFadeStrength.value = settings.waterFadeStrength;
    material.uniforms.uSeed.value = waterSeedFor(settings);
    material.uniforms.uNaturalBlend.value = settings.waterNaturalBlend;
    material.uniforms.uShoreIrregularity.value = settings.waterShoreIrregularity;
    material.uniforms.uShoreScale.value = settings.waterShoreScale;
    material.uniforms.uPaintSoftness.value = settings.waterPaintSoftness;
    material.uniforms.uWaterNoise.value = flags.waterNoise ? 1 : 0;
    material.uniforms.uTerrainTint.value.set(settings.terrainFinishTint);
    syncWaterShapeUniforms(material.uniforms, composition);
    material.uniforms.uRippleSpeed.value = settings.rippleSpeed;
    material.uniforms.uRippleWidth.value = settings.rippleWidth;
    material.uniforms.uRippleStrength.value = settings.rippleStrength * 4.2;
    material.uniforms.uRippleDecay.value = settings.rippleDecay;
    material.uniforms.uRippleRings.value = settings.rippleRings;
    material.uniforms.uRippleSpacing.value = settings.rippleSpacing;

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
  }, [composition, flags.waterNoise, material, preset, settings, textures]);

  useFrame(({ camera, scene }, delta) => {
    if (!settings.paused) elapsedRef.current += delta;
    material.uniforms.uTime.value = elapsedRef.current;
    const solarAngle = ((settings.timeOfDay - 6) / 24) * Math.PI * 2;
    material.uniforms.uSunDirection.value.set(
      Math.cos(solarAngle) * 0.66,
      Math.max(0.12, Math.sin(solarAngle)),
      0.42,
    ).normalize();
    const skyColor = settings.grassSkyPreset === "Night"
      ? "#102a52"
      : settings.grassSkyPreset === "Sunset"
        ? "#f3a07d"
        : "#8dcbe4";
    material.uniforms.uSkyColor.value.set(skyColor);

    ripplesRef.current = ripplesRef.current
      .filter((ripple) => elapsedRef.current - ripple.time < 6)
      .slice(-8);
    material.uniforms.uRippleCount.value = ripplesRef.current.length;
    ripplesRef.current.forEach((ripple, index) => {
      material.uniforms.uRippleCenters.value[index].set(ripple.x, ripple.z);
      material.uniforms.uRippleTimes.value[index] = ripple.time;
    });

    const waterMesh = meshRef.current;
    if (!waterMesh) return;

    gl.getDrawingBufferSize(drawingBufferSize);
    const sceneSize = scaledTargetSize(
      drawingBufferSize.x,
      drawingBufferSize.y,
      0.75,
      SCENE_BUFFER_PIXEL_CAP,
    );
    if (sceneBufferTarget.width !== sceneSize.width || sceneBufferTarget.height !== sceneSize.height) {
      sceneBufferTarget.setSize(sceneSize.width, sceneSize.height);
    }
    const reflectionSize = scaledTargetSize(
      drawingBufferSize.x,
      drawingBufferSize.y,
      0.32,
      PLANAR_BUFFER_PIXEL_CAP,
    );
    if (
      planarReflectionTarget.width !== reflectionSize.width ||
      planarReflectionTarget.height !== reflectionSize.height
    ) {
      planarReflectionTarget.setSize(reflectionSize.width, reflectionSize.height);
    }

    material.uniforms.uViewportSize.value.copy(drawingBufferSize);
    material.uniforms.uInverseProjectionMatrix.value.copy(camera.projectionMatrixInverse);
    material.uniforms.uInverseViewMatrix.value.copy(camera.matrixWorld);
    material.uniforms.uCameraNear.value = camera.near;
    material.uniforms.uCameraFar.value = camera.far;

    const previousTarget = gl.getRenderTarget();
    const previousXr = gl.xr.enabled;
    const previousShadowAutoUpdate = gl.shadowMap.autoUpdate;
    const previousClippingPlanes = gl.clippingPlanes;
    const previousLocalClipping = gl.localClippingEnabled;
    waterMesh.visible = false;
    gl.xr.enabled = false;
    gl.shadowMap.autoUpdate = false;

    try {
      gl.setRenderTarget(sceneBufferTarget);
      gl.clear();
      gl.render(scene, camera);
      material.uniforms.uHasSceneBuffers.value = 1;

      const planarEnabled = (material.uniforms._ENABLEPLANERREFLECTION?.value as number) > 0.5;
      material.uniforms.uHasPlanarReflection.value = 0;
      if (planarEnabled && camera instanceof THREE.PerspectiveCamera) {
        planarCamera.copy(camera, false);
        planarCamera.position.copy(camera.position);
        planarCamera.position.y = settings.waterLevel * 2 - camera.position.y;
        camera.getWorldDirection(reflectedLookDirection);
        reflectedTarget.copy(camera.position).add(reflectedLookDirection);
        reflectedTarget.y = settings.waterLevel * 2 - reflectedTarget.y;
        planarCamera.up.copy(camera.up);
        planarCamera.up.y *= -1;
        planarCamera.lookAt(reflectedTarget);
        planarCamera.updateMatrixWorld();
        planarCamera.projectionMatrix.copy(camera.projectionMatrix);
        planarCamera.projectionMatrixInverse.copy(camera.projectionMatrixInverse);

        waterClipPlane.constant = -settings.waterLevel - 0.01;
        gl.clippingPlanes = [waterClipPlane];
        gl.localClippingEnabled = true;
        gl.setRenderTarget(planarReflectionTarget);
        gl.clear();
        gl.render(scene, planarCamera);
        material.uniforms.uHasPlanarReflection.value = 1;
      }

      if (probeDirtyRef.current && performance.now() - probeChangedAtRef.current > 140) {
        gl.clippingPlanes = previousClippingPlanes;
        gl.localClippingEnabled = previousLocalClipping;
        environmentProbeCamera.position.set(
          composition.lake.x,
          settings.waterLevel + 0.18,
          composition.lake.z,
        );
        environmentProbeCamera.update(gl, scene);
        probeDirtyRef.current = false;
      }
    } finally {
      gl.clippingPlanes = previousClippingPlanes;
      gl.localClippingEnabled = previousLocalClipping;
      gl.shadowMap.autoUpdate = previousShadowAutoUpdate;
      gl.xr.enabled = previousXr;
      gl.setRenderTarget(previousTarget);
      waterMesh.visible = true;
    }
  }, -1);

  useEffect(() => () => {
    material.dispose();
    sceneBufferTarget.dispose();
    planarReflectionTarget.dispose();
    environmentProbeTarget.dispose();
  }, [environmentProbeTarget, material, planarReflectionTarget, sceneBufferTarget]);

  const emitRipple = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    ripplesRef.current.push({ x: event.point.x, z: event.point.z, time: elapsedRef.current });
    onSceneEvent("Ripple emitted on Uber Stylized water");
  };

  const size = settings.terrainStyle === "Infinite Terrain"
    ? settings.infiniteChunkSize * 3
    : 17.94;

  return (
    <mesh
      ref={meshRef}
      rotation-x={-Math.PI / 2}
      position-y={settings.waterLevel}
      material={material}
      renderOrder={6}
      onPointerDown={settings.waterPaintMode === "Off" ? emitRipple : undefined}
      receiveShadow
    >
      <planeGeometry args={[size, size, 96, 96]} />
    </mesh>
  );
}
