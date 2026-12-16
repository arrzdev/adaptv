// Runs a bash script on every platform: `node scripts/run-bash.mjs
// <script> [args...]`, for package.json scripts that call one (pnpm gate).
//
// pnpm runs package.json scripts with cmd.exe on Windows, where a bare `bash`
// is either missing or, through C:\Windows\System32\bash.exe, WSL: a Linux
// with its own node and none of this checkout's node_modules. So on Windows
// this finds Git for Windows' bash (git ships it, and git is required to have
// this checkout at all) in git's own folders, never through PATH. Elsewhere it is `bash` from PATH.
//
// No dependencies: it has to run before `pnpm install` does.
//
// Tests: scripts/run-bash.test.mjs, in the root vitest run

import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, realpathSync } from "node:fs"
import { win32 } from "node:path"

/**
 * Git Bash candidates, most reliable first:
 *   - from `git --exec-path` (<git>\mingw64\libexec\git-core, or
 *     <git>\libexec\git-core): <git>\bin\bash.exe, wherever git is installed;
 *   - the default install folders.
 */
export function gitBashCandidates({ gitExecPath, env }) {
  const candidates = []
  if (gitExecPath) {
    const root = win32.normalize(gitExecPath.trim())
    for (const up of ["../../..", "../.."]) {
      candidates.push(win32.join(root, up, "bin", "bash.exe"))
    }
  }
  for (const base of [env.ProgramFiles, env["ProgramFiles(x86)"]]) {
    if (base) candidates.push(win32.join(base, "Git", "bin", "bash.exe"))
  }
  if (env.LOCALAPPDATA) {
    candidates.push(
      win32.join(env.LOCALAPPDATA, "Programs", "Git", "bin", "bash.exe"),
    )
  }
  return [...new Set(candidates)]
}

/**
 * The bash to run: "bash" off Windows; on Windows the first Git Bash that
 * exists, or null.
 */
export function findBash({
  platform = process.platform,
  env = process.env,
  gitExecPath,
  exists = existsSync,
} = {}) {
  if (platform !== "win32") return "bash"
  //only Git's own folders, never a `bash` looked up on PATH: that is how
  //WSL's System32\bash.exe gets picked
  return gitBashCandidates({ gitExecPath, env }).find(exists) ?? null
}

function readGitExecPath() {
  try {
    return execFileSync("git", ["--exec-path"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    })
  } catch {
    return undefined
  }
}

function main() {
  const [script, ...args] = process.argv.slice(2)
  if (!script) {
    console.error("usage: node scripts/run-bash.mjs <script> [args...]")
    process.exit(2)
  }
  const bash = findBash({
    gitExecPath:
      process.platform === "win32" ? readGitExecPath() : undefined,
  })
  if (!bash) {
    console.error(
      `cannot run ${script}: Git Bash not found. Install Git for Windows (https://git-scm.com/download/win); WSL's bash cannot run it.`,
    )
    process.exit(1)
  }
  const result = spawnSync(bash, [script, ...args], { stdio: "inherit" })
  if (result.error) {
    console.error(
      `cannot run ${script} with ${bash}: ${result.error.message}`,
    )
    process.exit(1)
  }
  if (result.signal) process.kill(process.pid, result.signal)
  process.exit(result.status ?? 1)
}

// Run as a script, not imported by the tests (realpath on both sides, so a
// linked checkout still matches; see checks/wrangler-envs.mjs).
function isEntrypoint() {
  if (!process.argv[1]) return false
  try {
    return (
      realpathSync.native(process.argv[1]) ===
      realpathSync.native(import.meta.filename)
    )
  } catch {
    return false
  }
}

if (isEntrypoint()) main()
