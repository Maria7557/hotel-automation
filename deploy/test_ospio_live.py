import json
import hashlib
import shutil
import tempfile
import unittest
import zipfile
from pathlib import Path
from subprocess import CompletedProcess
from unittest.mock import patch
from ospio_live import REPO, WORKFLOW, WORKFLOW_ID, github_digest, import_zip, migration_sql, prune_old_builds, sha256


class LiveReleaseTest(unittest.TestCase):
    def test_cleanup_removes_only_obsolete_ospio_builds(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            source = root / "opt" / "current"
            web = root / "www" / "hotel-automation"
            label = "20261219T103000123456Z-0123456789ab"
            latest_pair = "20261219T104000123456Z-abcdef012345"
            orphan = "20261219T105000123456Z-fedcba987654"
            obsolete = [
                source.with_name(f".ospio-retained-current-{label}"),
                web.with_name(f".ospio-retained-hotel-automation-{label}"),
                source.with_name(f".candidate-{label}"),
                web.with_name(f".ospio-candidate-{label}"),
                source.with_name(f".ospio-retained-current-{orphan}"),
            ]
            preserved = [source, web, web.with_name("hotel-automation.previous"),
                         source.with_name(f".ospio-retained-current-{latest_pair}"),
                         web.with_name(f".ospio-retained-hotel-automation-{latest_pair}"),
                         web.with_name(f".ospio-retained-other-app-{label}"),
                         source.with_name(".candidate-manual"), root / "runner" / f"backup-{label}"]
            for path in obsolete + preserved:
                path.mkdir(parents=True)
            mount = obsolete[0] / "uploads"
            mount.mkdir()
            with patch("ospio_live.SOURCE", source), patch("ospio_live.WEB", web), patch("ospio_live.run") as run:
                run.return_value = CompletedProcess([], 0, json.dumps({"filesystems": [{"target": str(mount)}]}))
                with self.assertRaisesRegex(ValueError, "Unsafe Ospio build path"):
                    prune_old_builds()
                self.assertTrue(all(path.is_dir() for path in obsolete + preserved))

                run.return_value = CompletedProcess([], 0, json.dumps({"filesystems": [{"target": "/"}]}))
                prune_old_builds()
                prune_old_builds()
            self.assertFalse(any(path.exists() for path in obsolete))
            self.assertTrue(all(path.is_dir() for path in preserved))

    def test_github_provenance_requires_current_main_trusted_successful_build_and_original_digest(self):
        commit, run, artifact, digest = "a" * 40, "123", "456", "b" * 64
        inputs = {
            "/git/ref/heads/main": {"object": {"sha": commit}},
            "/actions/runs/123": {"id": 123, "workflow_id": WORKFLOW_ID, "event": "workflow_dispatch", "path": WORKFLOW,
                                  "head_branch": "main", "head_sha": commit, "head_repository": {"full_name": REPO}},
            "/actions/runs/123/jobs": {"jobs": [{"name": "build", "conclusion": "success"}]},
            "/actions/artifacts/456": {"id": 456, "expired": False, "name": "ospio-hotel-release", "digest": "sha256:" + digest,
                                      "workflow_run": {"id": 123, "head_sha": commit}},
        }
        self.assertEqual(github_digest(commit, artifact, run, inputs.__getitem__), digest)
        for path, field, fake in (
            ("/actions/runs/123", "head_branch", "unreviewed"),
            ("/actions/runs/123", "head_repository", {"full_name": "fork/hotel-automation"}),
            ("/actions/runs/123", "path", ".github/workflows/other.yml"),
            ("/actions/runs/123/jobs", "jobs", []),
            ("/actions/artifacts/456", "workflow_run", {"id": 122, "head_sha": commit}),
            ("/actions/artifacts/456", "digest", ""),
        ):
            original = inputs[path][field]
            inputs[path][field] = fake
            try:
                with self.assertRaises(ValueError):
                    github_digest(commit, artifact, run, inputs.__getitem__)
            finally:
                inputs[path][field] = original

    def test_import_rejects_tampered_or_surplus_archive(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            zipped, bundle = root / "test.zip", root / "inner"
            with zipfile.ZipFile(zipped, "w") as z:
                z.writestr("ospio-hotel-release.tar.gz", b"test")
            with self.assertRaisesRegex(ValueError, "digest"):
                import_zip(zipped, bundle, "0" * 64)
            import_zip(zipped, bundle, sha256(zipped))
            self.assertEqual(bundle.read_bytes(), b"test")
            with zipfile.ZipFile(zipped, "a") as z:
                z.writestr("../outside", b"test")
            with self.assertRaises(ValueError):
                import_zip(zipped, root / "unused", sha256(zipped))

    def test_only_reviewed_additive_migrations_can_run(self):
        root = Path(__file__).resolve().parents[1]
        db = root / "apps/server/drizzle"
        entries = json.loads((db / "meta/_journal.json").read_text())["entries"]
        history = [(str(e["when"]), sha256(db / (e["tag"] + ".sql"))) for e in entries]
        self.assertEqual(migration_sql(root, history), "")
        approved = json.loads((root / "deploy/approved-migrations.json").read_text())["migrations"]
        first_approved = next(index for index, entry in enumerate(entries) if entry["tag"] in approved)
        plan = migration_sql(root, history[:first_approved])
        for digest in (entry["sha256"] for entry in approved.values()):
            self.assertIn(digest, plan)
        self.assertIn('ADD COLUMN "widget_css"', plan)
        with self.assertRaisesRegex(ValueError, "history differs"):
            migration_sql(root, [(history[0][0], "0" * 64)])
        with self.assertRaisesRegex(ValueError, "Unreviewed"):
            migration_sql(root, history[:first_approved - 1])

    def test_new_reviewed_migration_needs_no_installed_helper_edit(self):
        original = Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            directory = root / "apps/server/drizzle"
            shutil.copytree(original / "apps/server/drizzle", directory)
            (root / "deploy").mkdir()
            approval = json.loads((original / "deploy/approved-migrations.json").read_text())
            journal = json.loads((directory / "meta/_journal.json").read_text())
            history = [(str(e["when"]), sha256(directory / (e["tag"] + ".sql"))) for e in journal["entries"]]
            tag = f"{len(journal['entries']):04d}_team_fixture"
            contents = b'ALTER TABLE "hotels" ADD COLUMN "fixture" text;'
            when = journal["entries"][-1]["when"] + 1
            journal["entries"].append({"tag": tag, "when": when})
            (directory / (tag + ".sql")).write_bytes(contents)
            (directory / "meta/_journal.json").write_text(json.dumps(journal))
            manifest = root / "deploy/approved-migrations.json"
            manifest.write_text(json.dumps(approval))
            with self.assertRaisesRegex(ValueError, "Unreviewed"):
                migration_sql(root, history)
            approval["migrations"][tag] = {
                "created_at": when, "sha256": hashlib.sha256(contents).hexdigest(), "kind": "additive",
            }
            manifest.write_text(json.dumps(approval))
            self.assertIn(contents.decode(), migration_sql(root, history))
            (directory / (tag + ".sql")).write_text("DROP TABLE hotels;")
            with self.assertRaisesRegex(ValueError, "Unreviewed"):
                migration_sql(root, history)

if __name__ == "__main__":
    unittest.main()
