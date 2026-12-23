import { describe, expect, it } from "vitest";
import { runPipeline, validateHeaders } from "../lib/pipeline";

const TODAY = new Date("2026-12-23T12:00:00Z");
const row = (o: Record<string, string>) => ({
  record_id: "R", address: "2765 Walnut Dr", city: "Dallas", state: "TX", zip: "75236",
  property_type: "Single Family", beds: "4", baths: "1.5", sqft: "2035", year_built: "1965",
  lot_sqft: "5169", list_price: "147000", arv_estimate: "259000", repair_estimate: "21000",
  rent_estimate_monthly: "2630", days_listed: "78", status: "Active", source: "Partner Feed",
  listed_date: "2026-11-17", ...o,
});

describe("deduplication and merge", () => {
  it("merges records with the same address and state into one house", () => {
    const { golden, summary } = runPipeline([
      row({ record_id: "A", address: "2765 WALNUT DR" }),
      row({ record_id: "B", address: "2765 walnut  dr", source: "county_records" }),
    ], TODAY);
    expect(golden).toHaveLength(1);
    expect(summary.duplicates_merged).toBe(1);
    expect(golden[0].member_ids).toEqual(["B", "A"]); // county first: most trusted
  });

  it("never auto-merges different addresses: identical details become one human decision", () => {
    const { golden, dup_groups, summary } = runPipeline([
      row({ record_id: "A" }), row({ record_id: "B", address: "186 Pine Ln" }), row({ record_id: "C", address: "9 Elm St", lot_sqft: "6000" }),
    ], TODAY);
    expect(golden).toHaveLength(3);
    expect(dup_groups).toEqual([["2765 walnut dr|TX", "186 pine ln|TX"]]);
    expect(summary.duplicate_groups).toBe(1);
    expect(summary.ready).toBe(1); // only 9 Elm St; the pair waits for a decision
    expect(golden[0].lookalikes).toEqual(["186 Pine Ln"]);
  });

  it("never lets an invalid value win, even from the most trusted source", () => {
    const { golden } = runPipeline([
      row({ record_id: "A", source: "county_records", list_price: "1200" }),
      row({ record_id: "B", source: "manual entry", list_price: "147000" }),
    ], TODAY);
    expect(golden[0].data.list_price).toBe(147000);
    expect(golden[0].provenance.list_price.record_id).toBe("B");
  });

  it("picks the most trusted source when valid values disagree, and explains why", () => {
    const { golden } = runPipeline([
      row({ record_id: "A", source: "manual entry", sqft: "2100" }),
      row({ record_id: "B", source: "Partner Feed", sqft: "2035" }),
    ], TODAY);
    expect(golden[0].data.sqft).toBe(2035);
    expect(golden[0].provenance.sqft.reason).toMatch(/Partner Feed is the most trusted/);
  });

  it("fills a missing field from a duplicate instead of asking a human", () => {
    const { golden } = runPipeline([row({ record_id: "A", beds: "", zip: "" }), row({ record_id: "B", source: "LEGACY" })], TODAY);
    expect(golden[0].data.beds).toBe(4);
    expect(golden[0].data.zip).toBe("75236");
    expect(golden[0].open_problems).toEqual([]);
  });

  it("sends a big price disagreement between valid values to review", () => {
    const { golden } = runPipeline([row({ record_id: "A", list_price: "147000" }), row({ record_id: "B", list_price: "199000", source: "LEGACY" })], TODAY);
    expect(golden[0].open_problems.map((p) => p.code)).toContain("price_conflict");
  });

  it("sends a house to review when no source has a usable value", () => {
    const { golden, summary } = runPipeline([row({ record_id: "A", zip: "6416" })], TODAY);
    expect(golden[0].open_problems.map((p) => p.code)).toEqual(["bad_zip"]);
    expect(summary.needs_review).toBe(1);
    expect(summary.quality_score).toBe(0);
  });
});

describe("source quality", () => {
  it("scores each source by the share of rows without bad values", () => {
    const { summary } = runPipeline([
      row({ record_id: "A", source: "Partner Feed" }),
      row({ record_id: "B", source: "Partner Feed", address: "1 Oak St", list_price: "12" }),
    ], TODAY);
    expect(summary.by_source["Partner Feed"]).toEqual({ rows: 2, rows_with_bad_values: 1, quality: 50 });
  });
});

describe("import guard", () => {
  it("rejects a file that is missing required columns", () => {
    expect(validateHeaders(["address", "city", "state"])).toEqual(["zip", "beds", "baths", "sqft", "list_price", "source"]);
    expect(validateHeaders(Object.keys(row({})))).toEqual([]);
  });
});
