# Little Landscapes

An open-source procedural world studio for shaping stylized terrain, water, vegetation, weather, and light directly in the browser.

**[Try the live studio](https://little-landscapes.opendevboi.workers.dev)** · **[Open the mobile preview](https://little-landscapes.opendevboi.workers.dev/mobile-preview)**

![Little Landscapes procedural valley](public/social-card.png)

## What you can make

- Seeded landscapes with smooth Little Landscapes and continuous Infinite Terrain modes
- Natural ponds, rivers, channels, shorelines, depth, foam, reflections, and stylized water presets
- Wind-animated grass, touch interaction, flowers, rocks, and several procedural tree families
- Spring, autumn, and Mars palettes with coordinated day, sunset, and night skies
- Scenic, overview, close, and keyboard/mobile Explore cameras
- Manual landscape painting for connected water, flowers, and trees
- Import/export of scene settings and PNG captures
- A focused mobile preview with adaptive graphics and stabilized touch painting

The interface keeps the main path approachable while leaving detailed terrain, ecology, water, atmosphere, lighting, and diagnostic controls available when you want them.

## Run locally

Requires Node.js 22.13 or newer.

```bash
git clone https://github.com/plushbase/little-landscapes.git
cd little-landscapes
npm install
npm run dev
```

Open <http://localhost:3000>. The phone-focused route is <http://localhost:3000/mobile-preview>.

## Controls

- Drag to orbit and right-drag to pan in Scenic view
- Use the mouse wheel or pinch to zoom
- In Explore, use WASD to move and the arrow keys to rotate
- Open Landscape Paint to draw water, flowers, or trees; the camera locks while painting
- Save a setup in the browser, export/import scene JSON, or capture a PNG

## Validation

```bash
npm run check
```

This runs linting, the production build and source contract tests, plus a high-severity dependency audit.

## Deploy your fork

The included Cloudflare Workers configuration uses Vinext's native adapter:

```bash
npx wrangler login
npm run deploy
```

Change the `name` in `wrangler.jsonc` before deploying your own fork.

## Contributing

Friendly contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Please keep additions visually cohesive and preserve licenses for every imported technique or asset.

## Credits and license

Original project code is MIT licensed. This studio learns from and adapts several generous open-source graphics projects; see [ATTRIBUTIONS.md](ATTRIBUTIONS.md), [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md), and the license files preserved beside imported assets.

Personal character assets and their private playtest route are intentionally excluded from the public repository.
