// Generic checks for every topic in topics/*.json (the theme topic has its own tests).
//   NODE_PATH=<dir with jsdom> node tests/topics.test.js [topic-id ...]
// Drives each argument through the real controls (jsdom), then writes tests/samples/<id>.json:
// one plot per argument value, evaluated in R by `Rscript tests/eval_codes.R tests/samples/<id>.json`.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const gt = require("../assets/ggtinker.js");

const root = path.join(__dirname, "..");
const wanted = process.argv.slice(2);
const available = fs.readdirSync(path.join(root, "topics"))
  .filter((f) => f.endsWith(".json") && f !== "theme.json")
  .map((f) => f.replace(/\.json$/, ""));
const unknown = wanted.filter((id) => !available.includes(id));
if (unknown.length) {
  console.error("Unknown topic(s): " + unknown.join(", "));
  process.exit(1);
}
const ids = available.filter((id) => !wanted.length || wanted.includes(id));
fs.mkdirSync(path.join(__dirname, "samples"), { recursive: true });
// samples left by a topic that no longer exists (a removed package) would make the R sweep fail
if (!wanted.length) {
  for (const f of fs.readdirSync(path.join(__dirname, "samples"))) {
    const id = f.replace(/\.json$/, "");
    if (!ids.includes(id) && id !== "theme" && !fs.existsSync(path.join(root, "topics", id + ".json"))) fs.unlinkSync(path.join(__dirname, "samples", f));
  }
}

const GENERIC = new Set(["logical", "choice", "exprchoice", "number", "string", "colour", "expr", "pair", "vars", "aes"]);
const failures = [];
let checked = 0, samplesTotal = 0;
const check = (cond, msg) => { checked++; if (!cond) failures.push(msg); };

const initialValue = (spec) => {
  const v = Object.assign({ kind: spec.kind }, spec.initial || {});
  if (spec.positional) v.positional = true;
  if (spec.kind === "aes") v.valueKind = spec.valueKind || "num";
  return v;
};

// A few valid values for one argument, as state values (label, value).
function sampleValues(spec) {
  const k = spec.kind, out = [];
  const base = () => (spec.positional ? { kind: k, positional: true } : { kind: k });
  if (k === "logical") for (const v of spec.samples || ["TRUE", "FALSE"]) out.push([v, Object.assign(base(), { value: v })]);
  else if (k === "choice" || k === "exprchoice") for (const c of spec.choices) out.push([c, Object.assign(base(), { value: c })]);
  else if (k === "number") for (const v of spec.samples || ["1"]) out.push([v, Object.assign(base(), { value: v })]);
  else if (k === "string" || k === "expr") for (const v of spec.samples || []) out.push([v, Object.assign(base(), { value: v })]);
  else if (k === "colour") out.push(["red", Object.assign(base(), { value: "red" })]);
  else if (k === "pair") for (const v of spec.samples || ["0.2,0.8"]) { const [x, y] = v.split(","); out.push([v, Object.assign(base(), { x, y })]); }
  else if (k === "vars") { const c = spec.suggest || spec.columns[0]; out.push([c, Object.assign(base(), { cols: [c] })]); }
  else if (k === "aes") {
    const vk = spec.valueKind || "num";
    const col = spec.suggest;
    if (spec.mapOK !== false && col) out.push(["map " + col, { kind: k, valueKind: vk, mode: "map", col }]);
    const val = vk === "colour" ? "red" : vk === "select" ? spec.options[0] : "1";
    out.push(["set " + val, { kind: k, valueKind: vk, mode: "set", value: val }]);
  }
  return out;
}

for (const id of ids) {
  const topic = JSON.parse(fs.readFileSync(path.join(root, "topics", id + ".json"), "utf8"));
  const where = (s) => id + ": " + s;
  const allArgs = topic.functions.flatMap((f) => f.args);
  const kinds = new Set(allArgs.map((a) => a.kind));
  for (const k of kinds) check(GENERIC.has(k), where("unsupported kind in generic test: " + k));

  // ---- DOM: build controls, drive every argument
  const dom = new JSDOM("<!doctype html><body></body>");
  const doc = dom.window.document;
  const E = (t) => new dom.window.Event(t, { bubbles: true });
  let el;
  try { el = gt.controls(topic, { document: doc }); } catch (e) { failures.push(where("controls() threw: " + e.message)); continue; }
  doc.body.append(el);
  check(doc.querySelectorAll("details.gt-arg").length === allArgs.length, where("row count"));
  const picker = doc.querySelector(".gt-function");
  const field = (row, label) => [...row.querySelectorAll("label.gt-field")].find((l) => l.querySelector(".gt-flabel").textContent === label);
  const input = (row, label) => field(row, label).querySelector("input[type=text], select");
  const put = (node, v) => { node.value = v; node.dispatchEvent(E("change")); };

  if (id === "geoms" || id === "scales") {
    const category = doc.querySelector(".gt-category");
    const isGeoms = id === "geoms";
    const categories = isGeoms
      ? ["Points and labels", "Lines and segments", "Bars and distributions", "Areas, ribbons and intervals", "2D and grids"]
      : ["Position scales", "Discrete position scales", "Colour scales: continuous", "Colour scales: discrete", "Size, alpha, shape and line scales"];
    const [fn, arg, value] = isGeoms ? ["geom_jitter", "width", "0.2"] : ["scale_y_continuous", "n.breaks", "5"];
    if (isGeoms) {
      const point = doc.querySelector('[data-fn="geom_point"]');
      const fill = point.querySelector('[data-name="fill"]');
      check(fill.querySelector(".gt-body").firstElementChild.matches(".gt-arg-help") &&
        fill.querySelector(".gt-arg-help").textContent.includes("shapes 21-25"), where("layer-specific help appears above Use"));
      check(point.querySelector('[data-name="position"] .gt-arg-help').textContent.includes("position adjustment"), where("formal argument help"));
    }
    const options = () => [...picker.options].map((option) => option.value);
    const names = (fns) => fns.map((fn) => fn.name);
    check([...category.options].map((option) => option.textContent).join("|") === ["All " + id, ...categories].join("|"), where("category labels and order"));
    check(options().join() === names(topic.functions).join(), where("all functions shown initially"));
    put(picker, fn);
    const row = doc.querySelector(`[data-fn="${fn}"] [data-name="${arg}"]`);
    put(input(row, "value"), value);
    let renders = 0;
    const countRender = () => { renders++; };
    el.addEventListener("input", countRender);
    for (const [i, name] of categories.entries()) {
      const expected = names(topic.functions.filter((fn) => fn.category === name));
      put(category, name);
      check(options().join() === expected.join(), where("functions in " + name));
      check(picker.value === (i === 0 ? fn : expected[0]) && picker.value === el.value.fn,
        where("selected function in " + name));
      check(renders === i, where("render dispatch count after selecting " + name));
    }
    put(category, "");
    check(renders === categories.length - 1 && options().join() === names(topic.functions).join(), where("clearing filter keeps the active function"));
    put(picker, fn);
    check(gt.makeCode(el.value, topic).includes(`${arg} = ${value}`), where("category switches preserve edits"));
    row.querySelector(".gt-reset").dispatchEvent(E("click"));
    el.removeEventListener("input", countRender);
  }

  for (const fn of topic.functions) {
    if (picker) { picker.value = fn.name; picker.dispatchEvent(E("change")); }
    check(el.value.fn === fn.name, where("picker did not select " + fn.name));
    const block = doc.querySelector('.gt-fnblock[data-fn="' + fn.name + '"]');
    check(block && !block.hidden, where(fn.name + " block hidden"));
    for (const spec of fn.args) {
      const row = block.querySelector('details.gt-arg[data-name="' + spec.name + '"]');
      if (!row) { failures.push(where(fn.name + "(" + spec.name + ") has no row")); continue; }
      const had = spec.initial ? 1 : 0;
      const k = spec.kind;
      if (spec.name === "varwidth") check(k === "logical", where(fn.name + "(varwidth) must offer logical values"));
      if (k === "logical") put(input(row, "value"), "TRUE");
      else if (k === "choice" || k === "exprchoice") put(input(row, "value"), spec.choices[0]);
      else if (k === "number") put(input(row, "value"), (spec.samples || ["1"])[0]);
      else if (k === "string" || k === "expr") { if (!spec.samples) continue; put(input(row, k === "expr" ? "R expression" : "value"), spec.samples[0]); }
      else if (k === "colour") put(input(row, "value"), "red");
      else if (k === "pair") { put(input(row, "x"), "0.2"); put(input(row, "y"), "0.8"); }
      else if (k === "vars") { const b = row.querySelector("input[type=checkbox]"); b.checked = true; b.dispatchEvent(E("change")); }
      else if (k === "aes") {
        if (spec.mapOK !== false) {
          put(input(row, "use"), "map"); put(input(row, "column"), spec.suggest || spec.columns[0]);
          check(!field(row, "column").hidden && field(row, "value").hidden, where(fn.name + "(" + spec.name + ") map fields"));
          const mapped = gt.makeCode(el.value, topic);
          check(mapped.includes("aes(") && mapped.includes(spec.name + " = " + (spec.suggest || spec.columns[0])), where(fn.name + "(" + spec.name + ") map code: " + mapped));
        }
        put(input(row, "use"), "set");
        check(field(row, "column").hidden && !field(row, "value").hidden, where(fn.name + "(" + spec.name + ") set fields"));
        const vk = spec.valueKind || "num";
        put(input(row, "value"), vk === "colour" ? "red" : vk === "select" ? spec.options[0] : "1");
      }
      check(spec.name in (el.value.args[fn.name] || {}), where(fn.name + "(" + spec.name + ") not in state after editing"));
      check(row.classList.contains("gt-changed"), where(fn.name + "(" + spec.name + ") not marked changed"));
      if (spec.name === "varwidth" && k === "logical") {
        put(input(row, "value"), "FALSE");
        check(gt.makeCode(el.value, topic).includes("varwidth = FALSE"), where(fn.name + "(varwidth) must emit FALSE"));
      }
      row.querySelector(".gt-reset").dispatchEvent(E("click"));
      check((spec.name in (el.value.args[fn.name] || {})) === !!had, where(fn.name + "(" + spec.name + ") reset"));
    }
  }
  doc.querySelector(".gt-resetall").dispatchEvent(E("click"));
  const leftover = Object.values(el.value.args).flatMap((o) => Object.keys(o));
  const initials = allArgs.filter((a) => a.initial).length;
  check(leftover.length === initials, where("reset all left " + leftover.length + " arguments (initial: " + initials + ")"));

  // ---- samples for the R sweep
  const samples = [];
  for (const fn of topic.functions) {
    const stateFor = (override) => {
      const s = gt.defaultState(topic);
      s.fn = fn.name;
      s.args[fn.name] = {};
      for (const a of fn.args) if (a.initial) s.args[fn.name][a.name] = initialValue(a);
      for (const [n, v] of Object.entries(override || {})) s.args[fn.name][n] = v;
      return s;
    };
    const emit = (label, override) => {
      const s = stateFor(override);
      for (const [n, v] of Object.entries(override || {})) check(gt.argCode(v) !== null, where(fn.name + "(" + n + ") sample produced no code: " + label));
      samples.push({ name: fn.name, label, code: gt.makeCode(s, topic) });
    };
    emit("base");
    for (const control of topic.setup || []) {
      if (control.kind !== "check" || !control.fn || !control.fn.includes(fn.name)) continue;
      const state = stateFor();
      state.setup[control.id] = true;
      samples.push({ name: fn.name, label: control.id + "=TRUE", code: gt.makeCode(state, topic) });
    }
    for (const spec of fn.args) {
      for (const [label, v] of sampleValues(spec)) {
        if ((spec.skipValues || []).includes(label)) continue;
        emit(spec.name + "=" + label, { [spec.name]: v });
      }
    }
    // everything at once: first valid value of every argument that has one (the first aesthetic mapping wins)
    const all = {};
    for (const spec of fn.args) {
      if (spec.allSkip) continue;
      const sv = sampleValues(spec).filter(([label]) => !(spec.skipValues || []).includes(label));
      if (sv.length) all[spec.name] = sv[0][1];
    }
    emit("all arguments", all);
  }
  fs.writeFileSync(path.join(__dirname, "samples", id + ".json"), JSON.stringify(samples));
  samplesTotal += samples.length;
  console.log(id.padEnd(16), topic.functions.length + " functions,", allArgs.length + " arguments,", samples.length + " samples");
}

console.log(checked + " checks, " + samplesTotal + " samples");
if (failures.length) {
  console.log(failures.length + " FAILURES:");
  for (const f of failures.slice(0, 40)) console.log(" - " + f);
  process.exit(1);
}
console.log("all passed");
