import { defineConfig } from "vitest/config"

//The site's own tests, run by `pnpm --dir website test` (and website.yml), never by
//the framework's gate: they import the built framework through `adaptv` (link:..)
//and the site's `@/` paths, which only this project resolves.
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    dedupe: ["react", "react-dom"],
  },
  test: {
    environment: "happy-dom",
    //node 25+ has a localStorage global of its own (undefined without
    //--localstorage-file) that shadows happy-dom's; turn it off so the tests
    //get happy-dom's, on every node from 22 (.nvmrc) up
    execArgv: ["--no-experimental-webstorage"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
})
