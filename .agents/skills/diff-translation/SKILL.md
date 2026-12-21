---
name: diff-translation
description: Synchronize this structured Astro mirror with the official deepseek-ai/deepseek-harness Chinese and English documentation. Use for upstream drift, immutable source refreshes, projection reconciliation, evidence, recovery, and result generation. Full syncs include incremental translation, locale checks, automatic main publication, Vercel Production validation and IndexNow notification. Also use to resume or audit local translations.
---

# DeepSeek Harness source synchronization

Discovery, pairing, and promotion cover locked official Simplified Chinese and
English sources only. Local translations derive from the reconciled projection.
For a full sync, continue through step 9 automatically. A resumed full sync
retains that scope. For standalone translation or audit work, use step 6 on
the locked inputs without upstream discovery. Respect narrower requests such
as checking only, local verification, source-only or no publication.

## Invariants

- The only upstream is `https://github.com/deepseek-ai/deepseek-harness`.
- Resolve `master` to a full commit before reading files. Never synchronize a
  moving raw URL.
- Official Chinese and English Git blobs are source truth. Preserve their bytes
  exactly. Never replace source files with model output or hand edits.
- `config/docs-manifest.json` owns official source identities and pairings.
  Upstream `website/docs.ts` and VitePress controls are frozen discovery inputs,
  not local runtime code.
- `config/content-map.json` owns local Astro page identity. Reconcile new or
  changed segments using source evidence and the existing navigation; record
  every ownership and route decision and fail closed on ambiguity.
- The **standalone desktop download page** (`desktop-download`, all locales
  of `/start/desktop`) alone carries `upstream_diff: "ignore"`. Skip it during
  upstream pairing, drift triage, segment assignment and source-change browser
  sampling. Its empty segment list is intentional. Preserve its navigation,
  SEO, `config/desktop-download.json`, screenshots and reviewed UI translations.
  Never filter upstream paths or titles by the word “desktop”. Official
  desktop documentation, including uninstall instructions, still syncs.
- Every run under `.docs-source/runs/<run-id>/` is immutable. Do not overwrite
  discovery, apply, evidence, verification, or result records.
- Analyze and document catalog/control, license, brand asset, pairing, fallback,
  schema, projector, navigation, SEO, and redirect drift; resolve it autonomously
  where the evidence supports a clear decision.
- Promotion copies only the frozen official `docs/`, license, and brand assets,
  then captures their lock. It never copies upstream VitePress runtime files.
- A source-changing run is incomplete until segment extraction, projection,
  all configured translations, content audit, Astro build, SEO/routes, and browser evidence
  pass against the same input fingerprint.
- Recovery uses `prepare --recovery-run-id`; it reuses the frozen checkout and
  baseline, never refetches different bytes. Chained recovery after apply or
  verification retains the original pre-sync baseline and browser evidence.
  Imported evidence is preserved as inherited evidence; import a new receipt
  bound to the current fingerprint after confirming that the screenshots still
  cover the current rendered inputs, or capture fresh evidence if they do not.
- The user authorized full syncs with verified changes to commit and push
  to `origin/main`, wait for the linked Vercel Production deployment and
  submit IndexNow once. This excludes unrelated changes, direct deployments,
  provider/alias edits, force pushes and other search-engine actions.
  A check, standalone translation, report generation or no-change run ends
  without publication.

Read [catalog-and-source.md](references/catalog-and-source.md) before discovery
or apply, [validation-gates.md](references/validation-gates.md) before formal
verification, and [diff-triage-rules.md](references/diff-triage-rules.md) for
every material source or projection change.

## Workflow

### 0. Trigger gate

For full syncs, inspect the worktree, index, branch and remote before editing.
Start from `main` matching the live `origin/main`. Preserve unrelated work.
Use a clean isolated checkout for the sync when necessary, with the same
verified project linkage. Never discard local work or push pre-existing commits.
If a prior verified run has a publication plan but no receipt, resume step 9
for that run before treating an unchanged upstream as complete.

```bash
python3 .agents/skills/diff-translation/scripts/snapshot_manager.py check \
  --repo-root . --require-update
```

- Exit `0`: upstream commit differs; continue to immutable discovery.
- Exit `20`: no upstream change. For an upstream check, report that fact and
  stop. For a full sync, check translations using step 6 with `--check-only`.
  Resume any unfinished translation work even when the local lock has already
  advanced. For an unfinished material run, continue its evidence and
  verification flow using the original frozen baseline. Do not claim a no-op
  based on the upstream commit alone.
- Any other nonzero exit: stop and preserve the blocker.

### 1. Freeze input

```bash
python3 .agents/skills/diff-translation/scripts/snapshot_manager.py prepare \
  --repo-root . --run-id <YYYY-MM-DD-description>
```

Recovery must reuse frozen input:

```bash
python3 .agents/skills/diff-translation/scripts/snapshot_manager.py prepare \
  --repo-root . --run-id <recovery-run-id> \
  --recovery-run-id <source-run-id>
```

When discovery blocks on a reviewed publication-catalog change, prepare a
candidate `config/docs-manifest.json` against the frozen `website/docs.ts`
outside the active config, record the exact commits, candidate hash, control
paths, pairing-format transition, and added/removed source paths in a
deterministic review JSON, then discover only on a recovery run:

```bash
python3 .agents/skills/diff-translation/scripts/snapshot_manager.py discover \
  --repo-root . --run-id <recovery-run-id> \
  --catalog-review <review.json> --catalog-manifest <candidate-manifest.json>
```

The review must match the frozen checkout exactly; it cannot waive pairing or
missing-current-source failures. Discovery snapshots the reviewed candidate;
apply installs it inside the same rollback transaction as the source files.

### 2. Discover

```bash
python3 .agents/skills/diff-translation/scripts/snapshot_manager.py discover \
  --repo-root . --run-id <run-id>
```

Outcomes are `no_update`, `no_content_update`, `ready`, or `blocked`. A changed
upstream publication control is a catalog review signal; it is never copied
into the local Astro runtime.

### 3. Pair review and triage

Review every changed English/Chinese pair together. For older blob-keyed
records, verify both recorded blob hashes. For section-keyed records, run the
read-only verifier from the clean frozen official checkout on every current
published pair; it checks the official section hashes and structure, while the
upstream lock independently binds the complete source and record Git blobs,
SHA-256 hashes, and lengths. A format transition is blocking review evidence,
not a waiver of either check. Record source risk and every affected local target
page obtained from `content-map.json`. Do not translate or rewrite either locale.

### 4. Transactional source promotion

```bash
python3 .agents/skills/diff-translation/scripts/snapshot_manager.py apply \
  --repo-root . --run-id <run-id>
```

Apply backs up the controlled local files, copies frozen official source bytes,
license, favicon, and wordmark, runs the manifest capture, and rolls back on
failure. Local Astro/projector/config files are not overwritten.

### 5. Projection reconciliation

Run:

```bash
pnpm run content:segments
pnpm exec tsx scripts/report-projection-drift.ts \
  .docs-source/runs/<run-id>/baseline/source-segments.json \
  config/source-segments.json \
  .docs-source/runs/<run-id>/baseline/content-map.json \
  .docs-source/runs/<run-id>/reports/projection-drift.json
```

Review the drift report before changing ownership: ordinal IDs can refer to a
different section after an insertion, even if the ID still exists. Exact-hash
move candidates are evidence, not proof of semantic identity. Compare
the regenerated segment inventory to `content-map.json`. Zero/multiple
selector matches, new/deleted segments, source hash changes, lost one-owner
coverage, exact full-page reproduction, or empty indexable targets block the
run. Reconcile the map with explicit evidence and continue under a recovery run;
never mutate frozen evidence. Ask only when a consequential ambiguity cannot be
resolved from the available sources or the user's instructions.

### 6. Refresh every derived language

After reconciling ownership, navigation and metadata, run this required step
before collecting evidence. Use a single runner. It manages parallel Codex
workers (`TRANSLATION_WORKERS`, default 4).

```bash
pnpm run docs:sync translate
```

- The first pass refreshes the official projected inputs. For every
  `en-US` target in `config/docs-locales.json`, reuse valid dictionary entries
  and send only missing or invalid units to Codex CLI. This consumes Codex
  quota when translation is needed. Apply `config/translation-style.json`
  and the root `AGENTS.md` rules to visible navigation, titles, descriptions,
  body text, link labels and image descriptions.
- The sync runner passes `--upstream-diff` to reuse the download page's
  exclusive dictionary entries without sending them to Codex. Missing or
  invalid entries require separate UI maintenance. Retain the page in locale
  coverage, builds, search, SEO, sitemap, routes and release checks. Review it
  directly when its own UI or shared rendering changes.
- The full projection regenerates `zh-TW` from `zh-CN` with pinned OpenCC
  `s2twp` and Taiwan terminology. It localizes routes and restores protected
  syntax. The English-only Cordis inherited source has a reviewed local
  Chinese translation in `translations/zh-CN.json`. Check its projected
  segments against the source digest in `content-map.json`. Review any drift
  before rebinding it. Preserve both translated routes and the English-only
  official inventory. Then compare each locale's exact page IDs with its own
  source, run `translate:audit` and `content:audit`.
- Review the translated diff in page context across affected languages.
  Check negations, conditions, product terms, code, API identifiers, tables,
  and links. Inspect unchanged-prose warnings and reused keys when a changed
  literal is hidden behind the same placeholder. Fix local dictionaries or
  terminology rules and recheck. Preserve the official bytes.
- For a local audit, run `pnpm run docs:sync translate --check-only`. It
  regenerates local projections and reports gaps without writing dictionaries
  or invoking a model. An incomplete language blocks a full sync even when
  a normal build can omit it.
- On interruption, preserve saved entries in `translations/<locale>.json`.
  Resolve quota, authentication, validation or projection errors and rerun
  the same refresh command. Never publish a partial projection or fill
  missing text with English. Finish dictionary writes before fingerprinting.
  If inputs change after evidence import, follow the recovery procedure.

### 6a. Record page modification dates

For a material sync, finish translation review and the full projection for
every language first. Before building, capturing browser evidence or computing
the verification fingerprint, replace `YYYY-MM-DD` with the actual UTC date
of the page changes and run

```bash
pnpm run sitemap:record YYYY-MM-DD
git diff -- config/page-modifications.json
```

Review new and changed route fingerprints against the projected changes.
Unchanged pages keep their previous dates. Confirm removals against the route
inventory. If editing or translating across UTC dates, record each completed
day's changes after its full projection. Preserve the original modification
date on recovery. A rebuild, deployment or upstream commit alone does not
justify refreshing dates. Never write this ledger during checks, audits,
evidence import or formal verification.

### 7. Build and browser evidence

```bash
pnpm run build
pnpm run preview
```

Inspect each affected route in all available public languages. Cover
desktop/mobile, light/dark, navigation, language switching, outline, search,
Mermaid, code, tables, images, canonical/hreflang, and
responsive overflow. Bind screenshot paths and hashes to source paths and
target routes, then import the evidence:

```bash
python3 .agents/skills/diff-translation/scripts/snapshot_manager.py evidence \
  --repo-root . --run-id <run-id> --type browser \
  --from-file <browser-evidence.json>
```

### 8. Formal verification and result

```bash
python3 .agents/skills/diff-translation/scripts/snapshot_manager.py verify \
  --repo-root . --run-id <run-id>

python3 .agents/skills/diff-translation/scripts/snapshot_manager.py result \
  --repo-root . --run-id <run-id>
```

Formal verification and result generation are single-use and append-only. A
failure stays immutable and continues only through a recovery run.

### 9. Publish a completed full sync

After the verified result, carry out the remaining steps without asking for
another confirmation. Skip publication when there is no material sync diff.
Stage only reviewed changes from this run using explicit paths. Include the
updated dictionaries, manifests, locks, `config/page-modifications.json`
when changed, and required deterministic reports.
Inspect `git diff --cached --stat`, the complete staged diff and any new files.
Check credentials and generated output per root `AGENTS.md`. Fix drift before
re-verifying. Never use blanket staging to include unrelated files.

```bash
git diff --cached --check
python3 .agents/skills/diff-translation/scripts/publish.py --repo-root . --run-id <run-id>
```

The publisher commits the reviewed tree on `main`, pushes the exact SHA and
waits for Vercel Git integration. Only after the production alias, key,
sitemap index, every locale sitemap and every language's canonical start page pass does it invoke
`pnpm run indexnow:submit`. Keep `result` and `verify` independently callable
without publishing. See [validation-gates.md](references/validation-gates.md)
for safe release recovery. Complete pending publication before reporting
a successful full sync.

## Completion response

Report run ID, before/after commits, discovery outcome, changed Chinese/English
source inventory, affected target routes, projection blockers/resolution,
backup/rollback paths, exact validation commands, page/segment/route counts,
SEO and fragment results, browser routes/viewports, result path, and any manual
review blocker. Include per-language reused, pending and remaining unit counts
from the runner, the OpenCC result, and the verified page counts by source.
Report the pushed SHA, remote ref check, Production deployment ID and host,
verified languages, IndexNow HTTP status, URL count and receipt path. Identify
the last successful stage and any pending stage if publication stops.
Distinguish a translation failure from official source coverage. Never equate
a build or IndexNow receipt with search indexing.
