# Decision Log

## The user and the problem, in my own words

The user is a data or operations manager at a property company. Listings come in from five sources, and they disagree. Today every team keeps its own spreadsheet and meetings start with "whose number is right?". Success means: import a file, see in one screen what arrived, what was fixed automatically, and what still needs a person. Then work a short queue and export data everyone can trust, with every value able to explain where it came from.

## Five decisions I made

1. **Decision (product): fix only what cannot change meaning; reject impossible values; flag what needs judgment.**
   **Options:** fix everything with best guesses / reject whole rows / three levels per value.
   **Why:** A missing ZIP and a $12 price are different problems. Formatting (casing, "$144,000.0", "2,630 sqft", ZIP+4, "Ft Worth") is fixed silently and logged. Impossible values ($12, 45,000 sq ft, 9,999,999, truncated ZIPs, future dates) are removed, because a wrong number is worse than an empty one. Missing values, ambiguous dates and price conflicts go to a human. Ambiguous dates like `02-04-2026` are never guessed: 39 rows had them, and a wrong guess would silently corrupt "days on market".

2. **Decision (product): same address + state = same house, merged automatically. Same details but a different address = a human decides.**
   **Options:** match on record ID / fuzzy address matching / exact normalized address / attribute matching.
   **Why:** Record IDs are unreliable: in the sample, 24 IDs point to more than one address. Normalized address + state is a rule anyone can explain. Different addresses with identical year built, lot size, ARV, repair and rent estimates are almost certainly the same house typed differently, but merging them without a person is too risky. Instead of flagging every house, each look-alike set becomes **one group decision** (merge or keep separate). This turned 119 review items into 29 decisions.

3. **Decision (product): when sources disagree, the most trusted source wins, field by field, but only with a valid value.**
   **Options:** newest value wins / majority vote / trust ranking.
   **Why:** The ranking is County Records > Partner Feed > Agent Spreadsheet > Legacy System > Manual Entry. A rejected value can never win, even from County, and a lower source fills a gap when the top one is empty. Every field stores which record and source it came from and why. Valid prices more than 10% apart still go to review, because price is the field people argue about. The data showed something I did not expect: **County Records has the worst quality (34% of rows clean)**, so the dashboard shows quality per source next to the trust rank, so a manager can see when the ranking needs to change.

4. **Decision (technical): every import is an isolated snapshot; the newest *published* import is the trusted data.**
   **Options:** merge each new file into one master table / one snapshot per import.
   **Why:** This is how a bad import cannot corrupt good data. A file with missing required columns is refused and nothing is saved. A file where more than 40% of rows have rejected values, or where a source drops 25+ quality points, is **quarantined**: it can be reviewed, but it does not replace the current data until a person publishes it. Rolling back an import makes the previous one current again. Nothing is deleted or overwritten.

5. **Decision (hosting): Next.js on Vercel, with Neon Postgres added through Vercel Storage.**
   **Options:** SQLite on a VM / Supabase / Neon via Vercel.
   **Why:** One platform for the app, environment variables and the database, and deploys on every push to GitHub. Postgres gives real transactions, so an import or a merge either happens completely or not at all. The schema is created on first request, so a fresh database needs no manual setup. Locally and in tests the same SQL runs on PGlite (Postgres in WebAssembly), so the tests hit real SQL without a server to install.

**Quality score.** A manager needs one number to track week to week: **% of unique houses ready to use with no human decision left**. It is saved with every import. Per source, the score is the share of rows with no missing or rejected values, shown with the change since the last import.

## Assumptions

- Each file is a full snapshot of all feeds, not a partial update. If files were partial updates, imports would need to merge into one master table instead of replacing it.
- The five markets in the sample (Atlanta, Dallas, Fort Worth, Houston, Indianapolis, Kansas City, Memphis) are the company's markets. A city outside the list is flagged, not rejected.
- "Today" for future-date checks is Central time, the main market time zone.
- One reviewer at a time. There are no logins; the reviewer types a name, which is stored with every decision.
- The sample file reuses about 30 house profiles across 120 addresses. That is why the quality score at import is low (1%): almost every house is in a look-alike group. I treated that as a real finding to surface, not something to hide.

## What I cut

- Logins and roles. A name on each decision is enough to show auditability. Real use needs accounts.
- Editable rules in the UI. The Rules page is generated from the same constants the code uses, so it cannot drift, but changing a rule still needs a code change.
- Fuzzy address matching ("123 Main St" vs "123 Main Street Apt 2") and AI-suggested matches. The exact rule plus look-alike groups covers the sample, and a wrong auto-merge is expensive.
- Bulk actions in the queue. Each decision needs a reason, so bulk approval would make the audit trail weaker.

## What broke

- **Look-alike rule flagged 119 of 120 houses.** My first version put a "possible duplicate" problem on each house, so almost nothing was ready. I checked the groups: the sample has 29 sets of different addresses with identical details. I changed it to one group decision per set instead of 119 separate items.
- **Ambiguous-date buttons were missing.** Clicking through in a browser showed the "It is September 4 / April 9" choice did not appear. The merge step copied the problem message but dropped the original value. Fixed and covered by the store test.
- **"Future date" was wrong after 4 PM Pacific.** The check used UTC, which was already tomorrow. Now it uses Central time, with a test.
- **Build failed type checks.** TypeScript 7 does not work with the Next.js 15 build. I pinned TypeScript 5.

## Hosting and cost

Vercel Hobby (free) for the app; Neon Postgres free tier (0.5 GB) through Vercel Storage. At this scale: **$0/month**. One import of 187 rows stores about 600 rows across tables. What breaks first with 1,000 users: there is no login, so anyone can edit anything, and two reviewers editing the same house means the last save wins. After that, very large files: imports run inside one server request (10 MB limit, function timeout), so files with hundreds of thousands of rows need a background job. Vercel Hobby is also non-commercial, so real use would need Vercel Pro ($20/user/month) and a paid Neon plan (~$19/month).

## If I had one more week

1. **Logins and record locking.** Required before more than one person reviews. Today's biggest risk.
2. **Merge new imports into one master record per house**, keeping human decisions from earlier imports, so reviewers never re-decide the same house each week.
3. **Rules editable by a non-engineer** (trust order per field, price conflict %, quarantine limits), with each rule change logged in the audit trail.
