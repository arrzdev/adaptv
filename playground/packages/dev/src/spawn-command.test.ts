import { spawnSync } from "node:child_process"
import { describe, expect, it } from "vitest"
import { describeFailure, spawnPlan } from "#dev/src/spawn-command"

describe("spawnPlan", () => {
  it("spawns the command directly off Windows", () => {
    const plan = spawnPlan(
      { command: "tsx", args: ["env/check-env.ts"], cwd: "/app" },
      "darwin",
    )
    expect(plan).toEqual({
      command: "tsx",
      args: ["env/check-env.ts"],
      options: { stdio: "inherit", cwd: "/app", shell: undefined },
    })
  })

  it("keeps an explicit shell off Windows as it was", () => {
    const plan = spawnPlan(
      { command: "a && b", args: [], shell: true },
      "linux",
    )
    expect(plan.options.shell).toBe(true)
    expect(plan.command).toBe("a && b")
  })

  //node_modules/.bin holds .cmd shims there, which only cmd.exe resolves
  it("runs through cmd.exe as one command line on Windows", () => {
    const plan = spawnPlan(
      { command: "vite", args: ["dev", "--port", "6161"] },
      "win32",
    )
    expect(plan).toEqual({
      command: "vite dev --port 6161",
      args: [],
      options: { stdio: "inherit", cwd: undefined, shell: true },
    })
  })

  it("quotes an argument with spaces on Windows", () => {
    const plan = spawnPlan(
      { command: "tsx", args: ["C:\\My Projects\\check.ts"] },
      "win32",
    )
    expect(plan.command).toBe('tsx "C:\\My Projects\\check.ts"')
  })

  it("refuses an argument cmd.exe would interpret, rather than mangle it", () => {
    for (const argument of ["a&b", "100%", 'say "hi"', "a|b", ""]) {
      expect(() =>
        spawnPlan({ command: "tsx", args: [argument] }, "win32"),
      ).toThrow(/cmd\.exe/)
    }
  })

  it("leaves a step that opts out of the shell alone on Windows", () => {
    const plan = spawnPlan(
      { command: "node.exe", args: ["a&b"], shell: false },
      "win32",
    )
    expect(plan).toMatchObject({ command: "node.exe", args: ["a&b"] })
    expect(plan.options.shell).toBe(false)
  })

  //a bin from node_modules/.bin, the case that failed on Windows
  it("starts a workspace bin on this machine", () => {
    const plan = spawnPlan({ command: "tsc", args: ["--version"] })
    const result = spawnSync(plan.command, plan.args, {
      ...plan.options,
      stdio: "ignore",
    })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
  })
})

describe("describeFailure", () => {
  it("names a missing binary and how to get it", () => {
    const error = Object.assign(new Error("spawn tsx ENOENT"), {
      code: "ENOENT",
    })
    expect(
      describeFailure("tsx", { error, status: null, signal: null }),
    ).toBe(
      'could not start "tsx": spawn tsx ENOENT (is "tsx" installed? run `pnpm install`)',
    )
  })

  it("reports a signal and an exit code", () => {
    expect(
      describeFailure("vite", { status: null, signal: "SIGKILL" }),
    ).toBe('"vite" was stopped by SIGKILL')
    expect(describeFailure("tsx", { status: 1, signal: null })).toBe(
      '"tsx" exited with code 1',
    )
  })
})
