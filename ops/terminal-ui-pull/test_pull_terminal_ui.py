import base64
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import pull_terminal_ui as ui


class Fixture:
    sha = "a" * 40
    tree = "b" * 40
    public = "c" * 40

    def __init__(self):
        self.assets = {name: ("asset:" + name).encode() for name in ui.ASSETS}
        self.source = [
            {"path": n, "sha": ui.file_digest(d), "mode": "100644", "type": "blob", "size": len(d)}
            for n, d in self.assets.items()
        ]
        self.repo = {"id": ui.REPO_ID, "full_name": ui.REPO}
        self.run = {
            "path": ui.WORKFLOW, "status": "completed", "conclusion": "success", "event": "push",
            "head_branch": "main", "head_sha": self.sha, "repository": self.repo, "head_repository": self.repo,
        }
        self.branch_reads = 0
        self.move = False
        self.corrupt = False
        self.blob_calls = 0

    def __call__(self, path):
        if path == "/branches/main":
            self.branch_reads += 1
            current = "f" * 40 if self.move and self.branch_reads > 1 else self.sha
            return {"name": "main", "commit": {"sha": current, "commit": {"tree": {"sha": self.tree}}}}
        if path.startswith("/actions/workflows/validate.yml/runs?"):
            return {"workflow_runs": [self.run]}
        if path == "/git/trees/" + self.tree:
            return {"sha": self.tree, "truncated": False, "tree": [{"path": "public", "mode": "040000", "type": "tree", "sha": self.public}]}
        if path == "/git/trees/" + self.public:
            return {"sha": self.public, "truncated": False, "tree": self.source}
        if path.startswith("/git/blobs/"):
            self.blob_calls += 1
            sha = path.rsplit("/", 1)[1]
            data = next(value for value in self.assets.values() if ui.file_digest(value) == sha)
            encoded = base64.b64encode(data if not self.corrupt else b"x" + data[1:]).decode()
            return {"encoding": "base64", "sha": sha, "size": len(data), "content": encoded}
        raise AssertionError(f"Unexpected network request: {path}")


class TerminalPullTests(unittest.TestCase):
    def test_exact_assets_and_second_main_check(self):
        f = Fixture()
        self.assertEqual(ui.candidate(get=f), (f.sha, f.assets))
        self.assertEqual(f.blob_calls, 4)
        self.assertEqual(f.branch_reads, 2)

    def test_pending_foreign_and_noop_candidates(self):
        f = Fixture()
        self.assertIsNone(ui.candidate(current=f.sha, get=f))
        self.assertIsNone(ui.candidate(hold=f.sha, get=f))
        f.run["status"] = "in_progress"
        self.assertIsNone(ui.candidate(get=f))
        f.run["status"] = "completed"
        f.run["head_repository"] = {"id": -1, "full_name": ui.REPO}
        self.assertIsNone(ui.candidate(get=f))
        self.assertEqual(f.blob_calls, 0)

    def test_rejects_symlinks_corruption_and_race(self):
        for reason in ("symlink", "corruption", "moving_main"):
            with self.subTest(reason=reason):
                f = Fixture()
                if reason == "symlink":
                    f.source[0]["mode"] = "120000"
                elif reason == "corruption":
                    f.corrupt = True
                else:
                    f.move = True
                with self.assertRaises(ui.Reject):
                    ui.candidate(get=f)

    def test_activate_and_rollback_keep_the_previous_files(self):
        f = Fixture()
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            release = root / "releases" / "bootstrap"
            release.mkdir(parents=True)
            for name in ui.ASSETS:
                (release / name).write_text("old")
            ui.set_pointer(root, "current", "bootstrap")
            ui.activate(root, f.sha, f.assets)
            self.assertEqual(ui.pointer(root, "current"), f.sha)
            self.assertEqual(ui.pointer(root, "previous"), "bootstrap")
            self.assertEqual((root / "current" / "terminal.mjs").read_bytes(), f.assets["terminal.mjs"])
            ui.rollback(root)
            self.assertEqual(ui.pointer(root, "current"), "bootstrap")
            self.assertEqual(ui.held_release(root), f.sha)
            self.assertIsNone(ui.candidate(hold=ui.held_release(root), get=f))
            self.assertEqual((root / "current" / "terminal.mjs").read_text(), "old")

    def test_pointer_failure_preserves_current(self):
        f = Fixture()
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "releases" / "bootstrap").mkdir(parents=True)
            ui.set_pointer(root, "current", "bootstrap")
            actual = ui.set_pointer
            def set_except_current(base, name, label):
                if name == "current":
                    raise OSError("simulated rename failure")
                return actual(base, name, label)
            with patch.object(ui, "set_pointer", side_effect=set_except_current):
                with self.assertRaises(OSError):
                    ui.activate(root, f.sha, f.assets)
            self.assertEqual(ui.pointer(root, "current"), "bootstrap")


if __name__ == "__main__":
    unittest.main()
