# Bob Task Notes - CoverWell HK

**Project**: CoverWell HK

This file documents two worked examples showing the same engineering workflow: a real problem, a fix, and a verification test. The first change was made with Bob; the second was refined later as an additional reference example. The full raw Bob chat transcript is not included.

---

## One change made with Bob: a release ZIP that cannot leak

**Change:** [`scripts/make-zip.sh`](scripts/make-zip.sh), a script that builds the release ZIP from tracked files and checks it.

### What task did you give Bob? What did a successful result need to do?

I asked Bob to set up this repo from a template and to suggest how to keep it clean for the final ZIP. A successful result had to:

- pack only files that are tracked in git, so local folders and secrets never ship;
- refuse to build when a forbidden path, a template placeholder or a secret-like string is in the ZIP;
- refuse to build from uncommitted changes, because the ZIP is made from the last commit.

### Which suggestion did you use? Point to the changed file and function.

Bob pointed out that `zip -r .` ignores `.gitignore`, so it would have packed the local copy of the project template. It built the ZIP with `git archive` instead. That packs only tracked files from `HEAD`. I used that in `scripts/make-zip.sh`, followed by four checks on the unpacked ZIP: forbidden paths, template placeholders, unfinished sections, and secret-like strings.

### What went wrong or needed refinement? Show what you changed and why.

- **The placeholder check flagged its own patterns.** The script contains the placeholder text it searches for, so it flagged itself. The placeholder and secret checks now skip the script.
- **Files were later removed.** The first version also skipped a rules file and a chat export. I removed both files to simplify the repo, so I removed those exceptions too.
- **The temp folder was blocked in a sandbox.** I changed it to use `$TMPDIR` when it is set.
- **Later refinement:** The last two changes and the rename from `make-submission-zip.sh` were applied afterward. Bob wrote the first version.

### What can the user do now? Give a before-and-after example or compare the result with your target.

| | Before | After |
|---|---|---|
| Build the ZIP | `zip -r .` packs the working folder, including ignored folders | `sh scripts/make-zip.sh` packs tracked files only |
| A secret file is added with `git add -f` | It ships | The build stops and names the file |

### How did you check it? Include expected and actual results for a typical case and an edge case, and note any remaining limitations.

I ran the script in a throwaway git repository on 2026-12-21.

| Case | Expected | Actual |
|---|---|---|
| Typical: clean tree | ZIP built, check passes | Exit 0, `RESULT: OK` |
| Edge: an uncommitted change | Refused | Exit 1, `FAIL: uncommitted changes. git archive packs HEAD only. Commit first.` |
| Edge: `.env.local` added with `git add -f` and committed | Refused | Exit 1, `FAIL: forbidden paths in ZIP: coverwell-hk/.env.local` |
| Edge: `README.md` still has the template's project-name placeholder | Refused | Exit 1, `FAIL: template placeholders found` |

Limitations:

- I did not test the unfinished-section check or the secret-string check in that run.
- The secret check looks for a few common key shapes only. It is not a full scanner.
- A secret that is committed to git stays in the history even after it is removed from the ZIP.

---

## Second worked example: reading benefit tables with narrow cells

**Change:** the policy reader finds benefit tables that have narrow cells. Code: `tableRowAt()` in [`src/documents/clauses.ts`](src/documents/clauses.ts). Test: `reads a table whose cells break a row into many lines` in [`tests/documents.test.ts`](tests/documents.test.ts).

**The problem.** A second mock policy puts each benefit in a narrow table cell, so one row breaks over many short lines. The reader found none of its benefits. A fix had to read the limit, the visits and the "referral required" note for each benefit, keep the exclusions separate, and keep the first sample policy working.

**The fix.** A table row now starts at a benefit name, which can itself be broken over two lines, and ends at the next benefit or after 14 lines.

**What went wrong on the way:**

- **A row swallowed the next section.** In a table with one benefit per line, the last row also took in the "Exclusions" section below it, so hospital care was marked as excluded. A row now stops at a line that looks like a sentence or a heading. A test puts the exclusions far from the start of their section.
- **A heading inside a clause started a new row.** Inside "4.3 Physiotherapy", a line that starts with the word "Physiotherapy" is only text. The code checks the current heading first.
- **Only the name was in Chinese.** The Chinese quote then showed no limit. When one language has numbers and the other has none, both languages now get the whole text.

**Result.** Run `npm test`. The test reads the policy text and checks each value.

| Case | Expected | Actual |
|---|---|---|
| Typical: general practitioner, split over many lines | HK$350 a visit, 30 visits a year, no referral | Same |
| Typical: imaging | HK$10,000 a year, referral and pre-authorisation needed | Same |
| Edge: exclusions at the end of the table | Cosmetic, maternity and eyeglasses excluded, hospital care not | Same |
| Edge: only the name is in Chinese | The Chinese quote still shows "HK$350 per visit" | Same |

Limitations: only two table layouts are tested, and both are our own mock policies. A real insurer's layout can still be misread, which is why the check screen shows the original words.
