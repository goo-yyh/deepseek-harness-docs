#!/usr/bin/env python3

from __future__ import annotations

import argparse
import contextlib
import importlib.util
import io
import json
import subprocess
import sys
import tempfile
import unittest
from unittest import mock
from pathlib import Path


SCRIPT = Path(__file__).parents[1] / "scripts/snapshot_manager.py"
SPEC = importlib.util.spec_from_file_location("dsh_snapshot_manager", SCRIPT)
assert SPEC is not None and SPEC.loader is not None
module = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(module)
sys.path.insert(0, str(SCRIPT.parent))
import publish
sys.path.pop(0)


def write(path: Path, value: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(value)


def split_sitemaps(root: Path) -> dict[str, str]:
    ns = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'
    routes = {"zh-CN": "", "en-US": "/en"}
    for row in json.loads((root / "config/docs-locales.json").read_text()):
        routes[row["locale"]] = row["route_prefix"]
    children = {}
    entries = []
    for locale, prefix in routes.items():
        name = f"sitemap-{locale}.xml"
        entries.append(f"<sitemap><loc>https://{publish.HOST}/{name}</loc></sitemap>")
        path = root / "dist" / name
        write(path, f'<urlset {ns}><url><loc>https://{publish.HOST}{prefix}/start</loc></url></urlset>')
        children[name] = module.sha256_file(path)
    write(root / "dist/sitemap.xml", f'<sitemapindex {ns}>{"".join(entries)}</sitemapindex>')
    return children


def record(path: Path, root: Path) -> dict[str, object]:
    return {
        "path": path.relative_to(root).as_posix(),
        "sha256": module.sha256_file(path),
        "git_blob": module.git_blob_hash(path),
        "bytes": path.stat().st_size,
    }


def pair_fixture(root: Path) -> dict[str, object]:
    english = root / "docs/guide.md"
    chinese = root / "docs/guide.zh.md"
    meta = root / "docs/guide.i18n.yaml"
    write(english, "# Guide\n\nEnglish | [中文](guide.zh.md)\n")
    write(chinese, "# 指南\n\n[English](guide.md) | 中文\n")
    write(
        meta,
        f"guide.md: {module.git_blob_hash(english)}\n"
        f"guide.zh.md: {module.git_blob_hash(chinese)}\n",
    )
    return {"english": english, "chinese": chinese, "meta": meta}


class ClassificationTests(unittest.TestCase):
    def fixture(self) -> tuple[Path, dict[str, object], tempfile.TemporaryDirectory[str]]:
        temporary = tempfile.TemporaryDirectory()
        root = Path(temporary.name)
        control = root / "website/docs.ts"
        write(control, "export const pages = []\n")
        pair = pair_fixture(root)
        lock = {
            "controls": [record(control, root)],
            "published_sources": [
                record(pair["english"], root),
                record(pair["chinese"], root),
            ],
            "pairing_records": [record(pair["meta"], root)],
        }
        return root, lock, temporary

    def test_noop_snapshot_has_no_changes(self) -> None:
        root, lock, temporary = self.fixture()
        self.addCleanup(temporary.cleanup)
        result = module.classify_checkout(root, lock)
        self.assertEqual(result["control_changes"], [])
        self.assertEqual(result["source_changes"], [])
        self.assertEqual(result["blockers"], [])

    def test_incremental_pair_update_is_actionable(self) -> None:
        root, lock, temporary = self.fixture()
        self.addCleanup(temporary.cleanup)
        english = root / "docs/guide.md"
        chinese = root / "docs/guide.zh.md"
        write(english, english.read_text() + "\nNew paragraph.\n")
        write(chinese, chinese.read_text() + "\n新增段落。\n")
        write(
            root / "docs/guide.i18n.yaml",
            f"guide.md: {module.git_blob_hash(english)}\n"
            f"guide.zh.md: {module.git_blob_hash(chinese)}\n",
        )
        result = module.classify_checkout(root, lock)
        self.assertEqual(len(result["source_changes"]), 2)
        self.assertEqual(result["blockers"], [])

    def test_catalog_change_blocks(self) -> None:
        root, lock, temporary = self.fixture()
        self.addCleanup(temporary.cleanup)
        write(root / "website/docs.ts", "export const pages = ['new']\n")
        result = module.classify_checkout(root, lock)
        self.assertEqual(result["blockers"][0]["kind"], "control_changed")

    def test_catalog_review_compares_frozen_publication_not_only_manifest(self) -> None:
        root, _, temporary = self.fixture()
        self.addCleanup(temporary.cleanup)
        official = [
            {"locale": "root", "source": "docs/guide.zh.md", "contentLocale": "zh-CN"},
            {"locale": "en", "source": "docs/guide.md", "contentLocale": "en-US"},
        ]
        manifest = {"pages": [{"locales": {
            "zh-CN": {"source": "docs/guide.zh.md", "content_locale": "zh-CN"},
            "en-US": {"source": "docs/guide.md", "content_locale": "en-US"},
        }}]}
        result = subprocess.CompletedProcess([], 0, stdout=json.dumps(official), stderr="")
        with mock.patch.object(module, "run_command", return_value=result):
            self.assertEqual(module.compare_official_catalog(root, root, manifest), [])
            manifest["pages"][0]["locales"]["zh-CN"]["source"] = "docs/other.zh.md"
            self.assertIn("differs from frozen official publication", module.compare_official_catalog(root, root, manifest)[0])

    def test_catalog_inspection_runs_with_real_typescript_control(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            checkout = Path(temporary)
            write(checkout / "package.json", '{"type":"module"}\n')
            write(checkout / "website/docs.ts", 'export const docsPages = [{ locale: "en", source: "docs/a.md", contentLocale: "en-US" }]\n')
            manifest = {"pages": [{"locales": {"en-US": {"source": "docs/a.md", "content_locale": "en-US"}}}]}
            self.assertEqual(module.compare_official_catalog(SCRIPT.resolve().parents[4], checkout, manifest), [])

    def test_pair_mismatch_blocks(self) -> None:
        root, lock, temporary = self.fixture()
        self.addCleanup(temporary.cleanup)
        write(root / "docs/guide.zh.md", "# 未确认的改动\n")
        result = module.classify_checkout(root, lock)
        self.assertTrue(any(item["kind"] == "pair_invalid" for item in result["blockers"]))

    def test_section_record_uses_official_verifier_and_fails_closed(self) -> None:
        root, lock, temporary = self.fixture()
        self.addCleanup(temporary.cleanup)
        write(root / "docs/guide.i18n.yaml", "/:\n  en: 0123456789abcdef\n  zh: fedcba9876543210\n")
        write(root / "scripts/verify-translation-pairing.ts", "// verifier fixture\n")
        passed = subprocess.CompletedProcess([], 0, stdout="ok", stderr="")
        failed = subprocess.CompletedProcess([], 1, stdout="", stderr="unconfirmed section")
        with mock.patch.object(module, "run_command", return_value=passed) as command:
            self.assertEqual(module.validate_pair_records(root, lock["pairing_records"]), [])
            self.assertIn("docs/guide.md", command.call_args.args[0])
        with mock.patch.object(module, "run_command", return_value=failed):
            self.assertIn("unconfirmed section", module.validate_pair_records(root, lock["pairing_records"])[0])
        (root / "scripts/verify-translation-pairing.ts").unlink()
        self.assertIn("requires the frozen official verifier", module.validate_pair_records(root, lock["pairing_records"])[0])

    def test_section_format_transition_requires_review(self) -> None:
        root, lock, temporary = self.fixture()
        self.addCleanup(temporary.cleanup)
        write(root / "docs/guide.i18n.yaml", "/:\n  en: 0123456789abcdef\n  zh: fedcba9876543210\n")
        write(root / "scripts/verify-translation-pairing.ts", "// verifier fixture\n")
        with mock.patch.object(module, "run_command", return_value=subprocess.CompletedProcess([], 0, stdout="ok", stderr="")):
            result = module.classify_checkout(root, lock)
        self.assertEqual(result["pairing_format_transition"], {"before": ["blob"], "after": ["section"]})
        self.assertIn("pairing_format_changed", [item["kind"] for item in result["blockers"]])

    def test_fingerprint_ignores_generated_output_but_tracks_inputs(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            write(root / "config/input.json", "first")
            initial, _ = module.input_fingerprint(root)
            for name in ("dist/index.html", ".astro/cache", "src/content/docs/a.md", "public/assets/docs/a.png", ".superdesign/resume.json", ".env.local", ".playwright-cli/session", "output/playwright/image.png", "debug.log", "diff/result.md"):
                write(root / name, "generated")
            self.assertEqual(module.input_fingerprint(root)[0], initial)
            write(root / "config/input.json", "second")
            self.assertNotEqual(module.input_fingerprint(root)[0], initial)

    def test_browser_evidence_binds_inputs_and_screenshot_bytes(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            run = root / ".docs-source/runs/browser-test"
            write(root / "config/upstream-lock.json", '{"commit":"abc"}\n')
            screenshot = run / "evidence/screenshots/page.png"
            write(screenshot, "image fixture")
            digest = module.sha256_file(screenshot)
            fingerprint, _ = module.input_fingerprint(root)
            discovery = {"status": "ready", "source_changes": [{"path": "docs/a.md", "state": "changed"}]}
            evidence = {"status": "passed", "run_id": "browser-test", "input_fingerprint": fingerprint,
                        "checks": [{"route": "/start", "viewport": viewport, "theme": theme, "source_paths": ["docs/a.md"], "screenshot": "evidence/screenshots/page.png", "screenshot_sha256": digest} for viewport, theme in [("desktop", "light"), ("mobile", "dark")]]}
            module.validate_browser_evidence(root, run, discovery, evidence)
            screenshot.write_text("tampered")
            with self.assertRaisesRegex(module.SyncError, "screenshot"):
                module.validate_browser_evidence(root, run, discovery, evidence)
            screenshot.write_text("image fixture")
            write(root / "config/upstream-lock.json", '{"commit":"changed"}\n')
            with self.assertRaisesRegex(module.SyncError, "does not match current inputs"):
                module.validate_browser_evidence(root, run, discovery, evidence)


class TranslationSyncTests(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        write(self.root / "config/upstream-lock.json", '{"commit":"abc"}')
        self.config = [
            {"locale": "zh-TW", "source": "zh-CN", "route_prefix": "/zh-TW"},
            {"locale": "ja", "source": "en-US", "route_prefix": "/ja"},
        ]
        write(self.root / "config/docs-locales.json", json.dumps(self.config))
        self.projected = self.root / ".cache/projected-locales.json"
        self.active = [
            {**self.config[0], "pages": {"start": {}}},
            {**self.config[1], "pages": {"start": {}, "inherited": {}}},
        ]
        write(self.projected, json.dumps(self.active))
        write(self.root / "reports/projection-output.json", json.dumps({"pages": [
            {"locale": "zh-CN", "page_id": "start"},
            {"locale": "en-US", "page_id": "start"},
            {"locale": "en-US", "page_id": "inherited"},
        ]}))

    def test_refresh_reprojects_after_translation_and_stops_on_failure(self) -> None:
        args = argparse.Namespace(repo_root=str(self.root), check_only=False)
        with mock.patch.object(module, "run_command") as command, contextlib.redirect_stdout(io.StringIO()):
            module.command_translate(args)
            self.assertEqual([call.args[0][2:] for call in command.call_args_list], [
                ["content:project", "--sources-only"], ["translate", "--upstream-diff"], ["content:project"],
                ["translate:audit"], ["content:audit"],
            ])
        with mock.patch.object(module, "run_command", side_effect=[None, module.SyncError("quota")]) as command:
            with self.assertRaisesRegex(module.SyncError, "quota"):
                module.command_translate(args)
            self.assertEqual(command.call_count, 2)

    def test_audit_and_formal_verification_never_request_model_writes(self) -> None:
        args = argparse.Namespace(repo_root=str(self.root), check_only=True, run_id="translation-test")
        run = self.root / ".docs-source/runs" / args.run_id
        write(run / "run.json", '{"baseline_derived_locales":["ja"]}')
        write(run / "reports/discovery.json", '{"status":"no_update"}')
        write(self.root / "dist/sitemap.xml", "<urlset/>")
        with mock.patch.object(module, "run_command", return_value=subprocess.CompletedProcess([], 0)) as command, contextlib.redirect_stdout(io.StringIO()):
            module.command_translate(args)
            module.command_verify(args)
            actions = [call.args[0] for call in command.call_args_list]
            self.assertNotIn(["pnpm", "run", "translate"], actions)
            self.assertFalse(any("sitemap:record" in action for action in actions))
            self.assertEqual(actions.count(["pnpm", "run", "translate", "--check-only"]), 2)
            self.assertEqual(actions.count(["pnpm", "run", "translate:audit"]), 2)
            module.command_result(args)
        result = (run / "reports/result.md").read_text()
        self.assertIn("| zh-TW | zh-CN | 1 |", result)
        self.assertIn("| ja | en-US | 2 |", result)

    def test_verification_binds_all_locale_files_and_page_dates(self) -> None:
        args = argparse.Namespace(repo_root=str(self.root), run_id="sitemap-test")
        run = self.root / ".docs-source/runs" / args.run_id
        write(run / "run.json", "{}")
        write(run / "reports/discovery.json", '{"status":"no_update"}')
        ledger = self.root / "config/page-modifications.json"
        write(ledger, "{}")
        children = split_sitemaps(self.root)
        with mock.patch.object(module, "run_command", return_value=subprocess.CompletedProcess([], 0)), contextlib.redirect_stdout(io.StringIO()):
            module.command_verify(args)
        receipt = module.read_json(run / "verification.json")
        self.assertEqual(receipt["sitemap_sha256"], module.sha256_file(self.root / "dist/sitemap.xml"))
        self.assertEqual(receipt["sitemap_children_sha256"], children)
        write(ledger, '{"changed": true}')
        self.assertNotEqual(receipt["input_fingerprint"], module.input_fingerprint(self.root)[0])

    def test_sitemap_inventory_must_match_the_configured_locales(self) -> None:
        split_sitemaps(self.root)
        index = self.root / "dist/sitemap.xml"
        original = index.read_text()
        for invalid in [original.replace(publish.HOST, "example.com"),
                        original.replace("zh-TW", "zh-tw"),
                        original.replace("en-US", "zh-CN"),
                        original.replace("sitemap-ja.xml", "../sitemap-ja.xml"),
                        "<urlset/>"]:
            with self.subTest(invalid=invalid), self.assertRaisesRegex(module.SyncError, "sitemap"):
                write(index, invalid)
                module.sitemap_hashes(self.root)
        write(index, original)
        child = self.root / "dist/sitemap-ja.xml"
        child.unlink()
        with self.assertRaisesRegex(module.SyncError, "sitemap"):
            module.sitemap_hashes(self.root)
        write(child, "<sitemapindex/>")
        with self.assertRaisesRegex(module.SyncError, "URL set"):
            module.sitemap_hashes(self.root)

    def test_missing_locale_blocks_even_when_build_would_skip_it(self) -> None:
        write(self.projected, json.dumps(self.active[:1]))
        with self.assertRaisesRegex(module.SyncError, "pending=.*ja"):
            module.translation_coverage(self.root, [])
        with self.assertRaisesRegex(module.SyncError, "removed baseline locales: fr"):
            module.translation_coverage(self.root, ["fr"])

    def test_coverage_requires_exact_source_page_ids(self) -> None:
        self.active[1]["pages"] = {"start": {}, "wrong": {}}
        write(self.projected, json.dumps(self.active))
        with self.assertRaisesRegex(module.SyncError, "ja: translated page IDs"):
            module.translation_coverage(self.root, [])


class PublicationTests(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name) / "work"
        self.remote = Path(temporary.name) / "remote"
        self.run_id = "sync-release"
        self.run = self.root / ".docs-source/runs" / self.run_id
        write(self.root / ".gitignore", ".docs-source/\n.vercel/\ndist/\n")
        write(self.root / ".vercel/project.json", '{"orgId":"team","projectId":"project"}')
        write(self.root / "config/docs-locales.json", '[{"locale":"ja","route_prefix":"/ja","source":"en-US"}]')
        write(self.root / "dist/sitemap.xml", "<urlset/>")
        write(self.root / "dist" / publish.KEY, "key")
        for path, code in [("start", "zh-CN"), ("en/start", "en-US"), ("ja/start", "ja")]:
            write(self.root / "dist" / path / "index.html",
                  f'<html lang="{code}"><link rel="canonical" href="https://{publish.HOST}/{path}"></html>')
        write(self.run / "reports/result.md", "verified")
        write(self.run / "reports/discovery.json", '{"status":"ready"}')
        write(self.run / "apply.json", "{}")
        module.git(self.root, "init", "-q", "-b", "main")
        module.git(self.root, "config", "user.name", "Test")
        module.git(self.root, "config", "user.email", "test@example.com")
        module.git(self.root, "add", ".gitignore", "config")
        module.git(self.root, "commit", "-qm", "base")
        module.git(self.root, "init", "--bare", "-q", str(self.remote))
        module.git(self.root, "remote", "add", "origin", str(self.remote))
        module.git(self.root, "push", "-q", "origin", "main")
        write(self.root / "translations/ja.json", '{"Hello":"こんにちは"}\n')
        module.git(self.root, "add", "translations/ja.json")
        write(self.run / "verification.json", json.dumps({
            "status": "passed", "run_id": self.run_id, "translations": [{"locale": "ja"}],
            "input_fingerprint": module.input_fingerprint(self.root)[0],
            "sitemap_sha256": module.sha256_file(self.root / "dist/sitemap.xml"),
        }))
        def fake_fetch(path):
            item = self.root / "dist" / path
            return (item / "index.html" if item.is_dir() else item).read_bytes()

        for patch in [
            mock.patch.object(publish, "REPOSITORY", str(self.remote)),
            mock.patch.object(publish, "fetch", side_effect=fake_fetch),
            mock.patch.object(publish, "vercel", side_effect=self.fake_vercel),
        ]:
            patch.start()
            self.addCleanup(patch.stop)

    def fake_vercel(self, root, path):
        deployment = {
            "uid": "deployment", "id": "deployment", "projectId": "project", "target": "production",
            "readyState": "READY", "alias": [publish.HOST],
            "meta": {"githubCommitSha": publish.remote_head(root), "githubCommitRef": "main"},
        }
        return {"deployments": [deployment]} if path.startswith("/v6/") else deployment

    def test_publish_to_local_remote_resume_and_submit_only_once(self):
        first = publish.remote_head(self.root)
        result = subprocess.CompletedProcess([], 0, stdout="IndexNow response (1/1): 202\nSubmitted 3 URL(s)")
        with mock.patch.object(publish, "run_command", return_value=result) as command, contextlib.redirect_stdout(io.StringIO()):
            with mock.patch.object(publish, "fetch", return_value=b"stale"):
                with self.assertRaisesRegex(publish.SyncError, "differs from verified build"):
                    publish.publish(self.root, self.run_id)
            head = publish.remote_head(self.root)
            self.assertNotEqual(head, first)
            self.assertEqual(module.git(self.root, "rev-parse", "HEAD^"), first)
            self.assertEqual(command.call_count, 1)
            receipt = publish.publish(self.root, self.run_id)
            self.assertEqual(publish.publish(self.root, self.run_id), receipt)
            self.assertEqual(receipt["commit"], head)
            self.assertEqual(receipt["languages"], ["zh-CN", "en-US", "ja"])
            self.assertEqual(receipt["http_status"], 202)
            self.assertEqual([c.args[0][-1] for c in command.call_args_list],
                             ["indexnow:check", "indexnow:check", "indexnow:submit"])

    def test_stale_fingerprint_blocks_push(self):
        first = publish.remote_head(self.root)
        write(self.root / "translations/ja.json", "{}")
        with self.assertRaisesRegex(publish.SyncError, "stale verification"):
            publish.publish(self.root, self.run_id)
        self.assertEqual(publish.remote_head(self.root), first)

    def test_local_or_production_child_drift_blocks_publication(self):
        children = split_sitemaps(self.root)
        verification = self.run / "verification.json"
        root_sha = module.sha256_file(self.root / "dist/sitemap.xml")
        data = {**module.read_json(verification), "sitemap_sha256": root_sha}
        write(verification, json.dumps(data))
        with mock.patch.object(publish, "publish_git") as push:
            with self.assertRaisesRegex(publish.SyncError, "stale verification"):
                publish.publish(self.root, self.run_id)
            write(verification, json.dumps({**data, "sitemap_children_sha256": children}))
            child = self.root / "dist/sitemap-ja.xml"
            original = child.read_bytes()
            write(child, "<urlset/>")
            with self.assertRaisesRegex(publish.SyncError, "stale verification"):
                publish.publish(self.root, self.run_id)
            push.assert_not_called()
            child.write_bytes(original)

        actual_fetch = publish.fetch.side_effect

        def stale_child(path):
            return b"stale" if path == "sitemap-ja.xml" else actual_fetch(path)

        result = subprocess.CompletedProcess([], 0, stdout="IndexNow response (1/1): 200\nSubmitted 3 URL(s)")
        with mock.patch.object(publish, "run_command", return_value=result) as command, contextlib.redirect_stdout(io.StringIO()):
            with mock.patch.object(publish, "fetch", side_effect=stale_child):
                with self.assertRaisesRegex(publish.SyncError, "production sitemap-ja.xml differs"):
                    publish.publish(self.root, self.run_id)
            self.assertEqual([c.args[0][-1] for c in command.call_args_list], ["indexnow:check"])
            receipt = publish.publish(self.root, self.run_id)
            self.assertEqual(receipt["sitemap_children_sha256"], children)
            self.assertEqual(receipt["sitemap_sha256"], root_sha)
            for path in children:
                publish.fetch.assert_any_call(path)

    def test_no_update_never_publishes_staged_work(self):
        write(self.run / "reports/discovery.json", '{"status":"no_update"}')
        with self.assertRaisesRegex(publish.SyncError, "material sync"):
            publish.publish(self.root, self.run_id)

    def test_wrong_commit_or_alias_and_failed_build_block_production(self):
        project = {"orgId": "team", "projectId": "project"}
        head = publish.remote_head(self.root)
        d = self.fake_vercel(self.root, "/v13/")
        for sha, state, alias, error in [
            ("f" * 40, "READY", d, "not ready"),
            (head, "READY", {**d, "id": "old"}, "not ready"),
            (head, "ERROR", d, "ERROR"),
        ]:
            with mock.patch.object(publish, "vercel", side_effect=[
                {"deployments": [{**d, "readyState": state}]}, alias,
            ]), self.assertRaisesRegex(publish.SyncError, error):
                publish.production(self.root, project, sha, timeout=0)

    def test_uncertain_submission_and_wrong_canonical_block_retry(self):
        write(self.run / "publication/indexnow-attempt.json", "{}")
        with self.assertRaisesRegex(publish.SyncError, "attempt already recorded"):
            publish.publish(self.root, self.run_id)
        write(self.root / "dist/ja/start/index.html", '<html lang="ja"></html>')
        with self.assertRaisesRegex(publish.SyncError, "canonical for ja/start"):
            publish.verify_live(self.root)

    def test_forbidden_paths_and_tokens_are_rejected(self):
        write(self.root / ".env.local", "private")
        module.git(self.root, "add", ".env.local")
        with self.assertRaisesRegex(publish.SyncError, "local-only"):
            publish.checked_tree(self.root)
        module.git(self.root, "rm", "-qf", ".env.local")
        write(self.root / "secret.txt", "ghp_" + "a" * 36)
        module.git(self.root, "add", "secret.txt")
        with self.assertRaisesRegex(publish.SyncError, "credential"):
            publish.checked_tree(self.root)


class ImmutableRunTests(unittest.TestCase):
    def test_recovery_reuses_frozen_checkout(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            base = Path(temporary)
            mirror = base / "mirror"
            upstream = base / "upstream"
            write(mirror / "config/upstream-lock.json", json.dumps({"commit": "0" * 40}))
            write(mirror / "config/docs-manifest.json", json.dumps({"pages": []}))
            write(mirror / "config/source-segments.json", '{"segments":[]}\n')
            write(mirror / "config/content-map.json", '{"target_pages":[]}\n')
            write(mirror / "config/docs-locales.json", '[{"locale":"ja","source":"en-US","route_prefix":"/ja"}]')
            upstream.mkdir()
            subprocess.run(["git", "init", "-q", upstream], check=True)
            subprocess.run(["git", "-C", upstream, "config", "user.name", "Test"], check=True)
            subprocess.run(["git", "-C", upstream, "config", "user.email", "test@example.com"], check=True)
            write(upstream / "docs/a.md", "frozen\n")
            subprocess.run(["git", "-C", upstream, "add", "."], check=True)
            subprocess.run(["git", "-C", upstream, "commit", "-qm", "fixture"], check=True)
            first = argparse.Namespace(
                repo_root=str(mirror),
                run_id="2026-08-16-source",
                recovery_run_id=None,
                upstream_path=str(upstream),
                allow_test_upstream=True,
            )
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(module.command_prepare(first), 0)
            frozen = mirror / ".docs-source/runs/2026-08-16-source/checkout/docs/a.md"
            frozen.write_text("modified\n")
            with self.assertRaisesRegex(module.SyncError, "modified or untracked"):
                module.validate_official_checkout(frozen.parents[1], allow_test_upstream=True)
            frozen.write_text("frozen\n")
            write(
                mirror / ".docs-source/runs/2026-08-16-source/evidence/browser.json",
                json.dumps({"run_id": "2026-08-16-source", "status": "passed"}),
            )
            write(mirror / "config/upstream-lock.json", json.dumps({"commit": "1" * 40}))
            write(mirror / "config/docs-locales.json", "[]")
            second = argparse.Namespace(
                repo_root=str(mirror),
                run_id="2026-08-16-recovery",
                recovery_run_id="2026-08-16-source",
                upstream_path=None,
                allow_test_upstream=True,
            )
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(module.command_prepare(second), 0)
            recovered = mirror / ".docs-source/runs/2026-08-16-recovery/checkout/docs/a.md"
            self.assertEqual(recovered.read_text(), "frozen\n")
            metadata = json.loads(
                (mirror / ".docs-source/runs/2026-08-16-recovery/run.json").read_text()
            )
            self.assertEqual(metadata["recovery"]["source_run_id"], "2026-08-16-source")
            self.assertEqual(metadata["baseline_commit"], "0" * 40)
            self.assertEqual(metadata["baseline_derived_locales"], ["ja"])
            evidence = json.loads(
                (mirror / ".docs-source/runs/2026-08-16-recovery/evidence/inherited-browser-2026-08-16-source.json").read_text()
            )
            self.assertEqual(evidence["run_id"], "2026-08-16-source")
            self.assertFalse((mirror / ".docs-source/runs/2026-08-16-recovery/evidence/browser.json").exists())
            snapshot = mirror / ".docs-source/runs/2026-08-16-source/baseline/source-segments.json"
            snapshot.write_text('{"segments":["tampered"]}\n')
            third = argparse.Namespace(repo_root=str(mirror), run_id="2026-08-16-invalid", recovery_run_id="2026-08-16-source", upstream_path=None, allow_test_upstream=True)
            with self.assertRaisesRegex(module.SyncError, "recovery baseline source-segments.json differs"):
                module.command_prepare(third)

    def test_catalog_review_requires_recovery(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            run = root / "run"
            (run / "checkout").mkdir(parents=True)
            write(root / "config/docs-manifest.json", json.dumps({"pages": []}))
            write(root / "review.json", json.dumps({"status": "accepted"}))
            with self.assertRaises(module.SyncError):
                module.accept_catalog_review(
                    root,
                    run,
                    {"recovery": None},
                    {"published_sources": []},
                    {"control_changes": [], "source_changes": []},
                    root / "review.json",
                )

    def test_reviewed_catalog_is_staged_without_changing_active_manifest(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            run = root / ".docs-source/runs/recovery"
            (run / "checkout").mkdir(parents=True)
            write(root / ".docs-source/runs/source/reports/discovery.json", json.dumps({"status": "blocked"}))
            active = root / "config/docs-manifest.json"
            write(active, json.dumps({"upstream_commit": "old", "pages": []}))
            candidate = root / "candidate.json"
            write(candidate, json.dumps({"upstream_commit": "new", "pages": []}))
            review = root / "review.json"
            write(review, json.dumps({"status": "accepted", "baseline_commit": "old", "upstream_commit": "new", "manifest_sha256": module.sha256_file(candidate), "control_changes": [], "added_sources": [], "removed_sources": [], "pairing_format_transition": None}))
            with mock.patch.object(module, "compare_official_catalog", return_value=[]):
                result = module.accept_catalog_review(root, run, {"recovery": {"source_run_id": "source"}, "baseline_commit": "old", "upstream_commit": "new"}, {"published_sources": []}, {"control_changes": [], "source_changes": [], "pairing_format_transition": None}, review, candidate)
            self.assertEqual(json.loads(active.read_text())["upstream_commit"], "old")
            self.assertEqual(json.loads((run / result["reviewed_manifest"]).read_text())["upstream_commit"], "new")

    def test_failed_promotion_restores_catalog_and_source(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            run = root / ".docs-source/runs/rollback-test"
            write(root / "config/upstream-lock.json", '{"commit":"old"}\n')
            write(root / "config/docs-manifest.json", '{"upstream_commit":"old"}\n')
            write(root / "docs/a.md", "old\n")
            write(root / "LICENSE", "old license\n")
            write(root / "public/wordmark.svg", "old wordmark\n")
            write(root / "public/favicon.svg", "old favicon\n")
            write(run / "run.json", '{}')
            write(run / "reports/discovery.json", json.dumps({"status": "ready", "catalog_review": "reports/catalog-review.json"}))
            reviewed = run / "reports/reviewed-manifest.json"
            write(reviewed, '{"upstream_commit":"new"}\n')
            write(run / "reports/catalog-review.json", json.dumps({"manifest_sha256": module.sha256_file(reviewed)}))
            write(run / "checkout/docs/a.md", "new\n")
            write(run / "checkout/LICENSE", "new license\n")
            write(run / "checkout/website/public/wordmark.svg", "new wordmark\n")
            write(run / "checkout/website/public/favicon.svg", "new favicon\n")
            args = argparse.Namespace(repo_root=str(root), run_id="rollback-test")
            with mock.patch.object(module, "validate_frozen_checkout"), mock.patch.object(module, "run_command", side_effect=module.SyncError("capture failed")):
                with self.assertRaisesRegex(module.SyncError, "capture failed"):
                    module.command_apply(args)
            self.assertEqual((root / "docs/a.md").read_text(), "old\n")
            self.assertEqual(json.loads((root / "config/docs-manifest.json").read_text())["upstream_commit"], "old")
            self.assertEqual(json.loads((root / "config/upstream-lock.json").read_text())["commit"], "old")

    def test_result_requires_passed_verification(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            write(root / "config/upstream-lock.json", json.dumps({"commit": "0" * 40}))
            run = root / ".docs-source/runs/2026-08-16-blocked"
            write(run / "verification.json", json.dumps({"status": "blocked"}))
            write(run / "reports/discovery.json", json.dumps({"status": "ready"}))
            args = argparse.Namespace(repo_root=str(root), run_id="2026-08-16-blocked")
            with self.assertRaises(module.SyncError):
                module.command_result(args)


if __name__ == "__main__":
    unittest.main(verbosity=2)
