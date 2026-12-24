// Turns a whole file of raw rows into trusted "golden" records.
// Step 1: clean each row. Step 2: group rows that are the same house.
// Step 3: merge each group field by field using source trust.
// Step 4: decide what still needs a human.

import {
  CleanRecord, CleanResult, FIELDS, Problem, REQUIRED_COLUMNS, cleanRecord, dedupeKey, label, sourceRank,
} from "./rules";

export interface Provenance {
  value: unknown;
  source: string;
  record_id: string;
  reason: string;
}

export interface Golden {
  key: string;
  data: Omit<CleanRecord, "record_id" | "source"> & { sources: string[] };
  member_ids: string[];
  provenance: Record<string, Provenance>;
  open_problems: Problem[]; // problems a human must resolve
  merge_notes: string[]; // conflicts that were resolved automatically
  lookalikes?: string[]; // other addresses with identical details (hint only)
}

export interface RawResult extends CleanResult {
  row: number;
  key: string | null;
}

// Fields a trusted record must have. Missing optional fields are fine.
export const MUST_HAVE: (keyof CleanRecord)[] = ["address", "city", "state", "zip", "beds", "baths", "sqft", "list_price", "listed_date"];

// If trusted sources disagree on price by more than this, a human should look.
export const PRICE_DISAGREEMENT = 0.1;

export function mergeGroup(members: RawResult[]): Golden {
  // Most trusted first; ties broken by row order so results are deterministic.
  const ordered = [...members].sort((a, b) => sourceRank(a.record.source) - sourceRank(b.record.source) || a.row - b.row);
  const provenance: Record<string, Provenance> = {};
  const data: Record<string, unknown> = {};
  const merge_notes: string[] = [];
  const open: Problem[] = [];

  for (const f of FIELDS) {
    const candidates = ordered.filter((m) => m.record[f] !== null && m.record[f] !== undefined);
    if (candidates.length === 0) { data[f] = null; continue; }
    const winner = candidates[0];
    data[f] = winner.record[f];
    const distinct = [...new Set(candidates.map((c) => String(c.record[f])))];
    const reason = members.length === 1
      ? "Only one record"
      : distinct.length === 1
        ? `All ${candidates.length} records with this field agree`
        : `Sources disagreed (${distinct.join(" vs ")}); ${winner.record.source} is the most trusted`;
    provenance[f] = { value: winner.record[f], source: winner.record.source, record_id: winner.record.record_id, reason };
    if (distinct.length > 1) merge_notes.push(`${label(f)}: kept ${winner.record[f]} from ${winner.record.source}; other values ${distinct.filter((d) => d !== String(winner.record[f])).join(", ")}`);
    if (f === "list_price" && distinct.length > 1) {
      const nums = candidates.map((c) => Number(c.record[f]));
      const spread = (Math.max(...nums) - Math.min(...nums)) / Math.min(...nums);
      if (spread > PRICE_DISAGREEMENT) {
        open.push({ field: "list_price", code: "price_conflict", severity: "flag", message: `Valid prices from different sources differ by ${Math.round(spread * 100)}% (${distinct.join(" vs ")})` });
      }
    }
  }

  // Anything required that no record could supply stays open for a human,
  // with the original problem messages so the reviewer knows why.
  for (const f of MUST_HAVE) {
    if (data[f] !== null && data[f] !== undefined) continue;
    const reasons = members.flatMap((m) => m.problems.filter((p) => p.field === f && p.severity !== "fixed"));
    const first = reasons[0];
    open.push({
      field: f,
      code: first?.code ?? `missing_${f}`,
      severity: first?.severity ?? "flag",
      from: first?.from,
      message: first ? reasons.map((r) => r.message).filter((v, i, a) => a.indexOf(v) === i).join("; ") : `${label(f)} is missing in every source`,
    });
  }
  // Flags that are not about a missing value (unknown city, unknown type) carry over
  // unless the merged value fixed them.
  for (const m of ordered) {
    for (const p of m.problems) {
      if (p.severity === "flag" && ["unknown_city", "unknown_property_type", "unknown_status"].includes(p.code) && !open.some((o) => o.code === p.code)) {
        if (data[p.field] === null || data[p.field] === p.from) open.push(p);
      }
    }
  }

  const key = members[0].key ?? `row-${members[0].row}`;
  return {
    key,
    data: { ...(data as Golden["data"]), sources: [...new Set(ordered.map((m) => m.record.source))] },
    member_ids: ordered.map((m) => m.record.record_id),
    provenance,
    open_problems: open,
    merge_notes,
  };
}

/**
 * Records with identical physical details (year built, lot size, estimates, city)
 * but a different address are probably the same house typed differently.
 * We never auto-merge these: each group becomes one "merge or keep separate"
 * decision for a human, instead of one review item per house.
 */
export function findLookalikeGroups(golden: Golden[]): string[][] {
  const sig = (g: Golden) => {
    const d = g.data;
    if (!d.year_built || !d.lot_sqft || !d.arv_estimate) return null;
    return [d.city, d.year_built, d.lot_sqft, d.arv_estimate, d.repair_estimate, d.rent_estimate_monthly].join("|");
  };
  const bySig = new Map<string, string[]>();
  for (const g of golden) { const s = sig(g); if (s) bySig.set(s, [...(bySig.get(s) ?? []), g.key]); }
  return [...bySig.values()].filter((keys) => keys.length > 1);
}

export interface ImportSummary {
  rows_in: number;
  unique_houses: number;
  duplicates_merged: number;
  auto_fixes: number;
  ready: number;
  needs_review: number;
  problems_before: Record<string, number>; // count of rows with each problem
  problems_after: Record<string, number>; // count of golden records with each open problem
  by_source: Record<string, { rows: number; rows_with_bad_values: number; quality: number }>;
  quality_score: number; // % of houses ready to use with no human decision left
  houses_with_field_problems: number;
  duplicate_groups: number; // possible same-house groups waiting for a merge decision
  houses_in_duplicate_groups: number;
}

export function runPipeline(rows: Record<string, string>[], today = new Date()) {
  const raw: RawResult[] = rows.map((r, i) => {
    const res = cleanRecord(r, today);
    return { ...res, row: i + 1, key: dedupeKey(res.record) };
  });

  const groups = new Map<string, RawResult[]>();
  for (const r of raw) {
    const k = r.key ?? `row-${r.row}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const golden = [...groups.values()].map(mergeGroup);

  const dup_groups = findLookalikeGroups(golden);
  const inGroup = new Set(dup_groups.flat());
  for (const keys of dup_groups) for (const k of keys) {
    const g = golden.find((x) => x.key === k)!;
    g.lookalikes = keys.filter((o) => o !== k).map((o) => golden.find((x) => x.key === o)!.data.address ?? o);
  }

  const count = (list: Problem[][]) => {
    const out: Record<string, number> = {};
    for (const probs of list) for (const code of new Set(probs.map((p) => p.code))) out[code] = (out[code] ?? 0) + 1;
    return out;
  };

  const by_source: ImportSummary["by_source"] = {};
  for (const r of raw) {
    const s = (by_source[r.record.source] ??= { rows: 0, rows_with_bad_values: 0, quality: 0 });
    s.rows++;
    if (r.problems.some((p) => p.severity !== "fixed")) s.rows_with_bad_values++;
  }
  for (const s of Object.values(by_source)) s.quality = Math.round(100 * (1 - s.rows_with_bad_values / s.rows));

  const ready = golden.filter((g) => g.open_problems.length === 0 && !inGroup.has(g.key)).length;
  const summary: ImportSummary = {
    rows_in: rows.length,
    unique_houses: golden.length,
    duplicates_merged: rows.length - golden.length,
    auto_fixes: raw.reduce((n, r) => n + r.problems.filter((p) => p.severity === "fixed").length, 0),
    ready,
    needs_review: golden.length - ready,
    problems_before: count(raw.map((r) => r.problems.filter((p) => p.severity !== "fixed"))),
    problems_after: count(golden.map((g) => g.open_problems)),
    by_source,
    quality_score: golden.length ? Math.round((100 * ready) / golden.length) : 0,
    houses_with_field_problems: golden.filter((g) => g.open_problems.length > 0).length,
    duplicate_groups: dup_groups.length,
    houses_in_duplicate_groups: inGroup.size,
  };

  return { raw, golden, dup_groups, summary };
}

export function validateHeaders(headers: string[]): string[] {
  const have = new Set(headers.map((h) => h.trim().toLowerCase()));
  return REQUIRED_COLUMNS.filter((c) => !have.has(c));
}
