import type { ChildProcess, SpawnOptions } from "node:child_process"
import { spawn, spawnSync } from "node:child_process"
import { clearPorts } from "#dev/src/clear-ports"
import type { CommandSpec } from "#dev/src/spawn-command"
import { describeFailure, spawnPlan } from "#dev/src/spawn-command"

// A step run to completion BEFORE the dev server starts (e.g. provision a
// secret, then validate env). `onNonZero`: "fatal" (default) runs teardown then
// exits; "warn" prints `warnMessage` and continues — for a dev convenience that
// isn't required for the server to run.
type PreflightStep = CommandSpec & {
  onNonZero?: "fatal" | "warn"
  warnMessage?: string
}

type RunDevOptions = CommandSpec & {
  ports: number[]
  // ordered steps run (spawnSync) before the dev server.
  preflight?: PreflightStep[]
  // processes spawned alongside the dev server and torn down with it (e.g. a
  // local cron simulator).
  sideProcesses?: CommandSpec[]
  // extra cleanup on teardown (e.g. kill a detached listener by pid file).
  onTeardown?: () => void
}

function start(
  spec: CommandSpec,
  stdio: SpawnOptions["stdio"] = "inherit",
): ChildProcess {
  const plan = spawnPlan(spec)
  return spawn(plan.command, plan.args, { ...plan.options, stdio })
}

// Runs a preflight step to completion. Returns the exit code to stop with, or
// undefined to carry on.
function runPreflight(step: PreflightStep): number | undefined {
  const plan = spawnPlan(step)
  const result = spawnSync(plan.command, plan.args, plan.options)
  if (!result.error && result.status === 0) return undefined
  if (step.onNonZero === "warn") {
    // a step that never started says why; one that ran printed its own output
    if (result.error) {
      console.warn(`[dev] ${describeFailure(step.command, result)}`)
    }
    if (step.warnMessage) console.warn(step.warnMessage)
    return undefined
  }
  console.error(`[dev] ${describeFailure(step.command, result)}`)
  return result.status || 1
}

// Stops a child and everything it started. On Windows a child is cmd.exe
// running the real program (see spawnPlan), and signals do not exist: killing
// cmd.exe alone would leave the dev server running and holding its port, so the
// whole tree goes with taskkill.
function stop(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === "win32" && child.pid !== undefined) {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
    })
    return
  }
  child.kill(signal)
}

// Frees the given ports (kill-and-takeover), runs any preflight steps, then the
// dev server plus optional side processes — forwarding signals so Ctrl-C / turbo
// shutdown reach every child cleanly and `onTeardown` always runs exactly once.
// With no preflight/sideProcesses/onTeardown/cwd/shell it behaves exactly like a
// bare single-process launcher.
export function runDev(options: RunDevOptions): void {
  const {
    ports,
    preflight = [],
    sideProcesses = [],
    onTeardown,
    ...server
  } = options

  clearPorts(ports)

  for (const step of preflight) {
    const exitCode = runPreflight(step)
    if (exitCode !== undefined) {
      onTeardown?.()
      process.exit(exitCode)
    }
  }

  // Side processes get the terminal's OUTPUT but not its input: `stdin: "ignore"`.
  // Sharing stdin means racing for it — wrangler and vite both read keys for their own
  // hotkeys, so whichever grabs a keystroke first wins and the FOREGROUND command's keys
  // (adaptv's `r` reload / `b` rebuild) silently stop working. Only `command` is meant to
  // be interactive; a background service that captured the keyboard would be a bug.
  const children = [
    { spec: server, child: start(server) },
    ...sideProcesses.map((spec) => ({
      spec,
      child: start(spec, ["ignore", "inherit", "inherit"]),
    })),
  ]
  const serverChild = children[0].child

  let tornDown = false
  const teardown = (signal: NodeJS.Signals = "SIGTERM"): void => {
    if (tornDown) return
    tornDown = true
    onTeardown?.()
    for (const { child } of children) stop(child, signal)
  }

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => teardown(signal))
  }

  for (const { spec, child } of children) {
    child.on("error", (error) => {
      console.error(
        `[dev] ${describeFailure(spec.command, { error, status: null, signal: null })}`,
      )
      teardown()
      process.exit(1)
    })
  }

  serverChild.on("exit", (code, signal) => {
    teardown()
    process.exit(signal ? 1 : (code ?? 0))
  })
}
