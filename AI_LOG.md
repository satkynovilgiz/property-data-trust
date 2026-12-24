# AI Log

> **Draft written by Claude from our build conversation. Ilgiz: read every line, fix anything that isn't true for you, and rewrite it in your own words before submitting.**

## Tools I used

- **Claude (Anthropic), Opus model, in the Claude app with its agent tools** — the main tool. It read the challenge repo, profiled the messy CSV, wrote the code and tests, ran the app in a headless browser to check it, pushed to GitHub, and created the Vercel project through the Vercel connector. I made the product decisions and reviewed the results.
- No other AI tools.

## Three prompts that mattered

1. **Choosing the track and how we work.** I picked Track 3, asked to start right away, and chose "build together, I decide": the AI proposes, I make the calls. That is why the decision log has my choices, not defaults.
2. **The four core rules.** The AI asked me to decide duplicates, conflicts, dates and the database. I answered: same address → auto-merge; same details but different address → human review; conflicts → trust ranking per source; ambiguous dates → review; Neon Postgres on Vercel. Everything in `lib/rules.ts` and `lib/pipeline.ts` follows these answers.
3. **Profiling before building.** Before writing rules, the AI counted what was actually wrong in the file: 30 duplicate address groups, 13 with price disagreements, 24 IDs reused across addresses, 27 city spellings, 7 date formats, prices like 12 and 9,999,999. The rules and the dashboard rows come from that list, not from guesses.

## Where the AI was wrong

- **It quietly went against my decision.** After the look-alike rule flagged 119 of 120 houses, the AI's first fix was to make look-alikes a "hint" that does not need review. That contradicted my rule ("same details, different address → human review"). It caught this itself when re-checking the decisions, looked at the actual groups (29 sets of identical profiles), and changed it to one review decision per group. The rule now does what I asked, and the queue stays workable.
- **Dropped data in the merge.** The merged record kept the problem message but lost the original raw value, so the "which date is it?" buttons never showed. Unit tests passed; it was found only by clicking through the app in a real browser.
- **Time zone bug.** "Listed date in the future" used UTC. At 4 PM Pacific, UTC is already tomorrow, so the count changed between two runs (4 vs 3). Fixed with Central time and a test.
- **Tool version.** It installed TypeScript 7, which breaks the Next.js 15 build. Pinned to TypeScript 5.

## How I verified the work

- 36 automated tests (`npm test`): every cleaning rule, the merge and trust rules, the field validator for human edits, and an integration test that runs the real SQL on an in-memory Postgres: import → edit → merge a group → reject → export → quarantine a junk file → roll back.
- Numbers checked against the raw file: 187 rows → 120 unique addresses means 67 duplicates merged. One example by hand: 2765 Walnut Dr appears 4 times; County record R0128 wins; the manual-entry price of 1,200 is rejected and 147,000 is kept.
- Full click-through in headless Chrome on desktop and phone sizes: load sample, fix an ambiguous date, approve, merge a group, export.

## What I did without AI

When I started working on Property Data Trust, I wanted to challenge myself not only as a developer but also as an independent thinker. I chose Track 3, Messy Property Data, because I found the problem of turning unreliable information into trustworthy data genuinely interesting.

Although I worked with AI throughout development, I wanted to remain responsible for the important decisions. My approach was simple: AI and I could build together, but the final decisions would be mine.

I independently established several important rules. If two property records had the same address, the system should merge them automatically. However, if their details were identical but their addresses were different, a human should decide. I also decided that more trustworthy sources should take priority when information conflicts and that ambiguous dates should never be guessed.

Beyond these decisions, I personally created the GitHub repository, gave the AI access to it, and set up the Neon PostgreSQL database in Vercel.

One of the most interesting moments happened when AI changed my original duplicate-detection rule. Instead of requiring human review, it treated similar properties as a simple suggestion. It was caught by checking the work against my original rule, and it showed me that AI could produce technically functional solutions while still misunderstanding the actual purpose of a requirement.

Honestly, this experience made me think differently about my future as a software engineer. I realized that being a good developer is not simply about writing hundreds of lines of code. It is also about asking the right questions, understanding problems, questioning results, and taking responsibility for decisions.

I would not fully trust AI with decisions that involve uncertainty, conflicting evidence, or important real-world consequences. In this project, incorrectly merging two different properties could damage the reliability of the entire database.

As a computer science student, I am excited about what artificial intelligence makes possible, but I also want to protect my ability to think independently. I never want to become someone who accepts every AI-generated answer without questioning it.

What makes me proud of Property Data Trust is not just the product itself. It is knowing that my own reasoning, curiosity, and judgment helped shape how the system works. AI assisted me, but I remained responsible for the decisions.

## Full history

The full conversation with Claude is shared here: **[add share link]**. A copy of the key decisions is in this file and in `DECISION_LOG.md`.
