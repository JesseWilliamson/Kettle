import type { Source } from "@/lib/schema/lookup";

/** The web pages a reply rests on, by the numbers it cites them with. Nothing is
    loaded from them, and a page that is opened isn't told where from. */
export const Sources = ({ sources }: { sources: Source[] }) => (
  <ol className="-mx-1.5 grid grid-cols-[minmax(0,1fr)] justify-items-start text-[13px] text-muted-foreground" aria-label="Sources">
    {sources.map(({ id, title, url, site }, i) => (
      <li key={id} className="max-w-full">
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
          title={title}
          className="flex items-baseline gap-2 rounded-md px-1.5 py-[3px] hover:bg-accent hover:text-foreground pointer-coarse:py-2"
        >
          <span className="flex-none text-xs text-faint tabular-nums">{i + 1}</span>
          <span className="min-w-0 truncate">{title}</span>
          {title !== site && <span className="max-w-[45%] flex-none truncate text-xs text-faint">{site}</span>}
        </a>
      </li>
    ))}
  </ol>
);
