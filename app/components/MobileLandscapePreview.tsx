"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Compass,
  Dice5,
  Flower2,
  Hand,
  LockKeyhole,
  Moon,
  Mountain,
  Paintbrush,
  RotateCcw,
  Smartphone,
  SunMedium,
  Trash2,
  TreePine,
  Undo2,
  Waves,
} from "lucide-react";
import { LandscapeScene } from "./scene/LandscapeScene";
import { ALPINE_SERENITY_PRESET } from "./scene/environment";
import {
  DEFAULT_SCENE_FLAGS,
  DEFAULT_SETTINGS,
  type EcologyPaintStroke,
  type ExploreAvatar,
  type ExploreCameraStyle,
  type ExploreControlState,
  type LandscapeBrushShape,
  type LandscapePaintMode,
  type LandscapePaintPoint,
  type LandscapePaintTarget,
  type ScenePerformanceProfile,
  type SceneHandle,
  type StudioSettings,
  type TerrainPaintMode,
  type TerrainPaintStroke,
  type WaterPaintStroke,
} from "./scene/types";
import styles from "./MobileLandscapePreview.module.css";

function nextSeed(current: number) {
  let seed = Math.floor(100000 + Math.random() * 899999);
  if (seed === current) seed = seed >= 999999 ? 100000 : seed + 1;
  return seed;
}

function compatibleMobilePaintMode(
  target: LandscapePaintTarget,
  current: LandscapePaintMode,
): LandscapePaintMode {
  if (target === "Terrain") {
    return (["Raise", "Lower", "Flatten", "Smooth"] as LandscapePaintMode[]).includes(current)
      ? current
      : "Raise";
  }
  if (target === "Water") {
    return (["Add", "Deepen", "Erase"] as LandscapePaintMode[]).includes(current)
      ? current
      : "Add";
  }
  return current === "Add" || current === "Erase" ? current : "Add";
}

function usePreviewFps() {
  const [sampleState, setSampleState] = useState({ fps: 0, sample: 0 });

  useEffect(() => {
    let animationFrame = 0;
    let frameCount = 0;
    let sampledAt = performance.now();

    const sample = (now: number) => {
      if (document.hidden) {
        frameCount = 0;
        sampledAt = now;
        animationFrame = requestAnimationFrame(sample);
        return;
      }
      frameCount += 1;
      const elapsed = now - sampledAt;
      if (elapsed >= 1000) {
        setSampleState((current) => ({
          fps: Math.round((frameCount * 1000) / elapsed),
          sample: current.sample + 1,
        }));
        frameCount = 0;
        sampledAt = now;
      }
      animationFrame = requestAnimationFrame(sample);
    };

    animationFrame = requestAnimationFrame(sample);
    return () => cancelAnimationFrame(animationFrame);
  }, []);

  return sampleState;
}

type MotionStatus = "off" | "requesting" | "active" | "denied" | "unavailable" | "secure";
type MobileQualityLevel = "Saver" | "Balanced" | "Detailed";
type MobileQualityMode = "Auto" | MobileQualityLevel;

interface MobileQualityBudget {
  performanceProfile: ScenePerformanceProfile;
  grassDensity: number;
  grassMaxBlades: number;
  grassSegments: number;
  treeDensity: number;
  treeLayerCount: number;
  treeFoliageDensity: number;
  shrubDensity: number;
  flowerDensity: number;
  flowerMaxCount: number;
  rockCount: number;
  infiniteSegments: number;
  terrainFieldSegments: number;
  rippleRings: number;
  shoreline: boolean;
  foliageShadows: boolean;
  waterGlints: boolean;
}

const MOBILE_QUALITY_LEVELS: MobileQualityLevel[] = ["Saver", "Balanced", "Detailed"];
const MOBILE_QUALITY_MODES: MobileQualityMode[] = ["Auto", ...MOBILE_QUALITY_LEVELS];
const MOBILE_QUALITY_BUDGETS: Record<MobileQualityLevel, MobileQualityBudget> = {
  Saver: {
    performanceProfile: "Mobile Saver",
    grassDensity: 70,
    grassMaxBlades: 9000,
    grassSegments: 1,
    treeDensity: 7,
    treeLayerCount: 3,
    treeFoliageDensity: 0.58,
    shrubDensity: 0.32,
    flowerDensity: 0.18,
    flowerMaxCount: 96,
    rockCount: 10,
    infiniteSegments: 28,
    terrainFieldSegments: 64,
    rippleRings: 1,
    shoreline: false,
    foliageShadows: false,
    waterGlints: false,
  },
  Balanced: {
    performanceProfile: "Mobile Balanced",
    grassDensity: 125,
    grassMaxBlades: 16000,
    grassSegments: 1,
    treeDensity: 11,
    treeLayerCount: 4,
    treeFoliageDensity: 0.74,
    shrubDensity: 0.48,
    flowerDensity: 0.26,
    flowerMaxCount: 176,
    rockCount: 14,
    infiniteSegments: 36,
    terrainFieldSegments: 96,
    rippleRings: 2,
    shoreline: false,
    foliageShadows: true,
    waterGlints: true,
  },
  Detailed: {
    performanceProfile: "Mobile Detailed",
    grassDensity: 210,
    grassMaxBlades: 28000,
    grassSegments: 2,
    treeDensity: 14,
    treeLayerCount: 5,
    treeFoliageDensity: 0.84,
    shrubDensity: 0.62,
    flowerDensity: 0.3,
    flowerMaxCount: 257,
    rockCount: 18,
    infiniteSegments: 48,
    terrainFieldSegments: 128,
    rippleRings: 3,
    shoreline: false,
    foliageShadows: true,
    waterGlints: true,
  },
};

type PermissionAwareDeviceOrientationEvent = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<"granted" | "denied">;
};

interface PaintSnapshot {
  waterPaintStrokes: WaterPaintStroke[];
  ecologyPaintStrokes: EcologyPaintStroke[];
  terrainPaintStrokes: TerrainPaintStroke[];
}

interface MobileLandscapePreviewProps {
  exploreAvatar?: ExploreAvatar;
}

export function MobileLandscapePreview({
  exploreAvatar = "None",
}: MobileLandscapePreviewProps = {}) {
  const sceneRef = useRef<SceneHandle>(null);
  const joystickBaseRef = useRef<HTMLDivElement>(null);
  const joystickKnobRef = useRef<HTMLDivElement>(null);
  const joystickPointer = useRef<number | null>(null);
  const joystickTouch = useRef<number | null>(null);
  const joystickStartedAt = useRef(0);
  const joystickReleaseTimer = useRef<number | null>(null);
  const exploreControls = useRef<ExploreControlState>({
    mode: "Follow",
    moveX: 0,
    moveY: 0,
    sprint: false,
  });
  const [settings, setSettings] = useState<StudioSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...(exploreAvatar === "Lucky" ? {} : ALPINE_SERENITY_PRESET),
    cameraMode: exploreAvatar === "Lucky" ? "Explore" : "Scenic",
  }));
  const [motionStatus, setMotionStatus] = useState<MotionStatus>("off");
  const [grassTouchEnabled, setGrassTouchEnabled] = useState(false);
  const [paintOpen, setPaintOpen] = useState(false);
  const [paintTarget, setPaintTarget] = useState<LandscapePaintTarget>("Water");
  const [paintMode, setPaintMode] = useState<LandscapePaintMode>("Add");
  const [paintUndoStack, setPaintUndoStack] = useState<PaintSnapshot[]>([]);
  const [qualityMode, setQualityMode] = useState<MobileQualityMode>("Auto");
  const [qualityLevel, setQualityLevel] = useState<MobileQualityLevel>("Balanced");
  const [documentHidden, setDocumentHidden] = useState(false);
  const [exploreCameraStyle, setExploreCameraStyle] = useState<ExploreCameraStyle>("Follow");
  const qualitySamples = useRef({ warmup: 0, slow: 0, fast: 0 });
  const qualityRestored = useRef(false);
  const { fps, sample: fpsSample } = usePreviewFps();
  const qualityBudget = MOBILE_QUALITY_BUDGETS[qualityLevel];
  const night = settings.grassSkyPreset === "Night";
  const motionEnabled = motionStatus === "active";
  const exploreActive = settings.cameraMode === "Explore";
  const luckyPlaytest = exploreAvatar === "Lucky";
  const handleSceneEvent = useCallback(() => undefined, []);

  const sceneSettings = useMemo<StudioSettings>(() => ({
    ...settings,
    cameraMode: settings.cameraMode,
    grassRenderMode: "Cortiz Fidelity",
    waterRenderer: "Anime Cells",
    grassDensity: Math.min(settings.grassDensity, qualityBudget.grassDensity),
    grassMaxBlades: Math.min(settings.grassMaxBlades, qualityBudget.grassMaxBlades),
    grassSegments: Math.min(settings.grassSegments, qualityBudget.grassSegments),
    treeDensity: Math.min(settings.treeDensity, qualityBudget.treeDensity),
    treeLayerCount: Math.min(settings.treeLayerCount, qualityBudget.treeLayerCount),
    treeFoliageDensity: Math.min(settings.treeFoliageDensity, qualityBudget.treeFoliageDensity),
    shrubDensity: Math.min(settings.shrubDensity, qualityBudget.shrubDensity),
    flowerDensity: Math.min(settings.flowerDensity, qualityBudget.flowerDensity),
    flowerMaxCount: Math.min(settings.flowerMaxCount, qualityBudget.flowerMaxCount),
    rockCount: Math.min(settings.rockCount, qualityBudget.rockCount),
    infiniteSegments: Math.min(settings.infiniteSegments, qualityBudget.infiniteSegments),
    terrainFieldSegments: Math.min(
      settings.terrainFieldSegments,
      qualityBudget.terrainFieldSegments,
    ),
    rippleRings: Math.min(settings.rippleRings, qualityBudget.rippleRings),
    waterDeepColor: settings.biome === "Alpine" ? settings.waterDeepColor : "#287fa8",
    waterMidColor: settings.biome === "Alpine" ? settings.waterMidColor : "#63bdd0",
    waterHighlightColor: settings.biome === "Alpine" ? settings.waterHighlightColor : "#c8eee5",
    waterOpacity: Math.min(settings.waterOpacity, 0.96),
    waterDeepOpacity: Math.max(settings.waterDeepOpacity, 0.7),
    waterNaturalBlend: Math.max(settings.waterNaturalBlend, 0.66),
    waterDistortAmount: Math.min(settings.waterDistortAmount, 0.18),
    waterEdgeSoftness: Math.max(settings.waterEdgeSoftness, 0.035),
    paused: settings.paused || documentHidden,
  }), [documentHidden, qualityBudget, settings]);

  const flags = useMemo(() => ({
    ...DEFAULT_SCENE_FLAGS,
    waterSeabed: false,
    waterIntersection: qualityBudget.shoreline,
    waterWaveSimulation: false,
    waterSparkles: false,
    waterGlints: qualityBudget.waterGlints,
    grassPerBladeShadows: false,
    foliageShadows: qualityBudget.foliageShadows,
    softShadows: false,
    cloudShadow: false,
    gtao: false,
    godRays: false,
    vignette: false,
  }), [qualityBudget]);

  useEffect(() => {
    const restoreTimer = window.setTimeout(() => {
      const saved = window.localStorage.getItem("little-landscapes-mobile-quality");
      if (saved && MOBILE_QUALITY_MODES.includes(saved as MobileQualityMode)) {
        const savedMode = saved as MobileQualityMode;
        setQualityMode(savedMode);
        if (savedMode !== "Auto") setQualityLevel(savedMode);
      }
      qualityRestored.current = true;
    }, 0);
    return () => window.clearTimeout(restoreTimer);
  }, []);

  useEffect(() => {
    if (!qualityRestored.current) return;
    window.localStorage.setItem("little-landscapes-mobile-quality", qualityMode);
  }, [qualityMode]);

  useEffect(() => {
    const updateVisibility = () => setDocumentHidden(document.visibilityState === "hidden");
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  useEffect(() => {
    const samples = qualitySamples.current;
    if (qualityMode !== "Auto" || !fps || documentHidden || paintOpen || grassTouchEnabled) {
      samples.slow = 0;
      samples.fast = 0;
      return;
    }
    if (samples.warmup < 4) {
      samples.warmup += 1;
      return;
    }

    samples.slow = fps < 34 ? samples.slow + 1 : 0;
    samples.fast = fps > 54 ? samples.fast + 1 : 0;
    const levelIndex = MOBILE_QUALITY_LEVELS.indexOf(qualityLevel);
    if (samples.slow >= 2 && levelIndex > 0) {
      setQualityLevel(MOBILE_QUALITY_LEVELS[levelIndex - 1]);
      qualitySamples.current = { warmup: 2, slow: 0, fast: 0 };
    } else if (samples.fast >= 6 && levelIndex < MOBILE_QUALITY_LEVELS.length - 1) {
      setQualityLevel(MOBILE_QUALITY_LEVELS[levelIndex + 1]);
      qualitySamples.current = { warmup: 2, slow: 0, fast: 0 };
    }
  }, [documentHidden, fps, fpsSample, grassTouchEnabled, paintOpen, qualityLevel, qualityMode]);

  const cycleQualityMode = useCallback(() => {
    const currentIndex = MOBILE_QUALITY_MODES.indexOf(qualityMode);
    const nextMode = MOBILE_QUALITY_MODES[(currentIndex + 1) % MOBILE_QUALITY_MODES.length];
    setQualityMode(nextMode);
    setQualityLevel(nextMode === "Auto" ? "Balanced" : nextMode);
    qualitySamples.current = { warmup: 0, slow: 0, fast: 0 };
    window.navigator.vibrate?.(8);
  }, [qualityMode]);

  const regenerate = useCallback(() => {
    setPaintUndoStack([]);
    setSettings((current) => ({
      ...current,
      seed: nextSeed(current.seed),
      waterSeed: current.separateWaterSeed ? current.waterSeed : nextSeed(current.waterSeed),
    }));
  }, []);

  const toggleDayNight = useCallback(() => {
    setSettings((current) => {
      const nextIsNight = current.grassSkyPreset !== "Night";
      return {
        ...current,
        grassSkyPreset: nextIsNight ? "Night" : "Day",
        timeOfDay: nextIsNight ? 21.5 : 14.5,
      };
    });
  }, []);

  const togglePhoneMotion = useCallback(async () => {
    if (motionEnabled) {
      setMotionStatus("off");
      return;
    }
    if (!window.isSecureContext && window.location.hostname !== "localhost") {
      setMotionStatus("secure");
      return;
    }
    if (!("DeviceOrientationEvent" in window)) {
      setMotionStatus("unavailable");
      return;
    }

    setMotionStatus("requesting");
    try {
      const orientationEvent = DeviceOrientationEvent as PermissionAwareDeviceOrientationEvent;
      const permission = orientationEvent.requestPermission
        ? await orientationEvent.requestPermission()
        : "granted";
      setMotionStatus(permission === "granted" ? "active" : "denied");
    } catch {
      setMotionStatus("denied");
    }
  }, [motionEnabled]);

  useEffect(() => {
    exploreControls.current.mode = exploreCameraStyle;
  }, [exploreCameraStyle]);

  const stopExploreMovement = useCallback(() => {
    if (joystickReleaseTimer.current !== null) {
      window.clearTimeout(joystickReleaseTimer.current);
      joystickReleaseTimer.current = null;
    }
    joystickPointer.current = null;
    joystickTouch.current = null;
    exploreControls.current.moveX = 0;
    exploreControls.current.moveY = 0;
    exploreControls.current.sprint = false;
    if (joystickBaseRef.current) {
      joystickBaseRef.current.dataset.active = "false";
    }
    if (joystickKnobRef.current) {
      joystickKnobRef.current.style.transform = "translate3d(0, 0, 0)";
    }
  }, []);

  const updateJoystickPosition = useCallback((clientX: number, clientY: number) => {
    const base = joystickBaseRef.current;
    const knob = joystickKnobRef.current;
    if (
      !base ||
      !knob ||
      (joystickPointer.current === null && joystickTouch.current === null)
    ) return;
    const rect = base.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const maxDistance = Math.max(28, rect.width * 0.34);
    const deltaX = clientX - centerX;
    const deltaY = clientY - centerY;
    const distance = Math.hypot(deltaX, deltaY);
    const scale = distance > maxDistance ? maxDistance / distance : 1;
    const limitedX = deltaX * scale;
    const limitedY = deltaY * scale;
    const normalizedX = limitedX / maxDistance;
    const normalizedY = -limitedY / maxDistance;
    const magnitude = Math.min(1, Math.hypot(normalizedX, normalizedY));
    const deadZone = 0.12;
    const response = magnitude > deadZone ? (magnitude - deadZone) / (1 - deadZone) : 0;
    const responseScale = magnitude > 0 ? response / magnitude : 0;
    exploreControls.current.moveX = normalizedX * responseScale;
    exploreControls.current.moveY = normalizedY * responseScale;
    exploreControls.current.sprint = magnitude > 0.92;
    knob.style.transform = `translate3d(${limitedX}px, ${limitedY}px, 0)`;
  }, []);

  const beginJoystick = useCallback((clientX: number, clientY: number) => {
    joystickStartedAt.current = performance.now();
    if (joystickBaseRef.current) joystickBaseRef.current.dataset.active = "true";
    updateJoystickPosition(clientX, clientY);
    window.navigator.vibrate?.(5);
  }, [updateJoystickPosition]);

  const finishJoystick = useCallback(() => {
    const hasMovementIntent = Math.hypot(
      exploreControls.current.moveX,
      exploreControls.current.moveY,
    ) > 0.08;
    const elapsed = performance.now() - joystickStartedAt.current;
    const minimumMovementPulse = hasMovementIntent ? 240 : 0;
    const remainingPulse = Math.max(0, minimumMovementPulse - elapsed);
    if (remainingPulse <= 0) {
      stopExploreMovement();
      return;
    }
    joystickReleaseTimer.current = window.setTimeout(() => {
      stopExploreMovement();
    }, remainingPulse);
  }, [stopExploreMovement]);

  useEffect(() => {
    if (!exploreActive) {
      stopExploreMovement();
      return;
    }

    const joystick = joystickBaseRef.current;
    if (!joystick) return;

    const startPointerGesture = (event: PointerEvent) => {
      if (event.button !== 0 && event.pointerType !== "touch") return;
      if (joystickReleaseTimer.current !== null) stopExploreMovement();
      if (joystickPointer.current !== null || joystickTouch.current !== null) return;
      event.preventDefault();
      joystickPointer.current = event.pointerId;
      try {
        joystick.setPointerCapture(event.pointerId);
      } catch {
        // Global movement listeners still preserve the gesture without capture.
      }
      beginJoystick(event.clientX, event.clientY);
    };
    const continuePointerGesture = (event: PointerEvent) => {
      if (joystickPointer.current !== event.pointerId) return;
      event.preventDefault();
      updateJoystickPosition(event.clientX, event.clientY);
    };
    const finishPointerGesture = (event: PointerEvent) => {
      if (joystickPointer.current !== event.pointerId) return;
      finishJoystick();
    };
    const losePointerCapture = (event: PointerEvent) => {
      if (
        joystickPointer.current === event.pointerId &&
        joystickReleaseTimer.current === null
      ) stopExploreMovement();
    };
    const touchWithIdentifier = (touches: TouchList, identifier: number) => {
      for (let index = 0; index < touches.length; index += 1) {
        const touch = touches.item(index);
        if (touch?.identifier === identifier) return touch;
      }
      return null;
    };
    const startTouchGesture = (event: TouchEvent) => {
      if (joystickReleaseTimer.current !== null) stopExploreMovement();
      if (joystickPointer.current !== null || joystickTouch.current !== null) return;
      const touch = event.changedTouches.item(0);
      if (!touch) return;
      event.preventDefault();
      joystickTouch.current = touch.identifier;
      beginJoystick(touch.clientX, touch.clientY);
    };
    const continueTouchGesture = (event: TouchEvent) => {
      const identifier = joystickTouch.current;
      if (identifier === null) return;
      const touch = touchWithIdentifier(event.touches, identifier);
      if (!touch) return;
      event.preventDefault();
      updateJoystickPosition(touch.clientX, touch.clientY);
    };
    const finishTouchGesture = (event: TouchEvent) => {
      const identifier = joystickTouch.current;
      if (
        identifier === null ||
        !touchWithIdentifier(event.changedTouches, identifier)
      ) return;
      event.preventDefault();
      finishJoystick();
    };
    const stopWhenHidden = () => {
      if (document.visibilityState === "hidden") stopExploreMovement();
    };

    joystick.addEventListener("pointerdown", startPointerGesture, { passive: false });
    joystick.addEventListener("lostpointercapture", losePointerCapture);
    joystick.addEventListener("touchstart", startTouchGesture, { passive: false });
    window.addEventListener("pointermove", continuePointerGesture, { capture: true, passive: false });
    window.addEventListener("pointerup", finishPointerGesture, true);
    window.addEventListener("pointercancel", finishPointerGesture, true);
    window.addEventListener("touchmove", continueTouchGesture, { capture: true, passive: false });
    window.addEventListener("touchend", finishTouchGesture, { capture: true, passive: false });
    window.addEventListener("touchcancel", finishTouchGesture, { capture: true, passive: false });
    const stopAllMovement = () => stopExploreMovement();
    window.addEventListener("blur", stopAllMovement);
    document.addEventListener("visibilitychange", stopWhenHidden);
    return () => {
      joystick.removeEventListener("pointerdown", startPointerGesture);
      joystick.removeEventListener("lostpointercapture", losePointerCapture);
      joystick.removeEventListener("touchstart", startTouchGesture);
      window.removeEventListener("pointermove", continuePointerGesture, true);
      window.removeEventListener("pointerup", finishPointerGesture, true);
      window.removeEventListener("pointercancel", finishPointerGesture, true);
      window.removeEventListener("touchmove", continueTouchGesture, true);
      window.removeEventListener("touchend", finishTouchGesture, true);
      window.removeEventListener("touchcancel", finishTouchGesture, true);
      window.removeEventListener("blur", stopAllMovement);
      document.removeEventListener("visibilitychange", stopWhenHidden);
      stopExploreMovement();
    };
  }, [beginJoystick, exploreActive, finishJoystick, stopExploreMovement, updateJoystickPosition]);

  const toggleExplore = useCallback(() => {
    stopExploreMovement();
    setPaintOpen(false);
    setGrassTouchEnabled(false);
    setSettings((current) => ({
      ...current,
      cameraMode: current.cameraMode === "Explore" ? "Scenic" : "Explore",
    }));
    window.navigator.vibrate?.(8);
  }, [stopExploreMovement]);

  const selectExploreCameraStyle = useCallback((mode: ExploreCameraStyle) => {
    exploreControls.current.mode = mode;
    setExploreCameraStyle(mode);
    window.navigator.vibrate?.(6);
  }, []);

  const rememberPaintState = useCallback(() => {
    const snapshot: PaintSnapshot = {
      waterPaintStrokes: [...(settings.waterPaintStrokes ?? [])],
      ecologyPaintStrokes: [...(settings.ecologyPaintStrokes ?? [])],
      terrainPaintStrokes: [...(settings.terrainPaintStrokes ?? [])],
    };
    setPaintUndoStack((current) => [...current.slice(-11), snapshot]);
  }, [settings.ecologyPaintStrokes, settings.terrainPaintStrokes, settings.waterPaintStrokes]);

  const commitLandscapePaint = useCallback((points: LandscapePaintPoint[]) => {
    if (!points.length) return;
    rememberPaintState();
    setSettings((current) => {
      if (paintTarget === "Terrain") {
        const mode = paintMode as TerrainPaintMode;
        const strokes: TerrainPaintStroke[] = points.map((point) => ({ ...point, mode }));
        return {
          ...current,
          terrainPaintStrokes: [...(current.terrainPaintStrokes ?? []), ...strokes].slice(-96),
        };
      }
      if (paintTarget === "Water") {
        const mode = paintMode as WaterPaintStroke["mode"];
        const strokes: WaterPaintStroke[] = points.map((point, index) => ({
          ...point,
          mode,
          connectFromPrevious: index > 0,
        }));
        return {
          ...current,
          waterPaintStrokes: [...(current.waterPaintStrokes ?? []), ...strokes].slice(-64),
        };
      }
      const mode: EcologyPaintStroke["mode"] = paintMode === "Erase" ? "Erase" : "Add";
      const strokes: EcologyPaintStroke[] = points.map((point) => ({
        ...point,
        target: paintTarget,
        mode,
      }));
      return {
        ...current,
        ecologyPaintStrokes: [...(current.ecologyPaintStrokes ?? []), ...strokes].slice(-128),
      };
    });
    window.navigator.vibrate?.(8);
  }, [paintMode, paintTarget, rememberPaintState]);

  const selectPaintTarget = useCallback((target: LandscapePaintTarget) => {
    setPaintTarget(target);
    setPaintMode((current) => compatibleMobilePaintMode(target, current));
  }, []);

  const clearPaintTarget = useCallback(() => {
    rememberPaintState();
    setSettings((current) => paintTarget === "Terrain"
      ? { ...current, terrainPaintStrokes: [] }
      : paintTarget === "Water"
        ? { ...current, waterPaintStrokes: [] }
        : {
          ...current,
          ecologyPaintStrokes: (current.ecologyPaintStrokes ?? []).filter(
            (stroke) => stroke.target !== paintTarget,
          ),
        });
    window.navigator.vibrate?.(8);
  }, [paintTarget, rememberPaintState]);

  const undoPaint = useCallback(() => {
    const snapshot = paintUndoStack.at(-1);
    if (!snapshot) return;
    setSettings((current) => ({ ...current, ...snapshot }));
    setPaintUndoStack((current) => current.slice(0, -1));
    window.navigator.vibrate?.(8);
  }, [paintUndoStack]);

  const togglePaint = useCallback(() => {
    setPaintOpen((current) => {
      const next = !current;
      if (next) {
        stopExploreMovement();
        setGrassTouchEnabled(false);
        setSettings((settingsNow) => ({ ...settingsNow, cameraMode: "Scenic" }));
      }
      return next;
    });
  }, [stopExploreMovement]);

  const paintedPointCount = paintTarget === "Terrain"
    ? (settings.terrainPaintStrokes ?? []).length
    : paintTarget === "Water"
      ? (settings.waterPaintStrokes ?? []).length
      : (settings.ecologyPaintStrokes ?? []).filter((stroke) => stroke.target === paintTarget).length;

  const paintInstruction = paintTarget === "Terrain"
    ? paintMode === "Lower"
      ? "Drag to carve lower ground."
      : paintMode === "Flatten"
        ? "Drag to level the ground from your starting height."
        : paintMode === "Smooth"
          ? "Drag to soften rough terrain beneath the brush."
          : "Drag to raise hills."
    : paintTarget === "Water"
      ? paintMode === "Deepen"
        ? "Drag over water to deepen a channel or pond."
        : paintMode === "Erase"
          ? "Drag to trim water and reshape the shoreline."
          : "Drag connected ponds and streams; the channel follows lower ground."
      : paintMode === "Erase"
        ? `Drag to remove ${paintTarget.toLowerCase()}.`
        : `Drag to place natural clusters of ${paintTarget.toLowerCase()}.`;

  const motionMessage = paintOpen
    ? `Canvas locked · ${paintInstruction}`
    : exploreActive
      ? motionEnabled
        ? `${luckyPlaytest ? "Walk Lucky · " : ""}${exploreCameraStyle} camera · joystick moves · tilt or drag to look`
        : `${luckyPlaytest ? "Walk Lucky · " : ""}${exploreCameraStyle} camera · joystick moves · drag to orbit · pinch to zoom`
    : motionStatus === "requesting"
    ? "Waiting for motion permission…"
    : motionStatus === "denied"
      ? "Motion access was not allowed. You can still drag to rotate."
      : motionStatus === "unavailable"
        ? "This browser does not provide phone motion controls."
        : motionStatus === "secure"
          ? "Phone motion needs the private HTTPS preview link."
          : grassTouchEnabled
            ? motionEnabled
              ? "Tilt to rotate · drag across grass to bend it"
              : "Drag across grass to bend it · use Motion to rotate"
            : motionEnabled
              ? "Tilt or drag to rotate · pinch to zoom"
              : "Drag to orbit · pinch to zoom";

  return (
    <main className={styles.preview}>
      <div className={styles.scene} aria-label="Interactive Little Landscapes mobile preview">
        <LandscapeScene
          ref={sceneRef}
          settings={sceneSettings}
          flags={flags}
          onSceneEvent={handleSceneEvent}
          paintTarget={paintOpen ? paintTarget : null}
          paintMode={paintMode}
          onLandscapePaint={commitLandscapePaint}
          grassTouchEnabled={grassTouchEnabled && !paintOpen && !exploreActive}
          phoneMotionEnabled={motionEnabled && !paintOpen}
          exploreControls={exploreControls}
          exploreAvatar={exploreAvatar}
          performanceProfile={qualityBudget.performanceProfile}
          suspended={documentHidden}
        />
      </div>

      <header className={styles.header}>
        <a className={styles.backButton} href="/" aria-label="Return to Little Landscapes Studio">
          <ArrowLeft aria-hidden="true" />
        </a>
        <div className={styles.titleBlock}>
          <strong>Little Landscapes</strong>
          <span>{luckyPlaytest ? "Lucky walk test" : "Mobile preview"}</span>
        </div>
        <button
          type="button"
          className={styles.performance}
          onClick={cycleQualityMode}
          aria-live="polite"
          aria-label={`${fps || 0} frames per second. Graphics ${qualityMode === "Auto" ? `automatic, currently ${qualityLevel}` : qualityLevel}. Tap to change quality.`}
        >
          <i className={fps >= 45 ? styles.good : fps >= 30 ? styles.fair : styles.slow} />
          <span>{fps ? `${fps} fps` : "Measuring"}</span>
          <small>{qualityMode === "Auto" ? `Auto · ${qualityLevel}` : qualityLevel}</small>
        </button>
      </header>

      <div className={styles.interactionTools} aria-label="Mobile scene interaction">
        <button
          type="button"
          className={motionEnabled ? styles.activeTool : undefined}
          onClick={togglePhoneMotion}
          aria-pressed={motionEnabled}
          disabled={motionStatus === "requesting" || paintOpen}
        >
          <Smartphone aria-hidden="true" />
          <span>{paintOpen && motionEnabled ? "Motion paused" : motionEnabled ? "Motion on" : "Motion"}</span>
        </button>
        <button
          type="button"
          className={paintOpen ? styles.activeTool : undefined}
          onClick={togglePaint}
          aria-pressed={paintOpen}
        >
          <Paintbrush aria-hidden="true" />
          <span>{paintOpen ? "Painting" : "Paint"}</span>
        </button>
        <button
          type="button"
          className={grassTouchEnabled ? styles.activeTool : undefined}
          onClick={() => setGrassTouchEnabled((current) => !current)}
          aria-pressed={grassTouchEnabled}
          disabled={paintOpen || exploreActive}
        >
          <Hand aria-hidden="true" />
          <span>{grassTouchEnabled ? "Grass on" : "Touch grass"}</span>
        </button>
      </div>

      {!paintOpen && (
        <div
          className={`${styles.hint} ${exploreActive ? styles.exploreHint : ""}`}
          role="status"
          aria-live="polite"
        >
          {motionMessage}
        </div>
      )}

      {exploreActive && !paintOpen && (
        <>
          <div
            ref={joystickBaseRef}
            className={styles.joystick}
            role="application"
            tabIndex={0}
            aria-label={`${luckyPlaytest ? "Lucky" : "Explore"} movement joystick. Drag to walk; push to the edge to move faster.`}
          >
            <div className={styles.joystickRing} aria-hidden="true" />
            <div ref={joystickKnobRef} className={styles.joystickKnob} aria-hidden="true" />
          </div>
          <div className={styles.exploreCameraSwitch} aria-label="Explore camera style">
            {(["Follow", "Orbit"] as ExploreCameraStyle[]).map((mode) => (
              <button
                type="button"
                key={mode}
                className={exploreCameraStyle === mode ? styles.activeExploreMode : undefined}
                onClick={() => selectExploreCameraStyle(mode)}
                aria-pressed={exploreCameraStyle === mode}
              >
                {mode}
              </button>
            ))}
          </div>
        </>
      )}

      {paintOpen && (
        <section className={styles.paintTray} aria-label="Landscape paint tools">
          <div className={styles.paintTrayHeader}>
            <div>
              <Paintbrush aria-hidden="true" />
              <span>
                <strong>Landscape Paint</strong>
                <small className={styles.paintLockStatus}>
                  <LockKeyhole aria-hidden="true" />
                  Canvas locked · {paintedPointCount} saved points
                </small>
              </span>
            </div>
            <button type="button" onClick={() => setPaintOpen(false)}>Done</button>
          </div>

          <div className={styles.paintTargets} aria-label="Paint material">
            {([
              ["Terrain", Mountain],
              ["Water", Waves],
              ["Flowers", Flower2],
              ["Trees", TreePine],
            ] as Array<[LandscapePaintTarget, typeof Waves]>).map(([target, Icon]) => (
              <button
                type="button"
                key={target}
                className={paintTarget === target ? styles.selectedPaintControl : undefined}
                onClick={() => selectPaintTarget(target)}
                aria-pressed={paintTarget === target}
              >
                <Icon aria-hidden="true" />
                <span>{target}</span>
              </button>
            ))}
          </div>

          <div className={styles.paintActions} aria-label="Brush action">
            {(paintTarget === "Terrain"
              ? (["Raise", "Lower", "Flatten", "Smooth"] as LandscapePaintMode[])
              : paintTarget === "Water"
                ? (["Add", "Deepen", "Erase"] as LandscapePaintMode[])
                : (["Add", "Erase"] as LandscapePaintMode[])
            ).map((mode) => (
              <button
                type="button"
                key={mode}
                className={paintMode === mode ? styles.selectedPaintControl : undefined}
                onClick={() => setPaintMode(mode)}
                aria-pressed={paintMode === mode}
              >
                {mode}
              </button>
            ))}
          </div>

          <p className={styles.paintInstruction} role="status" aria-live="polite">
            {motionMessage}
          </p>

          <div className={styles.paintShapes} aria-label="Brush shape">
            {(["Precision", "Ribbon", "Area"] as LandscapeBrushShape[]).map((shape) => (
              <button
                type="button"
                key={shape}
                className={settings.landscapeBrushShape === shape ? styles.selectedPaintControl : undefined}
                onClick={() => setSettings((current) => ({ ...current, landscapeBrushShape: shape }))}
                aria-pressed={settings.landscapeBrushShape === shape}
              >
                {shape}
              </button>
            ))}
          </div>

          <div className={styles.paintSliders}>
            <label>
              <span>Brush size <output>{settings.waterBrushSize.toFixed(2)}</output></span>
              <input
                type="range"
                min="0.2"
                max="1.4"
                step="0.02"
                value={settings.waterBrushSize}
                onChange={(event) => setSettings((current) => ({
                  ...current,
                  waterBrushSize: Number(event.target.value),
                }))}
              />
            </label>
            <label>
              <span>{paintTarget === "Terrain" ? "Sculpt strength" : paintTarget === "Water" ? "Strength" : "Density"} <output>{settings.waterBrushStrength.toFixed(2)}</output></span>
              <input
                type="range"
                min="0.1"
                max="1"
                step="0.02"
                value={settings.waterBrushStrength}
                onChange={(event) => setSettings((current) => ({
                  ...current,
                  waterBrushStrength: Number(event.target.value),
                }))}
              />
            </label>
          </div>

          <div className={styles.paintFooter}>
            <button type="button" onClick={undoPaint} disabled={!paintUndoStack.length}>
              <Undo2 aria-hidden="true" />
              Undo
            </button>
            <button type="button" onClick={clearPaintTarget} disabled={!paintedPointCount}>
              <Trash2 aria-hidden="true" />
              Clear {paintTarget.toLowerCase()}
            </button>
          </div>
        </section>
      )}

      {!paintOpen && <nav className={styles.controls} aria-label="Mobile preview controls">
        <button type="button" onClick={() => sceneRef.current?.resetCamera()}>
          <RotateCcw aria-hidden="true" />
          <span>Reset</span>
        </button>
        <button
          type="button"
          className={exploreActive ? styles.activeView : undefined}
          onClick={toggleExplore}
          aria-pressed={exploreActive}
        >
          <Compass aria-hidden="true" />
          <span>{exploreActive ? "Scenic" : "Explore"}</span>
        </button>
        <button type="button" onClick={toggleDayNight} aria-pressed={night}>
          {night ? <SunMedium aria-hidden="true" /> : <Moon aria-hidden="true" />}
          <span>{night ? "Day" : "Night"}</span>
        </button>
        <button type="button" className={styles.primaryAction} onClick={regenerate}>
          <Dice5 aria-hidden="true" />
          <span>New world</span>
        </button>
      </nav>}

      {!paintOpen && <div className={styles.seed}>Seed {settings.seed}</div>}
    </main>
  );
}
