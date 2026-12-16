import type { SpawnOptions } from "node:child_process"

export type CommandSpec = {
  command: string
  args: string[]
  cwd?: string
  shell?: boolean
}

// What `spawn` / `spawnSync` are handed for a CommandSpec.
export type SpawnPlan = {
  command: string
  args: string[]
  options: SpawnOptions
}

// An argument cmd.exe passes through untouched: no quotes, no spaces and none
// of its metacharacters (& | < > ^ % ! ( ) ").
const CMD_SAFE_ARGUMENT = /^[\w\-.,/\\:=@+]+$/

// cmd.exe reads an argument with spaces as one word when it is quoted; the
// metacharacters it would still expand inside quotes (% and !) or that end a
// quoted word (") are refused rather than escaped, so an argument either
// reaches the program as written or the runner says why it cannot.
function quoteForCmd(argument: string): string {
  if (CMD_SAFE_ARGUMENT.test(argument)) return argument
  if (/["%!^&|<>()\r\n]/.test(argument) || argument === "") {
    throw new Error(
      `cannot pass ${JSON.stringify(argument)} through cmd.exe on Windows: it holds a character cmd.exe would interpret`,
    )
  }
  return `"${argument}"`
}

// How to start a command on this platform.
//
// On Windows the binaries in node_modules/.bin are `.cmd` shims, and Node can
// start neither them (ENOENT: it does not try PATHEXT) nor, since the
// CVE-2024-27980 fix, a `.cmd` file named outright (EINVAL) without a shell.
// So on win32 the command runs through cmd.exe, which resolves PATHEXT, as one
// pre-quoted command line: handing `args` to a shell spawn is deprecated
// (DEP0190) because Node would join them unquoted. Everywhere else the command
// is spawned directly, exactly as before.
export function spawnPlan(
  spec: CommandSpec,
  platform: NodeJS.Platform = process.platform,
): SpawnPlan {
  const options: SpawnOptions = { stdio: "inherit", cwd: spec.cwd }
  if (platform !== "win32" || spec.shell === false) {
    return {
      command: spec.command,
      args: spec.args,
      options: { ...options, shell: spec.shell },
    }
  }
  const line = [spec.command, ...spec.args].map(quoteForCmd).join(" ")
  return { command: line, args: [], options: { ...options, shell: true } }
}

// A one-line description of why a child could not start or how it ended, for
// the dev runner's own messages.
export function describeFailure(
  command: string,
  outcome: {
    error?: Error
    status: number | null
    signal: NodeJS.Signals | null
  },
): string {
  if (outcome.error) {
    const code = (outcome.error as NodeJS.ErrnoException).code
    const hint =
      code === "ENOENT"
        ? ` (is "${command}" installed? run \`pnpm install\`)`
        : ""
    return `could not start "${command}": ${outcome.error.message}${hint}`
  }
  if (outcome.signal)
    return `"${command}" was stopped by ${outcome.signal}`
  return `"${command}" exited with code ${outcome.status}`
}
