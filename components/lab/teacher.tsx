import { useEffect } from "react";
import { ChevronRight } from "lucide-react";
import { loadGiven, PAGES, useLab, type Page } from "@/lib/lab";
import type { Given } from "@/lib/schema/lab";
import { Frame } from "./stage";

const ABOUT: Record<Page, string> = {
  instructions: "What the teacher is told before every message",
  tools: "What the teacher can do in a reply",
  limits: "Where a reply stops",
};
const words = (text: string) => text.split(/\s+/).filter(Boolean).length.toLocaleString() + " words";

export function Teacher({ page }: { page: Page }) {
  const given = useLab((s) => s.given);
  const failed = useLab((s) => s.failed);
  useEffect(() => void loadGiven(), []);
  return (
    <Frame name={PAGES[page]} about={ABOUT[page]} tools={false}>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 [scrollbar-gutter:stable]">
        <div className="mx-auto max-w-[760px]">{given ? { instructions: Instructions, tools: Tools, limits: Limits }[page](given) : <p className="text-muted-foreground" role="status">{failed ?? "Getting them…"}</p>}</div>
      </div>
    </Frame>
  );
}

const Fold = ({ name, more, open, children }: { name: string; more: string; open?: boolean; children: React.ReactNode }) => (
  <details className="group border-b first:border-t" open={open}>
    <summary className="flex cursor-pointer list-none items-center gap-2 py-3 text-[14px] font-[550] [&::-webkit-details-marker]:hidden">
      <ChevronRight className="size-4 text-faint transition-transform duration-120 group-open:rotate-90" />
      <span className="flex-1">{name}</span>
      <span className="text-[12.5px] font-normal text-faint tabular-nums">{more}</span>
    </summary>
    <div className="pb-5 pl-6 text-[13.5px] leading-[1.6]">{children}</div>
  </details>
);
const Written = ({ text }: { text: string }) => <p className="wrap-anywhere whitespace-pre-wrap text-muted-foreground">{text}</p>;

const Instructions = ({ sections }: Given) => (
  <>
    <p className="mb-4 text-muted-foreground">
      {words(sections.map((s) => s.text).join(" "))} in all. They come from the files in <code className="font-mono text-[12.5px]">lib/server</code>, and are changed there.
    </p>
    {sections.map((s) => (
      <Fold key={s.name} name={s.name} more={words(s.text)}>
        <Written text={s.text} />
      </Fold>
    ))}
  </>
);

type Schema = { type?: string | string[]; description?: string; enum?: unknown[]; properties?: Record<string, Schema>; required?: string[]; items?: Schema };
const kindOf = (s: Schema): string => (s.enum ? s.enum.map((v) => JSON.stringify(v)).join(" or ") : s.items ? `list of ${kindOf(s.items)}` : [s.type ?? "anything"].flat().join(" or "));
const Fields = ({ schema }: { schema: Schema }) => (
  <dl className="grid gap-2.5">
    {Object.entries(schema.properties ?? {}).map(([name, s]) => (
      <div key={name}>
        <dt>
          <code className="font-mono text-[12.5px] font-[600]">{name}</code>{" "}
          <span className="text-[12.5px] text-faint">
            {kindOf(s)}
            {schema.required?.includes(name) ? "" : ", can be left out"}
          </span>
        </dt>
        {s.description && (
          <dd>
            <Written text={s.description} />
          </dd>
        )}
        {(s.properties ?? s.items?.properties) && (
          <dd className="mt-2 border-l pl-4">
            <Fields schema={s.properties ? s : s.items!} />
          </dd>
        )}
      </div>
    ))}
  </dl>
);
const Tools = ({ tools }: Given) => (
  <>
    {tools.map((t) => (
      <Fold key={t.name} name={t.name} more={words(t.description + " " + JSON.stringify(t.schema))}>
        <Written text={t.description} />
        <div className="mt-4">
          <Fields schema={t.schema} />
        </div>
      </Fold>
    ))}
  </>
);
const Limits = ({ limits }: Given) => (
  <dl>
    {limits.map((l) => (
      <div key={l.name} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 border-b py-3 first:border-t">
        <dt className="font-[550]">{l.name}</dt>
        <dd className="tabular-nums">{l.value}</dd>
        {l.about && <dd className="col-span-2 text-[13px] text-muted-foreground">{l.about}</dd>}
      </div>
    ))}
  </dl>
);
