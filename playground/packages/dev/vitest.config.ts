import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

//mirror the package's "#dev/*" subpath import (package.json "imports") so
//tests use the same self-alias the source does, not brittle relative paths
const packageDir = fileURLToPath(new URL(".", import.meta.url))

//the dev runner spawns processes and reads ports: plain node is enough
export default defineConfig({
  resolve: {
    alias: [{ find: /^#dev\//, replacement: packageDir }],
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
})
