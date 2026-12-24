import Link from "next/link";
import { currentImport, getImport, listGroups, listImports, listRecords } from "@/lib/store";
import { fmt, problemLabel } from "@/lib/labels";
import { Flash } from "@/components/Flash";

export const dynamic = "force-dynamic";

type Search = Promise<{ import?: string; tab?: string; problem?: string; msg?: string; err?: string }>;

export default async function Review({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const imp = sp.import ? await getImport(Number(sp.import)) : (await currentImport()) ?? (await listImports())[0];
  if (!imp) return <div className="card empty"><h2>Nothing to review</h2><p><Link href="/">Import a file first.</Link></p></div>;

  const tab = sp.tab === "groups" ? "groups" : "fields";
  const [records, groups] = await Promise.all([listRecords(imp.id, "needs_review"), listGroups(imp.id)]);
  const fieldRecords = records.filter((r) => r.open_problems.length > 0);
  const codes = new Map<string, number>();
  for (const r of fieldRecords) for (const c of new Set(r.open_problems.map((p) => p.code))) codes.set(c, (codes.get(c) ?? 0) + 1);
  const shown = sp.problem ? fieldRecords.filter((r) => r.open_problems.some((p) => p.code === sp.problem)) : fieldRecords;
  const base = `/review?import=${imp.id}`;
  const back = `${base}&tab=${tab}${sp.problem ? `&problem=${sp.problem}` : ""}`;

  return (
    <>
      <Flash msg={sp.msg} err={sp.err} />
      <h1>Review queue</h1>
      <p className="muted">Import #{imp.id} · {imp.filename}. Each item is a decision the system would not make on its own.</p>

      <div className="tabs" style={{ marginTop: 16 }}>
        <Link href={`${base}&tab=fields`} className={tab === "fields" ? "on" : ""}>Field problems ({fieldRecords.length})</Link>
        <Link href={`${base}&tab=groups`} className={tab === "groups" ? "on" : ""}>Possible duplicates ({groups.length} groups)</Link>
      </div>

      {tab === "fields" ? (
        <>
          <div className="chips" style={{ marginBottom: 14 }}>
            <Link className={`chip ${!sp.problem ? "on" : ""}`} href={`${base}&tab=fields`}>All ({fieldRecords.length})</Link>
            {[...codes.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => (
              <Link key={c} className={`chip ${sp.problem === c ? "on" : ""}`} href={`${base}&tab=fields&problem=${c}`}>{problemLabel(c)} ({n})</Link>
            ))}
          </div>
          {shown.length === 0 ? <div className="card empty"><h2>All clear</h2><p>No houses with open field problems{sp.problem ? " of this type" : ""}.</p></div> : (
            <div className="card" style={{ padding: 0 }}>
              <div className="scroll">
                <table>
                  <thead><tr><th>House</th><th>What needs a decision</th><th className="num hide-sm">Price</th><th className="hide-sm">Sources</th><th></th></tr></thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.id}>
                        <td><Link href={`/records/${r.id}?next=${encodeURIComponent(back)}`}><strong>{r.data.address}</strong></Link><div className="small muted">{r.data.city}, {r.data.state} {r.data.zip ?? ""}</div></td>
                        <td>
                          {r.open_problems.map((p, i) => <div key={i} className="small"><span className={`badge ${p.severity}`}>{problemLabel(p.code)}</span> <span className="muted">{p.message}</span></div>)}
                          {r.group_decision === "pending" && <div className="small"><span className="badge merged">also in a duplicate group</span></div>}
                        </td>
                        <td className="num hide-sm">{fmt("list_price", r.data.list_price)}</td>
                        <td className="hide-sm small">{r.data.sources.join(", ")}</td>
                        <td><Link className="btn small" href={`/records/${r.id}?next=${encodeURIComponent(back)}`}>Review</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : groups.length === 0 ? <div className="card empty"><h2>No open duplicate groups</h2></div> : (
        <>
          <p className="small muted" style={{ marginBottom: 12 }}>These addresses differ, but year built, lot size, ARV, repair and rent estimates and city are identical. Real different houses almost never match on all of these. A person decides: merge into one house, or keep separate.</p>
          {groups.map((g) => (
            <div className="card" key={g.id}>
              <div className="row spread">
                <h3 style={{ margin: 0 }}>Group #{g.id}: {g.members.length} addresses</h3>
                <Link className="btn small primary" href={`/groups/${g.id}`}>Compare side by side</Link>
              </div>
              <div className="scroll" style={{ marginTop: 8 }}>
                <table>
                  <thead><tr><th>Address</th><th className="num">Beds/Baths</th><th className="num">Sq ft</th><th className="num">Price</th><th className="hide-sm">Sources</th></tr></thead>
                  <tbody>
                    {g.members.map((m) => (
                      <tr key={m.id}>
                        <td><Link href={`/records/${m.id}`}>{m.data.address}</Link> <span className="small muted">{m.data.zip ?? ""}</span></td>
                        <td className="num">{fmt("beds", m.data.beds)} / {fmt("baths", m.data.baths)}</td>
                        <td className="num">{fmt("sqft", m.data.sqft)}</td>
                        <td className="num">{fmt("list_price", m.data.list_price)}</td>
                        <td className="hide-sm small">{m.data.sources.join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </>
      )}
    </>
  );
}
