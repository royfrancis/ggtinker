// ggtinker: code generation and sidebar controls, driven by a topic config (topics/<id>.json).
// Loaded as a classic script (window.ggtinker) and as a CommonJS module for tests.
(function (root) {
  "use strict";

  const LINETYPES = ["solid", "dashed", "dotted", "dotdash", "longdash", "twodash", "blank"];
  const LINEENDS = ["butt", "round", "square"];
  const FACES = ["plain", "bold", "italic", "bold.italic"];
  const FAMILIES = ["sans", "serif", "mono"];
  const UNITS = ["pt", "mm", "cm", "in", "lines", "npc"];
  const CUSTOM = "custom (x, y)";

  // [field, control type, options]. Types: colour, num, numrel (number or rel(n)), select.
  const ELEMENT_FIELDS = {
    line: [["colour", "colour"], ["linewidth", "numrel"], ["linetype", "select", LINETYPES], ["lineend", "select", LINEENDS]],
    rect: [["fill", "colour"], ["colour", "colour"], ["linewidth", "numrel"], ["linetype", "select", LINETYPES]],
    text: [
      ["colour", "colour"], ["size", "numrel"], ["face", "select", FACES], ["family", "select", FAMILIES],
      ["hjust", "num"], ["vjust", "num"], ["angle", "num"], ["lineheight", "num"]
    ],
    point: [["colour", "colour"], ["shape", "num"], ["size", "num"], ["fill", "colour"], ["stroke", "num"]],
    polygon: [["fill", "colour"], ["colour", "colour"], ["linewidth", "numrel"], ["linetype", "select", LINETYPES]],
    geom: [
      ["ink", "colour"], ["paper", "colour"], ["accent", "colour"], ["linewidth", "num"], ["borderwidth", "num"],
      ["linetype", "select", LINETYPES], ["bordertype", "select", LINETYPES], ["family", "select", FAMILIES],
      ["fontsize", "num"], ["pointsize", "num"], ["pointshape", "num"]
    ]
  };
  const ELEMENT_FN = {
    line: "element_line", rect: "element_rect", text: "element_text",
    point: "element_point", polygon: "element_polygon", geom: "element_geom"
  };
  const BLANKABLE = { line: true, rect: true, text: true };

  // ---------------------------------------------------------------- code generation

  const q = (s) => JSON.stringify(String(s));

  function numOrNull(v) {
    if (typeof v === "number") return Number.isFinite(v) ? String(v) : null;
    if (typeof v !== "string") return null;
    const t = v.trim();
    if (t === "") return null;
    const n = Number(t);
    return Number.isFinite(n) ? String(n) : null;
  }

  function numOrRel(v) {
    const n = numOrNull(v);
    if (n !== null) return n;
    if (typeof v !== "string") return null;
    const m = /^rel\(\s*(-?\d*\.?\d+)\s*\)$/.exec(v.trim());
    return m ? "rel(" + m[1] + ")" : null;
  }

  const str = (v) => (typeof v === "string" && v.trim() !== "" ? q(v.trim()) : null);

  function fieldCode(type, v) {
    if (type === "num") return numOrNull(v);
    if (type === "numrel") return numOrRel(v);
    return str(v); // colour, select
  }

  function marginCode(v, prefix) {
    const p = prefix || "";
    const sides = ["t", "r", "b", "l"].map((s) => numOrNull(v[p + s]));
    if (sides.every((s) => s === null)) return null;
    const unit = str(v[p + "unit"]) || q("pt");
    return "margin(" + ["t", "r", "b", "l"].map((s, i) => s + " = " + (sides[i] ?? "0")).join(", ") + ", unit = " + unit + ")";
  }

  function call(fn, parts) {
    return fn + "(" + parts.join(", ") + ")";
  }

  // The R expression for one theme() argument value, or null when nothing is set.
  function argCode(v) {
    if (!v) return null;
    const kind = v.kind;
    if (ELEMENT_FIELDS[kind]) {
      if (BLANKABLE[kind] && v.blank) return "element_blank()";
      const parts = [];
      for (const [name, type] of ELEMENT_FIELDS[kind]) {
        const c = fieldCode(type, v[name]);
        if (c !== null) parts.push(name + " = " + c);
      }
      if (kind === "text") {
        const m = marginCode(v, "margin_");
        if (m) parts.push("margin = " + m);
      }
      return parts.length ? call(ELEMENT_FN[kind], parts) : null;
    }
    switch (kind) {
      case "unit": {
        const n = numOrNull(v.value);
        if (n === null) return null;
        return v.mode === "rel" ? "rel(" + n + ")" : "unit(" + n + ", " + (str(v.unit) || q("pt")) + ")";
      }
      case "margin":
        return marginCode(v, "");
      case "choice":
        return str(v.value);
      case "justification": {
        if (v.value === CUSTOM) {
          const x = numOrNull(v.x), y = numOrNull(v.y);
          return x !== null && y !== null ? "c(" + x + ", " + y + ")" : null;
        }
        return str(v.value);
      }
      case "pair": {
        const x = numOrNull(v.x), y = numOrNull(v.y);
        return x !== null && y !== null ? "c(" + x + ", " + y + ")" : null;
      }
      case "logical":
        return v.value === "TRUE" || v.value === "FALSE" ? v.value : null;
      case "number":
        return numOrNull(v.value);
      case "vars": {
        const cols = (v.cols || []).map((c) => (/^[A-Za-z.][\w.]*$/.test(c) ? c : "`" + c + "`"));
        return cols.length ? "vars(" + cols.join(", ") + ")" : null;
      }
      case "string":
      case "colour":
        return str(v.value);
      case "expr": {
        const t = typeof v.value === "string" ? v.value.trim() : "";
        return t === "" ? null : t;
      }
      case "exprchoice":
        return typeof v.value === "string" && v.value !== "" ? v.value : null;
      case "aes": {
        if (v.mode === "map") return /^[A-Za-z.][\w.]*$/.test(v.col || "") ? v.col : v.col ? "`" + v.col + "`" : null;
        if (v.mode === "set") return v.valueKind === "num" ? numOrNull(v.value) : str(v.value);
        return null;
      }
      default:
        return null;
    }
  }

  // Setup controls (topic.setup) -> state.setup values: check = boolean, everything else = string.
  function defaultSetup(topic) {
    const out = {};
    for (const c of topic.setup || []) {
      if (!c.id) continue;
      out[c.id] = c.kind === "check" ? false : c.kind === "select" ? (c.default ?? c.options[0]) : "";
    }
    return out;
  }

  function defaultState(topic) {
    return { fn: topic.functions[0].name, setup: defaultSetup(topic), args: {} };
  }

  // Values usable in `when`/`unless` and as {id} placeholders in plot parts.
  function setupVars(topic, setup, fnName) {
    const vars = {};
    for (const c of topic.setup || []) {
      if (!c.id) continue;
      // controls limited to some functions (`fn`) count as unset for the others
      const v = c.fn && fnName && !c.fn.includes(fnName) ? undefined : (setup || {})[c.id];
      if (c.kind === "check") {
        vars[c.id] = !!v;
      } else if (c.kind === "number") {
        const n = numOrNull(v);
        const isDefault = c.default != null && n !== null && Number(n) === Number(c.default);
        vars[c.id] = n === null || isDefault ? "" : c.as ? c.as.replace("{v}", n) : n;
      } else {
        vars[c.id] = v == null ? "" : String(v);
      }
    }
    return vars;
  }

  // The call under study, e.g. theme(...) or facet_wrap(...), from the changed arguments.
  function fnCode(topic, state) {
    const fn = topic.functions.find((f) => f.name === state.fn) || topic.functions[0];
    const values = (state.args || {})[fn.name] || {};
    const lines = [], mapped = [];
    for (const [name, v] of Object.entries(values)) {
      const c = argCode(v);
      if (c === null) continue;
      if (v.kind === "aes" && v.mode === "map") mapped.push(name + " = " + c);
      else lines.push(v.positional ? c : name + " = " + c);
    }
    if (mapped.length) lines.unshift("aes(" + mapped.join(", ") + ")");
    if (!lines.length) return fn.optional ? null : fn.name + "()";
    const multi = fn.layout === "multiline" || (fn.layout !== "inline" && (lines.length > 3 || lines.join(", ").length > 60));
    return multi ? fn.name + "(\n" + lines.map((l) => "    " + l).join(",\n") + "\n  )" : fn.name + "(" + lines.join(", ") + ")";
  }

  const truthy = (vars, id) => !!vars[id];

  // The complete R code for the plot. This exact string is evaluated in webR.
  // A topic (or one of its functions) may also carry:
  //   preamble  lines placed first, e.g. library(ggrepel) and helper plots
  //   assign    name the plot is assigned to (`p <- ggplot(...) + ...`)
  //   after     parts (same shape as `plot`) placed last, one per line, e.g. girafe(ggobj = p)
  function makeCode(state, topic) {
    const s = state || defaultState(topic);
    const vars = setupVars(topic, s.setup, s.fn);
    const fnDef = topic.functions.find((f) => f.name === s.fn) || topic.functions[0];
    const subst = (code) => code.replace(/\{(\w+)\}/g, (m, id) => (id in vars && typeof vars[id] !== "boolean" ? vars[id] : m));
    const active = (part) =>
      !(part.fn && !part.fn.includes(s.fn)) &&
      !(part.when || []).some((id) => !truthy(vars, id)) &&
      !(part.unless || []).some((id) => truthy(vars, id));
    const partCode = (part) => (Array.isArray(part.code) ? part.code.join("\n") : part.code);
    const lines = (x) => (x == null ? null : Array.isArray(x) ? x.join("\n") : String(x));

    const parts = [];
    for (const raw of fnDef.plot || topic.plot) {
      const part = typeof raw === "string" ? { code: raw } : raw;
      if (!active(part)) continue;
      const code = partCode(part);
      if (code === "$fn") {
        const c = fnCode(topic, s);
        if (c !== null) parts.push(c);
      } else {
        // `$fn` inside a part (e.g. geom_bar(position = $fn)) always yields a call, even with no arguments
        const withFn = code.includes("$fn") ? code.split("$fn").join(fnCode(topic, s) ?? fnDef.name + "()") : code;
        parts.push(subst(withFn));
      }
    }
    const assign = fnDef.assign || topic.assign;
    const main = (assign ? assign + " <- " : "") + parts.join(" +\n  ");

    const afterList = fnDef.after || topic.after;
    const after = (afterList || [])
      .map((raw) => (typeof raw === "string" ? { code: raw } : raw))
      .filter(active)
      .map((part) => {
        const code = partCode(part);
        // `$fn` in an after part (e.g. girafe(ggobj = p, options = list($fn))) is the call under study
        return subst(code.includes("$fn") ? code.split("$fn").join(fnCode(topic, s) ?? fnDef.name + "()") : code);
      });
    const pre = lines(fnDef.preamble || topic.preamble);
    return [pre ? subst(pre) : null, main, after.length ? after.join("\n") : null].filter((x) => x != null).join("\n\n");
  }

  // ---------------------------------------------------------------- syntax highlighting

  function highlight(code) {
    const esc = code.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const re = /("(?:[^"\\\n]|\\.)*")|\b(TRUE|FALSE|NULL)\b|(-?\b\d+(?:\.\d+)?\b)|([A-Za-z_.][\w.]*)(?=\()|([A-Za-z_.][\w.]*)(?=\s=\s)/g;
    return esc.replace(re, (m, st, cn, nu, fu, at) =>
      st ? '<span class="st">' + st + "</span>"
        : cn ? '<span class="cn">' + cn + "</span>"
        : nu ? '<span class="fl">' + nu + "</span>"
        : fu ? '<span class="fu">' + fu + "</span>"
        : '<span class="at">' + at + "</span>");
  }

  // ---------------------------------------------------------------- DOM helpers

  function h(doc, tag, attrs, ...children) {
    const el = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat()) if (c != null) el.append(c);
    return el;
  }

  // Each field is {el, get(), clear()}. Fields fire `change` (blur/enter/select/release), never per keystroke.
  function makeField(doc, label, type, options, onChange, unset) {
    let input, get, clear, set;
    const wrap = h(doc, "label", { class: "gt-field" }, h(doc, "span", { class: "gt-flabel", text: label }));
    if (type === "select") {
      // an option is a string (value = label) or {value, label}
      input = h(doc, "select", {}, h(doc, "option", { value: "", text: "(" + unset + ")" }),
        options.map((o) => (typeof o === "string" ? h(doc, "option", { value: o, text: o }) : h(doc, "option", { value: o.value, text: o.label }))));
      get = () => input.value;
      clear = () => { input.value = ""; };
      set = (v) => { input.value = v; };
      input.addEventListener("change", onChange);
      wrap.append(input);
    } else if (type === "colour") {
      input = h(doc, "input", { type: "text", list: "gt-colours", placeholder: unset, autocomplete: "off" });
      const picker = h(doc, "input", { type: "color", class: "gt-picker", title: "pick a colour" });
      picker.addEventListener("change", () => { input.value = picker.value; onChange(); });
      input.addEventListener("change", () => {
        if (/^#[0-9a-f]{6}$/i.test(input.value.trim())) picker.value = input.value.trim().toLowerCase();
        onChange();
      });
      get = () => input.value;
      clear = () => { input.value = ""; };
      set = (v) => { input.value = v; if (/^#[0-9a-f]{6}$/i.test(v)) picker.value = v.toLowerCase(); };
      wrap.append(h(doc, "span", { class: "gt-colour" }, input, picker));
    } else {
      input = h(doc, "input", { type: "text", inputmode: type === "num" ? "decimal" : "text", placeholder: type === "numrel" ? "number or rel(n)" : type === "expr" ? "R expression" : unset, autocomplete: "off" });
      input.addEventListener("change", onChange);
      get = () => input.value;
      clear = () => { input.value = ""; };
      set = (v) => { input.value = v; };
      wrap.append(input);
    }
    return { el: wrap, get, clear, set };
  }

  function makeCheck(doc, label, onChange) {
    const input = h(doc, "input", { type: "checkbox" });
    input.addEventListener("change", onChange);
    return { el: h(doc, "label", { class: "gt-check" }, input, " ", label), get: () => input.checked, set: (v) => { input.checked = v; }, input };
  }

  // One row per theme() argument: {el, read(), clear()}.
  function makeArgRow(doc, spec, onChange, unset) {
    const fields = []; // {key, field}
    const add = (key, label, type, options) => {
      const f = makeField(doc, label, type, options, onChange, unset);
      fields.push({ key, field: f });
      return f.el;
    };
    const body = h(doc, "div", { class: "gt-body" });
    const kind = spec.kind;
    let blank = null;

    if (spec.inherits && spec.inherits.length) {
      body.append(h(doc, "div", { class: "gt-inherit", text: "inherits from: " + spec.inherits.join(", ") }));
    }
    if (ELEMENT_FIELDS[kind]) {
      if (BLANKABLE[kind]) {
        blank = makeCheck(doc, "blank (draw nothing)", onChange);
        body.append(blank.el);
      }
      for (const [name, type, opts] of ELEMENT_FIELDS[kind]) body.append(add(name, name, type, opts));
      if (kind === "text") {
        body.append(h(doc, "div", { class: "gt-sub", text: "margin" }),
          h(doc, "div", { class: "gt-grid4" },
            ["t", "r", "b", "l"].map((s) => add("margin_" + s, s, "num"))),
          add("margin_unit", "unit", "select", UNITS));
      }
    } else if (kind === "unit") {
      if (spec.rel) body.append(add("mode", "type", "select", ["unit", "rel"]));
      body.append(add("value", "value", "num"), add("unit", "unit", "select", UNITS));
    } else if (kind === "margin") {
      body.append(h(doc, "div", { class: "gt-grid4" }, ["t", "r", "b", "l"].map((s) => add(s, s, "num"))),
        add("unit", "unit", "select", UNITS));
    } else if (kind === "choice") {
      body.append(add("value", "value", "select", spec.choices));
    } else if (kind === "justification") {
      body.append(add("value", "value", "select", spec.choices.concat([CUSTOM])),
        h(doc, "div", { class: "gt-grid4" }, [add("x", "x", "num"), add("y", "y", "num")]));
    } else if (kind === "pair") {
      body.append(h(doc, "div", { class: "gt-grid4" }, [add("x", "x", "num"), add("y", "y", "num")]));
    } else if (kind === "logical") {
      body.append(add("value", "value", "select", ["TRUE", "FALSE"]));
    } else if (kind === "number") {
      body.append(add("value", "value", "num"));
    } else if (kind === "string") {
      body.append(add("value", "value", "str"));
    } else if (kind === "colour") {
      body.append(add("value", "value", "colour"));
    } else if (kind === "expr") {
      body.append(add("value", "R expression", "expr"));
    } else if (kind === "exprchoice") {
      body.append(add("value", "value", "select", spec.choices));
    } else if (kind === "aes") {
      // an aesthetic is either mapped to a data column (inside aes()) or set to one fixed value
      const modes = [{ value: "set", label: "set to a value" }];
      if (spec.mapOK !== false) modes.unshift({ value: "map", label: "map to a column" });
      const modeEl = add("mode", "use", "select", modes);
      const colEl = add("col", "column", "select", spec.columns);
      const vk = spec.valueKind || "num";
      const valEl = add("value", "value", vk === "colour" ? "colour" : vk === "select" ? "select" : vk === "num" ? "num" : "str", spec.options);
      body.append(modeEl, colEl, valEl);
      const sync = () => {
        const m = fields.find((f) => f.key === "mode").field.get();
        colEl.hidden = m !== "map";
        valEl.hidden = m !== "set";
      };
      sync();
      fields.find((f) => f.key === "mode").field.el.querySelector("select").addEventListener("change", sync);
      spec.__sync = sync;
    } else if (kind === "vars") {
      const boxes = spec.columns.map((c) => {
        const input = h(doc, "input", { type: "checkbox", value: c });
        input.addEventListener("change", onChange);
        return input;
      });
      body.append(h(doc, "div", { class: "gt-checks" },
        spec.columns.map((c, i) => h(doc, "label", { class: "gt-check" }, boxes[i], " ", c))));
      fields.push({ key: "cols", field: {
        get: () => boxes.filter((b) => b.checked).map((b) => b.value),
        clear: () => boxes.forEach((b) => { b.checked = false; }),
        set: (cols) => boxes.forEach((b) => { b.checked = cols.includes(b.value); })
      } });
    }

    const dot = h(doc, "span", { class: "gt-dot", "aria-hidden": "true" });
    const reset = h(doc, "button", { type: "button", class: "gt-reset", text: "reset" });
    body.append(reset);
    const el = h(doc, "details", { class: "gt-arg", "data-name": spec.name },
      h(doc, "summary", { title: spec.desc || spec.name }, dot, h(doc, "code", { text: spec.name })), body);

    const row = {
      spec, el, dot,
      read() {
        const v = { kind };
        if (spec.positional) v.positional = true;
        for (const { key, field } of fields) v[key] = field.get();
        if (blank) v.blank = blank.get();
        if ((kind === "unit") && !spec.rel) v.mode = "unit";
        if (kind === "aes") v.valueKind = spec.valueKind || "num";
        return v;
      },
      // back to the argument's initial values (`spec.initial`), or empty
      clear() {
        for (const { field } of fields) field.clear();
        if (blank) blank.set(false);
        for (const [key, value] of Object.entries(spec.initial || {})) {
          const f = fields.find((x) => x.key === key);
          if (f) f.field.set(value);
        }
        if (spec.__sync) spec.__sync();
      }
    };
    if (spec.initial) row.clear();
    reset.addEventListener("click", () => { row.clear(); onChange(); });
    return row;
  }

  // ---------------------------------------------------------------- sidebar

  // Setup control (topic.setup entry) -> {el, get(), set(v), reset(), input, cfg}
  function makeSetupControl(doc, cfg, onChange) {
    const labelled = (child) => h(doc, "label", { class: "gt-field" }, h(doc, "span", { class: "gt-flabel", text: cfg.label }), child);
    if (cfg.kind === "check") {
      const c = makeCheck(doc, cfg.label, onChange);
      return { el: c.el, get: () => c.get(), set: (v) => c.set(!!v), reset: () => c.set(false), input: c.input, cfg };
    }
    if (cfg.kind === "select") {
      const sel = h(doc, "select", {}, cfg.options.map((o) => h(doc, "option", { value: o, text: o })));
      const dflt = cfg.default ?? cfg.options[0];
      sel.value = dflt;
      sel.addEventListener("change", onChange);
      return { el: labelled(sel), get: () => sel.value, set: (v) => { sel.value = v; }, reset: () => { sel.value = dflt; }, input: sel, cfg };
    }
    const inp = h(doc, "input", { type: "text", inputmode: "decimal", placeholder: cfg.default != null ? String(cfg.default) : "" });
    inp.addEventListener("change", onChange);
    return { el: labelled(inp), get: () => inp.value, set: (v) => { inp.value = v; }, reset: () => { inp.value = ""; }, input: inp, cfg };
  }

  function controls(topic, opts) {
    const doc = (opts && opts.document) || root.document;
    const dispatch = () => rootEl.dispatchEvent(new doc.defaultView.Event("input", { bubbles: true }));
    const onChange = () => commit();
    const GROUP_NAME = "gt-groups";
    const groupEls = [];
    const mkGroup = (title, content, open, extra) => {
      const d = h(doc, "details", { class: "gt-group", name: GROUP_NAME, open }, h(doc, "summary", {}, h(doc, "span", { class: "gt-gtitle", text: title }), extra || null), content);
      groupEls.push(d);
      return d;
    };

    // --- plot setup group: function picker (if several functions) and the topic's own controls
    const setupCtl = {}; // id -> control
    const setupBody = h(doc, "div", { class: "gt-body gt-setup" });
    let fnSel = null;
    if (topic.functions.length > 1) {
      const groups = new Map();
      for (const fn of topic.functions) {
        if (!groups.has(fn.category)) groups.set(fn.category, []);
        groups.get(fn.category).push(fn);
      }
      const fnOptions = (functions) => functions.map((f) => h(doc, "option", { value: f.name, text: f.name }));
      const changeFn = () => { applyActiveFn(); applyFilter(); commit(); };
      fnSel = h(doc, "select", { class: "gt-function" });
      if (topic.categoryFilter) {
        const category = h(doc, "select", { class: "gt-category" },
          h(doc, "option", { value: "", text: topic.categoryFilter }),
          [...groups.keys()].map((name) => h(doc, "option", { value: name, text: name })));
        category.addEventListener("change", () => {
          const previous = fnSel.value;
          const functions = category.value ? groups.get(category.value) : topic.functions;
          fnSel.replaceChildren(...fnOptions(functions));
          if (functions.some((fn) => fn.name === previous)) fnSel.value = previous;
          if (fnSel.value !== previous) changeFn();
        });
        setupBody.append(h(doc, "label", { class: "gt-field" }, h(doc, "span", { class: "gt-flabel", text: "Category" }), category));
        fnSel.append(...fnOptions(topic.functions));
      } else {
        for (const [category, functions] of groups) {
          const options = fnOptions(functions);
          if (category) fnSel.append(h(doc, "optgroup", { label: category }, options));
          else fnSel.append(...options);
        }
      }
      fnSel.addEventListener("change", changeFn);
      setupBody.append(h(doc, "label", { class: "gt-field" }, h(doc, "span", { class: "gt-flabel", text: "function" }), fnSel));
    }
    const fnScoped = []; // [{el, fn}] setup items that only apply to some functions
    for (const cfg of topic.setup || []) {
      let el;
      if (cfg.heading) el = h(doc, "div", { class: "gt-sub", text: cfg.heading });
      else if (cfg.hint) el = h(doc, "div", { class: "gt-hint", text: cfg.hint });
      else {
        const ctl = makeSetupControl(doc, cfg, onChange);
        setupCtl[cfg.id] = ctl;
        el = ctl.el;
      }
      if (cfg.fn) fnScoped.push({ el, fn: cfg.fn });
      setupBody.append(el);
    }
    for (const ctl of Object.values(setupCtl)) {
      if (!ctl.cfg.disables) continue;
      const sync = () => { setupCtl[ctl.cfg.disables].input.disabled = !!ctl.get(); };
      ctl.input.addEventListener("change", sync);
    }
    const setupGroup = mkGroup(topic.setupTitle || "Plot setup", setupBody, true);

    // --- one block of argument groups per function
    const blocks = new Map(); // fn name -> {el, rows, subEls, groupInfo}
    const allRows = [];
    for (const fn of topic.functions) {
      const groups = new Map(); // group -> Map(subgroup -> [rows])
      const rows = [];
      for (const s of fn.args) {
        const row = makeArgRow(doc, s, onChange, topic.unsetLabel || "inherit");
        row.fn = fn.name;
        rows.push(row);
        allRows.push(row);
        if (!groups.has(s.group)) groups.set(s.group, new Map());
        const subs = groups.get(s.group);
        if (!subs.has(s.subgroup || "")) subs.set(s.subgroup || "", []);
        subs.get(s.subgroup || "").push(row);
      }
      const subEls = [], groupInfo = [];
      const blockEl = h(doc, "div", { class: "gt-fnblock", "data-fn": fn.name });
      for (const [gname, subs] of groups) {
        const content = h(doc, "div", { class: "gt-groupbody" });
        for (const [sname, srows] of subs) {
          const sub = h(doc, "div", { class: "gt-subgroup" });
          if (sname) sub.append(h(doc, "div", { class: "gt-subtitle", text: sname }));
          for (const r of srows) sub.append(r.el);
          content.append(sub);
          subEls.push({ el: sub, rows: srows });
        }
        const count = h(doc, "span", { class: "gt-count" });
        const g = mkGroup(gname, content, false, count);
        blockEl.append(g);
        groupInfo.push({ el: g, rows: [...subs.values()].flat(), count });
      }
      blocks.set(fn.name, { el: blockEl, rows, subEls, groupInfo });
    }

    // --- header: search, reset all, status
    const search = h(doc, "input", { type: "search", class: "gt-search", placeholder: "search arguments…", "aria-label": "search arguments" });
    const resetAll = h(doc, "button", { type: "button", class: "gt-resetall", text: "reset all" });
    const status = h(doc, "span", { class: "gt-status", text: "nothing changed" });
    const colours = h(doc, "datalist", { id: "gt-colours" },
      ["black", "white", "red", "blue", "green", "orange", "purple", "grey20", "grey50", "grey85", "grey92", "transparent", "NA"]
        .map((c) => h(doc, "option", { value: c })));

    const inner = h(doc, "div", { class: "gt-controls" },
      h(doc, "div", { class: "gt-header" }, search, h(doc, "div", { class: "gt-headrow" }, status, resetAll)),
      setupGroup, [...blocks.values()].map((b) => b.el), colours);
    const rootEl = h(doc, "div", { class: "gt-sidebar" }, inner);
    // Native input events from the fields must not reach the viewof listener; only commit() dispatches.
    inner.addEventListener("input", (e) => e.stopPropagation());

    const activeFn = () => (fnSel ? fnSel.value : topic.functions[0].name);
    const applyActiveFn = () => {
      for (const [name, b] of blocks) b.el.hidden = name !== activeFn();
      for (const { el, fn } of fnScoped) el.hidden = !fn.includes(activeFn());
    };

    function readState() {
      const state = defaultState(topic);
      state.fn = activeFn();
      for (const [id, ctl] of Object.entries(setupCtl)) state.setup[id] = ctl.get();
      for (const [name, b] of blocks) {
        state.args[name] = {};
        for (const row of b.rows) {
          const v = row.read();
          if (argCode(v) !== null) state.args[name][row.spec.name] = v;
        }
      }
      return state;
    }

    function refreshMarks(state) {
      for (const [name, b] of blocks) {
        const changed = new Set(Object.keys(state.args[name]));
        for (const row of b.rows) row.el.classList.toggle("gt-changed", changed.has(row.spec.name));
        for (const g of b.groupInfo) {
          const n = g.rows.filter((r) => changed.has(r.spec.name)).length;
          g.count.textContent = n ? String(n) : "";
        }
      }
      const total = Object.keys(state.args[state.fn]).length;
      status.textContent = total ? total + (total === 1 ? " argument changed" : " arguments changed") : "nothing changed";
    }

    function commit() {
      const state = readState();
      refreshMarks(state);
      rootEl.value = state;
      dispatch();
    }

    resetAll.addEventListener("click", () => {
      for (const ctl of Object.values(setupCtl)) { ctl.reset(); if (ctl.cfg.disables) setupCtl[ctl.cfg.disables].input.disabled = false; }
      for (const row of allRows) row.clear();
      commit();
    });

    function applyFilter() {
      const text = search.value.trim().toLowerCase();
      const hit = (r) => text === "" || r.spec.name.toLowerCase().includes(text);
      for (const [name, b] of blocks) {
        for (const r of b.rows) r.el.hidden = !hit(r);
        for (const s of b.subEls) s.el.hidden = !s.rows.some(hit);
        for (const g of b.groupInfo) {
          const any = g.rows.some(hit);
          g.el.hidden = !any;
          if (text) g.el.removeAttribute("name"); else g.el.setAttribute("name", GROUP_NAME);
          if (text && any && name === activeFn()) g.el.open = true;
        }
        if (!text) for (const g of b.groupInfo) g.el.open = false;
      }
      setupGroup.hidden = text !== "";
      if (!text) setupGroup.open = true;
    }
    search.addEventListener("input", applyFilter);

    applyActiveFn();
    rootEl.value = readState();
    refreshMarks(rootEl.value);
    return rootEl;
  }

  // The code panel: highlighted code with a copy button.
  function codeBlock(code, opts) {
    const doc = (opts && opts.document) || root.document;
    const pre = h(doc, "pre", { class: "sourceCode r" }, h(doc, "code", { class: "sourceCode r" }));
    pre.firstChild.innerHTML = highlight(code);
    const btn = h(doc, "button", { type: "button", class: "gt-copy", text: "copy" });
    const status = h(doc, "div", { class: "gt-copy-status", role: "status" });
    btn.addEventListener("click", async () => {
      status.textContent = "";
      const clipboard = doc.defaultView.navigator.clipboard;
      if (!clipboard) {
        status.textContent = "Clipboard unavailable. Select the code and copy it manually.";
        return;
      }
      try {
        await clipboard.writeText(code);
        btn.textContent = "copied";
        setTimeout(() => { btn.textContent = "copy"; }, 1200);
      } catch (err) {
        status.textContent = "Copy failed. Select the code and copy it manually.";
      }
    });
    return h(doc, "div", { class: "gt-codeblock sourceCode" }, btn, pre, status);
  }

  // Topic pages: fix the layout between the navbar and the footer (see assets/ggtinker.css).
  if (typeof document !== "undefined" && typeof window !== "undefined" && document.addEventListener) {
    const fit = () => {
      const rootEl = document.documentElement;
      const header = document.getElementById("quarto-header");
      const footer = document.querySelector("footer.footer");
      if (header) rootEl.style.setProperty("--gt-header", Math.ceil(header.getBoundingClientRect().height) + "px");
      if (footer) rootEl.style.setProperty("--gt-footer", Math.ceil(footer.getBoundingClientRect().height) + "px");
    };
    const init = () => {
      if (!document.querySelector(".gt-layout")) return;
      document.body.classList.add("gt-app");
      fit();
      window.addEventListener("resize", fit);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  }

  const api = { makeCode, argCode, defaultState, controls, codeBlock, highlight, CUSTOM, UNITS, ELEMENT_FIELDS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ggtinker = api;
})(typeof window !== "undefined" ? window : globalThis);
