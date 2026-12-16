import { spawnSync } from "node:child_process"

const TERM_POLL_MS = 100
const TERM_TIMEOUT_MS = 2000

// Blocks the thread for `ms` without a child process (`sleep` is not on
// Windows). The dev runner is synchronous until its server starts.
function sleepMs(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function uniquePids(values: Iterable<number>): number[] {
  return [
    ...new Set(
      [...values].filter((value) => Number.isInteger(value) && value > 0),
    ),
  ]
}

// `lsof -ti tcp:<port> -sTCP:LISTEN` prints one pid per line.
export function parseLsofPids(stdout: string): number[] {
  return uniquePids(
    stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map(Number),
  )
}

// `netstat -ano -p tcp` lines look like
//   TCP    0.0.0.0:5173    0.0.0.0:0    LISTENING    1234
//   TCP    [::]:5173       [::]:0       LISTENING    1234
// The state word is translated on non-English Windows, so a listener is read
// from the foreign address instead: a listening socket has none (port 0).
export function parseNetstatPids(stdout: string, port: number): number[] {
  const pids: number[] = []
  for (const line of stdout.split(/\r?\n/)) {
    const columns = line.trim().split(/\s+/)
    if (columns.length < 5 || columns[0].toUpperCase() !== "TCP") continue
    const [, local, foreign] = columns
    if (!local.endsWith(`:${port}`) || !foreign.endsWith(":0")) continue
    pids.push(Number(columns[columns.length - 1]))
  }
  return uniquePids(pids)
}

type PortLookup = (port: number) => number[] | "unavailable"

// Pids LISTENING on the port — never clients (e.g. a browser tab on
// localhost:port), which would otherwise be killed with it. "unavailable" when
// this machine has no tool to ask.
function listPidsByPort(port: number): number[] | "unavailable" {
  if (process.platform === "win32") {
    const result = spawnSync("netstat", ["-ano", "-p", "tcp"], {
      encoding: "utf-8",
      windowsHide: true,
    })
    if (result.error || result.status !== 0) return "unavailable"
    return parseNetstatPids(result.stdout, port)
  }
  const result = spawnSync(
    "lsof",
    ["-ti", `tcp:${port}`, "-sTCP:LISTEN"],
    {
      encoding: "utf-8",
    },
  )
  if (result.error) return "unavailable"
  // lsof exits 1 when nothing matches
  return parseLsofPids(result.stdout)
}

function signalPid(pid: number, signal: NodeJS.Signals): boolean {
  try {
    process.kill(pid, signal)
    return true
  } catch {
    return false
  }
}

function pidsOrEmpty(lookup: PortLookup, port: number): number[] {
  const pids = lookup(port)
  return pids === "unavailable" ? [] : pids
}

function clearPort(port: number, lookup: PortLookup): void {
  const initial = lookup(port)
  if (initial === "unavailable") {
    console.warn(
      `⚠ cannot check port ${port} (${process.platform === "win32" ? "netstat" : "lsof"} not available) — if it is taken, stop the old dev server`,
    )
    return
  }
  if (initial.length === 0) return

  // On Windows there are no signals: process.kill ends the process outright,
  // so the first pass already is the hard one.
  const termDeadline = Date.now() + TERM_TIMEOUT_MS
  while (Date.now() < termDeadline) {
    const pids = pidsOrEmpty(lookup, port)
    if (pids.length === 0) {
      console.log(`✓ cleared port ${port}`)
      return
    }
    for (const pid of pids) signalPid(pid, "SIGTERM")
    sleepMs(TERM_POLL_MS)
  }

  const stubborn = pidsOrEmpty(lookup, port)
  if (stubborn.length === 0) {
    console.log(`✓ cleared port ${port}`)
    return
  }

  for (const pid of stubborn) signalPid(pid, "SIGKILL")
  sleepMs(TERM_POLL_MS * 2)

  if (pidsOrEmpty(lookup, port).length === 0) {
    console.log(`✓ cleared port ${port}`)
    return
  }

  console.warn(
    `⚠ port ${port} still in use — stop the old dev server or kill the listener manually`,
  )
}

export function clearPorts(
  ports: number[],
  lookup: PortLookup = listPidsByPort,
): void {
  for (const port of new Set(ports)) clearPort(port, lookup)
}
