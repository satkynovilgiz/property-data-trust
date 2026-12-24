import Link from "next/link";
import { notFound } from "next/navigation";
import { decideGroup } from "@/app/actions";
import { getGroup } from "@/lib/store";
import { FIELDS, label } from "@/lib/rules";
import { STATE_LABEL, fmt, when } from "@/lib/labels";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; err?: string }> };

export default async function GroupPage({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  const found = await getGroup(Number(id));
  if (!found) notFound();
  const { group, members, history } = found;

  return (
    <>
      <Flash msg={sp.msg} err={sp.err} />
      <p className="small"><Link href={`/review?import=${group.import_id}&tab=groups`}>← Back to possible duplicates</Link></p>
      <h1>Possible duplicate: group #{group.id} <span className={`badge ${group.decision}`}>{group.decision}</span></h1>
      <p className="muted">{members.length} different addresses with identical physical details. Highlighted rows are where they differ.</p>

      {group.decision === "pending" ? (
        <div className="card">
          <div className="grid cols-2">
            <form action={decideGroup} className="stack">
              <input type="hidden" name="id" value={group.id} /><input type="hidden" name="choice" value="merge" />
              <h3>Same house: merge</h3>
              <p className="small muted">All source rows are merged with the normal trust rules. The address from the most trusted source is kept; the others are marked as merged into it.</p>
              <div className="inline row"><input name="reason" placeholder="Why are these the same house?" required style={{ flex: 1 }} /><SubmitButton className="btn primary">Merge</SubmitButton></div>
            </form>
            <form action={decideGroup} className="stack">
              <input type="hidden" name="id" value={group.id} /><input type="hidden" name="choice" value="separate" />
              <h3>Different houses: keep separate</h3>
              <p className="small muted">Each address stays its own house. They leave the duplicate queue but keep any field problems they have.</p>
              <div className="inline row"><input name="reason" placeholder="Why are these different?" required style={{ flex: 1 }} /><SubmitButton className="btn">Keep separate</SubmitButton></div>
            </form>
          </div>
        </div>
      ) : (
        <div className="banner ok">Decided: {group.decision === "merged" ? <>merged into <Link href={`/records/${group.kept_record_id}`}>house #{group.kept_record_id}</Link></> : "kept as separate houses"}.</div>
      )}

      <div className="card">
        <h2>Side by side</h2>
        <div className="scroll">
          <table>
            <thead>
              <tr><th>Field</th>{members.map((m) => <th key={m.id}><Link href={`/records/${m.id}`}>House #{m.id}</Link><div style={{ textTransform: "none", fontWeight: 400 }}><span className={`badge ${m.state}`}>{STATE_LABEL[m.state]}</span></div></th>)}</tr>
            </thead>
            <tbody>
              {FIELDS.map((f) => {
                const vals = members.map((m) => (m.data as Record<string, unknown>)[f]);
                const differ = new Set(vals.map((v) => String(v ?? ""))).size > 1;
                return <tr key={f} className={differ ? "diff" : ""}><td>{label(f)}</td>{members.map((m, i) => <td key={m.id}>{fmt(f, vals[i])}</td>)}</tr>;
              })}
              <tr><td>Sources</td>{members.map((m) => <td key={m.id} className="small">{m.data.sources.join(", ")}</td>)}</tr>
              <tr><td>Source records</td>{members.map((m) => <td key={m.id} className="small">{m.member_ids.join(", ")}</td>)}</tr>
              <tr><td>Open problems</td>{members.map((m) => <td key={m.id} className="small">{m.open_problems.length || "none"}</td>)}</tr>
            </tbody>
          </table>
        </div>
      </div>

      {history.length > 0 && (
        <div className="card">
          <h2>History</h2>
          <ul className="timeline">
            {history.filter((a) => a.record_id === null || a.action !== "keep_separate").map((a) => (
              <li key={a.id}><span className={`badge ${a.actor === "system" ? "" : "human"}`}>{a.actor}</span> <strong>{a.action.replace(/_/g, " ")}</strong>{a.reason && <div className="small muted">{a.reason}</div>}<div className="small muted">{when(a.at)}</div></li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
