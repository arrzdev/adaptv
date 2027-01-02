// @vitest-environment node
// THIRD_PARTY_LICENSES is what carries Ionic's MIT notice with the code ported from it
// (docs/decisions/prior-art.md §0). A file that says where its code came from and is not
// listed there, or a pointer to a doc that has moved, is drift nothing else reads.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = path.join(import.meta.dirname, "..")
const notice = readFileSync(
  path.join(ROOT, "THIRD_PARTY_LICENSES"),
  "utf8",
)

/** What a ported file carries: the header line, or a permalink into Ionic's source. */
const FROM_IONIC =
  /Ported from Ionic Framework|github\.com\/ionic-team\/ionic-framework\/blob\//

const ported = readdirSync(path.join(ROOT, "src"), { recursive: true })
  .map((file) =>
    path.posix.join("src", String(file).replaceAll("\\", "/")),
  )
  .filter((file) => /\.(tsx?|css)$/.test(file) && !/\.test\./.test(file))
  .filter((file) =>
    FROM_IONIC.test(readFileSync(path.join(ROOT, file), "utf8")),
  )

describe("THIRD_PARTY_LICENSES", () => {
  it("lists every file that says it is ported from Ionic", () => {
    expect(ported.length).toBeGreaterThan(0)
    const section = notice.split("Ionic Framework — ")[1] ?? ""
    for (const file of ported) expect(section, file).toContain(file)
  })

  it("points only at docs that exist", () => {
    const docs = notice.match(/docs\/[\w./-]+\.md/g) ?? []
    expect(docs.length).toBeGreaterThan(0)
    for (const doc of docs)
      expect(existsSync(path.join(ROOT, doc)), doc).toBe(true)
  })
})
