"""Text checks that keep the preview tools in step with the app: commands, fixtures, check-js.sh."""
import json
import re
import subprocess
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def text(rel):
    return (REPO / rel).read_text(encoding="utf-8")


def stub_commands():
    block = re.search(r"const commands = \{(.*?)\n  \};", text("tools/preview/stub.js"), re.S).group(1)
    return set(re.findall(r"^    (\w+):", block, re.M))


def build_commands():
    block = re.search(r"\.commands\(&\[(.*?)\]\)", text("crates/app/build.rs"), re.S).group(1)
    return set(re.findall(r'"(\w+)"', block))


def granted(capability):
    perms = json.loads(text(f"crates/app/capabilities/{capability}.json"))["permissions"]
    return {p.removeprefix("allow-").replace("-", "_") for p in perms if p.startswith("allow-")}


def invoked(folder):
    found = set()
    for file in (REPO / "ui" / folder).rglob("*.js"):
        found |= set(re.findall(r"""invoke\(\s*['"](\w+)['"]""", file.read_text(encoding="utf-8")))
    return found


def packs():
    return sorted(p.parent.name for p in (REPO / "ui").glob("*/pack.json"))


class Commands(unittest.TestCase):
    def test_parsers_find_something(self):
        self.assertGreater(len(stub_commands()), 5)
        self.assertGreater(len(build_commands()), 5)

    def test_stub_commands_exist_in_the_app(self):
        self.assertLessEqual(stub_commands(), build_commands())

    def test_generate_handler_matches_build_rs(self):
        block = re.search(r"generate_handler!\[(.*?)\]", text("crates/app/src/main.rs"), re.S).group(1)
        self.assertEqual(set(re.findall(r"\w+", block)), build_commands())

    def test_packs_only_call_granted_commands(self):
        allowed = granted("pack")
        for pack in packs():
            with self.subTest(pack=pack):
                self.assertLessEqual(invoked(pack), allowed)

    def test_stub_covers_every_granted_command(self):
        for capability in ("pack", "keys", "settings"):
            with self.subTest(capability=capability):
                self.assertLessEqual(granted(capability), stub_commands())

    def test_stub_gates_commands_by_window_grants(self):
        # The stub may hold handlers for every window, so it must check the page's grants before calling one.
        self.assertRegex(text("tools/preview/stub.js"), r"grants\[windowLabel\].*\.includes\(name\)")


class Fixtures(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.registry = {e["id"]: e for e in json.loads(text("crates/core/endpoints.json"))}
        cls.files = {f.name: json.loads(f.read_text(encoding="utf-8"))
                     for f in sorted((REPO / "tools/preview/fixtures").glob("*.json"))}
        cls.fixtures = {k: v for data in cls.files.values() for k, v in data.items()}

    def test_no_key_is_defined_twice(self):
        # preview.data() merges with dict.update, so a repeat silently wins.
        seen = {}
        for name, data in self.files.items():
            for key in data:
                self.assertNotIn(key, seen, f"{key} in {seen.get(key)} and {name}")
                seen[key] = name

    def test_keys_name_real_endpoints_and_params(self):
        for key in self.fixtures:
            endpoint_id, _, query = key.partition("?")
            with self.subTest(key=key):
                self.assertIn(endpoint_id, self.registry)
                names = {p["name"] for p in self.registry[endpoint_id].get("params", [])}
                for name in re.findall(r"([^=&]+)=", query):
                    self.assertIn(name, names)

    def test_error_fixtures_have_a_status(self):
        for key, value in self.fixtures.items():
            if isinstance(value, dict) and "__status" in value:
                with self.subTest(key=key):
                    self.assertIsInstance(value["__status"], int)

    def test_every_read_a_pack_names_has_a_fixture(self):
        names = set()
        for file in (REPO / "ui").rglob("*.js"):
            names |= set(re.findall(r"""['"`]([a-zA-Z_]+\.[a-zA-Z_.]+)['"`]""", file.read_text(encoding="utf-8")))
        missing = sorted(n for n in names & set(self.registry)
                         if self.registry[n]["method"] == "GET"
                         and not any(k == n or k.startswith(n + "?") for k in self.fixtures))
        self.assertEqual(missing, [])


class CheckJs(unittest.TestCase):
    def test_every_ui_script_is_checked_in_the_right_mode(self):
        out = subprocess.run(["sh", "tools/check-js.sh", "--list"], cwd=REPO, capture_output=True, text=True, check=True)
        listed = {file: mode for mode, file in (line.split(" ", 1) for line in out.stdout.splitlines())}
        scripts = set((REPO / "ui").rglob("*.js")) | set((REPO / "ui/tests").glob("*.mjs")) | {REPO / "tools/preview/stub.js"}
        scripts.update((REPO / "crates/web/static").glob("*.js"))
        self.assertEqual(sorted(str(p.relative_to(REPO)) for p in scripts), sorted(listed))
        self.assertEqual(listed["ui/classic/main.js"], "module")
        self.assertEqual(listed["ui/explorer/main.js"], "classic")
        self.assertEqual(listed["ui/_app/keys.js"], "classic")
        self.assertEqual(listed["crates/web/static/bridge.js"], "classic")


if __name__ == "__main__":
    unittest.main()
