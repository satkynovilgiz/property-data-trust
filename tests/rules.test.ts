import { describe, expect, it } from "vitest";
import { cleanRecord, normalizeAddress, normalizeCity, parseDate, parseNumber, dedupeKey, normalizeSource } from "../lib/rules";

const TODAY = new Date("2026-12-23T12:00:00Z");
const base = {
  record_id: "R1", address: "2765 Walnut Dr", city: "Dallas", state: "TX", zip: "75236",
  property_type: "Single Family", beds: "4", baths: "1.5", sqft: "2035", year_built: "1965",
  lot_sqft: "5169", list_price: "147000", arv_estimate: "259000", repair_estimate: "21000",
  rent_estimate_monthly: "2630", days_listed: "78", status: "Active", source: "Partner Feed", listed_date: "2026-11-17",
};
const codes = (raw: Record<string, string>) => cleanRecord(raw, TODAY).problems.map((p) => `${p.severity}:${p.code}`);

describe("text normalizers", () => {
  it("standardizes addresses and street suffixes", () => {
    expect(normalizeAddress("  696 poplar   LANE ")).toBe("696 Poplar Ln");
    expect(normalizeAddress("8302 ASH AVE")).toBe("8302 Ash Ave");
    expect(normalizeAddress("")).toBeNull();
  });
  it("fixes city spellings and aliases", () => {
    expect(normalizeCity("Ft Worth").value).toBe("Fort Worth");
    expect(normalizeCity("Kansas Cty").value).toBe("Kansas City");
    expect(normalizeCity("ATLANTA ").value).toBe("Atlanta");
    expect(normalizeCity("Springfield").known).toBe(false);
  });
  it("maps source names to one spelling", () => {
    expect(normalizeSource("county_records")).toBe("County Records");
    expect(normalizeSource("LEGACY")).toBe("Legacy System");
  });
  it("treats address + state as the duplicate key", () => {
    expect(dedupeKey({ address: "2765 Walnut Dr", state: "TX" })).toBe("2765 walnut dr|TX");
    expect(dedupeKey({ address: null, state: "TX" })).toBeNull();
  });
});

describe("numbers", () => {
  it("parses money and units", () => {
    expect(parseNumber("$144,000.0")).toBe(144000);
    expect(parseNumber("2,630 sqft")).toBe(2630);
    expect(parseNumber("")).toBeNull();
    expect(parseNumber("abc")).toBeNaN();
  });
  it("rejects impossible prices instead of keeping them", () => {
    const r = cleanRecord({ ...base, list_price: "12" }, TODAY);
    expect(r.record.list_price).toBeNull();
    expect(codes({ ...base, list_price: "12" })).toContain("invalid:outlier_list_price");
    expect(codes({ ...base, list_price: "9999999" })).toContain("invalid:placeholder_list_price");
  });
  it("rejects impossible square footage", () => {
    expect(codes({ ...base, sqft: "120" })).toContain("invalid:outlier_sqft");
    expect(codes({ ...base, sqft: "45000" })).toContain("invalid:outlier_sqft");
  });
  it("auto-fixes formatted numbers and records the change", () => {
    const r = cleanRecord({ ...base, list_price: "$144,000.0" }, TODAY);
    expect(r.record.list_price).toBe(144000);
    expect(r.problems).toContainEqual(expect.objectContaining({ field: "list_price", severity: "fixed", from: "$144,000.0", to: 144000 }));
  });
  it("flags missing beds as a gap, not an invalid value", () => {
    expect(codes({ ...base, beds: "" })).toContain("flag:missing_beds");
  });
});

describe("ZIP codes", () => {
  it("trims ZIP+4 automatically", () => {
    expect(cleanRecord({ ...base, zip: "75236-9363" }, TODAY).record.zip).toBe("75236");
  });
  it("rejects truncated ZIPs instead of guessing", () => {
    const r = cleanRecord({ ...base, zip: "6416" }, TODAY);
    expect(r.record.zip).toBeNull();
    expect(codes({ ...base, zip: "6416" })).toContain("invalid:bad_zip");
  });
  it("catches a ZIP from the wrong state", () => {
    expect(codes({ ...base, zip: "30346" })).toContain("invalid:zip_state_mismatch");
  });
  it("flags a missing ZIP", () => {
    expect(codes({ ...base, zip: "" })).toContain("flag:missing_zip");
  });
});

describe("dates", () => {
  it("reads year-first formats", () => {
    expect(parseDate("2026/10/11")).toEqual({ kind: "ok", iso: "2026-10-11" });
    expect(parseDate("2026-03-09")).toEqual({ kind: "ok", iso: "2026-03-09" });
  });
  it("decides day-month only when one part is greater than 12", () => {
    expect(parseDate("17-11-2026")).toMatchObject({ kind: "ok", iso: "2026-11-17" });
    expect(parseDate("11/24/2026")).toMatchObject({ kind: "ok", iso: "2026-11-24" });
  });
  it("sends ambiguous dates to a human", () => {
    expect(parseDate("02-04-2026")).toEqual({ kind: "ambiguous", options: ["2026-02-04", "2026-04-02"] });
    expect(codes({ ...base, listed_date: "02-04-2026" })).toContain("flag:ambiguous_date");
  });
  it("rejects impossible and future dates", () => {
    expect(parseDate("2026-02-30")).toEqual({ kind: "invalid" });
    expect(codes({ ...base, listed_date: "2026-12-27" })).toContain("invalid:date_in_future");
  });
});

describe("a clean record", () => {
  it("passes with no open problems", () => {
    const r = cleanRecord(base, TODAY);
    expect(r.problems.filter((p) => p.severity !== "fixed")).toEqual([]);
    expect(r.record).toMatchObject({ city: "Dallas", zip: "75236", list_price: 147000, listed_date: "2026-11-17" });
  });
});

import { validateField } from "../lib/rules";
describe("human edits use the same rules", () => {
  it("accepts a good value and normalizes it", () => {
    expect(validateField("list_price", "$150,000")).toEqual({ value: 150000, error: null });
    expect(validateField("listed_date", "2026-04-02")).toEqual({ value: "2026-04-02", error: null });
  });
  it("refuses bad values with the reason", () => {
    expect(validateField("list_price", "12").error).toMatch(/outside/);
    expect(validateField("listed_date", "02-04-2026").error).toMatch(/yyyy-mm-dd/);
    expect(validateField("zip", "30346", { state: "TX" }).error).toMatch(/does not belong/);
    expect(validateField("property_type", "Castle").error).toMatch(/not an accepted/);
  });
});

import { businessDate } from "../lib/rules";
describe("business date", () => {
  it("uses Central time, not UTC, to decide what is in the future", () => {
    const lateEvening = new Date("2026-12-24T02:00:00Z"); // Dec 23, 8 PM in Dallas
    expect(businessDate(lateEvening)).toBe("2026-12-23");
    expect(codes({ ...base, listed_date: "2026-12-24" })).toContain("invalid:date_in_future");
  });
});
