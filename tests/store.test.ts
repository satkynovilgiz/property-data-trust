// Integration test: real SQL against an in-memory Postgres (PGlite) over a socket.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "fs";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

let server: PGLiteSocketServer; let pg: PGlite;
let store: typeof import("../lib/store");
const TODAY = new Date("2026-12-23T12:00:00Z");
const messy = fs.readFileSync("data/messy-properties.csv", "utf8");

beforeAll(async () => {
  pg = await PGlite.create();
  server = new PGLiteSocketServer({ db: pg, port: 54329, host: "127.0.0.1" });
  await server.start();
  process.env.DATABASE_URL = "postgres://postgres@127.0.0.1:54329/postgres";
  store = await import("../lib/store");
}, 30000);
afterAll(async () => { await (await import("../lib/db")).sql().end(); await server.stop(); await pg.close(); });

describe("import → review → export", () => {
  let importId = 0;

  it("refuses a file with missing columns and saves nothing", async () => {
    await expect(store.importCsv("bad.csv", "address,city\n1 Main St,Dallas\n", TODAY)).rejects.toThrow(/missing required columns/);
    expect(await store.listImports()).toHaveLength(0);
  });

  it("imports the messy file through the product", async () => {
    const imp = await store.importCsv("messy-properties.csv", messy, TODAY);
    importId = imp.id;
    expect(imp.summary.rows_in).toBe(187);
    expect(imp.status).toBe("published");
    const c = await store.liveCounts(importId);
    expect(c.total).toBe(120);
    expect(c.ready + c.needs_review).toBe(120);
  });

  it("persists a reviewer's edit with an audit entry, and refuses a bad edit", async () => {
    const rec = (await store.listRecords(importId)).find((r) => r.open_problems.some((p) => p.code === "ambiguous_date"))!;
    expect((await store.editField(rec.id, "listed_date", "02-04-2026", "Ilgiz", "checked")).error).toMatch(/yyyy-mm-dd/);
    expect((await store.editField(rec.id, "listed_date", "2026-04-02", "Ilgiz", "Agent confirmed April 2")).error).toBeNull();
    const after = (await store.getRecord(rec.id))!;
    expect(after.rec.data.listed_date).toBe("2026-04-02");
    expect(after.rec.provenance.listed_date.source).toBe("Human review");
    expect(after.history[0]).toMatchObject({ actor: "Ilgiz", action: "edit", field: "listed_date", reason: "Agent confirmed April 2" });
  });

  it("merges a possible-duplicate group only when a human says so", async () => {
    const [group] = await store.listGroups(importId);
    const before = await store.liveCounts(importId);
    expect((await store.mergeDuplicateGroup(group.id, "Ilgiz", "")).error).toBeTruthy();
    expect((await store.mergeDuplicateGroup(group.id, "Ilgiz", "Same lot, year and price")).error).toBeNull();
    const after = await store.liveCounts(importId);
    expect(after.merged).toBe(before.merged + group.members.length - 1);
    expect(after.pending_groups).toBe(before.pending_groups - 1);
  });

  it("exports only trusted rows; rejected records stay out", async () => {
    const [r] = await store.listRecords(importId, "needs_review");
    await store.decideRecord(r.id, "rejected", "Ilgiz", "Not a real listing");
    const csv = await store.exportCsv(importId);
    const lines = csv.trim().split(/\r?\n/);
    const c = await store.liveCounts(importId);
    expect(lines.length - 1).toBe(c.trusted);
    expect(csv).not.toContain(r.dedupe_key + ",");
  });

  it("holds back a bad import instead of replacing the trusted data", async () => {
    const header = messy.split("\n")[0];
    const junk = [header, ...Array.from({ length: 20 }, (_, i) => `X${i},P1,${i} Fake St,Dallas,TX,123,Single Family,2,1,50,1990,1,12,1,1,1,1,Active,Partner Feed,2026-01-01`)].join("\n");
    const imp = await store.importCsv("junk.csv", junk, TODAY);
    expect(imp.status).toBe("quarantined");
    expect((await store.currentImport())!.id).toBe(importId);
    await store.setImportStatus(importId, "rolled_back", "Ilgiz", "test rollback");
    expect(await store.currentImport()).toBeNull();
  });

  it("treats a non-numeric id in a URL as not found instead of crashing", async () => {
    for (const bad of [NaN, 0, -1, 1.5]) {
      expect(await store.getImport(bad)).toBeNull();
      expect(await store.getRecord(bad)).toBeNull();
      expect(await store.getGroup(bad)).toBeNull();
    }
  });
});
