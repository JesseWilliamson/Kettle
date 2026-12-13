import {
  EditorSelection as S,
  EditorState,
  Prec,
  findClusterBreak,
  type SelectionRange,
  type Extension,
} from "@codemirror/state";
import { EditorView, showPanel, type ViewUpdate } from "@codemirror/view";
import {
  addCursorAbove,
  addCursorBelow,
  indentLess,
  indentMore,
  redo,
  undo,
  toggleComment,
  isolateHistory,
} from "@codemirror/commands";
import { closeCompletion } from "@codemirror/autocomplete";
import { openSearchPanel, findNext, findPrevious } from "@codemirror/search";

type Mode = "normal" | "select" | "insert";
let register: string[] = [];
const arrow: Record<string, string> = {
  ArrowLeft: "h",
  ArrowDown: "j",
  ArrowUp: "k",
  ArrowRight: "l",
  Home: "gh",
  End: "gl",
};
const single = (ch: string) => Array.from(ch).length === 1;
const controllers = new WeakMap<EditorView, Helix>();

class Helix {
  mode: Mode = "normal";
  pending = "";
  count = "";
  message = "";
  lastFind = "";
  dom = document.createElement("div");
  badge = document.createElement("button");
  info = document.createElement("span");
  constructor(readonly view: EditorView) {
    this.dom.className = "cm-helix";
    this.dom.append(this.badge, this.info);
    this.badge.type = "button";
    this.badge.title =
      "Helix · i to insert, v to select, Esc to return to normal";
    this.badge.addEventListener("click", () => {
      this.mode = this.mode === "insert" ? "normal" : "insert";
      this.render();
      view.focus();
    });
    controllers.set(view, this);
    this.render();
  }
  update(u: ViewUpdate) {
    if (u.selectionSet || u.docChanged) this.render();
  }
  destroy() {
    controllers.delete(this.view);
    delete this.view.dom.dataset.helixMode;
  }
  render() {
    const { doc, selection } = this.view.state,
      n = selection.ranges.length,
      p = selection.main.head,
      line = doc.lineAt(p);
    this.view.dom.dataset.helixMode = this.mode;
    this.dom.dataset.mode = this.mode;
    this.badge.textContent =
      "Helix · " + this.mode[0].toUpperCase() + this.mode.slice(1);
    this.info.textContent = [
      this.message,
      this.count + this.pending.replace(" ", "Space"),
      n > 1 ? n + " selections" : "",
      "Ln " + line.number + ", Col " + (p - line.from + 1),
    ]
      .filter(Boolean)
      .join("   ");
  }
  prompt(split: boolean) {
    const { view } = this;
    const input = document.createElement("input");
    const label = split ? "Split on regex" : "Select regex";
    input.setAttribute("aria-label", label);
    input.placeholder = label;
    this.info.hidden = true;
    this.dom.append(input);
    const close = () => {
      input.onblur = null;
      input.remove();
      this.info.hidden = false;
      this.render();
    };
    input.onblur = close;
    input.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key !== "Enter" && e.key !== "Escape") return;
      e.preventDefault();
      if (e.key === "Enter" && input.value) {
        const { state } = view,
          ranges: SelectionRange[] = [];
        try {
          const re = new RegExp(input.value, "gmu");
          for (const r of state.selection.ranges) {
            let from = r.from;
            for (const m of state.sliceDoc(r.from, r.to).matchAll(re)) {
              const p = r.from + m.index!,
                to = p + m[0].length;
              if (split) {
                if (p > from) ranges.push(S.range(from, p));
                from = to;
              } else if (to > p) ranges.push(S.range(p, to));
              if (ranges.length > 5000) throw Error("Selection limit reached");
            }
            if (split && from < r.to) ranges.push(S.range(from, r.to));
          }
        } catch (error) {
          input.setCustomValidity(String(error));
          input.reportValidity();
          return;
        }
        if (ranges.length)
          view.dispatch({ selection: S.create(ranges), scrollIntoView: true });
        else this.message = "No matches";
      }
      close();
      view.focus();
    };
    input.oninput = () => input.setCustomValidity("");
    input.focus();
  }
  key(e: KeyboardEvent) {
    if (e.isComposing || e.key === "Process" || e.key === "Dead" || e.metaKey)
      return false;
    let k = e.key;
    if (this.mode === "insert" && k !== "Escape" && !(e.ctrlKey && k === "["))
      return false;
    if (e.ctrlKey) {
      if (k === "[") k = "Escape";
      else if (k === "c" && !e.shiftKey) k = "comment";
      else return false;
    }
    if (e.altKey) {
      if (k === "s") k = "splitLines";
      else if (k === ";") k = "flip";
      else if (k === ",") k = "removePrimary";
      else if (k === "c") k = "cursorAbove";
      else if (k === "d") k = "deleteNoYank";
      else if (k === "C") k = "changeNoYank";
      else if (k === "u") k = "lower";
      else return false;
    }
    if (
      !single(k) &&
      !arrow[k] &&
      ![
        "Escape",
        "Backspace",
        "Delete",
        "Enter",
        "comment",
        "splitLines",
        "flip",
        "removePrimary",
        "cursorAbove",
        "deleteNoYank",
        "changeNoYank",
        "lower",
      ].includes(k)
    )
      return false;
    e.preventDefault();
    e.stopPropagation();
    this.message = "";
    this.run(k);
    this.render();
    return true;
  }
  run(input: string) {
    const { view } = this,
      { state } = view,
      { selection, doc } = state;
    const text = doc.toString(),
      len = text.length;
    const next = (pos: number) =>
      pos >= len ? len : findClusterBreak(text, pos, true);
    const prev = (pos: number) =>
      pos <= 0 ? 0 : findClusterBreak(text, pos, false);
    const head = (r: SelectionRange) =>
      r.head > r.anchor ? prev(r.head) : r.head;
    const anchor = (r: SelectionRange) =>
      r.anchor > r.head ? prev(r.anchor) : r.anchor;
    const inclusive = (a: number, h: number) =>
      a <= h ? S.range(a, next(h)) : S.range(next(a), h);
    const actual = (r: SelectionRange) =>
      r.empty ? inclusive(r.head, r.head) : r;
    const select = (ranges: SelectionRange[], main = 0) => {
      if (ranges.length)
        view.dispatch({
          selection: S.create(ranges, main),
          userEvent: "select",
          scrollIntoView: true,
        });
    };
    const move = (fn: (r: SelectionRange) => SelectionRange) =>
      select(selection.ranges.map(fn), selection.mainIndex);
    const reset = () => {
      this.pending = this.count = "";
    };
    const enter = (fn: (r: SelectionRange) => number) => {
      this.mode = "insert";
      move((r) => S.cursor(fn(r)));
    };
    if (input === "Escape") {
      reset();
      if (this.mode === "insert") {
        closeCompletion(view);
        view.dispatch({ annotations: isolateHistory.of("before") });
        move((r) =>
          S.cursor(r.head === doc.lineAt(r.head).from ? r.head : prev(r.head)),
        );
      }
      this.mode = "normal";
      return;
    }
    if (!this.pending && /^\d$/.test(input) && (input !== "0" || this.count)) {
      this.count = String(Math.min(9999, Number(this.count + input)));
      return;
    }
    if (
      !this.pending &&
      ["g", "f", "F", "t", "T", "r", " ", "m"].includes(input)
    ) {
      this.pending = input;
      return;
    }
    if (this.pending === "m" && ["i", "a", "s"].includes(input)) {
      this.pending += input;
      return;
    }
    const prefix = this.pending,
      n = Number(this.count) || 1,
      explicit = !!this.count;
    let k = prefix ? prefix + input : arrow[input] || input;
    if (k === "0") k = "gh";
    if (k === "$") k = "gl";
    if (k === "Backspace") k = "h";
    if (k === "Delete") k = "d";
    if (k === "Enter") k = "j";
    if (k === "." && this.lastFind) k = this.lastFind;
    reset();
    const replace = (
      fn: (r: SelectionRange, i: number) => [number, number, string, number?],
      insert = false,
    ) => {
      if (state.readOnly) return;
      let i = 0;
      if (insert) this.mode = "insert";
      else this.mode = "normal";
      const spec = state.changeByRange((r) => {
        const [from, to, s, cursor] = fn(r, i++);
        return {
          changes: { from, to, insert: s },
          range:
            cursor === undefined
              ? S.range(from, from + s.length)
              : S.cursor(cursor),
        };
      });
      view.dispatch({
        ...spec,
        annotations: isolateHistory.of(insert ? "before" : "full"),
        userEvent: "input",
        scrollIntoView: true,
      });
    };
    const contents = () =>
      selection.ranges.map((r) => state.sliceDoc(actual(r).from, actual(r).to));
    const copy = () => {
      register = contents();
      this.message = "Yanked " + register.length;
    };
    if (prefix.startsWith("m")) {
      const pairs = ["()", "[]", "{}", "<>", "''", '""', "``"];
      if (prefix === "ms" && single(input)) {
        const pair = pairs.find((pair) => pair.includes(input));
        replace((range) => {
          const r = actual(range);
          return [
            r.from,
            r.to,
            (pair?.[0] ?? input) +
              text.slice(r.from, r.to) +
              (pair?.[1] ?? input),
          ];
        });
        return;
      }
      move((r) => {
        const p = head(r);
        if (input === "w" || input === "W") {
          const word = state.wordAt(p);
          if (!word) return r;
          let to = word.to;
          if (prefix === "ma") while (to < len && /[ \t]/.test(text[to])) to++;
          return S.range(word.from, to);
        }
        const pair = pairs.find((pair) =>
          pair.includes(k === "mm" ? text[p] : input),
        );
        if (!pair) return r;
        const [left, right] = pair;
        let a = p,
          b = p;
        if (left === right) {
          a = text.lastIndexOf(left, p);
          b = text.indexOf(right, p + 1);
        } else {
          let depth = 0;
          while (a >= 0) {
            if (text[a] === left && depth-- === 0) break;
            if (a !== p && text[a] === right) depth++;
            a--;
          }
          depth = 0;
          while (b < len) {
            if (text[b] === right && depth-- === 0) break;
            if (b !== p && text[b] === left) depth++;
            b++;
          }
        }
        if (a < 0 || b < 0 || b >= len) return r;
        if (k === "mm") return S.cursor(p === a ? b : a);
        return prefix === "ma" ? S.range(a, b + 1) : S.range(a + 1, b);
      });
      return;
    }
    if ("fFtT".includes(k[0]) && k.length > 1 && single(k.slice(1))) {
      this.lastFind = k;
      move((r) => {
        const start = head(r),
          forward = k[0] === k[0].toLowerCase();
        let pos = start;
        for (let i = 0; i < n; i++) {
          if (!forward && !pos) return r;
          pos = forward
            ? text.indexOf(k.slice(1), next(pos))
            : text.lastIndexOf(k.slice(1), prev(pos));
          if (pos < 0) return r;
        }
        if (k[0] === "t") pos = prev(pos);
        if (k[0] === "T") pos = next(pos);
        return inclusive(this.mode === "select" ? anchor(r) : start, pos);
      });
      return;
    }
    if (prefix === "r" && (single(input) || input === "Enter")) {
      replace((r) => {
        const { from, to } = actual(r);
        return [
          from,
          to,
          text
            .slice(from, to)
            .replace(/[^\n]/gu, () => (input === "Enter" ? "\n" : input)),
        ];
      });
      return;
    }
    if (
      [
        "h",
        "j",
        "k",
        "l",
        "gh",
        "gl",
        "gs",
        "ge",
        "gg",
        "G",
        "gj",
        "gk",
      ].includes(k)
    ) {
      move((r) => {
        let p = head(r);
        const l = doc.lineAt(p);
        if (k === "h" || k === "l") {
          for (let i = 0; i < n; i++) p = k === "l" ? next(p) : prev(p);
        } else if (k === "gg" || k === "ge" || k === "G") {
          p = explicit
            ? doc.line(Math.min(n, doc.lines)).from
            : k === "gg"
              ? 0
              : doc.line(doc.lines).from;
        } else if (k === "gh") p = l.from;
        else if (k === "gl") p = l.to === l.from ? l.from : prev(l.to);
        else if (k === "gs") p = l.from + l.text.match(/^\s*/)![0].length;
        else {
          const line = doc.line(
            Math.min(
              doc.lines,
              Math.max(1, l.number + (k.endsWith("j") ? n : -n)),
            ),
          );
          p = Math.min(line.to, line.from + p - l.from);
          if (p < line.to && p > line.from && /[\uDC00-\uDFFF]/.test(text[p]))
            p--;
        }
        return this.mode === "select" ? inclusive(anchor(r), p) : S.cursor(p);
      });
      return;
    }
    if (/^[wWbBeE]$/.test(k)) {
      const category = (at: number) =>
        at >= len
          ? -1
          : /\s/u.test(text[at])
            ? 0
            : k === k.toUpperCase() || /[\p{L}\p{N}_]/u.test(text[at])
              ? 1
              : 2;
      move((r) => {
        const start = head(r),
          motion = k.toLowerCase();
        let p = start;
        for (let i = 0; i < n; i++) {
          if (motion === "b") {
            if (p === 0) break;
            p = prev(p);
            while (p > 0 && !category(p)) p = prev(p);
            while (p > 0 && category(prev(p)) === category(p)) p = prev(p);
          } else {
            if (
              i > 0 ||
              (motion === "w" &&
                !r.empty &&
                r.head > r.anchor &&
                this.mode !== "select")
            )
              p = next(p);
            if (motion === "e") {
              if (!i && category(p) !== category(next(p))) p = next(p);
              while (p < len && !category(p)) p = next(p);
            }
            if (p >= len) {
              p = prev(len);
              break;
            }
            while (next(p) < len && category(next(p)) === category(p))
              p = next(p);
            if (motion === "w")
              while (next(p) < len && !category(next(p))) p = next(p);
          }
        }
        const a =
          this.mode === "select"
            ? anchor(r)
            : motion === "w" && r.head > r.anchor
              ? Math.min(r.head, p)
              : start;
        return inclusive(a, p);
      });
      return;
    }
    switch (k) {
      case "v":
        this.mode = this.mode === "select" ? "normal" : "select";
        return;
      case "i":
        enter((r) => r.from);
        return;
      case "a":
        enter((r) => actual(r).to);
        return;
      case "I":
        enter((r) => {
          const l = doc.lineAt(r.from);
          return l.from + l.text.match(/^\s*/)![0].length;
        });
        return;
      case "A":
        enter((r) => doc.lineAt(head(r)).to);
        return;
      case "o":
      case "O":
        replace((r) => {
          const l = doc.lineAt(head(r)),
            indent = l.text.match(/^\s*/)![0],
            at = k === "o" ? l.to : l.from;
          return [
            at,
            at,
            k === "o" ? "\n" + indent : indent + "\n",
            at + indent.length + Number(k === "o"),
          ];
        }, true);
        return;
      case "x":
      case "X":
        move((r) => {
          const from = doc.lineAt(r.from).from,
            last = doc.lineAt(Math.max(r.from, r.to - 1));
          const complete =
            k === "x" && r.from === from && r.to === Math.min(len, last.to + 1);
          const end = doc.line(
            Math.min(doc.lines, last.number + n - 1 + Number(complete)),
          );
          return S.range(from, Math.min(len, end.to + 1));
        });
        return;
      case "%":
        select([S.range(0, len)]);
        return;
      case ";":
        move((r) => S.cursor(head(r)));
        return;
      case "flip":
        move((r) => S.range(r.head, r.anchor));
        return;
      case ",":
        select([selection.main]);
        return;
      case "removePrimary":
        select(selection.ranges.filter((r) => r !== selection.main));
        return;
      case "C":
      case "cursorAbove":
        for (let i = 0; i < Math.min(100, n); i++)
          if (!(k === "C" ? addCursorBelow : addCursorAbove)(view)) break;
        return;
      case "s":
      case "S":
        this.prompt(k === "S");
        return;
      case "splitLines": {
        const pieces: SelectionRange[] = [];
        for (const r of selection.ranges) {
          for (let p = r.from; p < r.to;) {
            const end = doc.lineAt(p).to;
            if (end !== p) pieces.push(S.range(p, Math.min(r.to, end)));
            p = end + 1;
          }
        }
        select(pieces);
        return;
      }
      case "y":
        copy();
        this.mode = "normal";
        return;
      case "d":
      case "c":
      case "deleteNoYank":
      case "changeNoYank":
        if (k === "d" || k === "c") copy();
        replace(
          (r) => [r.from, actual(r).to, "", r.from],
          k === "c" || k === "changeNoYank",
        );
        return;
      case "p":
      case "P":
      case "R": {
        if (!register.length) {
          this.message = "Empty register";
          return;
        }
        replace((range, i) => {
          const r = actual(range),
            s = register[Math.min(i, register.length - 1)].repeat(
              Math.min(n, 100),
            );
          if (k === "R") return [r.from, r.to, s];
          const line = doc.lineAt(head(r));
          const at = s.endsWith("\n")
            ? k === "P"
              ? line.from
              : Math.min(len, line.to + 1)
            : k === "P"
              ? r.from
              : r.to;
          return [at, at, s];
        });
        return;
      }
      case " y":
      case " Y": {
        const value =
          k === " y" ? contents().join("\n") : contents()[selection.mainIndex];
        navigator.clipboard?.writeText(value).catch(() => {
          this.message = "Clipboard unavailable";
          this.render();
        });
        return;
      }
      case " p":
      case " P":
      case " R":
        navigator.clipboard
          ?.readText()
          .then((value) => {
            if (view.state !== state || !value) return;
            const saved = register;
            register = [value.replaceAll("\r\n", "\n")];
            try {
              this.run(k[1]);
            } finally {
              register = saved;
            }
          })
          .catch(() => {
            this.message = "Clipboard unavailable";
            this.render();
          });
        return;
      case "u":
      case "U":
        for (let i = 0; i < n; i++) if (!(k === "u" ? undo : redo)(view)) break;
        return;
      case "/":
        openSearchPanel(view);
        return;
      case "n":
        findNext(view);
        return;
      case "N":
        findPrevious(view);
        return;
      case ">":
        indentMore(view);
        return;
      case "<":
        indentLess(view);
        return;
      case "comment":
        toggleComment(view);
        return;
      case "~":
      case "`":
      case "lower":
        replace((range) => {
          const r = actual(range),
            s = text.slice(r.from, r.to);
          return [
            r.from,
            r.to,
            k === "~"
              ? s.toUpperCase()
              : k === "lower"
                ? s.toLowerCase()
                : Array.from(s, (ch) =>
                    ch.toLowerCase() === ch
                      ? ch.toUpperCase()
                      : ch.toLowerCase(),
                  ).join(""),
          ];
        });
        return;
      case "J":
        replace((r) => {
          const end = doc.lineAt(head(r)).to;
          if (end === len) return [end, end, "", end];
          return [
            end,
            end + 1 + doc.lineAt(end + 1).text.match(/^\s*/)![0].length,
            " ",
            end,
          ];
        });
        return;
    }
  }
}

export function helixMode(): Extension {
  return [
    EditorState.allowMultipleSelections.of(true),
    showPanel.of((view) => new Helix(view)),
    Prec.highest(
      EditorView.domEventHandlers({
        keydown(e, view) {
          return controllers.get(view)?.key(e) ?? false;
        },
        beforeinput(e, view) {
          const controller = controllers.get(view);
          if (
            controller &&
            controller.mode !== "insert" &&
            e.inputType === "insertText" &&
            e.data &&
            single(e.data)
          ) {
            e.preventDefault();
            controller.run(e.data);
            controller.render();
            return true;
          }
          return false;
        },
      }),
    ),
    EditorView.theme({
      '&[data-helix-mode]:not([data-helix-mode="insert"]) .cm-cursor': {
        borderLeft: "none",
        width: "0.6em",
        background: "color-mix(in srgb,var(--accent) 55%,transparent)",
      },
    }),
  ];
}
