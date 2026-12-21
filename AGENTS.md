# DeepSeek Harness structured documentation rules

This repository publishes a structured Astro documentation site derived from
the official DeepSeek Harness documentation. These instructions apply to the
entire repository. `docs/AGENTS.md` is locked upstream content and is not this
site's maintenance guide.

## Product contract

- The only runtime documentation stack is Astro with Starlight and static
  output. Do not add VitePress back to dependencies, controls, build output, or
  deployment.
- Official Simplified Chinese uses the root and official English uses `/en/`.
  Local translations use the case-sensitive prefixes in `config/docs-locales.json`.
  Keep them separate from the official bilingual source catalog and pairing records.
- Local routes, menus, page boundaries, titles, and relations come from the
  tracked projection manifests, not the official Guide/Development/Reference
  layout.
- Official Chinese and English Markdown remains byte-identical to pinned Git
  blobs. Pages may project complete source segments but must not rewrite,
  summarize, expand, or invent body content.
- Source-derived metadata, indexes, relations, and version facts must be
  reproducible from locked inputs and must not introduce unsupported claims.
- Search indexing is external. A build, sitemap, IndexNow response, or request
  indexing action never proves crawling, indexing, canonical selection, or
  ranking.

## Sources of truth

- `config/upstream-lock.json` pins the official repository commit, Git tree,
  blobs, hashes, byte lengths, controls, assets, and pairing records.
- `config/docs-manifest.json` owns upstream source-page
  identities and Chinese/English source pairing. It does not own local routes.
- `config/source-segments.json` is the deterministic Markdown AST segment
  inventory generated from locked sources.
- `config/content-map.json` owns target pages, neutral routes, segment
  ownership, page kinds, and source relationships.
- `config/navigation.json` owns the seven task-oriented menu groups and order.
- `config/seo-metadata.json` owns Chinese/English titles, descriptions, and
  indexability.
- `config/redirects.json` owns legacy route migration. `vercel.json` must carry
  the exact same one-hop redirects.
- `config/projection-lock.json` binds schemas, projector/framework versions,
  input hashes, and output contracts. `config/projection-state/*.json` binds
  locale target routes to their segment inventories.
- Upstream `website/docs.ts` and VitePress controls are discovery inputs only.
  They are not copied into or executed by the local runtime.

## Official content and segments

- Do not hand-edit locked official Markdown, `.i18n.yaml` pairing records,
  official brand assets, licenses, or upstream locks.
- Every source segment has exactly one primary target-page owner. Other pages
  link to that owner instead of copying the segment.
- Upstream source coverage is 100%. Missing, duplicated, ambiguous, orphaned,
  unowned, or source-hash-mismatched segments fail the build.
- Segment boundaries must retain complete lists, tables, code fences, Mermaid,
  images, controlled HTML, blockquotes, and H2 subtrees. An explicit anchor
  immediately before an H2 belongs to that section.
- The only allowed non-source text is reviewed navigation, SEO metadata,
  breadcrumbs, accessibility labels, 404 text, and other
  UI chrome. Do not generate summaries, advice, examples, FAQ,
  troubleshooting, or filler.
- Preserve licenses and the internal pinned-source bindings used by projection
  and audits. Do not render a global upstream-source attribution block in the
  public documentation UI.
- A target page must not reproduce the exact ordered segment inventory of an
  entire official page.

## Derived translations

- `config/docs-locales.json` defines each derived locale, prefix, and source.
  Generate `/zh-TW` from projected Simplified Chinese with pinned OpenCC
  `s2twp` and the project's Taiwan terminology. Translate all other derived
  locales from projected English using `config/translation-style.json`.
- Run `pnpm run content:project` before `pnpm run translate` to refresh source
  units. The Codex runner saves resumable dictionaries in `translations/<locale>.json`.
  Reproject after translation. Builds consume local inputs without model calls.
- Translate visible text, including navigation, titles, descriptions, link
  labels, and image descriptions. Preserve meaning, Markdown structure, code,
  commands, flags, identifiers, product names, protocol literals, placeholders,
  external URLs, and assets. Localize internal routes to the same owners.
- Review translations in page context. Keep pending languages out of public
  routes, search, language selectors, alternates, and sitemaps. Never substitute
  untranslated pages or silently drop a previously published locale on refresh.

### Translation review

- Use the local [terminology table](config/translation-style.json) for each
  target language. When the sibling `codex_doc_cn` checkout is available, read
  its `AGENTS.md` translation guidance and the common and target sections in
  `.agents/skills/diff-translation/references/locale-style-guide.md` there.
  Consult `review-history.md` next to that guide for known mistakes. Keep this
  site's locked sources, page boundaries and publication rules.
- Distinguish ordinary prose from identifiers. Translate “agent” and “session”
  naturally in instructions. In a `Types:` list, translate the label and keep
  each exported name such as `Agent` or `Session` on its original link. Read
  the restored text around placeholders. A protected `dsh` prefix still allowed
  `dsh-session`, `dsh-scope` and `dsh-client-modules` to lose their suffixes.
  Preserve the full package name, including case and punctuation.
- Compare who performs each action, its conditions, exceptions and effects.
  Check the scope of “only”, “never”, “unless” and “rather than”. For example,
  the scope package is a library primitive outside the Cordis service model.
  Extensions depend on `dsh-agent` events and services independently of the
  loop plugin. LLM history is derived from the log without a separate stored
  copy. Distinguish the service that stops a process from the caller that
  determines the reason.
- For Taiwan Chinese, check ambiguous word boundaries after one OpenCC pass.
  For example, a write-only key is 「金鑰只能寫入，無法讀回」. Check 「唯讀」
  versus 「只讀取」, 「本機」 versus 「當地時間」, and 「和面向」 versus
  「和麵向」. Fix confirmed cases in the source phrase map in
  `scripts/project-astro-docs.ts`. Avoid replacing every occurrence of a
  character or rewriting the generated Markdown.
- Review titles, navigation, instructions, image labels and descriptions
  together. Check that empty heading anchors stay out of translated descriptions
  while the anchors and deep links in the body remain intact. Preserve genuine
  UI literals and code when reviewing unchanged strings.
- Run `pnpm run translate:audit` with projected English available, then reproject,
  audit and inspect rendered pages in each affected locale. Report automated
  coverage separately from the passages reviewed for meaning. Record reusable
  counterexamples in the translation tests when the rule is deterministic.

## Astro and generated output

- Use the exact Astro, Starlight, pnpm, and Node requirements pinned in
  `package.json` and the lockfile. Never use floating framework versions.
- `src/content/docs/`, `public/assets/docs/`, `.astro/`, and `dist/` are
  deterministic generated output. Regenerate them; do not hand-edit or commit
  them.
- Keep indexable content in static semantic HTML. Islands are only for needed
  interaction and may not hide or replace content for crawlers.
- Preserve Mermaid, syntax highlighting, images, anchors, accessible
  desktop/mobile navigation, dark mode, and search in each public locale.
- Vercel Analytics is injected exactly once through
  `src/components/Head.astro`.
- Google AdSense shares the publisher account with `codex_doc_cn`. Keep
  verification independent of ad delivery. Never load Google ads during local
  development, preview, or automated QA. Require both a Vercel Production
  build and the exact public origin, even when serving a production artifact.
  Preserve the manual slot opt-in and keep downloads and site notices ad-free.

## Routes, SEO, and search

- Each active language prefix leads to its localized `/start` page. Keep
  page routes, navigation, language switching, and search results consistent
  with the active languages in the same build.
- Neutral route identity comes from `content-map.json`; language changes do not
  change slugs.
- The inherited Cordis API has an English-only upstream source. Keep the local
  Simplified Chinese translation in `translations/zh-CN.json` bound to the
  reviewed English segments, and generate Traditional Chinese from it.
  Both Chinese URLs are self-canonical. Never create an official source pair.
- Redirects are explicit, permanent, one-hop, loop-free, and never point every
  old page to one generic destination.
- One projection path owns descriptions, canonical, hreflang, robots, Open
  Graph, Twitter, JSON-LD, sitemap, and robots.txt behavior.
- Every indexable page has a unique localized title/description, correct
  language, absolute self-canonical, reciprocal hreflang across all
  indexable variants, `x-default`, and exactly one sitemap entry.
- Empty hubs, search/filter pages, fallbacks, redirects, and 404 are noindex and
  absent from the sitemap and Pagefind index.
- Metadata describes projected source segments and may identify the applicable
  license, but public pages must not emit upstream source paths, `isBasedOn`,
  `citation`, or global upstream-source attribution. Do not claim local
  authorship of official prose.
- Do not use hidden text, cloaking, keyword stuffing, artificial similarity
  thresholds, repeated IndexNow submissions, or framework changes as indexing
  tactics.

## Synchronization

- Use `.agents/skills/diff-translation/SKILL.md` for every upstream check,
  Chinese/English source refresh, immutable evidence run, recovery, and result.
- Resolve upstream `master` to a full commit and freeze it before discovery.
- Catalog, upstream control, license, asset, schema, projector, navigation,
  SEO, redirect, or fallback changes are blocking review evidence.
- After source promotion, regenerate segments and reconcile projection drift.
  A selector matching zero/multiple subtrees, changed source hash, lost
  ownership, incomplete coverage, or empty target blocks publication.
- Never auto-assign a new upstream segment, write connecting prose, or change a
  target route during an ordinary source refresh.
- `desktop-download` (`/start/desktop` in all locales) is a standalone UI
  marked `upstream_diff: "ignore"` in `config/content-map.json`. Preserve its
  navigation, local metadata, installer links, screenshots and translations
  during upstream diffs. It owns no Markdown segments. Keep its public build,
  search, SEO, sitemap and route checks. This exemption never applies to
  official pages such as `/start/desktop-uninstall-cleanup`.
- Material target-route changes require desktop/mobile browser evidence in the
  affected public languages and formal immutable verification.

## IndexNow and deployment

- Keep `public/3ad568e2babd4212b27130365f0c7a16.txt` filename and UTF-8 content
  identical unless intentionally rotating the key.
- `indexnow:check` takes submission URLs only from fresh `dist/sitemap.xml`,
  checks the set against active indexable routes, rejects duplicates and
  off-origin URLs, and validates the built key.
- Submit only after the exact commit succeeds in Vercel Production and the live
  key, sitemap, and representative canonical routes match the local build.
- IndexNow HTTP 200/202 is receipt or pending key validation only.
- The user has authorized a completed full `diff-translation` sync to commit
  its reviewed changes on `main`, push to `origin/main`, verify the exact
  Vercel Git deployment and submit IndexNow once. Honor narrower requests.
  Checks, local-only tasks, standalone translation and no-op runs do not
  publish. Other publication, alias and provider changes require explicit
  authorization. Keep all ref, deployment and staged-file checks.

## Generated and local-only files

- Do not commit `node_modules/`, `src/content/docs/`, `public/assets/docs/`,
  `.astro/`, `.cache/`, `dist/`, `.docs-source/`, `diff/`, `.vercel/`, `.chat/`, logs,
  browser profiles, cookies, tokens, or environment files.
- Deterministic reports may be committed only as required evidence and must not
  contain unstable timestamps or ordering.

## Required verification

Run before committing or publishing a material change:

```bash
pnpm test
pnpm exec tsc --noEmit
pnpm run docs:check
pnpm run content:segments
pnpm run content:project
pnpm run content:audit
pnpm run check
pnpm run build
pnpm run seo:audit
pnpm run docs:routes
```

- Source checks bind official bytes and Chinese/English pairing.
- Segment/project/audit checks prove complete one-owner coverage, provenance,
  deterministic output, and no exact full-page reproduction.
- Build/SEO/route checks verify Astro output, search, metadata, sitemap,
  redirects, fragments, Analytics injection, and active locale coverage.
- Before Git publication inspect the complete staged scope, run
  `git diff --cached --check`, and scan staged files for secrets and forbidden
  generated output.
