// Each lesson URL can start the playground. Within that document, lesson navigation keeps its webR session.
window.ggtinkerPlayground = function ({ initial, siteTitle, lessons }) {
  const base = new URL("./", window.location.href);
  const routes = new Map(Object.keys(lessons).map((id) => [new URL(id + ".html", base).pathname, id]));
  const layout = document.querySelector(".gt-layout");
  const side = layout.querySelector(".gt-side");
  const main = layout.querySelector(".gt-main");
  const wrap = main.querySelector(".gt-plotwrap");
  const img = wrap.querySelector("img");
  const widgetFrame = wrap.querySelector("iframe");
  widgetFrame.remove();
  const status = main.querySelector(".gt-render-status");
  const notes = main.querySelector(".gt-render-notes");
  const codePanel = main.querySelector(".gt-render-code");
  const summary = document.querySelector("#gt-lesson-summary");
  const topics = new Map();
  const installed = new Set();
  let current, session, renderCode, startupError, pending, busy, frame;

  function message(text, className) {
    const element = document.createElement("div");
    element.className = className;
    element.textContent = text;
    return element;
  }

  function reportError(text, error, retry) {
    status.textContent = text;
    notes.replaceChildren(message(error.message || String(error), "gt-error"));
    if (retry) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "gt-reset";
      button.textContent = "Retry";
      button.addEventListener("click", retry);
      notes.append(button);
    }
  }

  async function loadTopic(id) {
    if (!topics.has(id)) {
      const load = fetch(new URL("topics/" + id + ".json", base)).then((response) => {
        if (!response.ok) throw new Error("Could not load " + lessons[id].title + " (" + response.status + ").");
        return response.json();
      }).catch((error) => {
        topics.delete(id);
        throw error;
      });
      topics.set(id, load);
    }
    return topics.get(id);
  }

  function routeFor(anchor) {
    const url = new URL(anchor.href, base);
    if (url.origin === base.origin) return routes.get(url.pathname);
  }

  function clearWidget() {
    frame?.remove();
    frame = null;
  }

  async function showLesson(id) {
    const selection = { id };
    current = selection;
    pending = null;
    const { title, blurb } = lessons[id];
    document.title = title + " – " + siteTitle;
    for (const link of document.querySelectorAll("#quarto-header a[href]")) {
      const lesson = routeFor(link);
      if (!lesson) continue;
      link.classList.toggle("active", lesson === id);
      if (lesson === id) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    const [description, functions] = summary.querySelectorAll("p");
    description.textContent = blurb;
    functions.textContent = "";
    side.replaceChildren();
    codePanel.replaceChildren();
    notes.replaceChildren();
    wrap.hidden = true;
    wrap.classList.remove("gt-busy");
    img.hidden = true;
    img.removeAttribute("src");
    clearWidget();
    layout.scrollTop = side.scrollTop = main.scrollTop = 0;
    status.textContent = "Loading " + title + "…";

    try {
      const topic = await loadTopic(id);
      if (current !== selection) return;
      functions.textContent = "Functions: " + topic.functions.map((fn) => fn.name + "()").join(", ") + ".";
      const controls = window.ggtinker.controls(topic);
      side.replaceChildren(controls);
      const update = () => {
        if (current !== selection) return;
        const code = window.ggtinker.makeCode(controls.value, topic);
        codePanel.replaceChildren(window.ggtinker.codeBlock(code));
        pending = { selection, code, packages: [].concat(topic.webr || []) };
        if (startupError) reportError("Could not start webR.", startupError);
        else if (!renderCode) status.textContent = "Loading webR and the core packages…";
        void run();
      };
      controls.addEventListener("input", update);
      update();
    } catch (error) {
      if (current === selection) reportError("Could not open " + title + ".", error, () => showLesson(id));
    }
  }

  async function run() {
    if (busy || !session || !renderCode) return;
    busy = true;
    try {
      while (pending) {
        const job = pending;
        pending = null;
        const { selection, code, packages } = job;
        if (code === selection.lastCode) continue;
        wrap.classList.add("gt-busy");
        notes.replaceChildren();
        let installing;
        try {
          for (const pkg of packages) {
            if (installed.has(pkg)) continue;
            if (selection !== current || pending) break;
            installing = pkg;
            status.textContent = "Installing " + pkg + "…";
            await session.evalRVoid(`
              if (!length(find.package(pkg, quiet = TRUE))) {
                webr::install(pkg, repos = "https://repo.r-wasm.org")
                if (!length(find.package(pkg, quiet = TRUE))) stop("Could not install ", pkg)
              }
            `, { env: { pkg } });
            installed.add(pkg);
          }
          if (selection !== current || pending) continue;
          installing = null;
          status.textContent = "Rendering plot…";
          const start = performance.now();
          const result = await renderCode(code);
          if (selection !== current) continue;
          const out = JSON.parse(Array.isArray(result) ? result[0] : result);
          if (out.error) throw new Error(out.error);
          clearWidget();
          if (typeof out.html === "string") {
            // Each widget gets a fresh iframe so its document cannot add entries to lesson history.
            frame = widgetFrame.cloneNode();
            frame.srcdoc = out.html;
            frame.hidden = false;
            wrap.append(frame);
            img.hidden = true;
          } else {
            img.src = "data:image/png;base64," + out.png;
            img.hidden = false;
          }
          wrap.hidden = false;
          selection.lastCode = code;
          const versions = out.versions ? " · R " + out.versions.r + " · ggplot2 " + out.versions.ggplot2 : "";
          status.textContent = "Rendered in " + Math.round(performance.now() - start) + " ms" + versions;
          notes.replaceChildren(...[].concat(out.warnings || []).map((warning) => message(warning, "gt-warn")));
        } catch (error) {
          if (selection !== current) continue;
          // A failed attempt must not prevent returning to the last successfully displayed code.
          selection.lastCode = undefined;
          reportError(installing ? "Could not install " + installing + "." : "Could not render the plot.", error, () => {
            pending = job;
            void run();
          });
        } finally {
          if (selection === current) wrap.classList.remove("gt-busy");
        }
      }
    } finally {
      busy = false;
    }
  }

  window.addEventListener("message", (event) => {
    if (frame && event.source === frame.contentWindow && typeof event.data?.gtHeight === "number") {
      frame.style.height = Math.ceil(event.data.gtHeight) + 2 + "px";
    }
  });

  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.("a[href]");
    if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
    const id = routeFor(link);
    if (!id || (id === current.id && link.hash)) return;
    event.preventDefault();
    if (window.location.href !== link.href) window.history.pushState(null, "", link.href);
    if (id !== current.id) void showLesson(id);
  });

  window.addEventListener("popstate", () => {
    const id = routes.get(window.location.pathname);
    if (id && id !== current.id) void showLesson(id);
  });

  void showLesson(initial);
  return {
    async watch(promise) {
      try {
        session = await promise;
        void run();
      } catch (error) {
        startupError = error;
        if (pending) reportError("Could not start webR.", error);
      }
    },
    connect(renderer) {
      renderCode = renderer;
      void run();
    }
  };
};
