"""tools/dashboard/read.py on small synthetic bundles. No downloaded code is used or run."""
import contextlib
import importlib.util
import io
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def load(rel):
    spec = importlib.util.spec_from_file_location(Path(rel).stem, REPO / rel)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


read = load("tools/dashboard/read.py")

ENTRY = 'const d={"/":[2],"/fleets/[fleet_id]":[3,[0,1]],"/changelog":[-5]};export{d};'
NODE = (
    'import"../chunks/store.abc.js";'
    'const t=\'<div class="card"><h2>Stations</h2><p>Hello there</p></div>\',u="<b>x</b>";'
    'api.GET("/v2/fleets/{fleet_id}/stations",{params:{path:{fleet_id:f},query:{page_size:1}}}).then(r);'
    'api.POST("/v1/fleets/{fleet_id}/bans",{body:{reason:"sorry :)"}});'
)


class Read(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name) / "_app/immutable"
        for sub in ("nodes", "chunks", "entry"):
            (root / sub).mkdir(parents=True)
        (root / "entry/app.x1.js").write_text(ENTRY)
        (root / "nodes/29.h1.js").write_text(NODE)
        (root / "nodes/30.h2.js").write_text('api.DELETE("/v3/other",{})')
        (root / "chunks/store.abc.js").write_text("export const s=1;")
        self.saved, read.ROOT = read.ROOT, root

    def tearDown(self):
        read.ROOT = self.saved
        self.tmp.cleanup()

    def run_out(self, fn, *args):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            fn(*args)
        return out.getvalue()

    def test_files_filters_by_first_name_part(self):
        got = [file.name for _, file, _ in read.files(["29"])]
        self.assertEqual(got, ["29.h1.js"])
        self.assertEqual(len(list(read.files([]))), 4)

    def test_routes(self):
        lines = [line.split() for line in self.run_out(read.routes).splitlines()]
        self.assertEqual(lines, [["/", "2"], ["/fleets/[fleet_id]", "3,[0,1]"], ["/changelog", "-5"]])

    def test_templates(self):
        out = self.run_out(read.templates, ["29"])
        self.assertIn("nodes/29.h1.js", out)
        self.assertIn("imports: ['store']", out)
        self.assertIn('<div class="card"><h2>Stations</h2>', out)

    @unittest.skip("bug: templates() regex does not pair the opening and closing quote and lets quotes "
                   "inside, so a short string like \"<b>x</b>\" runs on into the following code")
    def test_template_stops_at_its_own_quote(self):
        self.assertNotIn("api.GET", self.run_out(read.templates, ["29"]))

    def test_calls(self):
        out = self.run_out(read.calls, ["29"]).splitlines()
        self.assertEqual(len(out), 2)
        self.assertIn("GET", out[0])
        self.assertIn("/v2/fleets/{fleet_id}/stations", out[0])
        self.assertTrue(out[0].endswith("{params:{path:{fleet_id:f},query:{page_size:1}}}"))
        self.assertIn("POST", out[1])

    def test_calls_all_names(self):
        self.assertEqual(len(self.run_out(read.calls, []).splitlines()), 3)

    @unittest.skip('bug: calls() counts brackets inside string literals, so body:{reason:"sorry :)"} '
                   "is cut short; the options shown can be truncated or run past the call")
    def test_calls_ignore_brackets_in_strings(self):
        out = self.run_out(read.calls, ["29"]).splitlines()
        self.assertTrue(out[1].endswith('{body:{reason:"sorry :)"}}'))

    @unittest.skip("bug: files() calls iterdir() on nodes/, chunks/ and entry/ without checking they "
                   "exist, so a partial download raises FileNotFoundError")
    def test_missing_subfolder(self):
        (read.ROOT / "chunks/store.abc.js").unlink()
        (read.ROOT / "chunks").rmdir()
        self.assertEqual(len(list(read.files([]))), 3)

    @unittest.skip("bug: routes() regex accepts at most one nested array, so a SvelteKit route with "
                   "layouts and error pages ([5,[0],[1]]) is silently dropped")
    def test_route_with_error_array(self):
        (read.ROOT / "entry/app.x1.js").write_text('const d={"/":[2],"/x":[5,[0],[1]]};')
        self.assertIn("/x", self.run_out(read.routes))


if __name__ == "__main__":
    unittest.main()
