import Link from "next/link";
import { changeImportStatus, loadSample, uploadCsv } from "./actions";
import { currentImport, getImport, listImports, liveCounts, recentAudit, type ImportRow } from "@/lib/store";
import { SOURCE_TRUST } from "@/lib/rules";
import { problemLabel, when } from "@/lib/labels";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";

export const dynamic = "force-dynamic";

type Search = Promise<{ import?: string; msg?: string; err?: string }>;

export default async function Dashboard({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  let imports: ImportRow[];
  try {
    imports = await listImports();
  } catch (e) {
    return <SetupNeeded error={(e as Error).message} />;
  }
  const current = await currentImport();
  const selected = sp.import ? await getImport(Number(sp.import)) : current ?? imports[0] ?? null;

  return (
    <>
      <Flash msg={sp.msg} err={sp.err} />
      <div className="row spread" style={{ marginBottom: 18 }}>
        <div>
          <h1>Dashboard</h1>
          <p className="muted">Import a file, see what was fixed, and work through what still needs a person.</p>
        </div>
        <UploadBox />
      </div>
      {selected ? <ImportView imp={selected} imports={imports} isCurrent={current?.id === selected.id} /> : <FirstRun />}
    </>
  );
}

function UploadBox() {
  return (
    <div className="card" style={{ margin: 0, padding: 14 }}>
      <form action={uploadCsv} className="inline">
        <input type="file" name="file" accept=".csv,text/csv" required aria-label="CSV file" style={{ maxWidth: 230 }} />
        <SubmitButton className="btn primary" pending="Importing…">Import CSV</SubmitButton>
      </form>
      <form action={loadSample} className="inline" style={{ marginTop: 8 }}>
        <span className="small muted">No file handy?</span>
        <SubmitButton className="btn small" pending="Importing…">Load the sample messy file</SubmitButton>
        <a className="small" href="/sample/messy-properties.csv" download>download it</a>
      </form>
    </div>
  );
}

function FirstRun() {
  return (
    <div className="card empty">
      <h2>No imports yet</h2>
      <p>Import a CSV with columns like address, city, state, zip, beds, baths, sqft, list_price, source and listed_date.</p>
      <p>Or load the sample file above to see how it works.</p>
    </div>
  );
}

async function ImportView({ imp, imports, isCurrent }: { imp: ImportRow; imports: ImportRow[]; isCurrent: boolean }) {
  const s = imp.summary;
  const live = await liveCounts(imp.id);
  const activity = await recentAudit(imp.id, 8);
  const prev = imports.find((i) => i.id < imp.id && i.status === "published");
  const decided = live.approved + live.rejected + live.merged;
  const qualityNow = live.total - live.merged - live.rejected > 0 ? Math.round((100 * live.trusted) / (live.total - live.merged - live.rejected)) : 0;
  const codes = [...new Set([...Object.keys(s.problems_before), ...Object.keys(s.problems_after)])]
    .sort((a, b) => (s.problems_before[b] ?? 0) - (s.problems_before[a] ?? 0));

  return (
    <>
      <div className="row spread" style={{ marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>
            {imp.filename} <span className={`badge ${imp.status}`}>{imp.status.replace("_", " ")}</span>{" "}
            {isCurrent && <span className="badge ready">current trusted data</span>}
          </h2>
          <span className="small muted">Import #{imp.id} · {when(imp.created_at)}</span>
        </div>
        <div className="row">
          <a className="btn" href={`/api/export?import=${imp.id}`}>Export trusted CSV</a>
          <a className="btn small" href={`/api/export?import=${imp.id}&all=1`}>Export all with status</a>
        </div>
      </div>

      {imp.status === "quarantined" && (
        <div className="banner warn">
          <strong>Held back, not published.</strong> {imp.status_reason}. The previous trusted data is unchanged.
          You can still review this import. Publish it only if the drop is expected.
          <form action={changeImportStatus} className="inline" style={{ marginTop: 8 }}>
            <input type="hidden" name="id" value={imp.id} /><input type="hidden" name="status" value="published" />
            <input name="reason" placeholder="Why it is OK to publish" required />
            <button className="btn">Publish anyway</button>
          </form>
        </div>
      )}
      {imp.status === "rolled_back" && <div className="banner err"><strong>Rolled back.</strong> {imp.status_reason}. This import is not used for exports or as the current data.</div>}

      <div className="stats">
        <Stat n={s.rows_in} l="rows arrived" />
        <Stat n={s.unique_houses} l={`unique houses (${s.duplicates_merged} duplicates merged)`} />
        <Stat n={s.auto_fixes} l="values fixed automatically" />
        <Stat n={live.needs_review} l={`houses need a decision${live.pending_groups ? ` (${live.pending_groups} duplicate groups)` : ""}`} cls={live.needs_review ? "warn" : "ok"} />
        <Stat n={live.trusted} l="houses trusted now" cls="ok" />
        <Stat n={`${qualityNow}%`} l={`quality score (was ${s.quality_score}% at import)`} cls="hl" />
      </div>

      <div className="card">
        <div className="row spread">
          <div>
            <h2 style={{ margin: 0 }}>Review progress</h2>
            <p className="small muted">{decided} decisions made · {live.needs_review} houses waiting · {live.rejected} rejected · {live.merged} merged into another address</p>
          </div>
          <Link className="btn primary" href={`/review?import=${imp.id}`}>Open review queue →</Link>
        </div>
        <div className="bar ok" style={{ marginTop: 10 }}><span style={{ width: `${Math.round((100 * (live.total - live.needs_review)) / Math.max(1, live.total))}%` }} /></div>
      </div>

      <div className="grid cols-2">
        <div className="card">
          <h2>What we found: before and after</h2>
          <p className="small muted">Before = rows in the file with the problem. After = houses still open once automatic fixes and duplicate merges ran. Missing values are often filled from a duplicate.</p>
          <div className="scroll">
            <table>
              <thead><tr><th>Problem</th><th className="num">Before</th><th className="num">After</th></tr></thead>
              <tbody>
                <tr><td>Values auto-fixed (formatting, casing, ZIP+4, city spelling)</td><td className="num">{s.auto_fixes}</td><td className="num"><span className="badge fixed">fixed</span></td></tr>
                <tr><td>Duplicate rows for the same address</td><td className="num">{s.duplicates_merged}</td><td className="num"><span className="badge fixed">merged</span></td></tr>
                {codes.map((c) => (
                  <tr key={c}><td>{problemLabel(c)}</td><td className="num">{s.problems_before[c] ?? 0}</td><td className="num">{s.problems_after[c] ?? 0}</td></tr>
                ))}
                <tr><td>Different addresses with identical details (possible same house)</td><td className="num">—</td><td className="num">{s.houses_in_duplicate_groups} in {s.duplicate_groups} groups</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <h2>Data quality by source</h2>
          <p className="small muted">Share of a source&apos;s rows with no missing or rejected values. Use it to push back on the worst feed. Trust rank decides which valid value wins when sources disagree.</p>
          <div className="scroll">
            <table>
              <thead><tr><th>Source</th><th className="num hide-sm">Trust</th><th className="num">Rows</th><th>Quality</th><th className="num">vs last</th></tr></thead>
              <tbody>
                {Object.entries(s.by_source).sort((a, b) => (SOURCE_TRUST[a[0]] ?? 9) - (SOURCE_TRUST[b[0]] ?? 9)).map(([src, v]) => {
                  const before = prev?.summary.by_source[src]?.quality;
                  const delta = before === undefined ? null : v.quality - before;
                  return (
                    <tr key={src}>
                      <td>{src}</td>
                      <td className="num hide-sm">#{SOURCE_TRUST[src] ?? "?"}</td>
                      <td className="num">{v.rows}</td>
                      <td><div className="row" style={{ gap: 8, flexWrap: "nowrap" }}><div className={`bar ${v.quality >= 70 ? "ok" : v.quality >= 45 ? "warn" : "bad"}`} style={{ flex: 1 }}><span style={{ width: `${v.quality}%` }} /></div><span>{v.quality}%</span></div></td>
                      <td className="num">{delta === null ? <span className="muted">—</span> : <span className={delta >= 0 ? "up" : "down"}>{delta >= 0 ? "▲" : "▼"} {Math.abs(delta)}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="grid cols-2">
        <div className="card">
          <h2>Import history</h2>
          <div className="scroll">
            <table>
              <thead><tr><th>#</th><th>File</th><th className="hide-sm">When</th><th className="num">Score</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {imports.map((i) => (
                  <tr key={i.id} style={i.id === imp.id ? { background: "var(--accent-soft)" } : undefined}>
                    <td>{i.id}</td>
                    <td><Link href={`/?import=${i.id}`}>{i.filename}</Link><div className="small muted">{i.summary.rows_in} rows</div></td>
                    <td className="hide-sm small">{when(i.created_at)}</td>
                    <td className="num">{i.summary.quality_score}%</td>
                    <td><span className={`badge ${i.status}`}>{i.status.replace("_", " ")}</span></td>
                    <td>
                      <form action={changeImportStatus}>
                        <input type="hidden" name="id" value={i.id} />
                        {i.status === "published"
                          ? <><input type="hidden" name="status" value="rolled_back" /><button className="btn small bad">Roll back</button></>
                          : <><input type="hidden" name="status" value="published" /><button className="btn small">{i.status === "rolled_back" ? "Restore" : "Publish"}</button></>}
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ marginTop: 8 }}>The newest published import is the trusted data. Rolling one back makes the previous one current again; nothing is deleted.</p>
        </div>

        <div className="card">
          <h2>Recent human decisions</h2>
          {activity.length === 0 ? <p className="muted">No one has reviewed this import yet.</p> : (
            <ul className="timeline">
              {activity.map((a) => (
                <li key={a.id}>
                  <strong>{a.actor}</strong> {a.action.replace(/_/g, " ")}{a.field ? <> <code>{a.field}</code></> : null}
                  {a.record_id ? <> on <Link href={`/records/${a.record_id}`}>house #{a.record_id}</Link></> : a.group_id ? <> on <Link href={`/groups/${a.group_id}`}>group #{a.group_id}</Link></> : null}
                  {a.reason ? <div className="small muted">“{a.reason}”</div> : null}
                  <div className="small muted">{when(a.at)}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}

function Stat({ n, l, cls = "" }: { n: number | string; l: string; cls?: string }) {
  return <div className={`stat ${cls}`}><div className="n">{n}</div><div className="l">{l}</div></div>;
}

function SetupNeeded({ error }: { error: string }) {
  return (
    <div className="card">
      <h1>Database not connected</h1>
      <p className="muted">{error}</p>
      <p>In Vercel, open the project → Storage → add Neon Postgres, then redeploy. Locally, run <code>npm run db:local</code> and <code>npm run dev</code>.</p>
    </div>
  );
}
