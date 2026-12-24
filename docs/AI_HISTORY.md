# AI interaction history (excerpt)

**Tool:** Claude (Anthropic), Opus model, in the Claude app with agent tools (shell, file editing, browser, GitHub and Vercel connectors).

**Why this is an excerpt and not a share link:** I built this project inside a longer Claude conversation that also contains unrelated personal work (job applications, emails, my contact details) and, by mistake, a database password I pasted. So instead of sharing the whole chat, this file contains only the build part.

**What is exact and what is summarized:**
- My messages are copied **word for word** (typos included).
- Claude's replies and actions are **summarized** in brackets.
- When the conversation got long, the app condensed the earlier part. The first part of the build (choosing the track, my rule decisions, data profiling, first version of the rules) comes from that condensed record and is marked *[condensed]*.
- Secrets are replaced with `[removed]`.

Start of the 24 hours: **Dec 23, 2026, 3:44 PM PST.** Commit times in the repo match this log.

---

## 1. Starting the challenge *[condensed]*

**Me:** *(pasted the New Western email: "Next step: complete your Github New Western build challenge … reply within 7 days with deployed app, repo, AI history, video")*

**Claude:** [Read the challenge repo (README, the 3 tracks, templates, data files). Asked me four choices.]

**Me (answers to Claude's questions):**
- Track: **3, Messy property data**
- When: **Start now**
- How we work: **Build together, I decide**
- Hosting: **Vercel**

**Claude:** [Profiled `messy-properties.csv` before writing code: 187 rows; 30 addresses with duplicates (97 rows), 13 of them with different prices; 24 record IDs that point to more than one address; 29 groups of different addresses with identical details; 27 city spellings; truncated 4-digit ZIPs and ZIP+4; prices like "$144,000.0", 12, 1200, 9999999; sqft like "2,630 sqft", 120, 45000; 7 date formats. Then asked me to decide the core rules.]

**Me (answers):**
- Duplicates: **same address → auto-merge; same details but different address → human review**
- Conflicts: **trust ranking per source**
- Ambiguous dates: **send to review**
- Database: **Neon Postgres via Vercel**

**Claude:** [Wrote `lib/rules.ts` (clean each row: fixed / rejected / flagged) and `lib/pipeline.ts` (group by address, merge by source trust). First run: 120 unique houses, 67 duplicates merged, 368 auto-fixes, but only 1 house "ready" because the look-alike rule flagged 119 of 120 houses. Asked me to create an empty GitHub repo.]

## 2. The look-alike problem, and the AI going against my rule

**Claude:** [To get more houses "ready", changed look-alikes into a hint that does not need review. Ran it: 61 ready, 59 needs review. Also counted problems per source.]

**Me:** https://github.com/satkynovilgiz/property-data-trust

**Claude:** [Connected the repo. Found that pushing was not allowed yet and told me how to give Claude access. Reported: County Records, the source I ranked most trusted, has the most bad values (34% of rows clean).]

**Claude:** [Wrote 27 tests for the rules and the merge. While re-checking, noticed the "hint" change contradicted my rule (same details, different address → human review). Looked at the actual groups: the sample reuses about 30 house profiles across 120 addresses. Changed it so each look-alike set becomes **one** review decision (merge or keep separate): 29 decisions instead of 119 items. Ready count went back to 1, which is the honest result.]

**Me:** now i connected https://github.com/satkynovilgiz/property-data-trust

**Claude:** [Pushed the first commit. Built the database layer (`lib/db.ts`, `lib/store.ts`): imports, original rows, one trusted record per house with the source of every value, duplicate groups, and an audit table. Added a validator so human edits pass the same rules as imports. Wrote integration tests against an in-memory Postgres: refuse a bad file, import, edit with audit, merge a group, reject, export, quarantine a junk file, roll back.]

## 3. Building the web app

**Claude:** [Built the pages: dashboard (counts, before/after table, quality by source, import history with rollback), review queue (field problems with filters, duplicate groups), house page (fix values, approve/reject, source rows side by side, full history), group page (side-by-side merge), rules page, CSV export. Ran it locally and clicked through it in a headless browser.]

**Bugs found by clicking through, not by tests:**
- The "It is September 4 / It is April 9" buttons for ambiguous dates did not appear. The merge step kept the problem message but dropped the original value. Fixed.
- "Listed date in the future" used UTC, so after 4 PM Pacific the count changed (4 vs 3). Changed to Central time, added a test.
- TypeScript 7 broke the Next.js build. Pinned TypeScript 5.

**Claude:** [Created the Vercel project linked to the repo. Asked me to add the database.]

## 4. Database and deploy

**Me:** *(pasted the Vercel Storage page while creating the database)*

**Claude:** [Told me which options to pick: region Washington D.C. (iad1, same as the app), Better Auth off, Realtime off, Free plan.]

**Me:** *(pasted the "Connect a Project" screen)*

**Claude:** [Told me to connect to all environments with no name prefix, so the variable stays `DATABASE_URL`.]

**Me:** *(pasted the database connection strings: `[removed]`)*

**Claude:** [Warned me not to paste secrets and to reset the password before sharing the chat. Redeployed. Tested the live site in Chrome: loaded the sample, data saved in Neon, review queue shows 29 duplicate groups.]

## 5. Docs

**Claude:** [Drafted the README, decision log and AI log. The system blocked publishing the logs in my voice before I had read them, so Claude marked them as drafts and sent them to me.]

**Me:** *(wrote a first "What I did without AI" as a general essay about my life)*

**Claude:** [Said it was a good piece but answered a different question; the section asks about this project. Listed the facts I could use and asked me to write it in my own words.]

**Me:** *(wrote the project version, now in `AI_LOG.md`)*

**Claude:** [Pointed out two sentences that did not match what happened: I did not create the Vercel project myself, and the rule change was caught by checking against my rule, not by me noticing it. Suggested fixes.]

**Me:** yeah]

**Claude:** [Added my section with the two fixes and pushed.]

**Me:** OK

**Claude:** [Removed the draft notes and pushed both logs.]

**Me:** i wanna create another chat which is i can share i cannot share this cuz i have veything so that'why

**Claude:** [Explained that a new chat would not show how the app was built, so it can't stand in for the history. Wrote this excerpt instead, for me to review before it goes in the repo.]
