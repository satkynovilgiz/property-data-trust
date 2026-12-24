// Everything that reads or writes the database. Pages and actions call these.
import Papa from "papaparse";
import { ensureSchema, sql } from "./db";
import { Golden, ImportSummary, RawResult, mergeGroup, runPipeline, validateHeaders } from "./pipeline";
import { CleanRecord, FIELDS, Problem, label, validateField } from "./rules";

export class ImportError extends Error {}

// ---------- Import guard thresholds (see DECISION_LOG.md) ----------
// A file where too many rows carry rejected values is held back, not published.
export const QUARANTINE_REJECTED_SHARE = 0.4;
// A source whose quality falls this many points against the last published import is suspicious.
export const QUARANTINE_SOURCE_DROP = 25;

export type RecordState = "ready" | "needs_review" | "approved" | "rejected" | "merged";

export interface ImportRow {
  id: number;
  filename: string;
  created_at: Date;
  status: "published" | "quarantined" | "rolled_back";
  status_reason: string | null;
  summary: ImportSummary;
}

export interface RecordRow {
  id: number;
  import_id: number;
  dedupe_key: string;
  data: Golden["data"];
  provenance: Golden["provenance"];
  member_ids: string[];
  open_problems: Problem[];
  merge_notes: string[];
  decision: "none" | "approved" | "rejected" | "merged_away";
  merged_into: number | null;
  group_id: number | null;
  group_decision: "pending" | "merged" | "separate" | null;
  state: RecordState;
  updated_at: Date;
}

const STATE_SQL = `
  case
    when r.decision = 'approved' then 'approved'
    when r.decision = 'rejected' then 'rejected'
    when r.decision = 'merged_away' then 'merged'
    when jsonb_array_length(r.open_problems) > 0 or g.decision = 'pending' then 'needs_review'
    else 'ready'
  end`;

function parseCsv(text: string) {
  const parsed = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ""), {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim().toLowerCase(),
  });
  return { rows: parsed.data, headers: parsed.meta.fields ?? [] };
}

// ---------- Import ----------

export async function importCsv(filename: string, text: string, today = new Date()): Promise<ImportRow> {
  await ensureSchema();
  const { rows, headers } = parseCsv(text);
  const missing = validateHeaders(headers);
  if (missing.length) throw new ImportError(`This file is missing required columns: ${missing.join(", ")}. Nothing was imported.`);
  if (rows.length === 0) throw new ImportError("This file has no data rows. Nothing was imported.");

  const { raw, golden, dup_groups, summary } = runPipeline(rows, today);

  // Decide whether the import is safe to publish.
  const reasons: string[] = [];
  const rejectedRows = raw.filter((r) => r.problems.some((p) => p.severity === "invalid")).length;
  if (rejectedRows / raw.length > QUARANTINE_REJECTED_SHARE) {
    reasons.push(`${Math.round((100 * rejectedRows) / raw.length)}% of rows had rejected values (limit ${QUARANTINE_REJECTED_SHARE * 100}%)`);
  }
  const prev = await currentImport();
  if (prev) {
    for (const [src, s] of Object.entries(summary.by_source)) {
      const before = prev.summary.by_source[src];
      if (before && s.rows >= 5 && before.quality - s.quality >= QUARANTINE_SOURCE_DROP) {
        reasons.push(`${src} quality fell from ${before.quality}% to ${s.quality}%`);
      }
    }
  }
  const status = reasons.length ? "quarantined" : "published";

  const db = sql();
  return db.begin(async (tx) => {
    const [imp] = await tx<ImportRow[]>`
      insert into imports (filename, status, status_reason, summary)
      values (${filename}, ${status}, ${reasons.join("; ") || null}, ${tx.json(summary as never)})
      returning *`;

    const rawRows = raw.map((r) => ({
      import_id: imp.id, row_num: r.row, raw: tx.json(rows[r.row - 1] as never),
      cleaned: tx.json(r.record as never), problems: tx.json(r.problems as never), dedupe_key: r.key,
    }));
    for (const chunk of chunks(rawRows, 200)) await tx`insert into raw_records ${tx(chunk)}`;

    const recRows = golden.map((g) => ({
      import_id: imp.id, dedupe_key: g.key, data: tx.json(g.data as never), provenance: tx.json(g.provenance as never),
      member_ids: tx.json(g.member_ids as never), open_problems: tx.json(g.open_problems as never), merge_notes: tx.json(g.merge_notes as never),
    }));
    const idByKey = new Map<string, number>();
    for (const chunk of chunks(recRows, 200)) {
      const inserted = await tx<{ id: number; dedupe_key: string }[]>`insert into records ${tx(chunk)} returning id, dedupe_key`;
      for (const r of inserted) idByKey.set(r.dedupe_key, r.id);
    }

    for (const keys of dup_groups) {
      const [grp] = await tx<{ id: number }[]>`insert into dup_groups (import_id) values (${imp.id}) returning id`;
      await tx`update records set group_id = ${grp.id} where import_id = ${imp.id} and dedupe_key in ${tx(keys)}`;
      await tx`insert into audit (import_id, group_id, actor, action, reason)
        values (${imp.id}, ${grp.id}, 'system', 'flag_possible_duplicate', ${`Same year built, lot size, estimates and city across ${keys.length} addresses`})`;
    }

    // Audit: every automatic fix and every merge decision, attached to the house it affected.
    const audit: Record<string, unknown>[] = [];
    for (const r of raw) {
      const recordId = idByKey.get(r.key ?? `row-${r.row}`) ?? null;
      for (const p of r.problems) {
        audit.push({
          import_id: imp.id, record_id: recordId, actor: "system",
          action: p.severity === "fixed" ? "auto_fix" : p.severity === "invalid" ? "reject_value" : "flag",
          field: p.field, old_value: tx.json((p.from ?? null) as never), new_value: tx.json((p.severity === "fixed" ? p.to ?? null : null) as never),
          reason: `${r.record.record_id} (${r.record.source}, row ${r.row}): ${p.message}`,
        });
      }
    }
    for (const g of golden) {
      if (g.member_ids.length > 1) {
        audit.push({
          import_id: imp.id, record_id: idByKey.get(g.key), actor: "system", action: "merge_duplicates", field: null,
          old_value: tx.json(g.member_ids as never), new_value: null,
          reason: `Same address and state: merged ${g.member_ids.length} records. ${g.merge_notes.join(" | ") || "No disagreements."}`,
        });
      }
    }
    for (const chunk of chunks(audit, 300)) await tx`insert into audit ${tx(chunk, "import_id", "record_id", "actor", "action", "field", "old_value", "new_value", "reason")}`;
    await tx`insert into audit (import_id, actor, action, reason) values (${imp.id}, 'system', ${status === "published" ? "publish" : "quarantine"}, ${status === "published" ? `Imported ${filename}` : `Held back: ${reasons.join("; ")}`})`;
    return imp;
  });
}

function chunks<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

// ---------- Imports ----------

export async function listImports(): Promise<ImportRow[]> {
  await ensureSchema();
  return sql()<ImportRow[]>`select * from imports order by id desc`;
}

/** True for a real database id. A URL like /records/abc gives NaN, which must be a "not found", not a crash. */
const validId = (id: number) => Number.isSafeInteger(id) && id > 0;

export async function getImport(id: number): Promise<ImportRow | null> {
  if (!validId(id)) return null;
  await ensureSchema();
  const [imp] = await sql()<ImportRow[]>`select * from imports where id = ${id}`;
  return imp ?? null;
}

/** The trusted dataset is the newest published import. Each import is a full snapshot of the feeds. */
export async function currentImport(): Promise<ImportRow | null> {
  await ensureSchema();
  const [imp] = await sql()<ImportRow[]>`select * from imports where status = 'published' order by id desc limit 1`;
  return imp ?? null;
}

export async function setImportStatus(id: number, status: ImportRow["status"], actor: string, reason: string) {
  await ensureSchema();
  const imp = await getImport(id);
  if (!imp) throw new Error("Import not found");
  await sql().begin(async (tx) => {
    await tx`update imports set status = ${status}, status_reason = ${reason || null} where id = ${id}`;
    await tx`insert into audit (import_id, actor, action, old_value, new_value, reason)
      values (${id}, ${actor}, 'import_status', ${tx.json(imp.status)}, ${tx.json(status)}, ${reason || null})`;
  });
}

// ---------- Records ----------

export interface LiveCounts { ready: number; needs_review: number; approved: number; rejected: number; merged: number; pending_groups: number; trusted: number; total: number }

export async function liveCounts(importId: number): Promise<LiveCounts> {
  await ensureSchema();
  const rows = await sql().unsafe<{ state: RecordState; n: number }[]>(
    `select ${STATE_SQL} as state, count(*)::int as n from records r left join dup_groups g on g.id = r.group_id where r.import_id = $1 group by 1`, [importId]);
  const c: LiveCounts = { ready: 0, needs_review: 0, approved: 0, rejected: 0, merged: 0, pending_groups: 0, trusted: 0, total: 0 };
  for (const r of rows) { c[r.state] = r.n; c.total += r.n; }
  const [g] = await sql()<{ n: number }[]>`select count(*)::int as n from dup_groups where import_id = ${importId} and decision = 'pending'`;
  c.pending_groups = g.n;
  c.trusted = c.ready + c.approved;
  return c;
}

export async function listRecords(importId: number, state?: RecordState): Promise<RecordRow[]> {
  await ensureSchema();
  const rows = await sql().unsafe<RecordRow[]>(
    `select r.*, g.decision as group_decision, ${STATE_SQL} as state
     from records r left join dup_groups g on g.id = r.group_id
     where r.import_id = $1 order by r.data->>'city', r.data->>'address'`, [importId]);
  return state ? rows.filter((r) => r.state === state) : rows;
}

export async function getRecord(id: number) {
  if (!validId(id)) return null;
  await ensureSchema();
  const db = sql();
  const [rec] = await db.unsafe<RecordRow[]>(
    `select r.*, g.decision as group_decision, ${STATE_SQL} as state from records r left join dup_groups g on g.id = r.group_id where r.id = $1`, [id]);
  if (!rec) return null;
  const raw = await db<{ row_num: number; raw: Record<string, string>; cleaned: CleanRecord; problems: Problem[] }[]>`
    select row_num, raw, cleaned, problems from raw_records
    where import_id = ${rec.import_id} and cleaned->>'record_id' in ${db(rec.member_ids)} order by row_num`;
  const history = await db<AuditRow[]>`select * from audit where record_id = ${id} order by at desc, id desc`;
  return { rec, raw, history };
}

export interface AuditRow { id: number; at: Date; actor: string; action: string; field: string | null; old_value: unknown; new_value: unknown; reason: string | null; record_id: number | null; group_id: number | null; import_id: number | null }

export async function recentAudit(importId: number, limit = 15): Promise<AuditRow[]> {
  await ensureSchema();
  return sql()<AuditRow[]>`select * from audit where import_id = ${importId} and actor <> 'system' order by at desc, id desc limit ${limit}`;
}

/** A reviewer edits one field. The value passes the same validation as an import. */
export async function editField(recordId: number, field: keyof CleanRecord, input: string, actor: string, reason: string) {
  if (!FIELDS.includes(field)) throw new Error("Unknown field");
  if (!reason.trim()) return { error: "Say why you are changing it, so the change can be explained later." };
  const found = await getRecord(recordId);
  if (!found) throw new Error("Record not found");
  const { rec } = found;
  const { value, error } = validateField(field, input, { state: field === "zip" ? rec.data.state : undefined });
  if (error) return { error };

  const data = { ...rec.data, [field]: value };
  const provenance = { ...rec.provenance, [field]: { value, source: "Human review", record_id: actor, reason } };
  const open = rec.open_problems.filter((p) => p.field !== field && !(field === "list_price" && p.code === "price_conflict"));
  await sql().begin(async (tx) => {
    await tx`update records set data = ${tx.json(data as never)}, provenance = ${tx.json(provenance as never)},
      open_problems = ${tx.json(open as never)}, updated_at = now() where id = ${recordId}`;
    await tx`insert into audit (import_id, record_id, actor, action, field, old_value, new_value, reason)
      values (${rec.import_id}, ${recordId}, ${actor}, 'edit', ${field}, ${tx.json((rec.data[field as keyof typeof rec.data] ?? null) as never)}, ${tx.json((value ?? null) as never)}, ${reason})`;
  });
  return { error: null };
}

export async function decideRecord(recordId: number, decision: "approved" | "rejected" | "none", actor: string, reason: string) {
  const found = await getRecord(recordId);
  if (!found) throw new Error("Record not found");
  if (decision === "rejected" && !reason.trim()) return { error: "Say why you are rejecting this record." };
  await sql().begin(async (tx) => {
    await tx`update records set decision = ${decision}, updated_at = now() where id = ${recordId}`;
    await tx`insert into audit (import_id, record_id, actor, action, old_value, new_value, reason)
      values (${found.rec.import_id}, ${recordId}, ${actor}, ${decision === "none" ? "reopen" : decision === "approved" ? "approve" : "reject"},
      ${tx.json(found.rec.decision)}, ${tx.json(decision)},
      ${reason || (decision === "approved" ? `Approved with ${found.rec.open_problems.length} open problem(s) accepted as-is` : null)})`;
  });
  return { error: null };
}

// ---------- Possible-duplicate groups ----------

export async function listGroups(importId: number, onlyPending = true) {
  await ensureSchema();
  const groups = await sql()<{ id: number; decision: string; kept_record_id: number | null }[]>`
    select * from dup_groups where import_id = ${importId} ${onlyPending ? sql()`and decision = 'pending'` : sql()``} order by id`;
  if (!groups.length) return [];
  const members = await sql().unsafe<RecordRow[]>(
    `select r.*, g.decision as group_decision, ${STATE_SQL} as state from records r join dup_groups g on g.id = r.group_id where r.import_id = $1 order by r.id`, [importId]);
  return groups.map((g) => ({ ...g, members: members.filter((m) => m.group_id === g.id) }));
}

export async function getGroup(id: number) {
  if (!validId(id)) return null;
  await ensureSchema();
  const db = sql();
  const [group] = await db<{ id: number; import_id: number; decision: string; kept_record_id: number | null }[]>`select * from dup_groups where id = ${id}`;
  if (!group) return null;
  const members = await db.unsafe<RecordRow[]>(
    `select r.*, g.decision as group_decision, ${STATE_SQL} as state from records r join dup_groups g on g.id = r.group_id where r.group_id = $1 order by r.id`, [id]);
  const history = await db<AuditRow[]>`select * from audit where group_id = ${id} order by at desc, id desc`;
  return { group, members, history };
}

/** Human confirms the addresses are one house: merge all their source rows with the normal trust rules. */
export async function mergeDuplicateGroup(groupId: number, actor: string, reason: string) {
  if (!reason.trim()) return { error: "Say why these are the same house." };
  const found = await getGroup(groupId);
  if (!found) throw new Error("Group not found");
  if (found.group.decision !== "pending") return { error: "This group was already decided." };
  const db = sql();
  const ids = found.members.flatMap((m) => m.member_ids);
  const rawRows = await db<{ row_num: number; cleaned: CleanRecord; problems: Problem[]; dedupe_key: string }[]>`
    select row_num, cleaned, problems, dedupe_key from raw_records
    where import_id = ${found.group.import_id} and cleaned->>'record_id' in ${db(ids)}`;
  const merged = mergeGroup(rawRows.map<RawResult>((r) => ({ record: r.cleaned, problems: r.problems, row: r.row_num, key: r.dedupe_key })));
  const winnerId = merged.provenance.address?.record_id;
  const keeper = found.members.find((m) => m.member_ids.includes(winnerId)) ?? found.members[0];
  const others = found.members.filter((m) => m.id !== keeper.id);
  const addresses = found.members.map((m) => m.data.address).join(", ");

  await db.begin(async (tx) => {
    await tx`update records set data = ${tx.json(merged.data as never)}, provenance = ${tx.json(merged.provenance as never)},
      member_ids = ${tx.json(merged.member_ids as never)}, open_problems = ${tx.json(merged.open_problems as never)},
      merge_notes = ${tx.json(merged.merge_notes as never)}, updated_at = now() where id = ${keeper.id}`;
    for (const o of others) {
      await tx`update records set decision = 'merged_away', merged_into = ${keeper.id}, updated_at = now() where id = ${o.id}`;
      await tx`insert into audit (import_id, record_id, group_id, actor, action, new_value, reason)
        values (${found.group.import_id}, ${o.id}, ${groupId}, ${actor}, 'merged_into', ${tx.json(keeper.id)}, ${reason})`;
    }
    await tx`update dup_groups set decision = 'merged', kept_record_id = ${keeper.id} where id = ${groupId}`;
    await tx`insert into audit (import_id, record_id, group_id, actor, action, old_value, new_value, reason)
      values (${found.group.import_id}, ${keeper.id}, ${groupId}, ${actor}, 'merge_group', ${tx.json(addresses)},
      ${tx.json(merged.data.address)}, ${`${reason}. Kept ${merged.data.address} (${merged.provenance.address?.source}). ${merged.merge_notes.join(" | ")}`})`;
  });
  return { error: null };
}

export async function keepGroupSeparate(groupId: number, actor: string, reason: string) {
  if (!reason.trim()) return { error: "Say why these are different houses." };
  const found = await getGroup(groupId);
  if (!found) throw new Error("Group not found");
  if (found.group.decision !== "pending") return { error: "This group was already decided." };
  await sql().begin(async (tx) => {
    await tx`update dup_groups set decision = 'separate' where id = ${groupId}`;
    await tx`insert into audit (import_id, group_id, actor, action, reason) values (${found.group.import_id}, ${groupId}, ${actor}, 'keep_separate', ${reason})`;
    for (const m of found.members) {
      await tx`insert into audit (import_id, record_id, group_id, actor, action, reason) values (${found.group.import_id}, ${m.id}, ${groupId}, ${actor}, 'keep_separate', ${reason})`;
    }
  });
  return { error: null };
}

// ---------- Export ----------

export const EXPORT_COLUMNS = ["record_key", ...FIELDS, "state", "sources", "source_record_ids", "reviewed_fields"] as const;

export async function exportCsv(importId: number, includeAll = false): Promise<string> {
  const rows = await listRecords(importId);
  const keep = rows.filter((r) => (includeAll ? r.state !== "merged" : r.state === "ready" || r.state === "approved"));
  const out = keep.map((r) => {
    const o: Record<string, unknown> = { record_key: r.dedupe_key };
    for (const f of FIELDS) o[f] = r.data[f as keyof typeof r.data] ?? "";
    o.state = r.state;
    o.sources = r.data.sources.join("; ");
    o.source_record_ids = r.member_ids.join("; ");
    o.reviewed_fields = Object.entries(r.provenance).filter(([, p]) => p.source === "Human review").map(([f]) => f).join("; ");
    return o;
  });
  return Papa.unparse({ fields: [...EXPORT_COLUMNS], data: out.map((o) => EXPORT_COLUMNS.map((c) => o[c])) });
}

export { label };
