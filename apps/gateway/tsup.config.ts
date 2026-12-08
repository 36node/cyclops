import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  outDir: "dist",
  format: ["esm"],
  platform: "node",
  target: "node24",
  clean: true,
  minify: true,
  sourcemap: false,
  dts: false,
  splitting: false,
  noExternal: [/.*/],
  banner: {
    js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);`,
  },
});
