"use client";

// What a PDF needs to be asked about: its password, and how much of a long one
// to read. They are asked wherever the person is; the shell loads this file
// when there is a question (lib/pdf/status.ts).
import { useId, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { plural } from "@/lib/format";
import { about, MOST_PAGES, parsePages, partsOf, writePages } from "@/lib/pdf/choose";
import { usePdf, type Ask } from "@/lib/pdf/status";

type Of<K extends Ask["kind"]> = Extract<Ask, { kind: K }>;

export default function PdfDialogs() {
  const ask = usePdf((s) => s.ask);
  if (ask?.kind === "password") return <Password ask={ask} />;
  if (ask?.kind === "pages") return <Pages ask={ask} />;
  if (ask?.kind === "files") return <Files ask={ask} />;
  return null;
}

function Frame({ title, line, action, ready, submit, leave, children }: { title: string; line: ReactNode; action: string; ready: boolean; submit: () => void; leave: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  return (
    <Dialog open onOpenChange={(open) => !open && leave()}>
      <DialogContent
        ref={box}
        showCloseButton={false}
        className="flex max-h-[calc(100dvh-32px)] flex-col gap-0 rounded-2xl border-input bg-popover p-0 shadow-pop sm:max-w-[460px]"
        onInteractOutside={(e) => e.preventDefault()}
        onOpenAutoFocus={(e) => {
          // A field that doesn't need typing would bring up a phone's keyboard.
          const field = box.current?.querySelector<HTMLElement>("[data-first]");
          if (field) return;
          e.preventDefault();
          box.current?.focus();
        }}
      >
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) submit();
          }}
        >
          <div className="px-[22px] pt-[22px]">
            <DialogTitle className="text-[17px] leading-[1.35] wrap-anywhere">{title}</DialogTitle>
            <DialogDescription className="mt-2 text-sm leading-[1.55] text-muted-foreground tabular-nums" aria-live="polite">
              {line}
            </DialogDescription>
          </div>
          {children}
          <div className="flex justify-end gap-2 px-[22px] pt-4 pb-[18px] max-sm:flex-col-reverse max-sm:*:h-[42px]">
            <Button type="button" variant="outline" onClick={leave}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready}>
              {action}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Password({ ask }: { ask: Of<"password"> }) {
  const [password, setPassword] = useState("");
  return (
    <Frame
      title={`“${ask.name}” is protected`}
      line="Its password is only used in this browser, and isn’t kept."
      action="Open"
      ready={!!password}
      submit={() => ask.answer(password)}
      leave={() => ask.answer(null)}
    >
      <div className="px-[22px] pt-4">
        <Input
          data-first
          type="password"
          autoComplete="off"
          aria-label="Password of the PDF"
          aria-invalid={ask.wrong || undefined}
          placeholder="Password"
          className="max-sm:h-11 max-sm:text-base"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {ask.wrong && !password && (
          <p className="mt-2 text-[13px] text-danger" role="alert">
            That password didn’t open it.
          </p>
        )}
      </div>
    </Frame>
  );
}

const list = "mt-3.5 min-h-0 overflow-y-auto border-y py-1.5";
function Choice({ checked, some, disabled, onChange, name, detail }: { checked: boolean; some?: boolean; disabled?: boolean; onChange: (on: boolean) => void; name: string; detail: string }) {
  return (
    <li>
      <label className={cn("flex items-center gap-3 px-[22px] py-[7px] text-[13.5px] max-sm:min-h-11", disabled ? "text-faint" : "cursor-pointer hover:bg-accent")}>
        <input
          type="checkbox"
          className="size-4 flex-none accent-brand"
          checked={checked}
          disabled={disabled}
          ref={(el) => {
            if (el) el.indeterminate = !!some && !checked;
          }}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="min-w-0 flex-1 truncate" title={name}>
          {name}
        </span>
        <span className="flex-none text-[12.5px] text-muted-foreground tabular-nums">{detail}</span>
      </label>
    </li>
  );
}

function Pages({ ask }: { ask: Of<"pages"> }) {
  const { name, pages: last, todo, outline, cost } = ask;
  const id = useId();
  const open = new Set(todo);
  const [text, setText] = useState(() => (todo.length <= MOST_PAGES ? writePages(todo) : ""));
  const parts = partsOf(outline, last);
  const typed = parsePages(text, last);
  const chosen = typed?.filter((n) => open.has(n)) ?? [];
  const picked = new Set(chosen);
  const many = chosen.length > MOST_PAGES;
  const here = last - todo.length;
  return (
    <Frame
      title={`${cost ? "Read" : "Attach"} “${name}”?`}
      line={
        cost && chosen.length && !many
          ? `Reading ${chosen.length === last ? "all " + plural(last, "page") : chosen.length.toLocaleString() + " of " + plural(last, "page")} costs ${about(cost(chosen.length))}.`
          : `It has ${plural(last, "page")}. Choose ${last > MOST_PAGES ? `up to ${MOST_PAGES} at a time` : cost ? "which to read" : "which to attach"}.${cost ? " You can add others later." : ""}`
      }
      action={(cost ? "Read" : "Attach") + (chosen.length && !many ? " " + plural(chosen.length, "page") : "")}
      ready={!!chosen.length && !many}
      submit={() => ask.answer(chosen)}
      leave={() => ask.answer(null)}
    >
      {parts.length > 0 && (
        <ul className={list} aria-label="Chapters">
          {parts.map(({ title, from, to }, i) => {
            const own = Array.from({ length: to - from + 1 }, (_, k) => from + k).filter((n) => open.has(n));
            const count = own.filter((n) => picked.has(n)).length;
            return (
              <Choice
                key={i}
                name={title}
                detail={own.length ? (from === to ? "p. " + from : `p. ${from}–${to}`) : "Already here"}
                disabled={!own.length}
                checked={!own.length || count === own.length}
                some={count > 0}
                onChange={(on) => setText(writePages(on ? [...new Set([...chosen, ...own])] : chosen.filter((n) => !own.includes(n))))}
              />
            );
          })}
        </ul>
      )}
      <div className="px-[22px] pt-3.5">
        <label htmlFor={id} className="flex items-center gap-3 text-[13.5px]">
          Pages
          <Input
            id={id}
            className="max-sm:h-11 max-sm:text-base"
            inputMode="text"
            autoComplete="off"
            placeholder="1–20, 35"
            aria-invalid={typed === null || undefined}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {typed === null ? (
          <p className="mt-2 text-[13px] text-danger" role="alert">
            Write pages from 1 to {last}, such as 1–20, 35.
          </p>
        ) : (
          here > 0 && <p className="mt-2 text-[13px] text-muted-foreground">{plural(here, "page")} of it {here === 1 ? "is" : "are"} in your Library already.</p>
        )}
      </div>
    </Frame>
  );
}

function Files({ ask }: { ask: Of<"files"> }) {
  const { files } = ask;
  const fits = (f: (typeof files)[number]) => f.pages <= MOST_PAGES;
  const [off, setOff] = useState<number[]>(() => files.filter((f) => !fits(f)).map((f) => f.key));
  const chosen = files.filter((f) => !off.includes(f.key));
  const pages = chosen.reduce((n, f) => n + f.pages, 0);
  return (
    <Frame
      title={`Read these ${files.length} PDFs?`}
      line={chosen.length ? `Reading ${plural(pages, "page")} costs ${about(chosen.reduce((n, f) => n + f.cost, 0))}.` : "Choose at least one."}
      action={chosen.length ? "Read " + plural(pages, "page") : "Read"}
      ready={!!chosen.length}
      submit={() => ask.answer(chosen.map((f) => f.key))}
      leave={() => ask.answer(null)}
    >
      <ul className={list} aria-label="PDFs">
        {files.map((f) => (
          <Choice
            key={f.key}
            name={f.name}
            detail={fits(f) ? plural(f.pages, "page") : `${plural(f.pages, "page")}, import it by itself`}
            disabled={!fits(f)}
            checked={!off.includes(f.key)}
            onChange={(on) => setOff(on ? off.filter((k) => k !== f.key) : [...off, f.key])}
          />
        ))}
      </ul>
    </Frame>
  );
}
