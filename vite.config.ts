import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";
import vinext from "vinext";

const threeSource = fileURLToPath(new URL("./node_modules/three/src/Three.js", import.meta.url));

export default defineConfig({
  plugins: [
    vinext(),
    cloudflare({
      viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
    }),
  ],
  resolve: {
    // Three's published module is a single large file. Pointing the package
    // entry at its equivalent source barrel lets Rolldown split the runtime by
    // subsystem while preserving one shared Three instance.
    alias: [{ find: /^three$/, replacement: threeSource }],
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          minSize: 12_000,
          groups: [
            {
              name: "three-shaders",
              test: /node_modules[\\/]three[\\/]src[\\/]renderers[\\/]shaders[\\/]/,
              priority: 50,
            },
            {
              name: "three-webgl",
              test: /node_modules[\\/]three[\\/]src[\\/]renderers[\\/]webgl[\\/]/,
              priority: 45,
            },
            {
              name: "three-renderers",
              test: /node_modules[\\/]three[\\/]src[\\/](renderers|lights|scenes)[\\/]/,
              priority: 40,
            },
            {
              name: "three-foundation",
              test: /node_modules[\\/]three[\\/]src[\\/](core|math|cameras|objects|materials|geometries)[\\/]/,
              priority: 35,
            },
            {
              name: "three-assets",
              test: /node_modules[\\/]three[\\/]src[\\/](loaders|textures|extras|animation)[\\/]/,
              priority: 30,
            },
            {
              name: "react-three",
              test: /node_modules[\\/](@react-three|react-reconciler|three-stdlib|its-fine|zustand)[\\/]/,
              priority: 20,
            },
          ],
        },
      },
    },
  },
});
