// Run: NODE_PATH=<dir with jsdom> node tests/cli.test.js
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ggtinker-cli-"));
const calls = path.join(dir, "calls.txt");
const r = path.join(dir, "fake Rscript");
const run = (script, args, env = {}) => spawnSync("sh", [path.join(__dirname, script), ...args], {
  cwd: dir,
  encoding: "utf8",
  env: { ...process.env, TMPDIR: dir, SHARDS: "2", SWEEP_CALLS: calls, ...env }
});
const test = (name, fn) => { fn(); console.log("ok - " + name); };

try {
  fs.mkdirSync(path.join(dir, "tests", "samples"), { recursive: true });
  fs.copyFileSync(path.join(__dirname, "run_sweep.sh"), path.join(dir, "tests", "run_sweep.sh"));
  fs.chmodSync(path.join(dir, "tests", "run_sweep.sh"), 0o755);
  for (const file of ["samples/geoms.json", "sample_codes.json", "sample_codes_facets.json"]) {
    fs.writeFileSync(path.join(dir, "tests", file), "[]");
  }
  fs.writeFileSync(r, `#!/bin/sh
echo "$2" >> "$SWEEP_CALLS"
if [ "\${FAKE_MODE:-}" = "no-total" ]; then exit 0; fi
if [ "$EVAL_SHARD" = "\${FAIL_SHARD:-}" ]; then
  echo "TOTAL 1 samples, 1 errors, 0 warnings-only"
  exit 1
fi
echo "TOTAL 1 samples, 0 errors, 0 warnings-only"
`, { mode: 0o755 });

  test("successful shards are totaled and temporary logs are removed", () => {
    const out = run("run_sweep.sh", [r, "tests/samples/geoms.json", "2"]);
    assert.strictEqual(out.status, 0, out.stderr + out.stdout);
    assert(out.stdout.includes("totals: 2 samples, 0 errors, 0 warnings-only"));
    assert.deepStrictEqual(fs.readdirSync(dir).filter(f => f.startsWith("ggtinker-sweep.")), []);
  });

  test("a failed shard fails the sweep even when later shards succeed", () => {
    const out = run("run_sweep.sh", [r, "tests/samples/geoms.json", "3"], { FAIL_SHARD: "0/3" });
    assert.strictEqual(out.status, 1);
    assert(out.stderr.includes("Sweep failed"));
    assert(out.stdout.includes("3 samples, 1 errors"));
  });

  test("workers without totals and invalid shard counts cannot pass", () => {
    const out = run("run_sweep.sh", [r, "tests/samples/geoms.json", "2"], { FAKE_MODE: "no-total" });
    assert.strictEqual(out.status, 1);
    assert(out.stdout.includes("Incomplete sweep results"));
    const invalid = run("run_sweep.sh", [r, "tests/samples/geoms.json", "0"]);
    assert.strictEqual(invalid.status, 2);
    assert(invalid.stderr.includes("positive integer"));
  });

  test("the full sweep includes theme and dedicated facet samples", () => {
    fs.writeFileSync(calls, "");
    const out = run("run_all_sweeps.sh", [r]);
    assert.strictEqual(out.status, 0, out.stderr + out.stdout);
    assert.deepStrictEqual([...new Set(fs.readFileSync(calls, "utf8").trim().split("\n"))].sort(), [
      "tests/sample_codes.json", "tests/sample_codes_facets.json", "tests/samples/geoms.json"
    ]);
    assert(out.stdout.includes("SWEEPS DONE"));
  });

  test("the full sweep propagates failures instead of announcing completion", () => {
    const out = run("run_all_sweeps.sh", [r], { FAIL_SHARD: "0/2" });
    assert.strictEqual(out.status, 1);
    assert(!out.stdout.includes("SWEEPS DONE"));
  });

  test("unknown topic IDs fail even when a valid topic is also selected", () => {
    const out = spawnSync(process.execPath, [path.join(__dirname, "topics.test.js"), "geoms", "no-such-topic"], {
      cwd: root, encoding: "utf8", env: process.env
    });
    assert.strictEqual(out.status, 1);
    assert(out.stderr.includes("Unknown topic(s): no-such-topic"));
    assert(!out.stdout.includes("all passed"));
  });
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
