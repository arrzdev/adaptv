// In the root vitest run (pnpm test).

import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, test } from "vitest"
// biome-ignore lint/style/noRestrictedImports: repo scripts sit outside apps/packages and have no alias
import { findBash } from "./run-bash.mjs"

const windowsEnv = {
  ProgramFiles: "C:\\Program Files",
  "ProgramFiles(x86)": "C:\\Program Files (x86)",
  LOCALAPPDATA: "C:\\Users\\carlos\\AppData\\Local",
}
const onDisk = (paths) => (path) => paths.includes(path)

test("off Windows it is bash from PATH", () => {
  assert.equal(findBash({ platform: "darwin" }), "bash")
  assert.equal(findBash({ platform: "linux" }), "bash")
})

test("on Windows it follows git to its own bash", () => {
  const bash = findBash({
    platform: "win32",
    env: windowsEnv,
    gitExecPath: "D:/Tools/Git/mingw64/libexec/git-core\n",
    exists: onDisk(["D:\\Tools\\Git\\bin\\bash.exe"]),
  })
  assert.equal(bash, "D:\\Tools\\Git\\bin\\bash.exe")
})

test("on Windows it falls back to the default install folders", () => {
  const bash = findBash({
    platform: "win32",
    env: windowsEnv,
    exists: onDisk([
      "C:\\Users\\carlos\\AppData\\Local\\Programs\\Git\\bin\\bash.exe",
    ]),
  })
  assert.equal(
    bash,
    "C:\\Users\\carlos\\AppData\\Local\\Programs\\Git\\bin\\bash.exe",
  )
})

test("on Windows it never picks a bash from PATH (WSL)", () => {
  const seen = []
  findBash({
    platform: "win32",
    env: { ...windowsEnv, PATH: "C:\\Windows\\System32" },
    exists: (path) => {
      seen.push(path)
      return false
    },
  })
  assert.ok(seen.length > 0)
  assert.ok(seen.every((path) => /\\Git\\bin\\bash\.exe$/.test(path)))
})

test("on Windows without Git Bash it is null", () => {
  assert.equal(
    findBash({ platform: "win32", env: windowsEnv, exists: () => false }),
    null,
  )
})

const dir = mkdtempSync(join(tmpdir(), "run-bash-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

test("runs the script with its arguments and passes its exit code on", () => {
  const script = join(dir, "script.sh")
  writeFileSync(script, 'echo "args: $*"\nexit 3\n')
  const run = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "run-bash.mjs"), script, "a", "b c"],
    { encoding: "utf8" },
  )
  assert.equal(run.status, 3)
  assert.equal(run.stdout, "args: a b c\n")
})
