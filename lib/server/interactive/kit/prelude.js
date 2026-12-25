// Runs before anything a generated page brings. It installs the time guard
// that guard.ts calls from every loop and function, and removes the browser
// features that get past the page's policy. Page code runs after this in the
// same realm and is hostile: use only what is captured here, never a global or
// a prototype method looked up later.
(() => {
  "use strict";
  const LIMIT = 1000;
  const E = Error;
  const S = String;
  const apply = Reflect.apply;
  const define = Object.defineProperty;
  const names = Object.getOwnPropertyNames;
  const now = performance.now.bind(performance);
  const tell = parent.postMessage.bind(parent);
  const stringify = JSON.stringify;
  const lock = (target, name, value) => define(target, name, { value, writable: false, configurable: false, enumerable: false });

  // The time guard. A task may run for LIMIT ms. Once over, the guard stays
  // tripped, so code that catches the error is stopped at its next loop pass
  // or call.
  const channel = new MessageChannel();
  const post = channel.port2.postMessage.bind(channel.port2);
  let start = 0; // when this task first ticked
  let last = 0;
  let gap = 1; // passes between looks at the clock
  let left = 1;
  let dead = false;
  let heavy = 0; // ms spent in long tasks since `since`
  let since = now();
  const stop = (message) => {
    dead = true;
    tell(stringify({ k: "error", message, stopped: true }), "*");
  };
  channel.port1.onmessage = () => {
    if (dead) return;
    const t = now();
    if (t - start > 100) heavy += t - start;
    if (t - since > 5000) {
      if (heavy > 3500) stop("The page kept the browser too busy");
      heavy = 0;
      since = t;
    }
    start = 0;
    gap = left = 1;
  };
  lock(window, "__GUARD__", () => {
    if (dead) throw new E("This page was stopped");
    if (--left > 0) return;
    const t = now();
    if (!start) {
      start = last = t;
      left = gap = 1;
      post(0);
      return;
    }
    if (t - start > LIMIT) {
      stop("A loop or calculation ran for over a second");
      throw new E("A loop or calculation ran for over a second");
    }
    // Look less often while passes are quick, on every pass when they are slow.
    gap = t - last > 2 ? 1 : gap < 64 ? gap * 2 : 64;
    last = t;
    left = gap;
  });

  // Browser features with a way to the network that the policy doesn't cover,
  // or that make elements from text in ways the filter below doesn't see.
  const gone = {
    __proto__: null, WebTransport: 1, WebSocket: 1, WebSocketStream: 1, EventSource: 1, Worker: 1, SharedWorker: 1, PaymentRequest: 1,
    PresentationRequest: 1, XSLTProcessor: 1, DOMParser: 1, BroadcastChannel: 1, Notification: 1, fetchLater: 1, open: 1, HTMLPortalElement: 1,
  };
  for (const name of names(window))
    if (gone[name] || /^(webkit|moz)?RTC/.test(name)) {
      delete window[name];
      if (name in window) lock(window, name, undefined);
    }
  // <link rel=prerender> fetches past every policy, and a child frame has a
  // fresh copy of everything removed here. Neither can be made in this page.
  const banned = { __proto__: null };
  for (const tag of ["link", "iframe", "frame", "frameset", "object", "embed", "applet", "base", "meta", "script", "portal", "fencedframe"]) banned[tag] = 1;
  const lower = S.prototype.toLowerCase;
  const split = S.prototype.lastIndexOf;
  const slice = S.prototype.slice;
  const replace = S.prototype.replace;
  // replace() goes through these; frozen, so page code can't hook them.
  Object.freeze(RegExp.prototype);
  const allow = (name) => {
    name = "" + name;
    const tag = apply(lower, apply(slice, name, [apply(split, name, [":"]) + 1]), []);
    if (banned[tag]) throw new E("<" + tag + "> isn't available in an interactive page");
    return name;
  };
  const risky = /<(?=(?:[^\s<>/:]*:)?(?:link|iframe|frame|frameset|object|embed|applet|base|meta|script|portal|fencedframe)(?![a-z0-9-]))|<!(?=doctype|entity)/gi;
  // An element's name in markup always follows "<" directly, so renaming it
  // there covers every way a parser could read it.
  const clean = (html) => apply(replace, "" + html, [risky, "&lt;"]);

  const patch = (proto, name, wrap) => {
    const native = proto && proto[name];
    if (native) lock(proto, name, wrap(native));
  };
  const doc = Document.prototype;
  patch(doc, "createElement", (native) => function createElement(name, options) {
    return options === undefined ? apply(native, this, [allow(name)]) : apply(native, this, [allow(name), options]);
  });
  patch(doc, "createElementNS", (native) => function createElementNS(ns, name) {
    return apply(native, this, [ns, allow(name)]);
  });
  patch(DOMImplementation.prototype, "createDocument", (native) => function createDocument(ns, name) {
    return apply(native, this, [ns, name == null ? name : allow(name), null]);
  });
  const no = (name) => () => () => {
    throw new E(name + " isn't available in an interactive page");
  };
  for (const name of ["write", "writeln", "open", "execCommand"]) patch(doc, name, no("document." + name));
  if (window.CustomElementRegistry) patch(CustomElementRegistry.prototype, "define", no("customElements"));
  // Taking the focus takes what the person is typing in the app. A page may
  // only move it just after they have used the page itself.
  const active = navigator.userActivation && Object.getOwnPropertyDescriptor(UserActivation.prototype, "isActive").get.bind(navigator.userActivation);
  const asked = (native) =>
    function (...given) {
      if (!active || active()) return apply(native, this, given);
    };
  for (const [proto, methods] of [[HTMLElement.prototype, ["focus", "showPopover", "togglePopover"]], [SVGElement.prototype, ["focus"]], [window.HTMLDialogElement?.prototype, ["show", "showModal"]], [HTMLInputElement.prototype, ["select", "reportValidity"]], [HTMLTextAreaElement.prototype, ["select", "reportValidity"]], [HTMLSelectElement.prototype, ["reportValidity"]], [HTMLFormElement.prototype, ["reportValidity"]]])
    for (const method of methods) patch(proto, method, asked);
  lock(window, "focus", () => {});
  // Should the focus end up here all the same, what they type stays unseen: no
  // key reaches the page until they have pressed on it or the app says that
  // they tabbed into it.
  // These listeners are the first there are, so the page's come after them.
  const listen = window.addEventListener.bind(window);
  const halt = Event.prototype.stopImmediatePropagation;
  const cancel = Event.prototype.preventDefault;
  const keyOf = Object.getOwnPropertyDescriptor(KeyboardEvent.prototype, "key").get;
  const targetOf = Object.getOwnPropertyDescriptor(Event.prototype, "target").get;
  const leave = HTMLElement.prototype.blur;
  let entered = false;
  for (const type of ["pointerdown", "mousedown", "touchstart"]) listen(type, (e) => e.isTrusted && (entered = true), true);
  listen("blur", (e) => e.isTrusted && apply(targetOf, e, []) === window && (entered = false), true);
  const sourceOf = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "source").get;
  const dataOf = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data").get;
  const app = parent;
  listen("message", (e) => e.isTrusted && apply(sourceOf, e, []) === app && apply(dataOf, e, []) === '{"k":"enter"}' && (entered = true), true);
  for (const type of ["keydown", "keypress", "keyup", "beforeinput", "input", "compositionstart", "compositionupdate", "compositionend", "paste"]) {
    const keys = type === "keydown" || type === "keypress" || type === "keyup";
    listen(
      type,
      (e) => {
        if (!e.isTrusted) return;
        if (keys && apply(keyOf, e, []) === "Tab") entered = true;
        if (entered) return;
        apply(halt, e, []);
        apply(cancel, e, []);
        try {
          apply(leave, apply(targetOf, e, []), []);
        } catch {
          // It wasn't an element.
        }
      },
      true,
    );
  }
  // Newer ways to parse markup, whatever they are called.
  const known = { __proto__: null, innerHTML: 1, outerHTML: 1, insertAdjacentHTML: 1, getHTML: 1, createHTMLDocument: 1 };
  for (const target of [Element.prototype, ShadowRoot.prototype, doc, Document])
    for (const name of names(target))
      if (/html/i.test(name) && !known[name]) {
        delete target[name];
        if (name in target) lock(target, name, undefined);
      }

  if (window.trustedTypes) {
    // The policy in the head sends every string that becomes markup here, and
    // allows no other trusted type.
    trustedTypes.createPolicy("default", { createHTML: clean });
  } else {
    const setter = (proto, name) => {
      const at = proto && Object.getOwnPropertyDescriptor(proto, name);
      if (!at || !at.set) return;
      const { get, set } = at;
      define(proto, name, {
        get,
        set(html) {
          apply(set, this, [clean(html)]);
        },
        configurable: false,
        enumerable: true,
      });
    };
    for (const proto of [Element.prototype, ShadowRoot.prototype]) {
      setter(proto, "innerHTML");
      setter(proto, "outerHTML");
    }
    patch(Element.prototype, "insertAdjacentHTML", (native) => function insertAdjacentHTML(where, html) {
      return apply(native, this, [where, clean(html)]);
    });
    patch(Range.prototype, "createContextualFragment", (native) => function createContextualFragment(html) {
      return apply(native, this, [clean(html)]);
    });
  }
})();
