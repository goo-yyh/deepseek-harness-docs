# Validation gates

A material source run is complete only when all gates bind the same immutable
input fingerprint.

## Source

- Official repository, branch, commit, and tree are fully pinned.
- The manifest source count, Guide/Development/Reference inventory, and only
  the official zh-CN/en-US pairs match reviewed upstream publication.
- Every source and pairing record matches locked blobs, hashes, and bytes.
- The English-only inherited Cordis source is explicit.
- Derived locales never alter the locked source tree or official pairings.

## Segment and projection

- Every locked source parses deterministically into title, introduction, and
  complete H2 subtrees; explicit pre-heading anchors stay with their H2.
- Segment selectors and raw/visible hashes match exactly.
- Coverage is 100%, every segment has one primary owner, and no target page
  reproduces one complete official-page segment inventory.
- Every official projection is receipt-bound. After projection, compare the
  configured locale set with `.cache/projected-locales.json` and the run's
  pre-sync locale list. Recovery inherits that list. Each translated prefix,
  source and page ID set must match the configuration and official projection.
- Finish incremental translation before browser evidence. Formal verification
  reruns local validation without calling Codex or writing dictionaries. It
  stores per-language source and page counts in `verification.json`.
- For material changes, run `pnpm run sitemap:record YYYY-MM-DD` after the full
  projection and before capturing evidence. Supply the actual UTC modification
  date and review the changed fingerprints in `config/page-modifications.json`.
  Include this ledger in the verified Git tree. Read-only checks and formal
  verification must preserve it. Changed inputs invalidate earlier evidence.
- New/deleted/ambiguous/orphan segments, empty indexable pages, route collisions,
  and unsupported body text fail closed.

## Build and SEO

- `pnpm test`
- `pnpm exec tsc --noEmit`
- `pnpm run docs:check`
- `pnpm run content:segments`
- `pnpm run content:project`
- `pnpm run translate --check-only`
- `pnpm run translate:audit`
- `pnpm run content:audit`
- `pnpm run check`
- `pnpm run build`
- `pnpm run seo:audit`
- `pnpm run docs:routes`
- Every configured locale must be complete for a full sync. Pending languages remain outside public output during preparation.
- Search, Mermaid, code, images, locale switching, and
  clean URLs work in production preview.
- Every indexable page passes unique title/description, lang, self-canonical,
  reciprocal hreflang across indexable variants, x-default, robots, Open Graph, Twitter, JSON-LD,
  sitemap, robots.txt, redirect, and fragment checks.
- Vercel Analytics is injected once. IndexNow dry-run reads the fresh sitemap
  index, all locale files and the key without sending a notification.

## Browser and immutable verification

Changed routes require local and official evidence at comparable viewports
where an official counterpart exists. Cover all affected public locales,
desktop/mobile, light/dark, navigation, search, outline, content, diagrams,
links, language switching, and accessibility. Formal verification writes once;
failed or stale evidence continues only through recovery.

Import browser evidence with `status: "passed"`, the exact `run_id`, and the
current repository `input_fingerprint` from `snapshot_manager.py fingerprint
--repo-root .`. Each
item in `checks` names a local `route`, `viewport` (`desktop` or `mobile`),
`theme` (`light` or `dark`), nonempty `source_paths`, a `screenshot` path
relative to the run under `evidence/screenshots/`, and its `screenshot_sha256`.
All changed/added sources, both viewports and both themes must be covered.
Capture separate official comparison evidence where an official page exists;
the screenshot hash checks establish artifact integrity, not visual correctness.

## Main, Production and IndexNow

- The formal run binds the input fingerprint, `dist/sitemap.xml` in
  `sitemap_sha256` and each `sitemap-<locale>.xml` in
  `sitemap_children_sha256`. Match all configured locales with exact casing,
  including `zh-CN` and `en-US`. Compare the live index and every child to
  these digests before sending IndexNow. Keep the verified `dist/` and locale
  projection available for publication. A stale verification requires fresh
  evidence through recovery.
- Use the project's existing Git remote and Vercel linkage. The publisher
  checks the reviewed tree and base, pushes without force and confirms
  `origin/main`. It polls for up to 30 minutes for the exact commit, project,
  `main`, Production target, READY state and current www alias.
- A dependency failure, unrelated Git change or unexpected remote head stops
  publication. Resolve the cause before continuing. Once pushed, a failed
  build or stale alias leaves the commit on main. Do not roll it back, create
  a second commit, reassign an alias or send IndexNow to bypass a failed check.
- Under the immutable run, `publication/plan.json` pins the Git base and tree.
  Rerun the publisher with the same run ID to resume after a push, timeout or
  failed live check. It rechecks the remote and deployment before submission.
- `publication/indexnow.json` is the final receipt. A repeat returns it
  without sending again. If only `publication/indexnow-attempt.json` exists,
  determine whether the request was accepted before considering a retry.
  Never delete the marker or start a new run to bypass it. HTTP 200 means
  received and 202 means key validation pending. Neither proves indexing.
