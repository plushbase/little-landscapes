import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const fetchHandler = typeof worker === "function" ? worker : worker.fetch.bind(worker);
  return fetchHandler(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders Little Landscapes Studio", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Little Landscapes · Open-source procedural world studio/);
  assert.match(html, /Procedural world studio/);
  assert.match(html, /Development log/);
});

test("keeps both water renderers and lazily loaded complete source controls", async () => {
  const [studio, scene, uber, inspector, presetsRaw, credits] = await Promise.all([
    readFile(new URL("../app/components/LandscapeStudio.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/LandscapeScene.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/water/UberStylizedWater.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/water/UberWaterInspector.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/water/uber-presets.json", import.meta.url), "utf8"),
    readFile(new URL("../ATTRIBUTIONS.md", import.meta.url), "utf8"),
  ]);
  const source = JSON.parse(presetsRaw);
  assert.deepEqual(Object.keys(source.presets), [
    "anime", "clear", "genshin", "murky", "oldschool", "tropical", "wavy", "wavy2",
  ]);
  for (const preset of Object.values(source.presets)) {
    assert.equal(Object.keys(preset.floats).length, 75);
    assert.equal(Object.keys(preset.vectors).length, 9);
    assert.equal(Object.keys(preset.colors).length, 9);
    assert.equal(Object.keys(preset.textures).length, 7);
    assert.equal("legacy_unused" in preset, false);
  }
  assert.match(studio, /Uber Stylized/);
  assert.match(studio, /Anime Cells/);
  assert.match(studio, /lazy\(\(\) => import\("\.\/scene\/water\/UberWaterInspector"\)\)/);
  assert.match(studio, /Open advanced water lab/);
  assert.match(inspector, /Complete source inspector/);
  assert.match(inspector, /100 live properties/);
  assert.match(scene, /UberStylizedWater/);
  assert.match(uber, /_Enable_SurfaceFoam/);
  assert.match(uber, /_Enable_Intersection/);
  assert.match(uber, /_ENABLESHORELINE/);
  assert.match(uber, /_ENABLE_UNDERWATERLAYER/);
  assert.match(uber, /_ENABLENORMAL/);
  assert.match(uber, /_ENABLEPLANERREFLECTION/);
  assert.match(uber, /_ENABLEREFRACTION/);
  assert.match(uber, /_ENABLECAUSTICS/);
  assert.match(uber, /_ENABLEWAVE/);
  assert.match(uber, /uSceneDepth/);
  assert.match(uber, /reconstructWorldPosition/);
  assert.match(uber, /refractedBehindSurface/);
  assert.match(uber, /uPlanarReflection/);
  assert.match(uber, /uEnvironmentProbe/);
  assert.match(credits, /norio/);
  assert.match(credits, /MatrixRex/);
  await access(new URL("../public/assets/three-stylized-water/LICENSE.txt", import.meta.url));
  await access(new URL("../public/assets/three-stylized-water/textures/foam1.png", import.meta.url));
  await access(new URL("../public/assets/three-stylized-water/textures/normal3.png", import.meta.url));
  await access(new URL("../public/assets/three-stylized-water/textures/caustic3.png", import.meta.url));
  await access(new URL("../public/assets/stylized-components/grass-scene.glb", import.meta.url));
});

test("keeps natural water templates aligned across terrain and both water renderers", async () => {
  const [studio, composition, terrain, scene, uber] = await Promise.all([
    readFile(new URL("../app/components/LandscapeStudio.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/composition.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/noise.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/LandscapeScene.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/water/UberStylizedWater.tsx", import.meta.url), "utf8"),
  ]);
  for (const template of [
    "Little Landscapes Network",
    "Lake & Outlet",
    "Meandering River",
    "Wetland Chain",
    "Delta Fan",
    "Twin Coves",
  ]) {
    assert.match(studio, new RegExp(template.replace("&", "&")));
    assert.match(composition, new RegExp(template.replace("&", "&")));
  }
  assert.match(composition, /waterBodies/);
  assert.match(composition, /waterChannels/);
  assert.match(composition, /compositionWaterBodyDistance/);
  assert.match(terrain, /plan\.waterBodies\.reduce/);
  assert.match(composition, /const topology = Math\.floor\(waterRandom\(\) \* 3\)/);
  assert.match(composition, /const boundaryReach/);
  assert.match(composition, /boundaryWaterPoint\(-1/);
  assert.match(composition, /boundaryWaterPoint\(1/);
  assert.match(scene, /uniform vec4 uWaterBodies\[8\]/);
  assert.match(scene, /uniform vec2 uWaterChannelStarts\[8\]/);
  assert.match(uber, /uniform vec4 uWaterBodies\[8\]/);
  assert.match(uber, /uniform vec2 uWaterChannelStarts\[8\]/);
  assert.match(studio, /Surprise me/);
});

test("ships the shared Terrain Lab field, sculpting, diagnostics, export, and mobile tiers", async () => {
  const [studio, mobile, scene, terrain, types, credits, licenses] = await Promise.all([
    readFile(new URL("../app/components/LandscapeStudio.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/MobileLandscapePreview.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/LandscapeScene.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/noise.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/types.ts", import.meta.url), "utf8"),
    readFile(new URL("../ATTRIBUTIONS.md", import.meta.url), "utf8"),
    readFile(new URL("../THIRD_PARTY_LICENSES.md", import.meta.url), "utf8"),
  ]);
  for (const recipe of [
    "Original",
    "Rolling Hills",
    "Archipelago",
    "River Valley",
    "Canyon",
    "Plateau",
  ]) assert.match(studio, new RegExp(recipe));
  for (const smoothing of ["Natural", "Soft", "Preserve Ridges", "Cleanup Spikes"]) {
    assert.match(studio, new RegExp(smoothing));
  }
  assert.match(types, /LandscapePaintTarget = "Terrain" \| "Water" \| "Flowers" \| "Trees"/);
  assert.match(types, /TerrainPaintMode = "Raise" \| "Lower" \| "Flatten" \| "Smooth"/);
  assert.match(terrain, /terrainFieldCache = new WeakMap/);
  assert.match(terrain, /applyTerrainSmoothing/);
  assert.match(terrain, /applyTerrainSculpting/);
  assert.match(terrain, /applyHydrologyAndPaths/);
  assert.match(terrain, /terrainDiagnosticsAt/);
  assert.match(scene, /settings\.terrainFieldSegments/);
  assert.match(scene, /settings\.terrainDebugView/);
  assert.match(studio, /Export heightmap/);
  assert.match(studio, /512px terrain heightmap exported/);
  assert.match(mobile, /terrainFieldSegments: 64/);
  assert.match(mobile, /terrainFieldSegments: 96/);
  assert.match(mobile, /terrainFieldSegments: 128/);
  assert.match(mobile, /\["Terrain", Mountain\]/);
  assert.match(credits, /THREE\.Terrain/);
  assert.match(licenses, /Isaac Sukin/);
});

test("ships a terrain-aware Markov settlement grammar with cohesive batched structures", async () => {
  const [studio, scene, grammar, village, types, credits, licenses] = await Promise.all([
    readFile(new URL("../app/components/LandscapeStudio.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/LandscapeScene.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/structureGrammar.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/ProceduralVillage.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/types.ts", import.meta.url), "utf8"),
    readFile(new URL("../ATTRIBUTIONS.md", import.meta.url), "utf8"),
    readFile(new URL("../THIRD_PARTY_LICENSES.md", import.meta.url), "utf8"),
  ]);
  for (const template of [
    "Cottage Hamlet",
    "Lakeside Villas",
    "Woodland Chapel",
    "Watchtower Outpost",
    "Mixed Village",
  ]) assert.match(studio, new RegExp(template));
  assert.match(types, /StructureDebugView = "Final" \| "Rule Plan"/);
  assert.match(grammar, /water -> reserved/);
  assert.match(grammar, /steep -> reserved/);
  assert.match(grammar, /clear \+ path -> plot/);
  assert.match(grammar, /plot \+ plot -> spacing/);
  assert.match(grammar, /interface SettlementPlan/);
  assert.match(grammar, /structureClearanceAt/);
  assert.match(scene, /structureClearanceAt/);
  assert.match(village, /instancedMesh/);
  assert.match(village, /compileCottage/);
  assert.match(village, /compileChapel/);
  assert.match(village, /compileWatchtower/);
  assert.match(village, /compilePavilion/);
  assert.match(village, /addLayeredGableRoof/);
  assert.match(village, /addCottageFacade/);
  assert.match(village, /addGroundingPlants/);
  assert.match(village, /IcosahedronGeometry/);
  assert.match(village, /localRotation/);
  assert.match(studio, /Storybook structure kit online/);
  assert.match(scene, /const ProceduralVillage = lazy/);
  assert.match(scene, /import\("\.\/ProceduralVillage"\)/);
  assert.match(scene, /settings\.structureStyle !== "Off"/);
  assert.match(credits, /MarkovJunior/);
  assert.match(credits, /original \.NET interpreter.*not bundled/);
  assert.match(licenses, /Maxim Gumin/);
});

test("uses WASD for movement and arrow keys for rotation in every camera mode", async () => {
  const [studio, scene] = await Promise.all([
    readFile(new URL("../app/components/LandscapeStudio.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/LandscapeScene.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(scene, /const CAMERA_MOVE_KEYS/);
  assert.match(scene, /const CAMERA_ROTATE_KEYS/);
  assert.match(scene, /rotation\.current\.yaw \+= yawAmount/);
  assert.match(scene, /rotation\.current\.pitch = THREE\.MathUtils\.clamp/);
  assert.match(scene, /orbitSpherical\.current\.theta \+= yawAmount/);
  assert.match(scene, /orbitSpherical\.current\.phi = THREE\.MathUtils\.clamp/);
  assert.match(scene, /orbit\.target\.x = nextX/);
  assert.match(scene, /orbit\.target\.z = nextZ/);
  assert.match(scene, /camera\.position\.x \+= offsetX/);
  assert.match(scene, /settings\.cameraMode === "Overview" \? 8\.4/);
  assert.match(scene, /keyboardEnabled=\{flags\.orbit && !cameraLockedByPaint\}/);
  assert.doesNotMatch(scene, /target=\{shot\.target\.toArray\(\)\}/);
  assert.match(studio, /WASD moves/);
  assert.match(studio, /arrow keys rotate/);
});

test("separates phone-motion camera rotation from opt-in grass touch", async () => {
  const [mobile, mobileStyles, scene] = await Promise.all([
    readFile(new URL("../app/components/MobileLandscapePreview.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/MobileLandscapePreview.module.css", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/LandscapeScene.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(mobile, /type MotionStatus/);
  assert.match(mobile, /requestPermission/);
  assert.match(mobile, /window\.isSecureContext/);
  assert.match(mobile, /phoneMotionEnabled=\{motionEnabled && !paintOpen\}/);
  assert.match(mobile, /grassTouchEnabled=\{grassTouchEnabled && !paintOpen && !exploreActive\}/);
  assert.match(mobile, /Touch grass/);
  assert.match(mobile, /Tilt or drag to rotate/);
  assert.match(mobileStyles, /\.interactionTools/);
  assert.match(mobileStyles, /\.activeTool/);
  assert.match(scene, /window\.addEventListener\("deviceorientation"/);
  assert.match(scene, /motionBaseline/);
  assert.match(scene, /motionTarget/);
  assert.match(scene, /THREE\.MathUtils\.damp/);
  assert.match(scene, /grassTouchEnabled && flags\.showGrass/);
});

test("uses an adaptive single-pass rendering budget for the mobile scene", async () => {
  const [mobile, mobileStyles, scene, types] = await Promise.all([
    readFile(new URL("../app/components/MobileLandscapePreview.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/MobileLandscapePreview.module.css", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/LandscapeScene.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/types.ts", import.meta.url), "utf8"),
  ]);
  assert.match(types, /ScenePerformanceProfile/);
  assert.match(mobile, /MOBILE_QUALITY_BUDGETS/);
  assert.match(mobile, /performanceProfile: "Mobile Balanced"/);
  assert.match(mobile, /grassMaxBlades: 16000/);
  assert.match(mobile, /waterRenderer: "Anime Cells"/);
  assert.match(mobile, /waterSeabed: false/);
  assert.match(mobile, /waterWaveSimulation: false/);
  assert.match(mobile, /grassPerBladeShadows: false/);
  assert.match(mobile, /fps < 34/);
  assert.match(mobile, /fps > 54/);
  assert.match(mobile, /document\.visibilityState === "hidden"/);
  assert.match(mobile, /performanceProfile=\{qualityBudget\.performanceProfile\}/);
  assert.match(mobile, /suspended=\{documentHidden\}/);
  assert.match(scene, /frameloop=\{suspended \? "never" : "always"\}/);
  assert.match(scene, /shadowMapSize: 1024/);
  assert.match(scene, /preserveDrawingBuffer: false/);
  assert.match(scene, /powerPreference: "high-performance"/);
  assert.match(mobileStyles, /\.performance small/);
});

test("uses the TPP-inspired Follow and Orbit controller for mobile Explore", async () => {
  const [mobile, mobileStyles, scene, types, credits] = await Promise.all([
    readFile(new URL("../app/components/MobileLandscapePreview.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/MobileLandscapePreview.module.css", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/LandscapeScene.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/types.ts", import.meta.url), "utf8"),
    readFile(new URL("../ATTRIBUTIONS.md", import.meta.url), "utf8"),
  ]);
  assert.match(types, /ExploreCameraStyle = "Follow" \| "Orbit"/);
  assert.match(types, /interface ExploreControlState/);
  assert.match(scene, /controlState\.mode === "Follow"/);
  assert.match(scene, /Explore camera · \$\{controlState\.mode\}/);
  assert.match(scene, /frameIndependent|Math\.exp\(-followSpeed \* step\)/);
  assert.match(scene, /orbitDistance\.current - \(nextDistance - pinchDistance\.current\)/);
  assert.match(scene, /event\.code === "KeyC"/);
  assert.match(scene, /phoneMotionEnabled \? motionTarget\.current\.yaw : 0/);
  assert.match(mobile, /movement joystick\. Drag to walk/);
  assert.match(mobile, /const deadZone = 0\.12/);
  assert.match(mobile, /joystick\.addEventListener\("pointerdown", startPointerGesture/);
  assert.match(mobile, /window\.addEventListener\("pointermove", continuePointerGesture/);
  assert.match(mobile, /window\.addEventListener\("pointerup", finishPointerGesture/);
  assert.match(mobile, /joystick\.addEventListener\("touchstart", startTouchGesture/);
  assert.match(mobile, /window\.addEventListener\("touchmove", continueTouchGesture/);
  assert.match(mobile, /window\.addEventListener\("touchend", finishTouchGesture/);
  assert.match(mobile, /const minimumMovementPulse = hasMovementIntent \? 240 : 0/);
  assert.match(mobile, /joystick\.addEventListener\("lostpointercapture", losePointerCapture/);
  assert.match(mobile, /onSceneEvent=\{handleSceneEvent\}/);
  assert.match(mobile, /\["Follow", "Orbit"\]/);
  assert.match(mobile, /exploreControls=\{exploreControls\}/);
  assert.match(mobileStyles, /\.joystickKnob/);
  assert.match(mobileStyles, /\.exploreCameraSwitch/);
  assert.match(credits, /TPP Orbit Camera Controller/);
});

test("keeps optional character support out of the default public mobile preview", async () => {
  const [mobile, scene, types, mobilePage, ignoreFile] = await Promise.all([
    readFile(new URL("../app/components/MobileLandscapePreview.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/LandscapeScene.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/types.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/mobile-preview/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../.gitignore", import.meta.url), "utf8"),
  ]);
  assert.match(types, /ExploreAvatar = "None" \| "Lucky"/);
  assert.doesNotMatch(mobilePage, /exploreAvatar="Lucky"/);
  assert.match(ignoreFile, /public\/assets\/lucky\//);
  assert.match(ignoreFile, /app\/mobile-preview\/lucky\//);
  assert.match(mobile, /cameraMode: exploreAvatar === "Lucky" \? "Explore" : "Scenic"/);
  assert.match(mobile, /exploreAvatar=\{exploreAvatar\}/);
  assert.match(scene, /preset:quadruped:walk/);
  assert.match(scene, /cloneSkeleton\(sourceModel\)/);
  assert.match(scene, /waterMask < 0\.32/);
  assert.match(scene, /const directionOffsets = \[0, Math\.PI \/ 4/);
  assert.match(scene, /let runway = 0/);
  assert.match(scene, /candidateGround <= settings\.waterLevel \+ 0\.075/);
  assert.match(scene, /Shoreline · Lucky stays on land/);
  assert.match(scene, /grassTouch\.position\.set/);
});

test("offers complete mobile landscape paint tools without mixing camera and brush gestures", async () => {
  const [mobile, mobileStyles, scene, studio] = await Promise.all([
    readFile(new URL("../app/components/MobileLandscapePreview.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/MobileLandscapePreview.module.css", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/LandscapeScene.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/LandscapeStudio.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(mobile, /Landscape Paint/);
  assert.match(mobile, /paintTarget=\{paintOpen \? paintTarget : null\}/);
  assert.match(mobile, /grassTouchEnabled=\{grassTouchEnabled && !paintOpen && !exploreActive\}/);
  assert.match(mobile, /\["Water", Waves\]/);
  assert.match(mobile, /\["Flowers", Flower2\]/);
  assert.match(mobile, /\["Trees", TreePine\]/);
  assert.match(mobile, /\["Add", "Deepen", "Erase"\]/);
  assert.match(mobile, /\["Precision", "Ribbon", "Area"\]/);
  assert.match(mobile, /Brush size/);
  assert.match(mobile, /paintUndoStack/);
  assert.match(mobile, /clearPaintTarget/);
  assert.match(mobile, /connectFromPrevious: index > 0/);
  assert.match(mobile, /phoneMotionEnabled=\{motionEnabled && !paintOpen\}/);
  assert.match(mobile, /Canvas locked/);
  assert.match(scene, /cameraLockedByPaint/);
  assert.match(scene, /jitterThreshold/);
  assert.match(scene, /samplePaintPoint/);
  assert.match(studio, /Stable painting online/);
  assert.match(mobileStyles, /\.paintTray/);
  assert.match(mobileStyles, /\.paintTargets/);
  assert.match(mobileStyles, /\.paintSliders/);
  assert.match(mobileStyles, /\.paintFooter/);
  assert.match(mobileStyles, /\.paintLockStatus/);
});

test("keeps a visible cloud sky and scenic horizon fog", async () => {
  const [scene, types, environment, studio] = await Promise.all([
    readFile(new URL("../app/components/scene/LandscapeScene.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/types.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/environment.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/LandscapeStudio.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(types, /clouds: true/);
  assert.match(environment, /skyLow: "#c9e8f3"/);
  assert.match(scene, /uCloudCoverage/);
  assert.match(scene, /highCloud/);
  assert.match(scene, /horizonHaze/);
  assert.match(scene, /scenicAtmosphere/);
  assert.match(scene, /const fogNear/);
  assert.match(scene, /const fogFar/);
  assert.match(studio, /Scenic atmosphere online/);
});

test("adds a mobile alpine-serenity composition without copied video assets", async () => {
  const [mobile, scene, composition, environment, studio] = await Promise.all([
    readFile(new URL("../app/components/MobileLandscapePreview.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/LandscapeScene.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/composition.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/environment.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/LandscapeStudio.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(mobile, /ALPINE_SERENITY_PRESET/);
  assert.match(environment, /waterPattern: "Glacial Lake"/);
  assert.match(composition, /case "Glacial Lake"/);
  assert.match(scene, /function AlpineScenicLayers/);
  assert.match(scene, /function buildAlpineMountainGeometry/);
  assert.match(scene, /mountainGeometries/);
  assert.match(scene, /mountainPieces/);
  assert.doesNotMatch(scene, /const mountainGeometry = new THREE\.ConeGeometry/);
  assert.match(scene, /Alpine Serenity scenic layers/);
  assert.match(scene, /ALPINE_SKY_PROFILE/);
  assert.match(scene, /new THREE\.InstancedMesh/);
  assert.match(studio, /Alpine Serenity online/);
  assert.match(studio, /Piece-built alpine geology online/);
  assert.doesNotMatch(scene, /reference-06s\.png|earthserenityy/);
});

test("keeps Structured Ash and atlas flowers as lazy selectable vegetation options", async () => {
  const [studio, scene, ash, ashCompiler, flowers, credits] = await Promise.all([
    readFile(new URL("../app/components/LandscapeStudio.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/LandscapeScene.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/vegetation/StructuredAshTrees.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/vegetation/structuredAshGenerator.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/vegetation/AtlasFlowerField.tsx", import.meta.url), "utf8"),
    readFile(new URL("../ATTRIBUTIONS.md", import.meta.url), "utf8"),
  ]);
  assert.match(studio, /Structured Ash/);
  assert.match(studio, /Atlas Flower Field/);
  assert.match(scene, /lazy\(\(\) =>\s*import\("\.\/vegetation\/StructuredAshTrees"\)/);
  assert.match(scene, /lazy\(\(\) =>\s*import\("\.\/vegetation\/AtlasFlowerField"\)/);
  assert.match(ash, /length: \[43\.47, 27\.14, 9\.51, 4\.6\]/);
  assert.match(ash, /children: \[7, 4, 3, 0\]/);
  assert.match(ashCompiler, /continuation: true/);
  assert.match(ashCompiler, /emitLeavesAlongFinalBranch/);
  assert.match(flowers, /flower-petal-variants\.png/);
  assert.match(flowers, /UniformsUtils\.clone\(THREE\.UniformsLib\.fog\)/);
  assert.match(flowers, /fog: true/);
  assert.match(flowers, /const petals = 9/);
  assert.match(flowers, /tierCap/);
  assert.match(flowers, /uTouchStrength/);
  assert.match(credits, /Threejs Awesome Graphics Agent Skills/);
  await access(new URL("../public/assets/procedural-vegetation/LICENSE.txt", import.meta.url));
  await access(new URL("../public/assets/procedural-vegetation/structured-ash-growth/ash.png", import.meta.url));
  await access(new URL("../public/assets/procedural-vegetation/structured-ash-growth/bark-normal.jpg", import.meta.url));
  await access(new URL("../public/assets/procedural-vegetation/gpu-flower-field/flower-petal-variants.png", import.meta.url));
});

test("keeps one touch-ready Landscape Paint tool for terrain, water, flowers, and trees", async () => {
  const [studio, styles, scene, composition, ecology, types, ash, flowers] = await Promise.all([
    readFile(new URL("../app/components/LandscapeStudio.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/LandscapeScene.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/composition.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/ecologyPaint.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/types.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/vegetation/StructuredAshTrees.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/scene/vegetation/AtlasFlowerField.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(studio, /Landscape Paint/);
  assert.match(studio, /\["Water", Waves\]/);
  assert.match(studio, /\["Flowers", Flower2\]/);
  assert.match(studio, /\["Trees", TreePine\]/);
  assert.match(studio, /Pine inner color/);
  assert.match(studio, /Pine outer color/);
  assert.match(studio, /type PaintWorkspaceMode = "Paint" \| "Move View"/);
  assert.match(studio, /selectPaintWorkspaceMode/);
  assert.match(studio, /Orbit, pan, zoom/);
  assert.match(studio, /Alt-drag rotates/);
  assert.match(studio, /\["Precision", "Ribbon", "Area"\]/);
  assert.match(studio, /paintPanelCollapsed/);
  assert.match(studio, /beginPaintPanelDrag/);
  assert.match(studio, /Collapse Landscape Paint/);
  assert.match(studio, /onPointerMove=\{movePaintPanel\}/);
  assert.match(styles, /\.paint-panel-drag-region/);
  assert.match(styles, /\.landscape-paint-panel\.is-collapsed/);
  assert.match(scene, /function LandscapePaintSurface/);
  assert.match(scene, /onLandscapePaint/);
  assert.match(scene, /routeWaterPointDownhill/);
  assert.match(scene, /Math\.ceil\(distance \/ brushSpacing\)/);
  assert.match(scene, /uPaintConnections/);
  assert.match(composition, /waterPaintStrokeConnects/);
  assert.match(studio, /connectFromPrevious: index > 0/);
  assert.match(scene, /event\.nativeEvent\.pointerType === "mouse"/);
  assert.match(scene, /event\.nativeEvent\.altKey/);
  assert.match(scene, /cursorGeometry/);
  assert.match(scene, /brushAspect/);
  assert.match(scene, /flags\.orbit &&\s*!cameraLockedByPaint &&\s*!grassTouching &&\s*!landscapePainting/);
  assert.match(scene, /paintedEcologyCandidates\(settings, "Trees"\)/);
  assert.match(scene, /paintedEcologyCandidates\(settings, "Flowers"\)/);
  assert.match(ecology, /ecologyEraseInfluenceAt/);
  assert.match(ecology, /minimumSpacing = target === "Trees"/);
  assert.match(types, /ecologyPaintStrokes: EcologyPaintStroke\[\]/);
  assert.match(types, /landscapeBrushShape: LandscapeBrushShape/);
  assert.match(types, /landscapeBrushShape: "Ribbon"/);
  assert.match(ash, /ecologyEraseInfluenceAt/);
  assert.match(flowers, /ecologyEraseInfluenceAt/);
});

test("offers constrained regeneration and fresh original world compositions", async () => {
  const [studio, styles] = await Promise.all([
    readFile(new URL("../app/components/LandscapeStudio.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(studio, /ORIGINAL_WORLD_RECIPES/);
  for (const original of [
    "Spring Headwaters",
    "Blossom Delta",
    "Alpine Mirrors",
    "Amber Wetlands",
    "Moonlit River",
  ]) {
    assert.match(studio, new RegExp(original));
  }
  assert.doesNotMatch(studio, /name: "Mars Garden"/);
  assert.match(studio, /FRESH_ORIGINAL_BASELINE/);
  assert.match(studio, /cameraMode: "Scenic"/);
  assert.match(studio, /terrainStyle: "Little Landscapes"/);
  assert.match(studio, /grassRenderMode: "Cortiz Fidelity"/);
  assert.match(studio, /Curated scenic baseline/);
  assert.match(studio, /scenic aesthetic rules applied/);
  assert.match(studio, /Unified outdoor shading/);
  assert.match(studio, /single-environment-preset/);
  assert.doesNotMatch(studio, /Object\.keys\(ENVIRONMENT_PRESETS\)/);
  assert.match(studio, /Keep constraints/);
  assert.match(studio, /Fresh original/);
  assert.match(studio, /const generateOriginalWorld/);
  assert.match(studio, /ecologyPaintStrokes: \[\]/);
  assert.match(studio, /waterPaintStrokes: \[\]/);
  assert.match(studio, /aria-label="New World options"/);
  assert.match(styles, /\.generation-choice-grid/);
  assert.match(styles, /\.new-world-popover/);
});

test("ships a reproducible, attributed open-source release", async () => {
  const [layout, studio, packageFile, readme, attributions, thirdParty, vite, wrangler] = await Promise.all([
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/LandscapeStudio.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readFile(new URL("../README.md", import.meta.url), "utf8"),
    readFile(new URL("../ATTRIBUTIONS.md", import.meta.url), "utf8"),
    readFile(new URL("../THIRD_PARTY_LICENSES.md", import.meta.url), "utf8"),
    readFile(new URL("../vite.config.ts", import.meta.url), "utf8"),
    readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"),
    access(new URL("../LICENSE", import.meta.url)),
    access(new URL("../CONTRIBUTING.md", import.meta.url)),
    access(new URL("../SECURITY.md", import.meta.url)),
    access(new URL("../public/social-card.png", import.meta.url)),
  ]);
  assert.match(layout, /social-card\.png/);
  assert.match(studio, /View source on GitHub/);
  assert.match(packageFile, /plushbase\/little-landscapes/);
  assert.match(packageFile, /vinext-cloudflare deploy/);
  assert.match(readme, /Friendly contributions are welcome/);
  assert.match(attributions, /No source code or assets from the unlicensed repository are bundled/);
  assert.match(thirdParty, /Copyright \(c\) 2018 Davide Della Casa/);
  assert.match(vite, /cloudflare\(\{/);
  assert.match(wrangler, /"name": "little-landscapes"/);
});
