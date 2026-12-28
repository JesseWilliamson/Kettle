// The kit: controls in Learnbetter's look, and the page's side of the messages
// with the app. Pages reach it as `kit`.
(() => {
  "use strict";
  const tell = parent.postMessage.bind(parent);
  const send = (message) => tell(JSON.stringify(message), "*");
  const root = document.documentElement;
  const controls = new Map(); // key -> { info, get, set }
  const listeners = [];
  const seen = new Set();
  let extra = {};
  let ready = false;
  let uid = 0;

  const fail = (message) => {
    message = String(message || "Something went wrong").slice(0, 200);
    if (seen.size > 20 || seen.has(message)) return;
    seen.add(message);
    send({ k: "error", message });
  };
  addEventListener("error", (e) => fail(e.message));
  addEventListener("unhandledrejection", (e) => fail(e.reason?.message ?? e.reason));

  // --- state -------------------------------------------------------------
  const values = () => {
    const out = {};
    for (const [key, c] of controls) if (c.get) out[key] = c.get();
    return out;
  };
  const state = (more) => {
    if (more && typeof more === "object") {
      extra = { ...extra, ...more };
      report();
    }
    return { ...extra, ...values() };
  };
  let timer = 0;
  let sent = "";
  function report() {
    if (!ready || timer) return;
    timer = setTimeout(sendState, 250);
  }
  function sendState() {
    timer = 0;
    const text = JSON.stringify({ k: "state", state: state() });
    if (text !== sent) send(JSON.parse((sent = text)));
  }
  let firing = 0;
  function changed() {
    if (firing > 4) return;
    firing++;
    try {
      for (const fn of listeners) fn(state());
    } finally {
      firing--;
    }
    report();
  }
  function set(next) {
    const { steps, playing, ...rest } = next || {};
    for (const [key, value] of Object.entries(rest)) controls.get(key)?.set(value);
    changed();
    // The page may start its simulation over when a control changes, so running
    // it comes after.
    if (steps === undefined && playing === undefined) return;
    if (steps !== undefined) controls.get("steps")?.set(steps);
    if (playing !== undefined) controls.get("playing")?.set(playing);
    changed();
  }

  // --- making things -----------------------------------------------------
  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) node.setAttribute(k, v === true ? "" : v);
    node.append(...children);
    return node;
  };
  const svg = (tag, attrs = {}, ...children) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) node.setAttribute(k, v);
    node.append(...children);
    return node;
  };
  const panel = (into) => {
    if (into) return typeof into === "string" ? document.querySelector(into) || panel() : into;
    let box = document.querySelector(".kit-controls");
    if (!box) document.body.append((box = el("div", { class: "kit-controls" })));
    return box;
  };
  function register(key, control) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key)) throw Error('A control\'s key must be a short name such as "speed", not ' + JSON.stringify(key));
    if (controls.has(key)) throw Error("Two controls have the key " + key);
    controls.set(key, control);
  }
  const places = (step) => Math.min(6, (String(step).split(".")[1] || "").length);
  const num = (value, fallback) => (Number.isFinite(+value) ? +value : fallback);
  const handle = (key, node) => ({
    element: node,
    get value() {
      return controls.get(key).get();
    },
    set value(v) {
      set({ [key]: v });
    },
  });

  function slider({ key, label = key, min = 0, max = 100, step = 1, value = min, unit = "", into }) {
    const id = "kit-" + ++uid;
    const digits = places(step);
    const show = (v) => v.toFixed(digits).replace("-", "−") + (unit && !/^[%°]/.test(unit) ? " " : "") + unit;
    const input = el("input", { type: "range", id, min, max, step });
    const output = el("output", { for: id });
    const get = () => +Number(input.value).toFixed(digits);
    const paint = () => {
      output.textContent = show(get());
      input.setAttribute("aria-valuetext", show(get()));
      input.style.setProperty("--at", (max > min ? ((get() - min) / (max - min)) * 100 : 0) + "%");
    };
    const put = (v) => {
      input.value = num(v, get());
      paint();
    };
    put(value);
    input.addEventListener("input", () => (paint(), changed()));
    const node = el("div", { class: "kit-slider" }, el("label", { for: id }, label), output, input);
    register(key, { info: { key, type: "slider", label, min, max, step }, get, set: put });
    panel(into).append(node);
    return handle(key, node);
  }
  function toggle({ key, label = key, value = false, into }) {
    const input = el("input", { type: "checkbox", role: "switch" });
    input.checked = !!value;
    input.addEventListener("change", changed);
    const node = el("label", { class: "kit-toggle" }, input, el("span", {}, label));
    register(key, { info: { key, type: "toggle", label }, get: () => input.checked, set: (v) => (input.checked = v === true || v === "true") });
    panel(into).append(node);
    return handle(key, node);
  }
  function choice({ key, label = key, options, value, into }) {
    const list = options.map((o) => (o && typeof o === "object" ? { value: String(o.value), label: String(o.label ?? o.value) } : { value: String(o), label: String(o) }));
    let current = list.some((o) => o.value === String(value)) ? String(value) : list[0].value;
    const name = "kit-" + ++uid;
    const inputs = list.map((o) => {
      const input = el("input", { type: "radio", name, value: o.value });
      input.checked = o.value === current;
      input.addEventListener("change", () => ((current = o.value), changed()));
      return input;
    });
    const node = el(
      "fieldset",
      { class: "kit-choice" },
      el("legend", {}, label),
      el("div", {}, ...list.map((o, i) => el("label", {}, inputs[i], el("span", {}, o.label)))),
    );
    register(key, {
      info: { key, type: "choice", label, options: list.map((o) => o.value) },
      get: () => current,
      set: (v) => {
        const i = list.findIndex((o) => o.value === String(v));
        if (i >= 0) (current = list[i].value), (inputs[i].checked = true);
      },
    });
    panel(into).append(node);
    return handle(key, node);
  }
  const buttons = [];
  function button({ label, onClick, primary, into }) {
    const node = el("button", { type: "button", class: "kit-button", "data-primary": primary }, label);
    node.addEventListener("click", () => (onClick?.(), changed()));
    buttons.push(node);
    panel(into).append(node);
    return { element: node };
  }

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  // Runs step() at `rate` times a second. `playing` and `steps` can be set like
  // controls, so a check can run a simulation without waiting for it.
  function player({ step, reset, rate = 30, into }) {
    let playing = false;
    let steps = 0;
    let owed = 0;
    let before = 0;
    let drawn = 0;
    const play = el("button", { type: "button", class: "kit-button", "data-primary": true }, "Play");
    const one = el("button", { type: "button", class: "kit-button" }, "Step");
    const again = el("button", { type: "button", class: "kit-button" }, "Restart");
    // step() returns false when there is nothing left to run.
    const advance = (n) => {
      for (let i = 0; i < n; i++) {
        steps++;
        if (step(steps) === false) return false;
      }
      return true;
    };
    const run = (on) => {
      if (on === playing) return;
      playing = on;
      play.textContent = on ? "Pause" : "Play";
      owed = before = 0;
      if (on) requestAnimationFrame(frame);
    };
    function frame(t) {
      if (!playing) return;
      // A tab that was hidden doesn't catch up.
      owed += before ? Math.min(0.1, (t - before) / 1000) * rate : 1;
      before = t;
      const due = Math.min(Math.floor(owed), 20);
      // With reduced motion it runs as fast but redraws four times a second.
      if (due && (!still.matches || t - drawn > 250)) {
        owed -= due;
        drawn = t;
        if (!advance(due)) run(false);
        changed();
      } else if (still.matches && due) owed = Math.min(owed, 20);
      requestAnimationFrame(frame);
    }
    const restart = () => {
      run(false);
      steps = 0;
      reset?.();
    };
    play.addEventListener("click", () => (run(!playing), report()));
    one.addEventListener("click", () => (run(false), advance(1), changed()));
    again.addEventListener("click", () => (restart(), changed()));
    register("playing", { info: { key: "playing", type: "toggle", label: "Play" }, get: () => playing, set: (v) => run(v === true) });
    register("steps", {
      info: { key: "steps", type: "steps", label: "Steps run" },
      get: () => steps,
      set: (v) => {
        restart();
        advance(Math.max(0, Math.min(20000, Math.floor(num(v, 0)))));
      },
    });
    buttons.push(one, again);
    const node = el("div", { class: "kit-player", role: "group", "aria-label": "Simulation" }, play, one, again);
    panel(into).append(node);
    return { element: node, play: () => run(true), pause: () => run(false), reset: () => (restart(), changed()) };
  }

  // Makes an SVG element draggable by pointer and arrow keys. Its position is
  // the state's <key>X and <key>Y; the page moves the element in onChange.
  function draggable(node, { key, label = key, x = 0, y = 0, min = {}, max = {}, step = 1, constrain }) {
    let at = { x, y };
    const box = (v, lo, hi) => Math.max(lo ?? -Infinity, Math.min(hi ?? Infinity, v));
    const put = (next) => {
      let p = { x: box(num(next.x, at.x), min.x, max.x), y: box(num(next.y, at.y), min.y, max.y) };
      if (constrain) p = { ...p, ...constrain(p.x, p.y) };
      at = { x: +p.x.toFixed(4), y: +p.y.toFixed(4) };
      node.setAttribute("aria-label", label + ", " + +at.x.toFixed(2) + ", " + +at.y.toFixed(2));
    };
    node.setAttribute("tabindex", "0");
    node.setAttribute("role", "button");
    node.setAttribute("aria-roledescription", "draggable point");
    node.classList.add("kit-drag");
    const point = (e) => {
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform((node.ownerSVGElement || node).getScreenCTM().inverse());
      return { x: p.x, y: p.y };
    };
    let grip = null;
    node.addEventListener("pointerdown", (e) => {
      const p = point(e);
      grip = { x: at.x - p.x, y: at.y - p.y };
      node.setPointerCapture(e.pointerId);
      node.focus({ preventScroll: true });
      e.preventDefault();
    });
    node.addEventListener("pointermove", (e) => {
      if (!grip) return;
      const p = point(e);
      put({ x: p.x + grip.x, y: p.y + grip.y });
      changed();
    });
    for (const end of ["pointerup", "pointercancel"]) node.addEventListener(end, () => (grip = null));
    node.addEventListener("keydown", (e) => {
      const by = step * (e.shiftKey ? 10 : 1);
      const move = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
      if (!move) return;
      e.preventDefault();
      put({ x: at.x + move[0], y: at.y + move[1] });
      changed();
    });
    for (const axis of ["x", "y"])
      register(key + axis.toUpperCase(), {
        info: { key: key + axis.toUpperCase(), type: "drag", label: label + " " + axis, min: min[axis], max: max[axis] },
        get: () => at[axis],
        set: (v) => put({ ...at, [axis]: v }),
      });
    put(at);
    return {
      element: node,
      get x() {
        return at.x;
      },
      get y() {
        return at.y;
      },
    };
  }

  // A canvas as wide as its container, sharp on every screen. It is cleared
  // and redrawn in onChange; a resize counts as a change.
  function canvas({ height = 280, label, into }) {
    const node = el("canvas", { class: "kit-canvas", role: "img", "aria-label": label });
    const box = into ? panel(into) : document.querySelector(".kit-stage") || document.body.insertBefore(el("div", { class: "kit-stage" }), document.querySelector(".kit-controls"));
    box.append(node);
    const ctx = node.getContext("2d");
    const out = { element: node, ctx, width: 0, height };
    const fit = () => {
      const width = Math.max(1, Math.round(node.clientWidth || box.clientWidth));
      if (width === out.width) return false;
      const scale = Math.min(3, devicePixelRatio || 1);
      out.width = width;
      node.width = width * scale;
      node.height = height * scale;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      return true;
    };
    node.style.height = height + "px";
    fit();
    new ResizeObserver(() => fit() && ready && changed()).observe(node);
    return out;
  }
  const color = (name) => getComputedStyle(root).getPropertyValue(name.startsWith("--") ? name : "--" + name).trim();

  // The same numbers every time, so what was checked is what the learner sees.
  let seed = 0x2f6e2b1;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const reseed = (n = 1) => void (seed = 0x2f6e2b1 + Math.imul(n - 1, 7919));

  // --- the app -----------------------------------------------------------
  let height = 0;
  const measure = () => {
    if (!ready || !document.body) return;
    const h = Math.ceil(document.body.getBoundingClientRect().height);
    if (h !== height) send({ k: "height", height: (height = h) });
  };
  function finish() {
    if (ready) return;
    for (const fn of listeners) fn(state());
    ready = true;
    requestAnimationFrame(() => {
      send({ k: "ready" });
      measure();
      new ResizeObserver(measure).observe(document.body);
      // At once, so nothing the person does is taken for how the page starts.
      sendState();
    });
  }
  function dress({ theme, brand }) {
    if (theme === "light" || theme === "dark") root.dataset.theme = theme;
    if (/^#[0-9a-f]{6}$/i.test(brand || "")) root.style.setProperty("--accent", brand);
  }
  addEventListener("message", (e) => {
    if (e.source !== parent || typeof e.data !== "string") return;
    let message;
    try {
      message = JSON.parse(e.data);
    } catch {
      return;
    }
    if (message?.k === "set") set(message.values);
    if (message?.k === "theme") {
      dress(message);
      if (ready) changed();
    }
  });

  const kit = {
    slider, toggle, choice, button, player, draggable, canvas, el, svg, color, random, reseed, set, state,
    ready: finish,
    onChange: (fn) => void listeners.push(fn),
    get reducedMotion() {
      return still.matches;
    },
    // For the verifier.
    describe: () => ({ ready, controls: [...controls.values()].map((c) => c.info), buttons: buttons.length }),
    press: (i) => buttons[i]?.click(),
  };
  Object.defineProperty(window, "kit", { value: Object.freeze(kit), writable: false, configurable: false });
})();
