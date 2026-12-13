/// <reference types="vite/client" />
import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  PanelLeft,
  Search,
  X,
  Link2,
  RotateCw,
  SunMoon,
} from "lucide-react";
import {
  getDocument,
  PDFWorker,
  TextLayer,
  PasswordResponses,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
  type PDFPageProxy,
  type RenderTask,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import workerSource from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?raw";
import "./pdf.css";
type PDF = PDFDocumentProxy;
type Page = PDFPageProxy;
type Outline = Awaited<ReturnType<PDF["getOutline"]>>;
type Result = { page: number; index: number };
type Fit = "width" | "height" | "manual";
type Layout = "single" | "odd" | "even";
function normalize(text: string, match: boolean, accents = false) {
  if (accents) return match ? text : text.toLowerCase();
  return (match ? text : text.toLowerCase())
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}
function regions(
  text: string,
  q: string,
  match: boolean,
  whole: boolean,
  accents: boolean,
) {
  const normalized = normalize(text, match, accents),
    term = normalize(q, match, accents);
  const indices: number[] = [];
  if (term)
    for (
      let i = normalized.indexOf(term);
      i >= 0 && indices.length < 5000;
      i = normalized.indexOf(term, i + term.length)
    )
      if (
        !whole ||
        !/[\p{L}\p{N}_]/u.test(
          (normalized[i - 1] || "") + (normalized[i + term.length] || ""),
        )
      )
        indices.push(i);
  return indices;
}
function Sheet({
  doc,
  num,
  width,
  height,
  fit,
  zoom,
  rotate,
  query,
  match,
  hit,
  whole = false,
  accents = false,
  all = true,
  thumb = false,
  onScale,
}: {
  doc: PDF;
  num: number;
  width: number;
  height: number;
  fit: Fit;
  zoom: number;
  rotate: number;
  query: string;
  match: boolean;
  hit?: Result;
  whole?: boolean;
  accents?: boolean;
  all?: boolean;
  thumb?: boolean;
  onScale?: (n: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [visible, Visible] = useState(!thumb),
    [error, ErrorText] = useState("");
  const [painted, Painted] = useState(0);
  const text = useRef<TextLayer | null>(null);
  useEffect(() => {
    if (!thumb) return;
    const io = new IntersectionObserver(
      (entries) => Visible(entries[0].isIntersecting),
      { rootMargin: "120px" },
    );
    io.observe(box.current!);
    return () => io.disconnect();
  }, [thumb]);
  useEffect(() => {
    if (!visible || !width || !height) return;
    const el = box.current!;
    let active = true,
      render: RenderTask | undefined,
      layer: TextLayer | undefined;
    ErrorText("");
    async function draw() {
      const page: Page = await doc.getPage(num);
      if (!active) return;
      const rotation = (page.rotate + rotate) % 360,
        base = page.getViewport({ scale: 1, rotation });
      const scale = Math.min(
        8,
        fit === "manual"
          ? (zoom * 4) / 3
          : fit === "height"
            ? height / base.height
            : width / base.width,
      );
      if (!Number.isFinite(scale) || scale <= 0)
        throw Error("Invalid page dimensions.");
      const view = page.getViewport({ scale, rotation });
      const ratio = Math.min(
        window.devicePixelRatio || 1,
        2,
        8192 / Math.max(view.width, view.height),
        Math.sqrt(12000000 / (view.width * view.height)),
      );
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(view.width * ratio));
      canvas.height = Math.max(1, Math.floor(view.height * ratio));
      el.style.width = view.width + "px";
      el.style.height = view.height + "px";
      el.style.setProperty(
        "--total-scale-factor",
        String(scale * page.userUnit),
      );
      el.replaceChildren(canvas);
      onScale?.(scale * 0.75);
      render = page.render({
        canvas,
        viewport: view,
        transform: [ratio, 0, 0, ratio, 0, 0],
      });
      await render.promise;
      if (!active || thumb) return;
      const container = document.createElement("div");
      container.className = "pdfText";
      el.append(container);
      layer = new TextLayer({
        container,
        viewport: view,
        textContentSource: page.streamTextContent(),
      });
      text.current = layer;
      try {
        await layer.render();
        if (active) Painted((v) => v + 1);
      } catch {
        if (active) container.remove();
      }
    }
    void draw().catch((e) => {
      if (active) ErrorText(e.message || "Could not display this page.");
    });
    return () => {
      active = false;
      render?.cancel();
      layer?.cancel();
      text.current = null;
      el.replaceChildren();
    };
  }, [doc, num, width, height, fit, zoom, rotate, visible, thumb]);
  useEffect(() => {
    const layer = text.current;
    if (!layer || thumb) return;
    const spans = layer.textDivs,
      values = layer.textContentItemsStr;
    const indices = regions(values.join(" "), query, match, whole, accents);
    const precise = !!CSS.highlights && typeof Highlight !== "undefined";
    const ranges: { name: string; range: Range }[] = [];
    const n = normalize(query, match, accents).length;
    let at = 0,
      cursor = 0,
      current: HTMLElement | undefined;
    for (let i = 0; i < spans.length; i++) {
      const el = spans[i],
        len = normalize(values[i], match, accents).length;
      el.classList.remove("pdfHit", "pdfCurrent");
      while (cursor < indices.length && indices[cursor] + n <= at) cursor++;
      if (all && cursor < indices.length && indices[cursor] < at + len)
        el.classList.add("pdfHit");
      el.classList.toggle("precise", precise);
      if (precise && el.firstChild?.nodeType === Node.TEXT_NODE) {
        const node = el.firstChild as Text;
        const offsets: number[] = [];
        if (
          node.length !== len &&
          cursor < indices.length &&
          indices[cursor] < at + len
        ) {
          let offset = 0;
          for (const ch of node.data) {
            const width = normalize(ch, match, accents).length;
            for (let k = 0; k < width; k++) offsets.push(offset);
            offset += ch.length;
          }
          offsets.push(offset);
        }
        for (let j = cursor; j < indices.length && indices[j] < at + len; j++) {
          const active = hit?.page === num && hit.index === j;
          if (!active && !all) continue;
          const start = Math.max(0, indices[j] - at),
            end = Math.min(len, indices[j] + n - at);
          const range = document.createRange();
          range.setStart(node, Math.min(node.length, offsets[start] ?? start));
          range.setEnd(node, Math.min(node.length, offsets[end] ?? end));
          const name = active ? "pdf-selected" : "pdf-results";
          const group = CSS.highlights.get(name) ?? new Highlight();
          if (!CSS.highlights.has(name)) CSS.highlights.set(name, group);
          group.add(range);
          ranges.push({ name, range });
        }
      }
      if (
        hit?.page === num &&
        indices[hit.index] < at + len &&
        indices[hit.index] + n > at
      ) {
        current = el;
        el.classList.add("pdfCurrent");
      }
      at += len + 1;
    }
    current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    return () => {
      for (const { name, range } of ranges)
        CSS.highlights.get(name)?.delete(range);
    };
  }, [query, match, whole, accents, all, hit, painted, num, thumb]);
  return (
    <div
      className="pdfSheet"
      data-page={num}
      aria-label={"Page " + num}
      ref={box}
    >
      {error && <strong>{error}</strong>}
    </div>
  );
}
function Contents({ doc, go }: { doc: PDF; go: (n: number) => void }) {
  const [outline, OutlineItems] = useState<Outline>([]);
  useEffect(() => {
    let live = true;
    void doc
      .getOutline()
      .then((items) => {
        if (live) OutlineItems(items || []);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [doc]);
  async function navigate(dest: Outline[number]["dest"]) {
    try {
      const d =
        typeof dest === "string" ? await doc.getDestination(dest) : dest;
      if (d?.length)
        go(
          1 + (typeof d[0] === "number" ? d[0] : await doc.getPageIndex(d[0])),
        );
    } catch {}
  }
  const branch = (items: Outline, depth: number): React.ReactNode =>
    items.map((n, i) => (
      <div key={i}>
        <button
          style={{ paddingLeft: 8 + 10 * depth }}
          onClick={() => navigate(n.dest)}
          disabled={!n.dest}
        >
          {n.title}
        </button>
        {depth < 16 && n.items?.length > 0 && branch(n.items, depth + 1)}
      </div>
    ));
  return outline.length ? (
    <>{branch(outline, 0)}</>
  ) : (
    <p>No table of contents</p>
  );
}
function Reader({
  doc,
  path,
  start,
}: {
  doc: PDF;
  path: string;
  start: number;
}) {
  const count = doc.numPages;
  const [page, PageNo] = useState(Math.min(count, Math.max(1, start))),
    [fit, FitMode] = useState<Fit>("width"),
    [zoom, Zoom] = useState(1),
    [scale, Scale] = useState(1);
  const [layout, LayoutMode] = useState<Layout>("single"),
    [rotate, Rotate] = useState(0),
    [adapt, Adapt] = useState(false),
    [side, ShowSide] = useState(false),
    [outline, ShowOutline] = useState(false);
  const [search, Find] = useState(false),
    [q, Q] = useState(""),
    [match, Match] = useState(false),
    [whole, Whole] = useState(false),
    [accents, Accents] = useState(false),
    [all, All] = useState(true),
    [hits, Hits] = useState<Result[]>([]),
    [index, Index] = useState(0),
    [status, Status] = useState(""),
    [copy, Copy] = useState("");
  const area = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    [size, Size] = useState({ width: 0, height: 0 });
  const first =
    layout === "single"
      ? page
      : layout === "odd"
        ? page - ((page - 1) % 2)
        : Math.max(1, page - (page % 2));
  const dual =
    layout !== "single" && first < count && !(layout === "even" && first === 1);
  const pages = dual ? [first, first + 1] : [first];
  const term = search ? q.trim() : "";
  function go(n: number) {
    if (Number.isFinite(n)) PageNo(Math.min(count, Math.max(1, Math.round(n))));
  }
  function step(d: number) {
    if (hits.length) {
      const i = (index + d + hits.length) % hits.length;
      Index(i);
      go(hits[i].page);
    }
  }
  function zoomBy(by: number) {
    FitMode("manual");
    Zoom(Math.max(0.1, Math.min(5, Math.round(scale * by * 100) / 100)));
  }
  function openFind() {
    Find(true);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.select();
    });
  }
  useEffect(() => {
    const ro = new ResizeObserver(([e]) =>
      Size({ width: e.contentRect.width, height: e.contentRect.height }),
    );
    ro.observe(area.current!);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    area.current?.scrollTo(0, 0);
    if (document.activeElement === document.body)
      area.current?.focus({ preventScroll: true });
  }, [first]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "f" &&
        !document.querySelector("[role=dialog]")
      ) {
        e.preventDefault();
        e.stopPropagation();
        openFind();
      }
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
  useEffect(() => {
    let active = true;
    Hits([]);
    Index(0);
    Status("");
    if (!term) return;
    Status("Searching…");
    const timer = window.setTimeout(async () => {
      try {
        const results: Result[] = [];
        for (let i = 1; i <= count && active && results.length < 5000; i++) {
          const p = await doc.getPage(i);
          const items = await p.getTextContent();
          const txt = items.items
            .flatMap((v) => ("str" in v ? [v.str] : []))
            .join(" ");
          const found = regions(txt, term, match, whole, accents);
          for (let j = 0; j < found.length && results.length < 5000; j++)
            results.push({ page: i, index: j });
        }
        if (active) {
          Hits(results);
          Status(results.length ? "" : "No matches");
          if (results.length) go(results[0].page);
        }
      } catch {
        if (active) Status("Search unavailable");
      }
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [term, doc, count, match, whole, accents]);
  async function link() {
    const selected = window.getSelection();
    const node =
      selected?.anchorNode?.parentElement?.closest<HTMLElement>(".pdfSheet");
    const content =
      node && area.current?.contains(node) ? selected?.toString().trim() : "";
    const n = content ? Number(node?.dataset.page) : page;
    const quote = content ? "> " + content.replace(/\n/g, "\n> ") + "\n" : "";
    try {
      await navigator.clipboard.writeText(
        quote + "[[" + path + "#page=" + n + "]]",
      );
      Copy("Copied");
    } catch {
      Copy("Clipboard unavailable");
    }
    setTimeout(() => Copy(""), 1800);
  }
  return (
    <div
      className={"pdfReader" + (adapt ? " pdfAdapt" : "")}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          Find(false);
          area.current?.focus({ preventScroll: true });
        }
        if ((e.target as Element).closest("input,select,button")) return;
        if (
          [
            "ArrowLeft",
            "PageUp",
            "ArrowRight",
            "PageDown",
            "Home",
            "End",
          ].includes(e.key)
        ) {
          e.preventDefault();
          go(
            e.key === "Home"
              ? 1
              : e.key === "End"
                ? count
                : ["ArrowLeft", "PageUp"].includes(e.key)
                  ? first - 1
                  : first + pages.length,
          );
        }
      }}
    >
      <div className="pdfToolbar">
        <button
          title="Toggle PDF sidebar"
          aria-pressed={side}
          onClick={() => ShowSide(!side)}
        >
          <PanelLeft />
        </button>
        <button
          title="Previous page"
          disabled={first === 1}
          onClick={() => go(first - 1)}
        >
          <ChevronLeft />
        </button>
        <input
          key={page}
          aria-label="PDF page"
          type="number"
          min="1"
          max={count}
          defaultValue={page}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          onBlur={(e) => {
            if (e.target.value) go(e.target.valueAsNumber);
            e.target.value = String(page);
          }}
        />
        <small>/ {count}</small>
        <button
          title="Next page"
          disabled={pages.at(-1) === count}
          onClick={() => go(first + pages.length)}
        >
          <ChevronRight />
        </button>
        <i />
        <button title="Zoom out" onClick={() => zoomBy(0.8)}>
          <Minus />
        </button>
        <select
          aria-label="Zoom PDF"
          value={fit === "manual" ? "manual" : fit}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "width" || v === "height") FitMode(v);
            else if (v !== "manual") {
              FitMode("manual");
              Zoom(+v);
            }
          }}
        >
          <option value="width">Fit width</option>
          <option value="height">Fit height</option>
          {fit === "manual" && (
            <option value="manual" disabled>
              {Math.round(scale * 100)}%
            </option>
          )}
          {[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((z) => (
            <option key={z} value={z}>
              {z * 100}%
            </option>
          ))}
        </select>
        <button title="Zoom in" onClick={() => zoomBy(1.25)}>
          <Plus />
        </button>
        <i />
        <select
          aria-label="Page layout"
          value={layout}
          onChange={(e) => LayoutMode(e.target.value as Layout)}
        >
          <option value="single">Single page</option>
          <option value="odd">Two-page (odd)</option>
          <option value="even">Two-page (even)</option>
        </select>
        <button
          title="Rotate clockwise"
          onClick={() => Rotate((rotate + 90) % 360)}
        >
          <RotateCw />
        </button>
        <button
          title="Adapt to theme"
          aria-pressed={adapt}
          onClick={() => Adapt(!adapt)}
        >
          <SunMoon />
        </button>
        <button
          title="Copy quote or page link"
          onMouseDown={(e) => e.preventDefault()}
          onClick={link}
        >
          <Link2 />
        </button>
        <button title="Find in PDF" onClick={openFind}>
          <Search />
        </button>
      </div>
      {copy && (
        <div role="status" className="pdfNotice">
          {copy}
        </div>
      )}
      {search && (
        <div className="pdfToolbar pdfSearch">
          <input
            ref={input}
            aria-label="Find text in PDF"
            placeholder="Search…"
            value={q}
            onChange={(e) => Q(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") step(e.shiftKey ? -1 : 1);
            }}
          />
          <button
            title="Match case"
            aria-pressed={match}
            onClick={() => Match(!match)}
          >
            Aa
          </button>
          <button
            title="Whole words"
            aria-pressed={whole}
            onClick={() => Whole(!whole)}
          >
            Words
          </button>
          <button
            title="Match diacritics"
            aria-pressed={accents}
            onClick={() => Accents(!accents)}
          >
            Á
          </button>
          <button
            title="Highlight all"
            aria-pressed={all}
            onClick={() => All(!all)}
          >
            All
          </button>
          <small role="status">
            {status || (hits.length ? index + 1 + " / " + hits.length : "")}
          </small>
          <button title="Previous match" onClick={() => step(-1)}>
            <ChevronLeft />
          </button>
          <button title="Next match" onClick={() => step(1)}>
            <ChevronRight />
          </button>
          <button title="Close PDF search" onClick={() => Find(false)}>
            <X />
          </button>
        </div>
      )}
      <div className="pdfBody">
        {side && (
          <div className="pdfSide">
            <select
              aria-label="Sidebar options"
              value={outline ? "outline" : "thumbs"}
              onChange={(e) => ShowOutline(e.target.value === "outline")}
            >
              <option value="thumbs">Thumbnails</option>
              <option value="outline">Contents</option>
            </select>
            {outline ? (
              <Contents doc={doc} go={go} />
            ) : (
              Array.from({ length: Math.min(count, 2000) }, (_, i) => (
                <button
                  key={i}
                  aria-label={"Go to page " + (i + 1)}
                  aria-pressed={pages.includes(i + 1)}
                  onClick={() => go(i + 1)}
                >
                  <Sheet
                    doc={doc}
                    num={i + 1}
                    width={96}
                    height={130}
                    fit="width"
                    zoom={1}
                    rotate={rotate}
                    query=""
                    match={false}
                    thumb
                  />
                  {i + 1}
                </button>
              ))
            )}
          </div>
        )}
        <div
          className="pdfArea"
          ref={area}
          tabIndex={0}
          aria-label="PDF document"
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
          }}
        >
          <div className="pdfSpread">
            {pages.map((n, i) => (
              <Sheet
                key={n}
                doc={doc}
                num={n}
                width={Math.max(
                  0,
                  (size.width - 32 - (dual ? 12 : 0)) / pages.length,
                )}
                height={Math.max(0, size.height - 32)}
                fit={fit}
                zoom={zoom}
                rotate={rotate}
                query={term}
                match={match}
                hit={hits[index]}
                whole={whole}
                accents={accents}
                all={all}
                onScale={i === 0 ? Scale : undefined}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
export default function PdfView({ url, path }: { url: string; path: string }) {
  const [doc, SetDoc] = useState<PDF | null>(null),
    [error, ErrorText] = useState(""),
    [password, Password] = useState<{
      retry: boolean;
      submit: (value: string) => void;
    } | null>(null);
  useEffect(() => {
    let live = true,
      port: Worker | undefined,
      worker: PDFWorker | undefined,
      task: PDFDocumentLoadingTask | undefined,
      workerUrl = "";
    const controller = new AbortController();
    SetDoc(null);
    ErrorText("");
    Password(null);
    async function open() {
      if (!url.startsWith("blob:")) throw Error("A local PDF is required.");
      const bytes = await (
        await fetch(url.split("#")[0], { signal: controller.signal })
      ).arrayBuffer();
      if (!live) return;
      // Chromium disallows module blob workers from file: pages. The pinned
      // standalone PDF.js bundle self-registers, so use its classic equivalent.
      const classic = workerSource
        .replaceAll("import.meta.url", "self.location.href")
        .replace(/export\s*\{\s*WorkerMessageHandler\s*\};?\s*$/, "");
      workerUrl = URL.createObjectURL(
        new Blob(['"use strict";\n', classic], { type: "text/javascript" }),
      );
      port = new Worker(workerUrl, { type: "classic", name: "PDF reader" });
      port.onerror = () => {
        if (live) ErrorText("The PDF worker could not start.");
      };
      worker = PDFWorker.create({ port });
      task = getDocument({
        data: new Uint8Array(bytes),
        worker,
        useWorkerFetch: false,
        useWasm: false,
        useSystemFonts: true,
        enableXfa: false,
        maxImageSize: 32000000,
      });
      task.onPassword = (submit: (value: string) => void, reason: number) => {
        if (live)
          Password({
            submit,
            retry: reason === PasswordResponses.INCORRECT_PASSWORD,
          });
      };
      const pdf = await task.promise;
      if (live) SetDoc(pdf);
    }
    if (url)
      void open().catch((e) => {
        if (live) ErrorText(e.message || "Unable to open PDF.");
      });
    return () => {
      live = false;
      controller.abort();
      void task?.destroy().catch(() => {});
      worker?.destroy();
      port?.terminate();
      if (workerUrl) URL.revokeObjectURL(workerUrl);
    };
  }, [url]);
  if (error)
    return (
      <div role="alert" className="pdfMessage">
        {error}
      </div>
    );
  if (password)
    return (
      <form
        className="pdfMessage"
        onSubmit={(e) => {
          e.preventDefault();
          const p = new FormData(e.currentTarget).get("password");
          Password(null);
          password.submit(String(p));
        }}
      >
        <label>
          {password.retry
            ? "Incorrect password. Try again."
            : "This PDF requires a password."}
          <input autoFocus required type="password" name="password" />
        </label>
        <button>Unlock</button>
      </form>
    );
  if (!doc)
    return (
      <div role="status" className="pdfMessage">
        Opening PDF…
      </div>
    );
  const start = Number(url.match(/#page=(\d+)/)?.[1]) || 1;
  return <Reader key={url} doc={doc} path={path} start={start} />;
}
