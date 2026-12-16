import { spawn, spawnSync } from "node:child_process"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  clearPorts,
  parseLsofPids,
  parseNetstatPids,
} from "#dev/src/clear-ports"

afterEach(() => vi.restoreAllMocks())

describe("parseLsofPids", () => {
  it("reads one pid per line, once each", () => {
    expect(parseLsofPids("123\n456\n123\n")).toEqual([123, 456])
  })

  it("is empty when nothing listens", () => {
    expect(parseLsofPids("")).toEqual([])
  })
})

describe("parseNetstatPids", () => {
  const netstat = [
    "",
    "Active Connections",
    "",
    "  Proto  Local Address          Foreign Address        State           PID",
    "  TCP    0.0.0.0:6161           0.0.0.0:0              LISTENING       4242",
    "  TCP    [::]:6161              [::]:0                 LISTENING       4242",
    "  TCP    127.0.0.1:52000        127.0.0.1:6161         ESTABLISHED     777",
    "  TCP    127.0.0.1:6161         127.0.0.1:52000        ESTABLISHED     4242",
    "  TCP    0.0.0.0:61610          0.0.0.0:0              LISTENING       999",
    "",
  ].join("\r\n")

  it("finds the listener on IPv4 and IPv6, once", () => {
    expect(parseNetstatPids(netstat, 6161)).toEqual([4242])
  })

  it("never returns a client connected to the port", () => {
    expect(parseNetstatPids(netstat, 6161)).not.toContain(777)
  })

  it("does not match a longer port with the same prefix", () => {
    expect(parseNetstatPids(netstat, 61610)).toEqual([999])
  })

  //the state column is translated ("A ESCUTAR" on Portuguese Windows)
  it("reads a listener on a non-English Windows", () => {
    const portuguese =
      "  TCP    0.0.0.0:6161           0.0.0.0:0              A ESCUTAR       4242"
    expect(parseNetstatPids(portuguese, 6161)).toEqual([4242])
  })
})

describe("clearPorts", () => {
  it("does nothing for a free port", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {})
    clearPorts([6161], () => [])
    expect(log).not.toHaveBeenCalled()
  })

  it("stops the listener and reports the port cleared", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {})
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true)
    const answers = [[4242], [4242], []]
    clearPorts([6161, 6161], () => answers.shift() ?? [])
    expect(kill).toHaveBeenCalledWith(4242, "SIGTERM")
    expect(log).toHaveBeenCalledWith("✓ cleared port 6161")
  })

  it("warns instead of failing when the machine cannot list listeners", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    clearPorts([6161], () => "unavailable")
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("cannot check port 6161"),
    )
  })
})

//the real tools: netstat on Windows, lsof elsewhere
const hasLsof =
  spawnSync("lsof", ["-v"], { stdio: "ignore" }).error === undefined
describe.skipIf(process.platform !== "win32" && !hasLsof)(
  "clearPorts on this machine",
  () => {
    it("frees a port a stale dev server holds", async () => {
      vi.spyOn(console, "log").mockImplementation(() => {})
      const server = spawn(
        process.execPath,
        [
          "-e",
          "const s=require('node:net').createServer().listen(0,()=>console.log(s.address().port))",
        ],
        { stdio: ["ignore", "pipe", "ignore"] },
      )
      const port = await new Promise<number>((resolve) =>
        server.stdout.once("data", (chunk) =>
          resolve(Number(String(chunk))),
        ),
      )
      const exited = new Promise((resolve) => server.once("exit", resolve))

      clearPorts([port])

      await exited
      expect(server.exitCode !== null || server.signalCode !== null).toBe(
        true,
      )
    })
  },
)
