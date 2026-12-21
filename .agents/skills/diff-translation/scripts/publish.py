#!/usr/bin/env python3
"""Publish a reviewed, verified sync via main and notify IndexNow once."""

import argparse
import json
import re
import subprocess
import sys
import time
from html.parser import HTMLParser
from urllib.request import urlopen

from snapshot_manager import (
    SITE_HOST as HOST, SyncError, git, input_fingerprint, locale_inventory, normalize_remote,
    read_json, repository_root, resolve_run, run_command, sha256_bytes, sha256_file, sitemap_hashes, utc_now,
)

REPOSITORY = "https://github.com/goo-yyh/deepseek-harness-docs"
KEY = "3ad568e2babd4212b27130365f0c7a16.txt"
FORBIDDEN = re.compile(
    r"(^|/)(?:\.env[^/]*|node_modules|\.astro|\.cache|dist|\.docs-source|diff|\.vercel|\.chat|"
    r"\.playwright-cli|__pycache__)(/|$)|^(?:src/content/docs|public/assets/docs|output/playwright)/|"
    r"\.(?:log|pem|p12|key)$|(?:^|/)(?:cookies\.json|id_rsa|id_ed25519)$"
)
SECRET = re.compile(
    r"^\+.*(?:-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{32,}|"
    r"github_pat_[A-Za-z0-9_]{50,}|sk-(?:proj-)?[A-Za-z0-9_-]{32,}|AKIA[A-Z0-9]{16})",
    re.MULTILINE,
)


def record(path, **fields):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x") as stream:
        json.dump({"at": utc_now(), **fields}, stream, indent=2)
        stream.write("\n")


def remote_head(root):
    rows = git(root, "ls-remote", "--exit-code", "origin", "refs/heads/main")
    return rows.split()[0]


def checked_tree(root):
    if git(root, "branch", "--show-current") != "main":
        raise SyncError("publish requires local main")
    for args in ([], ["--push"]):
        if normalize_remote(git(root, "remote", "get-url", *args, "--all", "origin")) != REPOSITORY:
            raise SyncError("unexpected origin URL")
    if git(root, "diff", "--name-only") or git(root, "ls-files", "--others", "--exclude-standard"):
        raise SyncError("unreviewed unstaged or untracked files, isolate the sync before publishing")
    git(root, "diff", "--cached", "--check")
    files = git(root, "diff", "--cached", "--no-renames", "--name-only", "--diff-filter=ACMT", "-z")
    if any(FORBIDDEN.search(path) for path in files.split("\0")):
        raise SyncError("generated or local-only file staged")
    if SECRET.search(git(root, "diff", "--cached", "--no-ext-diff", "--no-textconv", "-U0")):
        raise SyncError("possible credential in staged additions")
    return git(root, "write-tree")


def publish_git(root, directory, run_id):
    tree = checked_tree(root)
    head = git(root, "rev-parse", "HEAD")
    remote = remote_head(root)
    plan = directory / "plan.json"
    if not plan.exists():
        if head != remote:
            raise SyncError("local main and origin/main differ before publication")
        if tree == git(root, "rev-parse", "HEAD^{tree}"):
            raise SyncError("no staged sync changes, skip publication")
        record(plan, base=head, tree=tree)
    expected = read_json(plan)
    base = expected["base"]
    if tree != expected["tree"]:
        raise SyncError("staged tree differs from original publication plan")
    if head == base and remote == base:
        git(root, "commit", "-m", f"Sync multilingual Harness documentation ({run_id})")
        head = git(root, "rev-parse", "HEAD")
    if (git(root, "show", "-s", "--format=%P", head) != base
            or git(root, "rev-parse", f"{head}^{{tree}}") != tree or checked_tree(root) != tree):
        raise SyncError("unexpected commit parent, tree or working state")
    if remote == base:
        git(root, "push", "origin", f"{head}:refs/heads/main")
    if remote_head(root) != head:
        raise SyncError("origin/main differs from the reviewed commit")
    return head


def vercel(root, path):
    result = subprocess.run(["vercel", "api", path, "--raw"], cwd=root, timeout=45,
                            text=True, capture_output=True)
    if result.returncode:
        raise SyncError("Vercel API lookup failed, check CLI login and project linkage")
    return json.loads(result.stdout)


def production(root, project, sha, timeout=1800):
    team, project_id = project["orgId"], project["projectId"]
    deadline = time.monotonic() + timeout
    while True:
        data = vercel(root, f"/v6/deployments?projectId={project_id}&teamId={team}&target=production&limit=20")
        match = next((d for d in data["deployments"] if d.get("projectId") == project_id
                      and d.get("target") == "production" and d.get("meta", {}).get("githubCommitSha") == sha
                      and d["meta"].get("githubCommitRef") == "main"), None)
        state = match["readyState"] if match else "WAITING"
        if state in ("ERROR", "CANCELED", "CANCELLED"):
            raise SyncError(f"production {match['uid']} ended in {state}")
        if state == "READY":
            alias = vercel(root, f"/v13/deployments/{HOST}?teamId={team}")
            if (alias["id"] == match["uid"] and alias["projectId"] == project_id
                    and alias["target"] == "production" and alias["readyState"] == "READY"
                    and alias["meta"]["githubCommitSha"] == sha and HOST in alias["alias"]):
                return alias["id"]
        if time.monotonic() >= deadline:
            raise SyncError(f"production or alias not ready for {sha} ({state}), resume this run later")
        time.sleep(15)


class PageIdentity(HTMLParser):
    def __init__(self, data):
        super().__init__()
        self.languages, self.canonicals = [], []
        self.feed(data.decode("utf-8"))

    def handle_starttag(self, tag, attrs):
        props = dict(attrs)
        if tag == "html":
            self.languages.append(props.get("lang"))
        if tag == "link" and props.get("rel") == "canonical":
            self.canonicals.append(props.get("href"))


def fetch(path):
    url = f"https://{HOST}/{path}"
    with urlopen(url, timeout=25) as response:
        if response.status != 200 or response.url != url:
            raise SyncError(f"unexpected production response for {path}")
        return response.read()


def verify_live(root, verified_sitemaps=None):
    sitemap, children = sitemap_hashes(root)
    if verified_sitemaps is not None and (sitemap, children) != verified_sitemaps:
        raise SyncError("verified sitemaps changed while waiting for production")
    files = {KEY: sha256_file(root / "dist" / KEY), "sitemap.xml": sitemap, **children}
    for name, digest in files.items():
        if sha256_bytes(fetch(name)) != digest:
            raise SyncError(f"production {name} differs from verified build")
    prefixes = {"zh-CN": "", "en-US": "/en"}
    prefixes.update({code: row["route_prefix"] for code, row in locale_inventory(root / "config/docs-locales.json").items()})
    for code, prefix in prefixes.items():
        path = (prefix + "/start").lstrip("/")
        for data in ((root / "dist" / path / "index.html").read_bytes(), fetch(path)):
            page = PageIdentity(data)
            if page.languages != [code] or page.canonicals != [f"https://{HOST}/{path}"]:
                raise SyncError(f"incorrect language or canonical for {path}")
    return list(prefixes)


def publish(root, run_id):
    _, run = resolve_run(root, run_id)
    directory = run / "publication"
    receipt = directory / "indexnow.json"
    attempt = directory / "indexnow-attempt.json"
    if receipt.exists():
        return read_json(receipt)
    if attempt.exists():
        raise SyncError("IndexNow attempt already recorded, reconcile its outcome before any retry")
    discovery = read_json(run / "reports/discovery.json")
    if discovery.get("status") != "ready" or not (run / "apply.json").is_file():
        raise SyncError("only an applied material sync can publish")
    verification = read_json(run / "verification.json")
    verified_sitemaps = (verification.get("sitemap_sha256"), verification.get("sitemap_children_sha256", {}))
    if (verification.get("status") != "passed" or verification.get("run_id") != run_id
            or not verification.get("translations") or not (run / "reports/result.md").is_file()
            or verification.get("input_fingerprint") != input_fingerprint(root)[0]
            or sitemap_hashes(root) != verified_sitemaps):
        raise SyncError("missing or stale verification, result, translations or sitemap")
    run_command(["pnpm", "run", "indexnow:check"], root)
    project = read_json(root / ".vercel/project.json")
    current = vercel(root, f"/v13/deployments/{HOST}?teamId={project['orgId']}")
    if current["projectId"] != project["projectId"]:
        raise SyncError("linked project does not own the production hostname")
    sha = publish_git(root, directory, run_id)
    print(f"origin/main: {sha}", flush=True)
    deployment = production(root, project, sha)
    languages = verify_live(root, verified_sitemaps)
    if (sitemap_hashes(root) != verified_sitemaps
            or input_fingerprint(root)[0] != verification["input_fingerprint"]):
        raise SyncError("verified build or inputs changed while waiting for production")
    if remote_head(root) != sha or production(root, project, sha, timeout=0) != deployment:
        raise SyncError("main or the production alias moved during validation")
    details = dict(run_id=run_id, commit=sha, deployment=deployment, host=HOST,
                   languages=languages, sitemap_sha256=verified_sitemaps[0],
                   sitemap_children_sha256=verified_sitemaps[1])
    record(attempt, **details)
    result = run_command(["pnpm", "run", "indexnow:submit"], root)
    status = re.search(r"IndexNow response \(1/1\): (200|202)\b", result.stdout)
    count = re.search(r"Submitted (\d+) URL", result.stdout)
    if not status or not count:
        raise SyncError("unrecognized IndexNow receipt, do not resubmit automatically")
    record(receipt, **details, http_status=int(status[1]), url_count=int(count[1]))
    return read_json(receipt)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run-id", required=True)
    parser.add_argument("--repo-root", default=".")
    args = parser.parse_args()
    try:
        print(json.dumps(publish(repository_root(args.repo_root), args.run_id), indent=2))
    except (SyncError, OSError, ValueError, KeyError, subprocess.TimeoutExpired) as error:
        sys.exit(f"publish: {error}")
