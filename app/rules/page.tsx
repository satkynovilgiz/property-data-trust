import { KNOWN_CITIES, PLACEHOLDER_VALUES, RANGES, SOURCE_TRUST, label } from "@/lib/rules";
import { MUST_HAVE, PRICE_DISAGREEMENT } from "@/lib/pipeline";
import { QUARANTINE_REJECTED_SHARE, QUARANTINE_SOURCE_DROP } from "@/lib/store";

// The rules in plain English, generated from the same constants the code uses, so this page cannot drift from reality.
export default function Rules() {
  return (
    <>
      <h1>How the data is cleaned</h1>
      <p className="muted">Generated from the live rule settings. If a rule changes in code, this page changes with it.</p>

      <div className="grid cols-2" style={{ marginTop: 16 }}>
        <div className="card stack">
          <h2>1. Fixed automatically (no human needed)</h2>
          <p>Only changes that cannot alter meaning:</p>
          <ul>
            <li>Casing and extra spaces in address, city, state, type, status</li>
            <li>Street suffixes shortened (Lane → Ln, Street → St, Avenue → Ave…)</li>
            <li>City spellings and aliases (Ft Worth → Fort Worth)</li>
            <li>ZIP+4 trimmed to 5 digits</li>
            <li>$, commas and units removed from numbers (“2,630 sqft” → 2630)</li>
            <li>Dates converted to yyyy-mm-dd when the format is clear</li>
            <li>Source names standardized (county_records → County Records)</li>
          </ul>
        </div>
        <div className="card stack">
          <h2>2. Rejected (value removed, never trusted)</h2>
          <p>A value that is impossible is worse than a missing one. It is set to empty and the reason is kept.</p>
          <ul>
            {Object.entries(RANGES).map(([f, r]) => <li key={f}>{label(f)} outside {r.min.toLocaleString()}–{r.max.toLocaleString()}</li>)}
            <li>Placeholder values: {[...PLACEHOLDER_VALUES].map((v) => v.toLocaleString()).join(", ")}</li>
            <li>ZIP that is not 5 digits, or belongs to another state</li>
            <li>Listed date in the future, or not a real date</li>
          </ul>
        </div>
        <div className="card stack">
          <h2>3. Flagged for a human</h2>
          <ul>
            <li>Missing required value after merging: {MUST_HAVE.map(label).join(", ")}</li>
            <li>Ambiguous dates like 02-04-2026 (could be Feb 4 or Apr 2). We do not guess.</li>
            <li>Valid prices from different sources more than {PRICE_DISAGREEMENT * 100}% apart</li>
            <li>City outside known markets ({KNOWN_CITIES.join(", ")}), unknown property type or status</li>
            <li>Different addresses with identical year built, lot size, estimates and city (possible same house)</li>
          </ul>
        </div>
        <div className="card stack">
          <h2>4. Duplicates and which source wins</h2>
          <p><strong>Same house</strong> = same normalized address + state. These merge automatically. Record IDs are not used: in the sample, one ID points at several different addresses.</p>
          <p><strong>Who wins:</strong> for each field, the first <em>valid</em> value from the most trusted source. A rejected value can never win, even from the top source.</p>
          <ol>{Object.entries(SOURCE_TRUST).sort((a, b) => a[1] - b[1]).map(([s]) => <li key={s}>{s}</li>)}</ol>
          <p>If the top source has no value, the next source fills the gap, so a duplicate often fixes a missing field.</p>
        </div>
        <div className="card stack">
          <h2>5. Protecting good data from a bad import</h2>
          <ul>
            <li>Missing required columns → the whole file is refused; nothing is saved.</li>
            <li>More than {QUARANTINE_REJECTED_SHARE * 100}% of rows with rejected values, or a source dropping {QUARANTINE_SOURCE_DROP}+ quality points → the import is held back (quarantined). It can be reviewed, but it does not replace the trusted data until a person publishes it.</li>
            <li>Every import is stored separately. Rolling one back makes the previous import current again. Nothing is overwritten.</li>
          </ul>
        </div>
        <div className="card stack">
          <h2>6. The quality score</h2>
          <p><strong>Quality score</strong> = houses ready to use with no human decision left ÷ unique houses. It is saved with every import so a manager can track it week to week.</p>
          <p><strong>Source quality</strong> = share of a source&apos;s rows with no missing or rejected values. The dashboard shows the change since the last import, so you can see whether a feed is getting better or worse.</p>
        </div>
      </div>
    </>
  );
}
