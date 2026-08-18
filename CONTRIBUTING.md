# Contributing

Thanks for helping Little Landscapes grow.

## Good first contributions

- New coherent biome presets using the existing terrain, ecology, water, and atmosphere controls
- Mobile performance improvements that preserve the current visual style
- Better procedural placement rules for natural-looking water and vegetation
- Accessibility, documentation, tests, and bug fixes

Please avoid adding copied assets or source without a redistribution-friendly license. Add new third-party notices to `ATTRIBUTIONS.md` and preserve the original license beside imported assets.

## Development

```bash
npm install
npm run dev
```

Before opening a pull request:

```bash
npm run check
```

Keep pull requests focused. Include a short description, the routes and controls you tested, and before/after images for visual changes.

## Design direction

Little Landscapes is one visual world, not a collection of unrelated demos. New terrain, water, plants, rocks, sky, and lighting should share a coherent scale, palette, shading model, and light direction.
