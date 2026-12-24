import Link from "next/link";
import { notFound } from "next/navigation";
import { decide, saveEdit } from "@/app/actions";
import { getRecord } from "@/lib/store";
import { FIELDS, label, parseDate, sourceRank } from "@/lib/rules";
import { STATE_LABEL, fmt, problemLabel, when } from "@/lib/labels";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; err?: string; next?: string }> };

export default async function RecordPage({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  const found = await getRecord(Number(id));
  if (!found) notFound();
  const { rec, history } = found;
  const raw = [...found.raw].sort((a, b) => sourceRank(a.cleaned.source) - sourceRank(b.cleaned.source) || a.row_num - b.row_num);
  const d = rec.data as Record<string, unknown>;
  const queue = sp.next ?? `/review?import=${rec.import_id}`;

  return (
    <>
      <Flash msg={sp.msg} err={sp.err} />
      <p className="small"><Link href={queue}>← Back to review queue</Link></p>
      <div className="row spread" style={{ marginBottom: 16 }}>
        <div>
          <h1>{rec.data.address} <span className={`badge ${rec.state}`}>{STATE_LABEL[rec.state]}</span></h1>
          <p className="muted">{rec.data.city}, {rec.data.state} {rec.data.zip ?? ""} · House #{rec.id} · built from {rec.member_ids.length} source record{rec.member_ids.length > 1 ? "s" : ""} ({rec.member_ids.join(", ")})</p>
          {rec.merged_into && <p>This address was merged into <Link href={`/records/${rec.merged_into}`}>house #{rec.merged_into}</Link>.</p>}
          {rec.group_id && <p className="small">Possible duplicate group: <Link href={`/groups/${rec.group_id}`}>group #{rec.group_id}</Link> <span className={`badge ${rec.group_decision}`}>{rec.group_decision}</span></p>}
        </div>
        <div className="row">
          {rec.decision === "none" ? (
            <>
              <form action={decide} className="inline">
                <input type="hidden" name="id" value={rec.id} /><input type="hidden" name="decision" value="approved" /><input type="hidden" name="next" value={queue} />
                <input name="reason" placeholder={rec.open_problems.length ? "Note (optional)" : "Note (optional)"} style={{ width: 150 }} />
                <SubmitButton className="btn ok">Approve</SubmitButton>
              </form>
              <form action={decide} className="inline">
                <input type="hidden" name="id" value={rec.id} /><input type="hidden" name="decision" value="rejected" /><input type="hidden" name="next" value={queue} />
                <input name="reason" placeholder="Why reject? (required)" required style={{ width: 170 }} />
                <SubmitButton className="btn bad">Reject</SubmitButton>
              </form>
            </>
          ) : rec.decision !== "merged_away" && (
            <form action={decide}>
              <input type="hidden" name="id" value={rec.id} /><input type="hidden" name="decision" value="none" />
              <SubmitButton className="btn">Reopen for review</SubmitButton>
            </form>
          )}
        </div>
      </div>

      {rec.open_problems.length > 0 && rec.decision === "none" && (
        <div className="card">
          <h2>Needs your decision ({rec.open_problems.length})</h2>
          <p className="small muted">Fix a value below, or approve the house as it is. Every save is checked with the same rules as the importer and recorded in the history.</p>
          {rec.open_problems.map((p, i) => {
            const seen = [...new Set(raw.map((r) => r.raw[p.field]).filter((v) => v !== undefined && v !== ""))];
            const date = p.code === "ambiguous_date" && p.from ? parseDate(String(p.from)) : null;
            return (
              <div className="problem" key={i}>
                <div className="row spread"><strong>{problemLabel(p.code)}</strong><span className={`badge ${p.severity}`}>{p.severity === "invalid" ? "value rejected" : "flagged"}</span></div>
                <p className="small muted">{p.message}</p>
                {seen.length > 0 && <p className="small">Values in the source rows: {seen.map((v) => <code key={v} style={{ marginRight: 6 }}>{v}</code>)}</p>}
                {p.code === "price_conflict" && <p className="small">Kept {fmt("list_price", rec.data.list_price)} from {rec.provenance.list_price?.source}. Confirm it or type the right price.</p>}
                {date && date.kind === "ambiguous" && (
                  <div className="row" style={{ marginBottom: 8 }}>
                    {date.options.map((o) => (
                      <form action={saveEdit} key={o}>
                        <input type="hidden" name="id" value={rec.id} /><input type="hidden" name="field" value="listed_date" /><input type="hidden" name="value" value={o} />
                        <input type="hidden" name="reason" value={`Chose ${new Date(o + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })} for "${p.from}"`} />
                        <SubmitButton className="btn small">It is {new Date(o + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}</SubmitButton>
                      </form>
                    ))}
                  </div>
                )}
                {p.field !== "address" && (
                  <form action={saveEdit} className="inline">
                    <input type="hidden" name="id" value={rec.id} /><input type="hidden" name="field" value={p.field} />
                    <input name="value" placeholder={`Correct ${label(p.field).toLowerCase()}`} defaultValue={p.code === "price_conflict" ? String(rec.data.list_price ?? "") : ""} aria-label={label(p.field)} />
                    <input name="reason" placeholder="Why / where did you check?" required />
                    <SubmitButton className="btn primary">Save</SubmitButton>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="grid cols-2">
        <div className="card">
          <h2>Trusted values and where each came from</h2>
          <div className="scroll">
            <table>
              <thead><tr><th>Field</th><th>Value</th><th>Why this value</th></tr></thead>
              <tbody>
                {FIELDS.map((f) => {
                  const pv = rec.provenance[f];
                  return (
                    <tr key={f}>
                      <td>{label(f)}</td>
                      <td><strong>{fmt(f, d[f])}</strong></td>
                      <td className="small">{pv ? <><span className={`badge ${pv.source === "Human review" ? "human" : ""}`}>{pv.source === "Human review" ? `Human: ${pv.record_id}` : `${pv.source} · ${pv.record_id}`}</span> <span className="muted">{pv.reason}</span></> : <span className="muted">No source had a usable value</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rec.decision === "none" && (
            <form action={saveEdit} className="inline" style={{ marginTop: 12 }}>
              <input type="hidden" name="id" value={rec.id} />
              <select name="field" aria-label="Field">{FIELDS.filter((f) => f !== "address").map((f) => <option key={f} value={f}>{label(f)}</option>)}</select>
              <input name="value" placeholder="New value" />
              <input name="reason" placeholder="Reason" required />
              <SubmitButton className="btn">Edit a field</SubmitButton>
            </form>
          )}
        </div>

        <div className="card">
          <h2>History</h2>
          <p className="small muted">Every change: who or what made it, from what, to what, and why.</p>
          <ul className="timeline">
            {history.map((a) => (
              <li key={a.id}>
                <span className={`badge ${a.actor === "system" ? "" : "human"}`}>{a.actor}</span>{" "}
                <strong>{a.action.replace(/_/g, " ")}</strong>{a.field ? <> · <code>{a.field}</code></> : null}
                {a.old_value !== null || a.new_value !== null ? <span className="small"> {a.old_value !== null ? <code>{JSON.stringify(a.old_value)}</code> : "—"} → {a.new_value !== null ? <code>{JSON.stringify(a.new_value)}</code> : "—"}</span> : null}
                {a.reason && <div className="small muted">{a.reason}</div>}
                <div className="small muted">{when(a.at)}</div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="card">
        <h2>Source rows, side by side</h2>
        <p className="small muted">The original values exactly as each source sent them. Most trusted source first.</p>
        <div className="scroll">
          <table>
            <thead>
              <tr><th>Field</th>{raw.map((r) => <th key={r.row_num}>{r.cleaned.record_id}<div style={{ textTransform: "none", fontWeight: 400 }}>{r.cleaned.source} · row {r.row_num}</div></th>)}</tr>
            </thead>
            <tbody>
              {FIELDS.map((f) => {
                const vals = raw.map((r) => r.raw[f] ?? "");
                const differ = new Set(vals.map((v) => v.trim().toLowerCase())).size > 1;
                return (
                  <tr key={f} className={differ ? "diff" : ""}>
                    <td>{label(f)}</td>
                    {raw.map((r) => {
                      const prob = r.problems.find((p) => p.field === f && p.severity !== "fixed");
                      return <td key={r.row_num} className="small">{r.raw[f] || <span className="muted">empty</span>}{prob && <div><span className={`badge ${prob.severity}`}>{problemLabel(prob.code)}</span></div>}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
