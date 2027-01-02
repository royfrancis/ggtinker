// Run: NODE_PATH=<dir with jsdom> node tests/controls.test.js
// Also writes tests/sample_codes.json, evaluated by tests/eval_codes.R.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const gt = require("../assets/ggtinker.js");
const topic = JSON.parse(fs.readFileSync(path.join(__dirname, "../topics/theme.json"), "utf8"));
const spec = topic.functions[0].args;
const FN = topic.functions[0].name;
const state0 = () => gt.defaultState(topic);
const setArg = (s, name, v) => { s.args[FN] = s.args[FN] || {}; s.args[FN][name] = v; };

let passed = 0;
const pending = [];
const test = (name, fn) => {
  const done = () => { passed++; console.log("ok -", name); };
  const result = fn();
  if (result && typeof result.then === "function") pending.push(result.then(done));
  else done();
};

// ---------------------------------------------------------------- pure code generation
test("default state generates a plain theme_grey plot", () => {
  const c0 = gt.makeCode(state0(), topic);
  assert(c0.startsWith("ggplot(mpg, aes(displ, hwy, colour = class)) +\n  geom_point() +"));
  assert(c0.endsWith("theme_grey()"));
  assert(!c0.includes("theme(\n"));
});

test("element, unit, margin and choice values", () => {
  const s = state0();
  setArg(s, "axis.text", { kind: "text", size: "14", colour: "red", face: "bold", margin_t: "5", margin_unit: "pt" });
  setArg(s, "legend.key.size", { kind: "unit", mode: "unit", value: "1.5", unit: "cm" });
  setArg(s, "plot.margin", { kind: "margin", t: "1", r: "2", b: "3", l: "4", unit: "mm" });
  setArg(s, "legend.position", { kind: "choice", value: "top" });
  setArg(s, "panel.grid", { kind: "line", blank: true, colour: "red" });
  const code = gt.makeCode(s, topic);
  assert(code.includes('axis.text = element_text(colour = "red", size = 14, face = "bold", margin = margin(t = 5, r = 0, b = 0, l = 0, unit = "pt"))'));
  assert(code.includes('legend.key.size = unit(1.5, "cm")'));
  assert(code.includes('plot.margin = margin(t = 1, r = 2, b = 3, l = 4, unit = "mm")'));
  assert(code.includes('legend.position = "top"'));
  assert(code.includes("panel.grid = element_blank()"));
});

test("rel() sizes, invalid numbers and empty values are handled", () => {
  assert.strictEqual(gt.argCode({ kind: "text", size: "rel(1.5)" }), "element_text(size = rel(1.5))");
  assert.strictEqual(gt.argCode({ kind: "text", size: "abc" }), null);
  assert.strictEqual(gt.argCode({ kind: "line" }), null);
  assert.strictEqual(gt.argCode({ kind: "unit", mode: "rel", value: "2" }), "rel(2)");
  assert.strictEqual(gt.argCode({ kind: "unit", mode: "unit", value: "" }), null);
  assert.strictEqual(gt.argCode({ kind: "justification", value: gt.CUSTOM, x: "0.2", y: "0.8" }), "c(0.2, 0.8)");
  assert.strictEqual(gt.argCode({ kind: "justification", value: gt.CUSTOM, x: "0.2", y: "" }), null);
  assert.strictEqual(gt.argCode({ kind: "logical", value: "FALSE" }), "FALSE");
});

test("quotes in strings are escaped", () => {
  assert.strictEqual(gt.argCode({ kind: "choice", value: 'a"b' }), '"a\\"b"');
});

test("features and base theme are reflected in the code", () => {
  const s = state0();
  s.setup.base = "theme_bw"; s.setup.base_size = "14";
  Object.assign(s.setup, { facet: true, secaxis: true, minor: true });
  const code = gt.makeCode(s, topic);
  assert(code.includes("facet_grid(drv ~ cyl)"));
  assert(code.includes("sec.axis = dup_axis()"));
  assert(code.includes("x.sec = guide_axis(minor.ticks = TRUE)"));
  assert(code.endsWith("theme_bw(base_size = 14)"));
  s.setup.radial = true;
  const radial = gt.makeCode(s, topic);
  assert(radial.includes("coord_radial()") && !radial.includes("sec.axis"));
  assert(radial.includes("guide_axis_theta(minor.ticks = TRUE)"));
});

test("highlight escapes HTML and marks tokens", () => {
  const out = gt.highlight('theme(a = "x<y", b = 2)');
  assert(out.includes('<span class="fu">theme</span>'));
  assert(out.includes('<span class="st">"x&lt;y"</span>'));
  assert(out.includes('<span class="fl">2</span>'));
});

// ---------------------------------------------------------------- DOM controls (jsdom)
const dom = new JSDOM("<!doctype html><body></body>");
const doc = dom.window.document;
const el = gt.controls(topic, { document: doc });
doc.body.append(el);
let events = 0;
el.addEventListener("input", () => { events++; });

const row = (name) => doc.querySelector('details.gt-arg[data-name="' + name + '"]');
const fieldIn = (name, label) => {
  for (const l of row(name).querySelectorAll("label.gt-field")) {
    if (l.querySelector(".gt-flabel").textContent === label) return l.querySelector("input[type=text], select");
  }
  throw new Error("no field " + label + " in " + name);
};
const change = (node, value) => { node.value = value; node.dispatchEvent(new dom.window.Event("change", { bubbles: true })); };

test("one row per theme() argument, grouped into accordions", () => {
  assert.strictEqual(doc.querySelectorAll("details.gt-arg").length, spec.length);
  assert.strictEqual(spec.length, 144);
  const titles = [...doc.querySelectorAll("details.gt-group > summary")].map((s) => s.firstChild.textContent);
  assert.deepStrictEqual(titles, ["Plot setup", "Base elements", "Axis", "Legend", "Panel", "Plot", "Strip"]);
  assert.strictEqual(doc.querySelectorAll("details.gt-group[open]").length, 1);
});

test("accordion groups stay open independently and preserve their state through search", () => {
  const [setup, base, axis] = doc.querySelectorAll("details.gt-group");
  assert(!doc.querySelector("details.gt-group[name]"));
  base.querySelector("summary").click();
  axis.querySelector("summary").click();
  assert(setup.open && base.open && axis.open);
  const search = doc.querySelector(".gt-search");
  for (const value of ["legend", ""]) {
    search.value = value;
    search.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  }
  assert(setup.open && base.open && axis.open);
  assert.match(row("axis.text").querySelector(".gt-arg-help").textContent, /tick labels/);
});

test("typing in a field fires no viewof input event until commit", () => {
  const before = events;
  fieldIn("axis.text", "size").dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  assert.strictEqual(events, before);
});

test("committing a field updates state, dirty markers and fires exactly one input event", () => {
  const before = events;
  change(fieldIn("axis.text", "size"), "16");
  assert.strictEqual(events, before + 1);
  assert.deepStrictEqual(Object.keys(el.value.args[FN]), ["axis.text"]);
  assert.strictEqual(el.value.args[FN]["axis.text"].size, "16");
  assert(row("axis.text").classList.contains("gt-changed"));
  assert.strictEqual(doc.querySelector(".gt-status").textContent, "1 argument changed");
  assert(gt.makeCode(el.value, topic).includes("axis.text = element_text(size = 16)"));
});

test("invalid input is ignored rather than breaking the code", () => {
  change(fieldIn("axis.text", "size"), "big");
  assert.deepStrictEqual(Object.keys(el.value.args[FN]), []);
  assert(!row("axis.text").classList.contains("gt-changed"));
});

test("per-argument reset clears the fields", () => {
  change(fieldIn("legend.position", "value"), "top");
  assert.strictEqual(el.value.args[FN]["legend.position"].value, "top");
  row("legend.position").querySelector(".gt-reset").dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  assert.strictEqual(fieldIn("legend.position", "value").value, "");
  assert(!("legend.position" in el.value.args[FN]));
});

test("blank checkbox yields element_blank()", () => {
  const box = row("panel.grid.minor").querySelector("input[type=checkbox]");
  box.checked = true;
  box.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  assert(gt.makeCode(el.value, topic).includes("panel.grid.minor = element_blank()"));
});

test("reset all clears everything", () => {
  change(fieldIn("plot.title", "size"), "20");
  doc.querySelector(".gt-resetall").dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  assert.deepStrictEqual(el.value.args[FN], {});
  assert.strictEqual(doc.querySelector(".gt-status").textContent, "nothing changed");
});

test("search hides non-matching rows and groups", () => {
  const s = doc.querySelector(".gt-search");
  s.value = "strip.text.y";
  s.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  const visible = [...doc.querySelectorAll("details.gt-arg")].filter((r) => !r.hidden).map((r) => r.dataset.name);
  assert(visible.length >= 3 && visible.every((n) => n.includes("strip.text.y")));
  const groups = [...doc.querySelectorAll("details.gt-group")].filter((g) => !g.hidden);
  assert.strictEqual(groups.length, 1);
  s.value = "";
  s.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  assert.strictEqual([...doc.querySelectorAll("details.gt-arg")].filter((r) => r.hidden).length, 0);
});

test("radial disables the secondary axis option", () => {
  const boxes = [...doc.querySelectorAll(".gt-setup input[type=checkbox]")];
  const radial = boxes[3];
  radial.checked = true;
  radial.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  assert.strictEqual(boxes[1].disabled, true);
  assert.strictEqual(el.value.setup.radial, true);
});

test("codeBlock renders highlighted code", () => {
  const b = gt.codeBlock('theme(a = "x")', { document: doc });
  assert(b.querySelector("span.fu") && b.querySelector("button.gt-copy"));
});

for (const mode of ["success", "denied", "unavailable"]) {
  test("codeBlock handles clipboard " + mode, async () => {
    const copyDom = new JSDOM("<!doctype html><body></body>");
    const code = "ggplot(mpg, aes(displ, hwy))";
    let copied = null;
    Object.defineProperty(copyDom.window.navigator, "clipboard", { value: mode === "unavailable" ? undefined : {
      writeText: async (text) => {
        if (mode === "denied") throw new Error("clipboard denied");
        copied = text;
      }
    } });
    const b = gt.codeBlock(code, { document: copyDom.window.document });
    b.querySelector("button").click();
    await new Promise((resolve) => setImmediate(resolve));
    if (mode === "success") {
      assert.strictEqual(copied, code);
      assert.strictEqual(b.querySelector("button").textContent, "copied");
      assert.strictEqual(b.querySelector('[role="status"]').textContent, "");
    } else {
      assert.strictEqual(copied, null);
      assert(b.querySelector('[role="status"]').textContent.includes("copy it manually"));
      assert.strictEqual(b.querySelector("button").textContent, "copy");
    }
    copyDom.window.close();
  });
}

// ---------------------------------------------------------------- samples for the R evaluation sweep
const samples = [];
const features = { facet: true, secaxis: true, minor: true, radial: false };
const add = (name, label, v, feat) => {
  const s = state0();
  Object.assign(s.setup, feat || features);
  setArg(s, name, v);
  const code = gt.argCode(v) === null ? null : gt.makeCode(s, topic);
  assert(code !== null, "sample for " + name + " produced no code");
  samples.push({ name, label, code });
};
for (const a of spec) {
  const n = a.name;
  switch (a.kind) {
    case "line":
      add(n, "values", { kind: "line", colour: "red", linewidth: "1.5", linetype: "dashed", lineend: "round" });
      add(n, "rel", { kind: "line", linewidth: "rel(2)" });
      add(n, "blank", { kind: "line", blank: true });
      break;
    case "rect":
      add(n, "values", { kind: "rect", fill: "lightyellow", colour: "navy", linewidth: "1", linetype: "dotted" });
      add(n, "blank", { kind: "rect", blank: true });
      break;
    case "text":
      add(n, "values", { kind: "text", colour: "blue", size: "14", face: "bold", family: "serif", hjust: "0.5", vjust: "1", angle: "45", lineheight: "1.2", margin_t: "5", margin_r: "5", margin_b: "5", margin_l: "5", margin_unit: "pt" });
      add(n, "rel", { kind: "text", size: "rel(1.5)" });
      add(n, "blank", { kind: "text", blank: true });
      break;
    case "point":
      add(n, "values", { kind: "point", colour: "red", shape: "17", size: "3", fill: "yellow", stroke: "1" });
      break;
    case "polygon":
      add(n, "values", { kind: "polygon", fill: "orange", colour: "black", linewidth: "1", linetype: "solid" });
      break;
    case "geom":
      add(n, "values", { kind: "geom", ink: "navy", paper: "white", accent: "red", linewidth: "1", borderwidth: "1", linetype: "solid", bordertype: "solid", family: "sans", fontsize: "12", pointsize: "2", pointshape: "16" });
      break;
    case "unit":
      add(n, "unit", { kind: "unit", mode: "unit", value: "12", unit: "pt" });
      add(n, "cm", { kind: "unit", mode: "unit", value: "0.5", unit: "cm" });
      if (a.rel) add(n, "rel", { kind: "unit", mode: "rel", value: "2" });
      break;
    case "margin":
      add(n, "values", { kind: "margin", t: "10", r: "10", b: "10", l: "10", unit: "pt" });
      break;
    case "choice":
      for (const c of a.choices) add(n, c, { kind: "choice", value: c });
      break;
    case "justification":
      for (const c of a.choices) add(n, c, { kind: "justification", value: c });
      add(n, "custom", { kind: "justification", value: gt.CUSTOM, x: "0.2", y: "0.8" });
      break;
    case "pair":
      add(n, "values", { kind: "pair", x: "0.5", y: "0.5" });
      break;
    case "logical":
      add(n, "TRUE", { kind: "logical", value: "TRUE" });
      add(n, "FALSE", { kind: "logical", value: "FALSE" });
      break;
    case "number":
      add(n, "values", { kind: "number", value: "1" });
      break;
    default:
      throw new Error("unhandled kind " + a.kind + " for " + n);
  }
}
// combinations of the plot features themselves
for (const feat of [{}, { facet: true }, { radial: true }, { radial: true, minor: true, facet: true }, { secaxis: true, minor: true }]) {
  const s = state0();
  Object.assign(s.setup, feat);
  samples.push({ name: "(features)", label: JSON.stringify(feat), code: gt.makeCode(s, topic) });
}
for (const t of topic.setup[0].options) {
  const s = state0();
  s.setup.base = t; s.setup.base_size = "14";
  samples.push({ name: "(base)", label: t, code: gt.makeCode(s, topic) });
}
fs.writeFileSync(path.join(__dirname, "sample_codes.json"), JSON.stringify(samples));
console.log(samples.length + " sample codes written");
Promise.all(pending).then(() => console.log(passed + " tests passed"), (err) => {
  console.error(err);
  process.exitCode = 1;
});
