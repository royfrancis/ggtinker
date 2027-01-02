// Run with jsdom on NODE_PATH.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const tick = () => new Promise(setImmediate);

async function test() {
  const layout = read("_playground.qmd").match(/```\{=html\}\n([\s\S]*?)\n```/)[1];
  const dom = new JSDOM(`
    <header id="quarto-header"><a href="geoms.html">Geoms</a><a href="scales.html">Scales</a>
    <a href="ggrepel.html">ggrepel</a><a href="stats.html">Stats</a></header>
    <div id="gt-lesson-summary"><p></p><p></p></div>${layout}`,
  { url: "https://example.test/site/geoms.html", runScripts: "outside-only" });
  const { window } = dom;
  const { document } = window;
  window.eval(read("assets/ggtinker.js"));
  window.eval(read("assets/playground.js"));
  const specs = Object.fromEntries(["geoms", "scales", "ggrepel", "stats"].map((id) => [id, JSON.parse(read("topics/" + id + ".json"))]));
  const fetches = [];
  window.fetch = async (url) => {
    const match = url.pathname.match(/^\/site\/topics\/(\w+)\.json$/);
    assert(match, "topic files should load under the deployment prefix");
    const id = match[1];
    fetches.push(id);
    return { ok: true, json: async () => specs[id] };
  };
  const installs = [];
  let fail = true;
  let holdRender, releaseRender;
  const app = window.ggtinkerPlayground({ initial: "geoms", siteTitle: "ggtinker", lessons: specs });
  await app.watch(Promise.resolve({ evalRVoid: async (_code, { env: { pkg } }) => {
    installs.push(pkg);
    if (pkg === "ggrepel" && fail) throw new Error("Temporary download failure");
  } }));
  app.connect(async (code) => {
    if (holdRender && code.includes("scale_x_continuous")) {
      await new Promise((resolve) => { releaseRender = resolve; });
      return JSON.stringify({ png: "STALE" });
    }
    return JSON.stringify(code.includes("geom_text_repel") ? { html: "<svg></svg>" } : { png: "PLOT" });
  });
  const href = (id) => document.querySelector('a[href="' + id + '.html"]');
  const click = (id, options = {}) => href(id).dispatchEvent(new window.MouseEvent("click", {
    bubbles: true, cancelable: true, ...options
  }));
  const plot = () => document.querySelector(".gt-plotwrap img").getAttribute("src");
  try {
    await tick();
    assert.deepEqual(installs, ["MASS"]);
    assert.equal(plot(), "data:image/png;base64,PLOT");
    holdRender = true;
    click("scales");
    await tick();
    assert.equal(window.location.pathname, "/site/scales.html");
    assert.equal(document.title, "Scales – ggtinker");
    assert.equal(href("scales").getAttribute("aria-current"), "page");
    assert(releaseRender, "scales render should be in flight");
    click("ggrepel");
    await tick();
    assert.equal(plot(), null, "changing lessons clears the previous plot");
    releaseRender();
    await tick();
    assert.equal(plot(), null, "a late result must stay hidden even if the next package install fails");
    assert.match(document.querySelector(".gt-error").textContent, /Temporary download failure/);
    assert.deepEqual(installs, ["MASS", "ggrepel"]);
    fail = false;
    document.querySelector(".gt-render-notes button").click();
    await tick();
    const firstWidget = document.querySelector(".gt-plotwrap iframe");
    assert.equal(firstWidget.srcdoc, "<svg></svg>");

    click("stats");
    await tick();
    assert.equal(window.location.pathname, "/site/stats.html");
    assert(!firstWidget.isConnected, "leaving a widget must remove its document");
    assert.deepEqual(installs, ["MASS", "ggrepel", "ggrepel"], "Stats and Geoms must share MASS");

    const pop = (move) => new Promise((resolve) => {
      window.addEventListener("popstate", resolve, { once: true });
      window.history[move]();
    });
    await pop("back");
    await tick();
    assert.equal(window.location.pathname, "/site/ggrepel.html");
    const secondWidget = document.querySelector(".gt-plotwrap iframe");
    assert.notEqual(firstWidget, secondWidget, "revisiting a widget must create a fresh frame");
    assert.equal(secondWidget.srcdoc, "<svg></svg>");
    await pop("forward");
    await tick();
    assert.equal(window.location.pathname, "/site/stats.html");
    assert.deepEqual(fetches, ["geoms", "scales", "ggrepel", "stats"]);
    assert.deepEqual(installs, ["MASS", "ggrepel", "ggrepel"], "history should reuse installed packages");

    href("geoms").addEventListener("click", (event) => { assert.equal(event.defaultPrevented, false); });
    click("geoms", { ctrlKey: true });
    assert.equal(window.location.pathname, "/site/stats.html");
  } finally {
    window.close();
  }
  console.log("playground routing, stale renders and package reuse passed");
}
test().catch((error) => { console.error(error); process.exitCode = 1; });
