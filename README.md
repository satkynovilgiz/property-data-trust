# Property Data Trust

For a property company's data or operations manager: import messy listing data from five sources and get data people can trust, with a record of every fix, every flag and every human decision.

**Live URL:** https://property-data-trust-puce.vercel.app
**Track:** 3. Messy Property Data
**Video walkthrough:** [add link]

## The problem

The same house arrives three times with three prices. Cities are spelled four ways, ZIPs are missing or cut off, and some numbers are typos. Nobody trusts the data, so every team keeps its own copy. This app makes one trusted copy and shows exactly why each value is what it is.

## What I built

1. **Dashboard → Load the sample messy file** (or import any CSV). One screen shows what arrived, how many values were fixed automatically, how many duplicates were merged, what needs a decision, the quality score, problem counts before and after, and quality per source compared with the last import.
2. **Review queue → Field problems.** Filter by problem type (missing beds, ambiguous date, impossible price…). Open a house: one click picks the right date, or type a correct value with a reason. Edits pass the same rules as the importer. Approve or reject.
3. **Review queue → Possible duplicates.** Different addresses with identical details, shown side by side. Merge into one house, or keep them separate.
4. **Every house has a history:** the source rows side by side, which source each value came from, and every change by the system or a person, with old value, new value and reason.
5. **Export trusted CSV**: only houses that are ready or approved. "Export all" adds each house's status.
6. **Import history**: roll back a bad import, or publish a quarantined one.
7. **Rules page**: the rules in plain English, generated from the code's own settings.

## Key decisions

Full reasoning in [DECISION_LOG.md](DECISION_LOG.md). Top three:

- **Fix / reject / flag.** Formatting is fixed automatically. Impossible values ($12, 45,000 sq ft, 9,999,999, truncated ZIPs) are rejected, never kept. Missing values, ambiguous dates (`02-04-2026`) and price conflicts go to a person.
- **Duplicates.** Same normalized address + state merges automatically, field by field, with the most trusted source's *valid* value winning (County > Partner Feed > Agent Spreadsheet > Legacy > Manual). Different addresses with identical details become one human decision per group.
- **Bad imports cannot corrupt good data.** Each import is a separate snapshot. Missing columns → refused. Too many rejected values or a big quality drop → quarantined until a person publishes it. Rollback is one click.

## Architecture

- **Next.js 15** (App Router, server components, server actions), TypeScript, plain CSS. Every page reads the database, so nothing goes stale.
- **Neon Postgres** (added through Vercel Storage), using the `postgres` client. Tables: `imports`, `raw_records` (original rows, untouched), `records` (one trusted record per house, with provenance), `dup_groups`, `audit`. Tables are created on first use.
- **Hosting:** Vercel Hobby + Neon free tier: **$0/month** at this scale.

```
CSV ──▶ lib/rules.ts      clean each row: fixed / rejected / flagged
     ──▶ lib/pipeline.ts  group by address, merge by source trust, find look-alikes, score
     ──▶ lib/store.ts     save in one transaction, audit everything, quarantine check
     ──▶ app/             dashboard, review queue, record + group pages, export
```

## Running locally

Needs Node 20+.

```bash
git clone https://github.com/satkynovilgiz/property-data-trust
cd property-data-trust
npm install
npm run db:local            # local Postgres (PGlite) on port 5432, no install needed
# in a second terminal:
DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres npm run dev
```

Open http://localhost:3000 and click **Load the sample messy file**.

Environment variable: `DATABASE_URL` (or `POSTGRES_URL`). On Vercel, adding Neon in Storage sets it.

## Tests

```bash
npm test
```

GitHub Actions (`.github/workflows/ci.yml`) runs the type check, all tests and a production build on every push and pull request.


37 tests:
- `tests/rules.test.ts`: every cleaning rule: addresses, cities, sources, money and units, impossible and placeholder values, ZIP+4, truncated and wrong-state ZIPs, every date format, ambiguous and future dates, human-edit validation.
- `tests/pipeline.test.ts`: dedupe by address, trust ranking, a rejected value never wins, gaps filled from duplicates, price conflicts, look-alike groups, source quality, header check.
- `tests/store.test.ts`: real SQL against in-memory Postgres: refuse a bad file, import the messy file, edit with audit, refuse a bad edit, merge a group, reject, export, quarantine a junk file, roll back, bad ids in URLs.

## AI usage

See [AI_LOG.md](AI_LOG.md) and the exported conversation linked there.

## Known limitations

- **No logins.** The reviewer types a name and it is stored with each decision. Anyone with the link can edit. If two people edit the same house, the last save wins.
- **Imports don't carry decisions forward.** Each import is a full snapshot, so a new weekly file means reviewing its houses again. The next step is one master record per house.
- **Look-alike matching is exact.** Same city, year built, lot size and estimates. It does not catch "123 Main St" vs "123 Main Street Apt 2".
- **The sample's quality score is low (1% at import).** The sample reuses about 30 house profiles across 120 addresses, so almost every house is in a look-alike group waiting for a decision. That is the honest result of the rule, not a bug.
- **Large files.** Import runs in one request (10 MB limit): fine for thousands of rows, not hundreds of thousands.
- Rules change in code, not in the UI.
