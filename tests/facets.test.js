// Run: NODE_PATH=<dir with jsdom> node tests/facets.test.js
// Also writes tests/sample_codes_facets.json, evaluated by: Rscript tests/eval_codes.R tests/sample_codes_facets.json
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const gt = require("../assets/ggtinker.js");
const topic = JSON.parse(fs.readFileSync(path.join(__dirname, "../topics/facets.json"), "utf8"));

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };
// Only facet_wrap()'s `facets` is positional (the spec sets it); rows/cols are named.
const vars = (...cols) => ({ kind: "vars", cols });
const posVars = (...cols) => ({ kind: "vars", cols, positional: true });
const stateWith = (fn, args, setup) => {
  const s = gt.defaultState(topic);
  s.fn = fn;
  s.args[fn] = args;
  Object.assign(s.setup, setup || {});
  return s;
};
const code = (s) => gt.makeCode(s, topic);

test("no changes gives a plain plot", () => {
  const c = code(gt.defaultState(topic));
  assert(c.startsWith("ggplot(mpg, aes(displ, hwy)) +\n  geom_point() +"));
  assert(c.endsWith("theme_bw()") && !c.includes("facet_"));
});

test("facet_wrap with vars, a number and a choice", () => {
  const c = code(stateWith("facet_wrap", { facets: posVars("class"), nrow: { kind: "number", value: "2" }, scales: { kind: "choice", value: "free_y" } }));
  assert(c.includes('facet_wrap(vars(class), nrow = 2, scales = "free_y")'), c);
});

test("facet_grid with rows and cols, and a long call goes multiline", () => {
  const short = code(stateWith("facet_grid", { rows: vars("drv"), cols: vars("cyl") }));
  assert(short.includes("facet_grid(rows = vars(drv), cols = vars(cyl))"), short);
  const long = code(stateWith("facet_grid", {
    rows: vars("drv"), cols: vars("cyl"), scales: { kind: "choice", value: "free" }, space: { kind: "choice", value: "free" }, margins: { kind: "logical", value: "TRUE" }
  }));
  assert(long.includes("facet_grid(\n    rows = vars(drv),"), long);
});

test("only the selected function's arguments are used", () => {
  const s = stateWith("facet_wrap", { facets: posVars("class") });
  s.args.facet_grid = { rows: vars("drv") };
  const c = code(s);
  assert(c.includes("facet_wrap(vars(class))") && !c.includes("facet_grid"));
});

test("setup toggles change the layers", () => {
  const c = code(stateWith("facet_wrap", {}, { colour: true, smooth: true }));
  assert(c.includes("geom_point(aes(colour = class))") && c.includes('geom_smooth(method = "lm", se = FALSE)'));
});

test("non-syntactic column names are backticked", () => {
  assert.strictEqual(gt.argCode({ kind: "vars", cols: ["a b", "c"] }), "vars(`a b`, c)");
  assert.strictEqual(gt.argCode({ kind: "vars", cols: [] }), null);
});

// ---------------------------------------------------------------- DOM
const dom = new JSDOM("<!doctype html><body></body>");
const doc = dom.window.document;
const el = gt.controls(topic, { document: doc });
doc.body.append(el);
let events = 0;
el.addEventListener("input", () => { events++; });
const E = (t) => new dom.window.Event(t, { bubbles: true });
const block = (fn) => doc.querySelector('.gt-fnblock[data-fn="' + fn + '"]');
const row = (fn, name) => block(fn).querySelector('details.gt-arg[data-name="' + name + '"]');

test("function picker, setup title and one block per function", () => {
  const titles = [...doc.querySelectorAll("details.gt-group > summary")].map((s) => s.firstChild.textContent);
  assert.strictEqual(titles[0], "Function");
  assert.deepStrictEqual(titles.slice(1, 5), ["Which variables", "Layout", "Scales and space", "Labels and axes"]);
  assert.strictEqual(block("facet_wrap").hidden, false);
  assert.strictEqual(block("facet_grid").hidden, true);
  assert.strictEqual(doc.querySelectorAll("details.gt-arg").length, 13 + 12);
  assert.deepStrictEqual([...doc.querySelectorAll(".gt-setup select:first-of-type option")].map((o) => o.value), ["facet_wrap", "facet_grid"]);
});

test("select fields say 'default' rather than 'inherit'", () => {
  const sel = row("facet_wrap", "scales").querySelector("select");
  assert.strictEqual(sel.options[0].textContent, "(default)");
});

test("ticking columns builds vars(...) and fires one event per change", () => {
  const before = events;
  const boxes = row("facet_wrap", "facets").querySelectorAll("input[type=checkbox]");
  const byName = (n) => [...boxes].find((b) => b.value === n);
  byName("class").checked = true; byName("class").dispatchEvent(E("change"));
  byName("drv").checked = true; byName("drv").dispatchEvent(E("change"));
  assert.strictEqual(events, before + 2);
  assert.deepStrictEqual(el.value.args.facet_wrap.facets.cols, ["drv", "class"].sort((a, b) => ["manufacturer","model","displ","year","cyl","trans","drv","cty","hwy","fl","class"].indexOf(a) - ["manufacturer","model","displ","year","cyl","trans","drv","cty","hwy","fl","class"].indexOf(b)));
  assert(gt.makeCode(el.value, topic).includes("facet_wrap(vars(drv, class))"));
});

test("switching function shows its block, keeps the other's values, and updates the code", () => {
  const picker = doc.querySelector(".gt-setup select");
  picker.value = "facet_grid";
  picker.dispatchEvent(E("change"));
  assert.strictEqual(block("facet_grid").hidden, false);
  assert.strictEqual(block("facet_wrap").hidden, true);
  assert.strictEqual(el.value.fn, "facet_grid");
  assert(gt.makeCode(el.value, topic).includes("facet_grid(rows = vars(drv))"));  // grid opens with its own initial variable
  assert.deepStrictEqual(el.value.args.facet_wrap.facets.cols.length, 2); // wrap values kept
  picker.value = "facet_wrap";
  picker.dispatchEvent(E("change"));
  assert(gt.makeCode(el.value, topic).includes("facet_wrap(vars(drv, class))"));
});

test("status counts only the active function; reset all clears both", () => {
  assert.strictEqual(doc.querySelector(".gt-status").textContent, "1 argument changed");
  doc.querySelector(".gt-resetall").dispatchEvent(E("click"));
  // reset all returns to the initial state: the page opens with facet_wrap(vars(class))
  assert.deepStrictEqual(Object.keys(el.value.args.facet_wrap), ["facets"]);
  assert.deepStrictEqual(el.value.args.facet_wrap.facets.cols, ["class"]);
  assert.strictEqual(doc.querySelector(".gt-status").textContent, "1 argument changed");
});

test("search only matches the active function", () => {
  const s = doc.querySelector(".gt-search");
  s.value = "rows";
  s.dispatchEvent(E("input"));
  const visible = [...doc.querySelectorAll("details.gt-arg")].filter((r) => !r.hidden && !r.closest("[hidden]")).map((r) => r.dataset.name);
  assert.deepStrictEqual(visible, []); // facet_wrap is active and has no "rows"
  s.value = "";
  s.dispatchEvent(E("input"));
});

// ---------------------------------------------------------------- samples for the R sweep
const samples = [];
const baseArgs = { facet_wrap: { facets: posVars("class") }, facet_grid: { rows: vars("drv"), cols: vars("cyl") } };
const add = (fn, label, extra, setup) => {
  const s = stateWith(fn, Object.assign({}, baseArgs[fn], extra), setup);
  samples.push({ name: fn, label, code: code(s) });
};
for (const f of topic.functions) {
  add(f.name, "base", {});
  add(f.name, "colour+smooth", {}, { colour: true, smooth: true });
  for (const a of f.args) {
    if (a.kind === "vars") {
      // two columns that do not clash with the base variables (grid: rows drv, cols cyl)
      const two = a.name === "cols" ? ["cyl", "year"] : ["drv", "class"];
      add(f.name, a.name + " two columns", { [a.name]: (a.positional ? posVars : vars)(...two) });
      continue;
    }
    if (a.kind === "choice") {
      for (const c of a.choices) {
        const extra = { [a.name]: { kind: "choice", value: c } };
        // label_parsed parses labels as R expressions, so it needs a numeric variable (class has "2seater")
        if (c === "label_parsed") Object.assign(extra, f.name === "facet_wrap" ? { facets: posVars("cyl") } : { rows: vars("cyl"), cols: vars("year") });
        add(f.name, a.name + "=" + c, extra);
      }
    }
    if (a.kind === "logical") for (const v of ["TRUE", "FALSE"]) add(f.name, a.name + "=" + v, { [a.name]: { kind: "logical", value: v } });
    if (a.kind === "number") add(f.name, a.name + "=2", { [a.name]: { kind: "number", value: "2" } });
  }
}
add("facet_grid", "rows only", { cols: undefined });
add("facet_grid", "cols only", { rows: undefined });
fs.writeFileSync(path.join(__dirname, "sample_codes_facets.json"), JSON.stringify(samples));
console.log(samples.length + " sample codes written");
console.log(passed + " tests passed");
