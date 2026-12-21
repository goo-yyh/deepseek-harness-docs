#!/usr/bin/env python3
"""Immutable GitHub-source synchronization for the DeepSeek Harness docs mirror."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


UPSTREAM_URL = "https://github.com/deepseek-ai/deepseek-harness.git"
UPSTREAM_BRANCH = "master"
SITE_HOST = "www.deepseek-harness-docs.com"
SITEMAP_NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
RUN_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{2,119}$")
ADAPTED_CONTROLS = {"scripts/project-doc-site.ts"}
EXCLUDED_FINGERPRINT_PARTS = {
    ".git",
    ".docs-source",
    "diff",
    ".vercel",
    "node_modules",
    ".dist",
    ".cache",
    ".generated",
    ".design-evidence",
    ".chat",
    ".superdesign",
    ".playwright-cli",
    ".astro",
    "dist",
    "__pycache__",
}
EXCLUDED_FINGERPRINT_PATHS = ("src/content/docs/", "public/assets/docs/", "output/playwright/")


class SyncError(RuntimeError):
    """A fail-closed synchronization error."""


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    return sha256_bytes(path.read_bytes())


def git_blob_hash(path: Path) -> str:
    data = path.read_bytes()
    digest = hashlib.sha1()
    digest.update(f"blob {len(data)}\0".encode())
    digest.update(data)
    return digest.hexdigest()


def read_json(path: Path) -> dict[str, Any]:
    try:
        value = json.loads(path.read_text())
    except (OSError, json.JSONDecodeError) as error:
        raise SyncError(f"cannot read JSON {path}: {error}") from error
    if not isinstance(value, dict):
        raise SyncError(f"JSON root must be an object: {path}")
    return value


def locale_inventory(path: Path) -> dict[str, dict[str, Any]]:
    try:
        rows = json.loads(path.read_text())
    except (OSError, json.JSONDecodeError) as error:
        raise SyncError(f"cannot read locale inventory {path}: {error}") from error
    if not isinstance(rows, list):
        raise SyncError(f"expected a locale array in {path}")
    locales = {}
    for row in rows:
        code = row.get("locale") if isinstance(row, dict) else None
        if (not isinstance(code, str) or not code or code in locales
                or row.get("source") not in ("zh-CN", "en-US") or not row.get("route_prefix")):
            raise SyncError(f"invalid or duplicate derived locale in {path}: {code}")
        locales[code] = row
    return locales


def sitemap_hashes(root: Path) -> tuple[str, dict[str, str]]:
    """Bind the root and every configured locale file to the verified build."""
    dist = root / "dist"

    def read(name: str) -> tuple[ET.Element, str]:
        path = dist / name
        if path.is_symlink() or not path.is_file():
            raise SyncError(f"missing or invalid sitemap file: {name}")
        data = path.read_bytes()
        try:
            return ET.fromstring(data), sha256_bytes(data)
        except ET.ParseError as error:
            raise SyncError(f"invalid sitemap XML in {name}: {error}") from error

    index, digest = read("sitemap.xml")
    files = {path.name for path in dist.glob("sitemap[-_.]*.xml")}
    if index.tag in ("urlset", SITEMAP_NS + "urlset"):
        # A pre-split build has neither a per-page ledger nor locale files.
        if files or (root / "config/page-modifications.json").exists():
            raise SyncError("expected a sitemap index for a split build")
        return digest, {}
    if index.tag not in ("sitemapindex", SITEMAP_NS + "sitemapindex"):
        raise SyncError("expected a sitemap index in sitemap.xml")

    locales = ["zh-CN", "en-US", *locale_inventory(root / "config/docs-locales.json")]
    if any(not re.fullmatch(r"[a-z]{2}(?:-[A-Z]{2})?", code) for code in locales):
        raise SyncError("invalid sitemap locale")
    expected = {f"sitemap-{code}.xml" for code in locales}
    # Only local, configured names determine paths and production requests.
    ns = SITEMAP_NS if index.tag.startswith(SITEMAP_NS) else ""
    locations = []
    for entry in index:
        locs = entry.findall(ns + "loc")
        if entry.tag != ns + "sitemap" or len(locs) != 1 or not locs[0].text:
            raise SyncError("invalid sitemap index entry")
        locations.append(locs[0].text)
    if (files != expected or len(locations) != len(expected)
            or set(locations) != {f"https://{SITE_HOST}/{name}" for name in expected}):
        raise SyncError("sitemap index or files differ from configured languages")
    children = {}
    for name in sorted(expected):
        child, children[name] = read(name)
        if child.tag not in ("urlset", SITEMAP_NS + "urlset"):
            raise SyncError(f"expected a URL set in {name}")
    return digest, children


def write_json_atomic(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.tmp-{os.getpid()}")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")
    temporary.replace(path)


def write_text_atomic(path: Path, value: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.tmp-{os.getpid()}")
    temporary.write_text(value)
    temporary.replace(path)


def run_command(
    command: list[str], cwd: Path, *, check: bool = True, capture: bool = True
) -> subprocess.CompletedProcess[str]:
    result = subprocess.run(
        command,
        cwd=cwd,
        check=False,
        text=True,
        capture_output=capture,
    )
    if check and result.returncode != 0:
        detail = (result.stderr or result.stdout or "no output").strip()
        raise SyncError(f"command failed ({result.returncode}): {' '.join(command)}\n{detail}")
    return result


def git(cwd: Path, *args: str) -> str:
    return run_command(["git", "-C", str(cwd), *args], cwd).stdout.strip()


def normalize_remote(value: str) -> str:
    value = re.sub(r"^git@github\.com:", "https://github.com/", value.strip())
    return value.removesuffix(".git").rstrip("/")


def validate_run_id(run_id: str) -> None:
    if RUN_ID_RE.fullmatch(run_id) is None:
        raise SyncError("run ID must be 3-120 safe filename characters")


def repository_root(value: str) -> Path:
    root = Path(value).resolve()
    if not (root / "config/upstream-lock.json").is_file():
        raise SyncError(f"not a DeepSeek Harness docs mirror: {root}")
    return root


def runs_root(root: Path) -> Path:
    return root / ".docs-source/runs"


def resolve_run(root: Path, requested: str | None) -> tuple[str, Path]:
    run_id = requested
    if run_id is None:
        current = read_json(root / ".docs-source/current.json")
        current_id = current.get("run_id")
        if not isinstance(current_id, str):
            raise SyncError("current run pointer has no run_id")
        run_id = current_id
    validate_run_id(run_id)
    run = runs_root(root) / run_id
    if not run.is_dir():
        raise SyncError(f"run does not exist: {run_id}")
    return run_id, run


def remote_head(root: Path) -> str:
    result = run_command(
        ["git", "ls-remote", UPSTREAM_URL, f"refs/heads/{UPSTREAM_BRANCH}"], root
    ).stdout.strip()
    match = re.fullmatch(r"([0-9a-f]{40})\s+refs/heads/master", result)
    if match is None:
        raise SyncError(f"unexpected ls-remote response: {result!r}")
    return match.group(1)


def command_check(args: argparse.Namespace) -> int:
    root = repository_root(args.repo_root)
    lock = read_json(root / "config/upstream-lock.json")
    locked = lock.get("commit")
    current = remote_head(root)
    status = "no_update" if current == locked else "sync_required"
    result = {
        "schema_version": 1,
        "status": status,
        "repository": UPSTREAM_URL.removesuffix(".git"),
        "branch": UPSTREAM_BRANCH,
        "locked_commit": locked,
        "upstream_commit": current,
        "checked_at": utc_now(),
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))
    if args.require_update and status == "no_update":
        return 20
    return 0


def validate_official_checkout(checkout: Path, allow_test_upstream: bool = False) -> str:
    if not (checkout / ".git").exists():
        raise SyncError(f"upstream checkout is not a Git repository: {checkout}")
    if not allow_test_upstream:
        remote = normalize_remote(git(checkout, "remote", "get-url", "origin"))
        if remote != normalize_remote(UPSTREAM_URL):
            raise SyncError(f"refusing non-official upstream remote: {remote}")
    commit = git(checkout, "rev-parse", "HEAD")
    if re.fullmatch(r"[0-9a-f]{40}", commit) is None:
        raise SyncError("upstream checkout did not resolve to a full commit")
    if git(checkout, "status", "--porcelain", "--untracked-files=all"):
        raise SyncError("frozen upstream checkout contains modified or untracked files")
    return commit


def validate_frozen_checkout(run: Path, metadata: dict[str, Any]) -> None:
    checkout = run / "checkout"
    commit = validate_official_checkout(checkout)
    if commit != metadata.get("upstream_commit") or git(checkout, "rev-parse", "HEAD^{tree}") != metadata.get("upstream_tree"):
        raise SyncError("frozen checkout commit or tree differs from run metadata")


def clone_upstream(destination: Path, root: Path) -> None:
    run_command(
        [
            "git",
            "clone",
            "--depth",
            "1",
            "--filter=blob:none",
            "--branch",
            UPSTREAM_BRANCH,
            UPSTREAM_URL,
            str(destination),
        ],
        root,
    )


def command_prepare(args: argparse.Namespace) -> int:
    root = repository_root(args.repo_root)
    validate_run_id(args.run_id)
    run = runs_root(root) / args.run_id
    if run.exists():
        raise SyncError(f"immutable run already exists: {args.run_id}")
    run.mkdir(parents=True)
    checkout = run / "checkout"
    created_at = utc_now()
    try:
        if args.recovery_run_id:
            validate_run_id(args.recovery_run_id)
            source_run = runs_root(root) / args.recovery_run_id
            source_checkout = source_run / "checkout"
            if not source_checkout.is_dir():
                raise SyncError("recovery source run has no frozen checkout")
            source_metadata = read_json(source_run / "run.json")
            source_commit = validate_official_checkout(source_checkout, args.allow_test_upstream)
            if source_commit != source_metadata.get("upstream_commit") or git(source_checkout, "rev-parse", "HEAD^{tree}") != source_metadata.get("upstream_tree"):
                raise SyncError("recovery checkout differs from its frozen run metadata")
            shutil.copytree(source_checkout, checkout, symlinks=True)
            recovery = {
                "source_run_id": args.recovery_run_id,
                "source_run_sha256": sha256_file(source_run / "run.json"),
            }
        elif args.upstream_path:
            source = Path(args.upstream_path).resolve()
            validate_official_checkout(source, args.allow_test_upstream)
            shutil.copytree(source, checkout, symlinks=True, ignore=shutil.ignore_patterns("node_modules"))
            recovery = None
        else:
            clone_upstream(checkout, root)
            recovery = None

        commit = validate_official_checkout(checkout, args.allow_test_upstream)
        if args.recovery_run_id:
            lock = read_json(source_run / "baseline/upstream-lock.json")
            manifest = read_json(source_run / "baseline/docs-manifest.json")
        else:
            lock = read_json(root / "config/upstream-lock.json")
            manifest = read_json(root / "config/docs-manifest.json")
        metadata = {
            "schema_version": 1,
            "run_id": args.run_id,
            "created_at": created_at,
            "repository": UPSTREAM_URL.removesuffix(".git"),
            "branch": UPSTREAM_BRANCH,
            "upstream_commit": commit,
            "upstream_tree": git(checkout, "rev-parse", "HEAD^{tree}"),
            "baseline_commit": lock.get("commit"),
            "baseline_lock_sha256": sha256_file(
                source_run / "baseline/upstream-lock.json"
                if args.recovery_run_id
                else root / "config/upstream-lock.json"
            ),
            "baseline_manifest_sha256": sha256_file(
                source_run / "baseline/docs-manifest.json"
                if args.recovery_run_id
                else root / "config/docs-manifest.json"
            ),
            "recovery": recovery,
        }
        write_json_atomic(run / "baseline/upstream-lock.json", lock)
        write_json_atomic(run / "baseline/docs-manifest.json", manifest)
        projection_hashes: dict[str, str] = {}
        for name in ("source-segments.json", "content-map.json"):
            source_file = root / "config" / name
            if args.recovery_run_id:
                preserved = source_run / "baseline" / name
                if preserved.is_file():
                    source_file = preserved
                elif source_file.is_file() and sha256_file(root / "config/upstream-lock.json") != metadata["baseline_lock_sha256"]:
                    raise SyncError(f"cannot recover original {name} after source promotion")
                elif source_file.is_file():
                    projection_lock = read_json(root / "config/projection-lock.json")
                    key = {"source-segments.json": "source_segments", "content-map.json": "content_map"}[name]
                    if projection_lock.get("upstream_commit") != metadata["baseline_commit"] or projection_lock.get("hashes", {}).get(key) != sha256_file(source_file):
                        raise SyncError(f"cannot prove the legacy recovery baseline for {name}")
            if source_file.is_file():
                shutil.copy2(source_file, run / "baseline" / name)
                projection_hashes[name] = sha256_file(source_file)
                if args.recovery_run_id:
                    expected = source_metadata.get("baseline_projection_sha256", {}).get(name)
                    if expected is not None and expected != projection_hashes[name]:
                        raise SyncError(f"recovery baseline {name} differs from source run metadata")
        metadata["baseline_projection_sha256"] = projection_hashes
        locale_config = root / "config/docs-locales.json"
        if args.recovery_run_id and "baseline_derived_locales" in source_metadata:
            metadata["baseline_derived_locales"] = source_metadata["baseline_derived_locales"]
        elif locale_config.is_file():
            metadata["baseline_derived_locales"] = sorted(locale_inventory(locale_config))
        write_json_atomic(run / "run.json", metadata)
        if args.recovery_run_id and (source_run / "evidence").is_dir():
            shutil.copytree(source_run / "evidence", run / "evidence")
            browser_evidence = run / "evidence/browser.json"
            if browser_evidence.is_file():
                browser_evidence.rename(run / f"evidence/inherited-browser-{args.recovery_run_id}.json")
        write_json_atomic(
            root / ".docs-source/current.json",
            {"schema_version": 1, "run_id": args.run_id, "updated_at": utc_now()},
        )
        print(json.dumps(metadata, ensure_ascii=False, indent=2))
        return 0
    except Exception:
        shutil.rmtree(run, ignore_errors=True)
        raise


def compare_locked_file(checkout: Path, record: dict[str, Any]) -> str:
    relative_path = record.get("path")
    expected = record.get("sha256")
    if not isinstance(relative_path, str) or not isinstance(expected, str):
        raise SyncError("invalid locked file record")
    path = checkout / relative_path
    if not path.is_file():
        return "missing"
    return "unchanged" if sha256_file(path) == expected else "changed"


def pairing_format(text: str) -> str:
    if re.search(r"^/[^\s:#]*:$", text, re.MULTILINE) or text.startswith("# Bilingual-pair consistency record for "):
        return "section"
    if re.search(r"^.+\.md: [0-9a-f]{40}$", text, re.MULTILINE):
        return "blob"
    return "unknown"


def validate_pair_records(checkout: Path, records: list[dict[str, Any]]) -> list[str]:
    errors: list[str] = []
    section_pairs: list[str] = []
    for record in records:
        relative_path = record.get("path")
        if not isinstance(relative_path, str) or not relative_path.endswith(".i18n.yaml"):
            errors.append("invalid pairing record path")
            continue
        meta = checkout / relative_path
        if not meta.is_file():
            errors.append(f"missing pairing record {relative_path}")
            continue
        base = relative_path.removesuffix(".i18n.yaml")
        owners = [f"{base}.md", f"{base}.zh.md"]
        text = meta.read_text()
        if pairing_format(text) == "section":
            missing = [owner for owner in owners if not (checkout / owner).is_file()]
            errors.extend(f"missing pair owner {owner}" for owner in missing)
            if not missing:
                section_pairs.append(owners[0])
            continue
        for owner in owners:
            owner_path = checkout / owner
            if not owner_path.is_file():
                errors.append(f"missing pair owner {owner}")
                continue
            filename = Path(owner).name
            match = re.search(rf"^{re.escape(filename)}: ([0-9a-f]{{40}})$", text, re.MULTILINE)
            if match is None:
                errors.append(f"invalid pair hash row for {owner}")
            elif git_blob_hash(owner_path) != match.group(1):
                errors.append(f"pair hash mismatch for {owner}")
    if section_pairs:
        verifier = checkout / "scripts/verify-translation-pairing.ts"
        if not verifier.is_file():
            errors.append("section-keyed pairing requires the frozen official verifier")
        else:
            root = Path(__file__).resolve().parents[4]
            result = run_command(["pnpm", "exec", "tsx", str(verifier), *sorted(section_pairs)], root, check=False)
            if result.returncode != 0:
                errors.append(f"official section pairing verification failed: {(result.stderr or result.stdout).strip()}")
    return errors


def classify_checkout(checkout: Path, lock: dict[str, Any]) -> dict[str, Any]:
    controls = lock.get("controls")
    sources = lock.get("published_sources")
    pairs = lock.get("pairing_records")
    if not isinstance(controls, list) or not isinstance(sources, list) or not isinstance(pairs, list):
        raise SyncError("baseline lock has invalid file lists")
    control_changes = [
        {"path": record.get("path"), "state": compare_locked_file(checkout, record)}
        for record in controls
        if compare_locked_file(checkout, record) != "unchanged"
    ]
    source_changes = [
        {"path": record.get("path"), "state": compare_locked_file(checkout, record)}
        for record in sources
        if compare_locked_file(checkout, record) != "unchanged"
    ]
    pair_errors = validate_pair_records(checkout, pairs)
    formats = sorted({pairing_format((checkout / record["path"]).read_text()) for record in pairs
                      if isinstance(record, dict) and isinstance(record.get("path"), str)
                      and (checkout / record["path"]).is_file()})
    baseline_formats = lock.get("pairing_formats", ["blob"])
    format_transition = {"before": baseline_formats, "after": formats} if formats != baseline_formats else None
    blockers = [
        {"kind": "control_changed", **change}
        for change in control_changes
    ]
    blockers.extend({"kind": "pair_invalid", "message": error} for error in pair_errors)
    if format_transition is not None:
        blockers.append({"kind": "pairing_format_changed", **format_transition})
    blockers.extend(
        {"kind": "source_missing", **change}
        for change in source_changes
        if change["state"] == "missing"
    )
    return {
        "control_changes": control_changes,
        "source_changes": source_changes,
        "pair_errors": pair_errors,
        "pairing_format_transition": format_transition,
        "blockers": blockers,
    }


def manifest_source_paths(manifest: dict[str, Any]) -> set[str]:
    pages = manifest.get("pages")
    if not isinstance(pages, list):
        raise SyncError("reviewed manifest has no pages list")
    sources: set[str] = set()
    for page in pages:
        if not isinstance(page, dict) or not isinstance(page.get("locales"), dict):
            raise SyncError("reviewed manifest has an invalid page entry")
        for locale in ("zh-CN", "en-US"):
            entry = page["locales"].get(locale)
            source = entry.get("source") if isinstance(entry, dict) else None
            if not isinstance(source, str) or not source.startswith("docs/"):
                raise SyncError(f"reviewed manifest has an invalid {locale} source")
            sources.add(source)
    return sources


def current_pair_records(source_paths: set[str]) -> list[dict[str, str]]:
    english = {
        path for path in source_paths
        if path.endswith(".md") and not path.endswith(".zh.md")
    }
    return [
        {"path": path.removesuffix(".md") + ".i18n.yaml"}
        for path in sorted(english)
        if path.removesuffix(".md") + ".zh.md" in source_paths
    ]


def compare_official_catalog(root: Path, checkout: Path, manifest: dict[str, Any]) -> list[str]:
    # Discovery executes the frozen control only in this separate inspection process;
    # it is never imported by the Astro runtime or copied into the site.
    expression = (
        "import(process.argv[1]).then(m => process.stdout.write(JSON.stringify("
        "m.docsPages.map(p => ({locale:p.locale,source:p.source,contentLocale:p.contentLocale})))))"
    )
    result = run_command(["pnpm", "exec", "tsx", "-e", expression, str(checkout / "website/docs.ts")], root, check=False)
    if result.returncode != 0:
        return [f"cannot inspect frozen official catalog: {(result.stderr or result.stdout).strip()}"]
    try:
        published = json.loads(result.stdout)
        if not isinstance(published, list):
            raise ValueError("catalog is not an array")
        official = Counter(({"root": "zh-CN", "en": "en-US"}[p["locale"]], p["source"], p["contentLocale"]) for p in published)
        local = Counter((locale, entry["source"], entry["content_locale"])
                        for page in manifest["pages"] for locale, entry in page["locales"].items())
    except (ValueError, TypeError, KeyError) as error:
        return [f"invalid official or reviewed catalog: {error}"]
    if local != official:
        missing = sorted((official - local).elements())
        extra = sorted((local - official).elements())
        return [f"reviewed catalog differs from frozen official publication; missing={missing}; extra={extra}"]
    return []


def accept_catalog_review(
    root: Path,
    run: Path,
    metadata: dict[str, Any],
    lock: dict[str, Any],
    classification: dict[str, Any],
    review_path: Path,
    candidate_path: Path | None = None,
) -> dict[str, Any]:
    recovery = metadata.get("recovery")
    if not isinstance(recovery, dict) or not isinstance(recovery.get("source_run_id"), str):
        raise SyncError("catalog review is accepted only on a recovery run")
    source_run = runs_root(root) / recovery["source_run_id"]
    source_discovery = read_json(source_run / "reports/discovery.json")
    if source_discovery.get("status") not in {"blocked", "ready"}:
        raise SyncError("catalog review recovery source must have blocked or reviewed discovery")
    if source_discovery.get("status") == "ready" and not source_discovery.get("catalog_review"):
        raise SyncError("ready catalog recovery source has no reviewed catalog evidence")

    review = read_json(review_path)
    manifest_path = candidate_path if candidate_path is not None else root / "config/docs-manifest.json"
    manifest = read_json(manifest_path)
    errors: list[str] = []
    if review.get("status") != "accepted":
        errors.append("review status is not accepted")
    if review.get("baseline_commit") != metadata.get("baseline_commit"):
        errors.append("review baseline commit differs")
    if review.get("upstream_commit") != metadata.get("upstream_commit"):
        errors.append("review upstream commit differs")
    if manifest.get("upstream_commit") != metadata.get("upstream_commit"):
        errors.append("reviewed manifest is not bound to the frozen upstream commit")
    if review.get("manifest_sha256") != sha256_file(manifest_path):
        errors.append("review manifest SHA-256 differs")

    actual_controls = sorted(
        change.get("path") for change in classification["control_changes"]
        if isinstance(change.get("path"), str)
    )
    reviewed_controls = review.get("control_changes")
    if not isinstance(reviewed_controls, list) or sorted(reviewed_controls) != actual_controls:
        errors.append("reviewed control changes differ from frozen discovery")

    baseline_sources = {
        record.get("path") for record in lock.get("published_sources", [])
        if isinstance(record, dict) and isinstance(record.get("path"), str)
    }
    current_sources = manifest_source_paths(manifest)
    added_sources = sorted(current_sources - baseline_sources)
    removed_sources = sorted(baseline_sources - current_sources)
    if review.get("added_sources") != added_sources:
        errors.append("reviewed added sources differ from manifest")
    if review.get("removed_sources") != removed_sources:
        errors.append("reviewed removed sources differ from manifest")
    if review.get("pairing_format_transition") != classification.get("pairing_format_transition"):
        errors.append("reviewed pairing format transition differs from frozen discovery")
    errors.extend(compare_official_catalog(root, run / "checkout", manifest))
    missing_current = sorted(
        path for path in current_sources if not (run / "checkout" / path).is_file()
    )
    if missing_current:
        errors.append(f"reviewed sources missing from frozen checkout: {', '.join(missing_current)}")
    pair_errors = validate_pair_records(run / "checkout", current_pair_records(current_sources))
    if pair_errors:
        errors.extend(pair_errors)
    if errors:
        raise SyncError("catalog review failed:\n- " + "\n- ".join(errors))

    removed = set(removed_sources)
    source_changes = [
        change for change in classification["source_changes"]
        if not (change.get("state") == "missing" and change.get("path") in removed)
    ]
    source_changes.extend({"path": path, "state": "added"} for path in added_sources)
    source_changes.extend({"path": path, "state": "removed"} for path in removed_sources)
    destination = run / "reports/catalog-review.json"
    reviewed_manifest = run / "reports/reviewed-manifest.json"
    if destination.exists() or reviewed_manifest.exists():
        raise SyncError("immutable catalog review already exists")
    reviewed_manifest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(manifest_path, reviewed_manifest)
    if sha256_file(reviewed_manifest) != review.get("manifest_sha256"):
        reviewed_manifest.unlink()
        raise SyncError("catalog manifest changed while it was being reviewed")
    write_json_atomic(destination, review)
    return {
        "control_changes": classification["control_changes"],
        "source_changes": sorted(source_changes, key=lambda item: str(item.get("path"))),
        "pair_errors": [],
        "pairing_format_transition": classification.get("pairing_format_transition"),
        "blockers": [],
        "catalog_review": str(destination.relative_to(run)),
        "reviewed_manifest": str(reviewed_manifest.relative_to(run)),
    }


def command_discover(args: argparse.Namespace) -> int:
    root = repository_root(args.repo_root)
    run_id, run = resolve_run(root, args.run_id)
    output = run / "reports/discovery.json"
    if output.exists():
        raise SyncError("immutable discovery report already exists")
    metadata = read_json(run / "run.json")
    validate_frozen_checkout(run, metadata)
    lock = read_json(run / "baseline/upstream-lock.json")
    classification = classify_checkout(run / "checkout", lock)
    if args.catalog_review:
        classification = accept_catalog_review(
            root, run, metadata, lock, classification, Path(args.catalog_review).resolve(),
            Path(args.catalog_manifest).resolve() if args.catalog_manifest else None,
        )
    elif args.catalog_manifest:
        raise SyncError("--catalog-manifest requires --catalog-review")
    upstream_commit = metadata.get("upstream_commit")
    baseline_commit = metadata.get("baseline_commit")
    if classification["blockers"]:
        status = "blocked"
    elif upstream_commit == baseline_commit:
        status = "no_update"
    elif not classification["source_changes"]:
        status = "no_content_update"
    else:
        status = "ready"
    report = {
        "schema_version": 1,
        "run_id": run_id,
        "created_at": utc_now(),
        "status": status,
        "baseline_commit": baseline_commit,
        "upstream_commit": upstream_commit,
        **classification,
    }
    write_json_atomic(output, report)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 2 if status == "blocked" else 0


def copy_path(source: Path, destination: Path) -> None:
    if destination.exists() or destination.is_symlink():
        if destination.is_dir() and not destination.is_symlink():
            shutil.rmtree(destination)
        else:
            destination.unlink()
    destination.parent.mkdir(parents=True, exist_ok=True)
    if source.is_dir():
        shutil.copytree(source, destination, symlinks=True)
    else:
        shutil.copy2(source, destination)


def command_apply(args: argparse.Namespace) -> int:
    root = repository_root(args.repo_root)
    run_id, run = resolve_run(root, args.run_id)
    receipt_path = run / "apply.json"
    if receipt_path.exists():
        raise SyncError("immutable apply receipt already exists")
    discovery = read_json(run / "reports/discovery.json")
    if discovery.get("status") != "ready":
        raise SyncError(f"apply requires discovery status ready, got {discovery.get('status')}")
    checkout = run / "checkout"
    validate_frozen_checkout(run, read_json(run / "run.json"))
    backup = run / "backup"
    backup.mkdir()
    controlled = [
        "docs",
        "public/wordmark.svg",
        "public/favicon.svg",
        "LICENSE",
        "config/upstream-lock.json",
        "config/upstream-tree.json",
        "config/docs-manifest.json",
    ]
    for relative_path in controlled:
        source = root / relative_path
        if source.exists():
            copy_path(source, backup / relative_path)
    before_lock = sha256_file(root / "config/upstream-lock.json")
    started_at = utc_now()
    try:
        if discovery.get("catalog_review"):
            review = read_json(run / "reports/catalog-review.json")
            reviewed_manifest = run / "reports/reviewed-manifest.json"
            if not reviewed_manifest.is_file() or sha256_file(reviewed_manifest) != review.get("manifest_sha256"):
                raise SyncError("reviewed catalog manifest is missing or differs from its review")
            copy_path(reviewed_manifest, root / "config/docs-manifest.json")
        for relative_path in [
            "docs",
            "LICENSE",
        ]:
            copy_path(checkout / relative_path, root / relative_path)
        copy_path(checkout / "website/public/wordmark.svg", root / "public/wordmark.svg")
        copy_path(checkout / "website/public/favicon.svg", root / "public/favicon.svg")
        result = run_command(
            [
                "pnpm",
                "exec",
                "tsx",
                "scripts/capture-upstream.ts",
                "--source",
                str(checkout),
            ],
            root,
        )
        receipt = {
            "schema_version": 1,
            "run_id": run_id,
            "status": "passed",
            "started_at": started_at,
            "completed_at": utc_now(),
            "backup_path": str(backup.relative_to(root)),
            "before_lock_sha256": before_lock,
            "after_lock_sha256": sha256_file(root / "config/upstream-lock.json"),
            "capture_output": result.stdout.strip(),
        }
        write_json_atomic(receipt_path, receipt)
        print(json.dumps(receipt, ensure_ascii=False, indent=2))
        return 0
    except Exception:
        for relative_path in controlled:
            source = backup / relative_path
            if source.exists():
                copy_path(source, root / relative_path)
        raise


def command_evidence(args: argparse.Namespace) -> int:
    root = repository_root(args.repo_root)
    _, run = resolve_run(root, args.run_id)
    if args.type != "browser":
        raise SyncError("first-version evidence type must be browser")
    source = Path(args.from_file).resolve()
    evidence = read_json(source)
    discovery = read_json(run / "reports/discovery.json")
    validate_browser_evidence(root, run, discovery, evidence)
    destination = run / "evidence/browser.json"
    if destination.exists():
        raise SyncError("browser evidence is append-only and already exists")
    write_json_atomic(destination, evidence)
    print(destination)
    return 0


def input_fingerprint(root: Path) -> tuple[str, list[dict[str, str]]]:
    records: list[dict[str, str]] = []
    for path in sorted(root.rglob("*")):
        if not path.is_file() or path.is_symlink():
            continue
        relative = path.relative_to(root)
        if path.name.startswith(".env") or path.suffix == ".log":
            continue
        if any(part in EXCLUDED_FINGERPRINT_PARTS for part in relative.parts):
            continue
        if any(relative.as_posix().startswith(prefix) for prefix in EXCLUDED_FINGERPRINT_PATHS):
            continue
        records.append({"path": relative.as_posix(), "sha256": sha256_file(path)})
    digest = sha256_bytes(json.dumps(records, separators=(",", ":")).encode())
    return digest, records


def command_fingerprint(args: argparse.Namespace) -> int:
    fingerprint, records = input_fingerprint(repository_root(args.repo_root))
    print(json.dumps({"input_fingerprint": fingerprint, "file_count": len(records)}, ensure_ascii=False, indent=2))
    return 0


def run_gate(root: Path, run: Path, command: list[str], fingerprint: str, index: int) -> dict[str, Any]:
    started_at = utc_now()
    result = run_command(command, root, check=False)
    completed_at = utc_now()
    log = (result.stdout or "") + (result.stderr or "")
    log_path = run / f"ledger/{index:02d}-{'-'.join(command[1:3]).replace('/', '-')}.log"
    log_path.parent.mkdir(parents=True, exist_ok=True)
    log_path.write_text(log)
    receipt = {
        "command": command,
        "started_at": started_at,
        "completed_at": completed_at,
        "exit_code": result.returncode,
        "input_fingerprint": fingerprint,
        "log": str(log_path.relative_to(run)),
        "log_sha256": sha256_file(log_path),
    }
    write_json_atomic(log_path.with_suffix(".json"), receipt)
    if result.returncode != 0:
        raise SyncError(f"validation command failed: {' '.join(command)}; see {log_path}")
    return receipt


def validate_browser_evidence(
    root: Path, run: Path, discovery: dict[str, Any], evidence: dict[str, Any] | None = None
) -> None:
    if discovery.get("status") != "ready":
        return
    evidence_path = run / "evidence/browser.json"
    if evidence is None:
        if not evidence_path.is_file():
            raise SyncError("material synchronization requires imported browser evidence")
        evidence = read_json(evidence_path)
    if evidence.get("status") != "passed" or evidence.get("run_id") != run.name:
        raise SyncError("browser evidence status or run ID is invalid")
    fingerprint, _ = input_fingerprint(root)
    if evidence.get("input_fingerprint") != fingerprint:
        raise SyncError("browser evidence does not match current inputs")
    checks = evidence.get("checks")
    if not isinstance(checks, list) or not checks:
        raise SyncError("browser evidence must contain concrete checks")
    screenshots = (run / "evidence/screenshots").resolve()
    if not screenshots.is_relative_to(run.resolve()):
        raise SyncError("browser evidence directory must be inside the immutable run")
    covered_sources: set[str] = set()
    viewports: set[str] = set()
    themes: set[str] = set()
    for check in checks:
        if not isinstance(check, dict) or not isinstance(check.get("route"), str) or not check["route"].startswith("/"):
            raise SyncError("browser check must name a local route")
        if check.get("viewport") not in {"desktop", "mobile"} or check.get("theme") not in {"light", "dark"}:
            raise SyncError("browser check must specify a supported viewport and theme")
        paths = check.get("source_paths")
        relative = check.get("screenshot")
        digest = check.get("screenshot_sha256")
        if not isinstance(paths, list) or not paths or not all(isinstance(path, str) for path in paths):
            raise SyncError("browser check must name its source paths")
        if not isinstance(relative, str) or Path(relative).is_absolute() or not isinstance(digest, str):
            raise SyncError("browser check must bind a screenshot and SHA-256")
        screenshot = (run / relative).resolve()
        if not screenshot.is_relative_to(screenshots) or not screenshot.is_file() or sha256_file(screenshot) != digest:
            raise SyncError("browser screenshot is missing, outside the evidence directory, or changed")
        covered_sources.update(paths)
        viewports.add(check["viewport"])
        themes.add(check["theme"])
    if viewports != {"desktop", "mobile"} or themes != {"light", "dark"}:
        raise SyncError("browser evidence must cover desktop, mobile, light, and dark")
    source_paths = {
        change.get("path")
        for change in discovery.get("source_changes", [])
        if isinstance(change, dict) and change.get("state") in {"changed", "added"}
    }
    missing = sorted(path for path in source_paths if isinstance(path, str) and path not in covered_sources)
    if missing:
        raise SyncError(f"browser evidence does not cover changed sources: {', '.join(missing)}")


def translation_coverage(root: Path, baseline: list[str]) -> list[dict[str, Any]]:
    configured = locale_inventory(root / "config/docs-locales.json")
    projected = locale_inventory(root / ".cache/projected-locales.json")
    dropped = sorted(set(baseline) - configured.keys())
    if dropped:
        raise SyncError(f"removed baseline locales: {', '.join(dropped)}")
    if not configured or configured.keys() != projected.keys():
        missing = sorted(configured.keys() - projected.keys())
        extra = sorted(projected.keys() - configured.keys())
        raise SyncError(f"incomplete translation coverage: pending={missing}, unexpected={extra}")

    official = read_json(root / "reports/projection-output.json")["pages"]
    summary = []
    for code, config in configured.items():
        actual = projected[code]
        source = config["source"]
        if actual["source"] != source or actual["route_prefix"] != config["route_prefix"]:
            raise SyncError(f"{code}: projected source or route prefix differs from configuration")
        expected = {p["page_id"] for p in official if p["locale"] == source}
        pages = actual.get("pages")
        if not expected or not isinstance(pages, dict) or expected != pages.keys():
            raise SyncError(f"{code}: translated page IDs differ from {source}")
        summary.append({"locale": code, "source": source, "pages": len(pages)})
    return summary


def command_translate(args: argparse.Namespace) -> int:
    root = repository_root(args.repo_root)
    # Only this explicit pre-verification step may invoke Codex. A failed batch
    # leaves its saved dictionary entries available to the next invocation.
    if not args.check_only:
        run_command(["pnpm", "run", "content:project", "--sources-only"], root, capture=False)
        run_command(["pnpm", "run", "translate", "--upstream-diff"], root, capture=False)
    run_command(["pnpm", "run", "content:project"], root, capture=False)
    if args.check_only:
        run_command(["pnpm", "run", "translate", "--check-only"], root, capture=False)
    summary = translation_coverage(root, [])
    for gate in ("translate:audit", "content:audit"):
        run_command(["pnpm", "run", gate], root, capture=False)
    print(json.dumps({"translations": summary}, ensure_ascii=False, indent=2))
    return 0


def command_verify(args: argparse.Namespace) -> int:
    root = repository_root(args.repo_root)
    run_id, run = resolve_run(root, args.run_id)
    verification = run / "verification.json"
    if verification.exists():
        raise SyncError("formal verification is immutable and already exists")
    discovery = read_json(run / "reports/discovery.json")
    if discovery.get("status") == "blocked":
        raise SyncError("blocked discovery cannot be verified")
    if discovery.get("status") == "ready" and not (run / "apply.json").is_file():
        raise SyncError("material discovery must be applied before verification")
    started_at = utc_now()
    try:
        validate_browser_evidence(root, run, discovery)
        fingerprint, records = input_fingerprint(root)
        write_json_atomic(
            run / "metadata/input-fingerprint.json",
            {"schema_version": 1, "sha256": fingerprint, "files": records},
        )
        commands = [
            ["pnpm", "test"],
            ["pnpm", "exec", "tsc", "--noEmit"],
            ["pnpm", "run", "docs:check"],
            ["pnpm", "run", "content:segments"],
            ["pnpm", "run", "content:project"],
            ["pnpm", "run", "translate", "--check-only"],
            ["pnpm", "run", "translate:audit"],
            ["pnpm", "run", "content:audit"],
            ["pnpm", "run", "check"],
            ["pnpm", "run", "build"],
            ["pnpm", "run", "seo:audit"],
            ["pnpm", "run", "docs:routes"],
        ]
        receipts = []
        baseline = read_json(run / "run.json").get("baseline_derived_locales", [])
        for index, command in enumerate(commands, 1):
            receipts.append(run_gate(root, run, command, fingerprint, index))
            if command == ["pnpm", "run", "content:project"]:
                translation_coverage(root, baseline)
        translations = translation_coverage(root, baseline)
        current_fingerprint, _ = input_fingerprint(root)
        if current_fingerprint != fingerprint:
            raise SyncError("repository input changed during formal verification")
        sitemap, children = sitemap_hashes(root)
        result = {
            "schema_version": 1,
            "run_id": run_id,
            "status": "passed",
            "started_at": started_at,
            "completed_at": utc_now(),
            "input_fingerprint": fingerprint,
            "receipts": receipts,
            "translations": translations,
            "sitemap_sha256": sitemap,
            "sitemap_children_sha256": children,
            "browser_evidence": "evidence/browser.json" if discovery.get("status") == "ready" else None,
        }
        write_json_atomic(verification, result)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    except Exception as error:
        write_json_atomic(
            verification,
            {
                "schema_version": 1,
                "run_id": run_id,
                "status": "blocked",
                "started_at": started_at,
                "completed_at": utc_now(),
                "blocker": str(error),
            },
        )
        raise


def render_result(run_id: str, discovery: dict[str, Any], verification: dict[str, Any]) -> str:
    source_changes = discovery.get("source_changes", [])
    rows = []
    for change in source_changes:
        if not isinstance(change, dict):
            continue
        path = change.get("path", "unknown")
        state = change.get("state", "unknown")
        level = "高" if state in {"added", "removed"} else "中"
        rows.append(f"| `{path}` | {state} | {level} | 官方双语内容变更，建议抽查语义与渲染 |")
    table = "\n".join(rows) if rows else "| — | 无正文变化 | — | 译本覆盖见上表 |"
    translations = "\n".join(
        f"| {item['locale']} | {item['source']} | {item['pages']} |"
        for item in verification.get("translations", [])
    ) or "| — | 旧验证记录未提供译本覆盖信息 | — |"
    return f"""# DeepSeek Harness 文档同步结果

## 同步结果

- Run ID：`{run_id}`
- 状态：`{verification.get('status')}`
- Discovery：`{discovery.get('status')}`
- 上游：`{discovery.get('baseline_commit')}` → `{discovery.get('upstream_commit')}`
- 官方原文语言为 zh-CN 和 en-US。

## 已验证的派生译本

| 语言 | 来源 | 页面数 |
| --- | --- | --- |
{translations}

## 更新页面总览

| 官方来源 | 变化 | 程度 | 说明 |
| --- | --- | --- | --- |
{table}

## 菜单变化

{('无。' if not discovery.get('control_changes') else ('publication control 变化已通过精确目录审阅并绑定到本次冻结输入。' if discovery.get('catalog_review') else '存在阻断性的 publication control 变化；本结果不应发布。'))}

## 修改程度说明

- 低：字面量或链接小改动。
- 中：有界正文、代码、表格或图片变化。
- 高：目录、路由、架构、协议、安全或大规模结构变化。

## 正文/组件变化页面

本报告以冻结 Git checkout、官方 Git blob、SHA-256、构建收据和浏览器证据为准。
"""


def command_result(args: argparse.Namespace) -> int:
    root = repository_root(args.repo_root)
    run_id, run = resolve_run(root, args.run_id)
    immutable = run / "reports/result.md"
    if immutable.exists():
        raise SyncError("immutable result already exists")
    verification = read_json(run / "verification.json")
    if verification.get("status") != "passed":
        raise SyncError("result requires passed formal verification")
    discovery = read_json(run / "reports/discovery.json")
    text = render_result(run_id, discovery, verification)
    write_text_atomic(immutable, text)
    write_text_atomic(root / "diff/result.md", text)
    write_json_atomic(
        root / "diff/latest.json",
        {
            "schema_version": 1,
            "run_id": run_id,
            "result_sha256": sha256_file(immutable),
            "published_at": utc_now(),
        },
    )
    print(immutable)
    return 0


def parser() -> argparse.ArgumentParser:
    root_parser = argparse.ArgumentParser(description=__doc__)
    subparsers = root_parser.add_subparsers(dest="command", required=True)

    check = subparsers.add_parser("check")
    check.add_argument("--repo-root", default=".")
    check.add_argument("--require-update", action="store_true")
    check.set_defaults(handler=command_check)

    translate = subparsers.add_parser("translate", help="Refresh and audit all derived translations before evidence capture")
    translate.add_argument("--repo-root", default=".")
    translate.add_argument("--check-only", action="store_true", help="Reproject and validate without invoking Codex or writing dictionaries")
    translate.set_defaults(handler=command_translate)

    prepare = subparsers.add_parser("prepare")
    prepare.add_argument("--repo-root", default=".")
    prepare.add_argument("--run-id", required=True)
    prepare.add_argument("--recovery-run-id")
    prepare.add_argument("--upstream-path")
    prepare.add_argument("--allow-test-upstream", action="store_true", help=argparse.SUPPRESS)
    prepare.set_defaults(handler=command_prepare)

    fingerprint = subparsers.add_parser("fingerprint")
    fingerprint.add_argument("--repo-root", default=".")
    fingerprint.set_defaults(handler=command_fingerprint)

    discover = subparsers.add_parser("discover")
    discover.add_argument("--repo-root", default=".")
    discover.add_argument("--run-id")
    discover.add_argument("--catalog-review")
    discover.add_argument("--catalog-manifest", help="reviewed candidate manifest staged until apply")
    discover.set_defaults(handler=command_discover)

    for name, handler in [
        ("apply", command_apply),
        ("verify", command_verify),
        ("result", command_result),
    ]:
        command = subparsers.add_parser(name)
        command.add_argument("--repo-root", default=".")
        command.add_argument("--run-id")
        command.set_defaults(handler=handler)

    evidence = subparsers.add_parser("evidence")
    evidence.add_argument("--repo-root", default=".")
    evidence.add_argument("--run-id")
    evidence.add_argument("--type", required=True)
    evidence.add_argument("--from-file", required=True)
    evidence.set_defaults(handler=command_evidence)
    return root_parser


def main(argv: list[str] | None = None) -> int:
    arguments = parser().parse_args(argv)
    try:
        return int(arguments.handler(arguments))
    except SyncError as error:
        print(f"diff-translation: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
