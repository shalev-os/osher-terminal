#!/usr/bin/env python3
"""Pull only the validated, public terminal UI. Never execute downloaded code."""
from argparse import ArgumentParser
from base64 import b64decode
from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import tempfile
import urllib.error
import urllib.parse
import urllib.request

REPO = "shalev-os/osher-terminal"
REPO_ID = 1502169976
WORKFLOW = ".github/workflows/validate.yml"
ASSETS = ("index.html", "terminal.css", "terminal.mjs", "connection.mjs")
MAX_ASSET = 512 * 1024
MAX_JSON = 1024 * 1024
STATE = Path("/var/lib/osher-terminal-ui")
LIVE = Path("/opt/osher-web-terminal/public")
SHA = re.compile(r"[0-9a-f]{40}\Z")


class Reject(ValueError):
    """An expected fail-closed refusal; there is nothing to activate."""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def api(path):
    # The hostname is constant; no URLs from responses or outbound credentials.
    if not path.startswith("/") or path.startswith("//"):
        raise Reject("Invalid API path")
    request = urllib.request.Request("https://api.github.com/repos/" + REPO + path, headers={
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "osher-terminal-ui-pull/1",
    })
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    with opener.open(request, timeout=8) as response:
        body = response.read(MAX_JSON + 1)
    if len(body) > MAX_JSON:
        raise Reject("GitHub response too large")
    return json.loads(body)


def oid(value):
    if not isinstance(value, str) or not SHA.fullmatch(value):
        raise Reject("Invalid Git object ID")
    return value


def main_tip(get=api):
    response = get("/branches/main")
    if response["name"] != "main":
        raise Reject("Unexpected default branch")
    commit = response["commit"]
    return oid(commit["sha"]), oid(commit["commit"]["tree"]["sha"])


def trusted_repo(value):
    return isinstance(value, dict) and value.get("id") == REPO_ID and value.get("full_name") == REPO


def validated(sha, get=api):
    response = get("/actions/workflows/validate.yml/runs?" + urllib.parse.urlencode({
        "branch": "main", "event": "push", "head_sha": oid(sha), "per_page": 10,
    }))
    for run in response["workflow_runs"]:
        if (run.get("head_branch") == "main" and run.get("head_sha") == sha
                and run.get("event") == "push"
                and str(run.get("path", "")).split("@", 1)[0] == WORKFLOW
                and trusted_repo(run.get("repository")) and trusted_repo(run.get("head_repository"))):
            # Do not look for an older successful run behind a failed or in-flight run.
            return run.get("status") == "completed" and run.get("conclusion") == "success"
    return False


def source_tree(sha, get):
    response = get("/git/trees/" + oid(sha))
    if response.get("truncated") is not False or response.get("sha") != sha:
        raise Reject("Incomplete or unexpected Git tree")
    entries = {}
    for item in response["tree"]:
        if item["path"] in entries:
            raise Reject("Duplicate Git tree path")
        entries[item["path"]] = item
    return entries


def file_digest(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode("ascii") + b"\0" + data, usedforsecurity=False).hexdigest()


def fetch_assets(tree, get=api):
    public = source_tree(tree, get).get("public", {})
    if public.get("type") != "tree" or public.get("mode") != "040000":
        raise Reject("UI source is not a Git directory")
    items = source_tree(oid(public.get("sha")), get)
    assets = {}
    for name in ASSETS:
        item = items.get(name, {})
        size = item.get("size")
        if item.get("mode") != "100644" or item.get("type") != "blob" or not isinstance(size, int) or not 0 < size <= MAX_ASSET:
            raise Reject("Unexpected UI asset type or size")
        ident = oid(item.get("sha"))
        blob = get("/git/blobs/" + ident)
        if blob.get("encoding") != "base64" or blob.get("sha") != ident or blob.get("size") != size:
            raise Reject("Unexpected Git blob response")
        data = b64decode("".join(blob["content"].split()), validate=True)
        if len(data) != size or file_digest(data) != ident:
            raise Reject("UI asset does not match its immutable Git object")
        data.decode("utf-8")
        assets[name] = data
    return assets


def candidate(current=None, hold=None, get=api):
    sha, tree = main_tip(get)
    if sha in (current, hold) or not validated(sha, get):
        return None
    assets = fetch_assets(tree, get)
    if main_tip(get) != (sha, tree):
        raise Reject("Main changed while staging")
    return sha, assets


def pointer(base, name):
    item = base / name
    try:
        dest = os.readlink(item)
    except FileNotFoundError:
        return None
    if not dest.startswith("releases/"):
        raise Reject("Unsafe UI release pointer")
    label = dest.removeprefix("releases/")
    if label != "bootstrap":
        oid(label)
    target = base / dest
    if not stat.S_ISDIR(target.lstat().st_mode):
        raise Reject("UI release pointer does not address a real directory")
    return label


def set_pointer(base, name, label):
    if label != "bootstrap":
        oid(label)
    with tempfile.TemporaryDirectory(prefix=".pointer-", dir=base) as tmp:
        staged = Path(tmp) / "link"
        staged.symlink_to("releases/" + label)
        os.replace(staged, base / name)


def verify_existing(path, assets):
    if not stat.S_ISDIR(path.lstat().st_mode) or set(x.name for x in path.iterdir()) != set(ASSETS):
        raise Reject("Unexpected files in existing release")
    for name, data in assets.items():
        item = path / name
        if not stat.S_ISREG(item.lstat().st_mode) or item.stat().st_size != len(data) or item.read_bytes() != data:
            raise Reject("Existing release has unexpected contents")


def activate(base, sha, assets):
    oid(sha)
    if set(assets) != set(ASSETS):
        raise Reject("Invalid UI asset set")
    current = pointer(base, "current")
    if not current:
        raise Reject("A known-good initial release is required")
    releases = base / "releases"
    if not stat.S_ISDIR(releases.lstat().st_mode):
        raise Reject("UI release directory is not a directory")
    path = releases / sha
    if path.exists() or path.is_symlink():
        verify_existing(path, assets)
    else:
        with tempfile.TemporaryDirectory(prefix=".stage-", dir=releases) as tmp:
            folder = Path(tmp) / "release"
            folder.mkdir(mode=0o755)
            for name, data in assets.items():
                with (folder / name).open("xb") as output:
                    output.write(data)
                    os.fchmod(output.fileno(), 0o644)
                    output.flush()
                    os.fsync(output.fileno())
            folder.chmod(0o755)
            os.rename(folder, path)
    set_pointer(base, "previous", current)
    set_pointer(base, "current", sha)
    # Old real release directories only; never unlink bootstrap or arbitrary paths.
    for old in releases.iterdir():
        if SHA.fullmatch(old.name) and old.name not in (sha, current) and stat.S_ISDIR(old.lstat().st_mode):
            try:
                shutil.rmtree(old)
            except OSError:
                print("Old UI release could not be pruned; new release is active.")


def held_release(base):
    path = base / "hold"
    try:
        with path.open() as marker:
            return oid(marker.read(42).strip())
    except FileNotFoundError:
        return None


def rollback(base):
    active, previous = pointer(base, "current"), pointer(base, "previous")
    if not active or not previous or active == previous or active == "bootstrap":
        raise Reject("No distinct prior UI release to restore")
    # Suppress redeploying the rejected revision, even if a scheduled poll follows.
    with tempfile.NamedTemporaryFile(mode="w", dir=base, delete=False) as out:
        name = out.name
        out.write(active + "\n")
        out.flush()
        os.fsync(out.fileno())
    try:
        os.replace(name, base / "hold")
    finally:
        Path(name).unlink(missing_ok=True)
    set_pointer(base, "current", previous)


@contextmanager
def lock(base):
    fd = os.open(base / "lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        os.close(fd)


def main():
    parser = ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--apply", action="store_true", help="activate a validated release")
    action.add_argument("--rollback", action="store_true", help="restore previous release and hold the rejected SHA")
    args = parser.parse_args()
    if os.geteuid() == 0:
        raise Reject("Run as the dedicated non-root deployment account")
    if not args.apply and not args.rollback:
        result = candidate()
        print(f"Dry run verified {result[0]}" if result else "No eligible release.")
        return
    if not LIVE.is_symlink() or os.readlink(LIVE) != str(STATE / "current"):
        raise Reject("Live UI is not wired to the managed release pointer")
    with lock(STATE):
        if args.rollback:
            rollback(STATE)
            print("Previous terminal UI restored; rejected SHA held.")
            return
        result = candidate(pointer(STATE, "current"), held_release(STATE))
        if result:
            activate(STATE, *result)
            print(f"Terminal UI activated: {result[0]}")
        else:
            print("No eligible new terminal UI.")


if __name__ == "__main__":
    try:
        main()
    except Reject as e:
        raise SystemExit(str(e))
    except (OSError, ValueError, TypeError, AttributeError, KeyError, urllib.error.URLError):
        raise SystemExit("Terminal UI pull failed; consult the installed unit and GitHub run.")
