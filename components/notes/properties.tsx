"use client";

// The icon and the tags of a note, above and below its title.
import { useId, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { X } from "lucide-react";
import { distinct, tagsOfFront } from "@/lib/editor/front";
import { tagOf } from "@/lib/editor/scan";
import { useNotes } from "@/lib/notes";

const EmojiPicker = dynamic(() => import("./editor/emoji-picker"), { ssr: false });
export function IconPicker({ icon, open, onOpen, onPick }: { icon: string; open: boolean; onOpen: (open: boolean) => void; onPick: (icon?: string) => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const place = useRef<HTMLDivElement>(null);
  return (
    <div ref={place}>
      {icon && (
        <button ref={button} type="button" className="-ml-1.5 mb-1.5 grid size-[70px] place-items-center rounded-lg text-[52px] leading-none hover:bg-accent max-sm:size-[60px] max-sm:text-[42px]" aria-label={"Icon: " + icon} onClick={() => onOpen(!open)}>
          {icon}
        </button>
      )}
      {open && <EmojiPicker at={() => (button.current ?? place.current)?.getBoundingClientRect() ?? null} removable={!!icon} onPick={onPick} onLeave={() => onOpen(false)} />}
    </div>
  );
}

export function TagRow({ front, editing, onEditing, onChange, onOpen }: { front: string; editing: boolean; onEditing: (editing: boolean) => void; onChange: (tags: string[] | undefined) => void; onOpen: (tag: string) => void }) {
  const tags = useMemo(() => tagsOfFront(front), [front]);
  const list = useNotes((s) => s.list);
  const [text, setText] = useState("");
  const [at, setAt] = useState(-1);
  const id = useId();
  if (!tags.length && !editing) return null;
  const has = (tag: string) => tags.some((t) => t.toLowerCase() === tag.toLowerCase());
  const known = text || editing ? distinct((list ?? []).flatMap((n) => n.tags ?? [])).filter((t) => !has(t) && t.toLowerCase().includes(text.trim().replace(/^#/, "").toLowerCase())).sort().slice(0, 7) : [];
  const add = (words: string) => {
    const tag = tagOf(words);
    setText("");
    setAt(-1);
    if (tag && !has(tag)) onChange([...tags, tag]);
  };
  const remove = (tag: string) => onChange(tags.length > 1 ? tags.filter((t) => t !== tag) : undefined);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Tags">
      {tags.map((tag) => (
        <span key={tag} className="group/tag inline-flex h-[26px] items-center rounded-full bg-secondary text-[13px] text-muted-foreground pointer-coarse:h-9">
          <button type="button" className="h-full rounded-full pl-2.5 pr-1 hover:text-foreground" title={"Notes with #" + tag} onClick={() => onOpen(tag)}>
            {tag}
          </button>
          <button type="button" className="mr-0.5 grid size-5 place-items-center rounded-full text-faint hover:bg-accent hover:text-foreground pointer-coarse:size-9" aria-label={"Remove tag " + tag} onClick={() => remove(tag)}>
            <X className="size-3" />
          </button>
        </span>
      ))}
      <span className="relative">
        <input
          key={String(editing)}
          autoFocus={editing}
          className="h-[26px] w-[92px] rounded-full bg-transparent px-2 text-[13px] outline-none! placeholder:text-faint placeholder:opacity-0 focus:w-[150px] focus:placeholder:opacity-100 hover:placeholder:opacity-100 max-sm:text-base pointer-coarse:h-9 pointer-coarse:placeholder:opacity-100"
          placeholder="Add tag"
          aria-label="Add tag"
          role="combobox"
          aria-expanded={known.length > 0 && editing}
          aria-controls={id}
          aria-activedescendant={at >= 0 ? id + at : undefined}
          autoCapitalize="off"
          value={text}
          onFocus={() => onEditing(true)}
          onBlur={() => (add(text), onEditing(false))}
          onChange={(e) => (/[,\s]$/.test(e.target.value) && e.target.value.trim() ? add(e.target.value) : (setText(e.target.value), setAt(-1)))}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" || (e.key === "Tab" && text)) {
              e.preventDefault();
              if (!text.trim() && at < 0) e.currentTarget.blur();
              else add(known[at] ?? text);
            } else if (e.key === "Escape") {
              e.stopPropagation();
              setText("");
              e.currentTarget.value = "";
              e.currentTarget.blur();
            } else if (e.key === "Backspace" && !text && tags.length) remove(tags.at(-1)!);
            else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && known.length) {
              e.preventDefault();
              setAt((at + (e.key === "ArrowDown" ? 1 : -1) + known.length) % known.length);
            }
          }}
        />
        {editing && known.length > 0 && (
          <ul id={id} role="listbox" aria-label="Tags" className="absolute top-full left-0 z-20 mt-1 w-[210px] rounded-[12px] border border-input bg-popover p-1.5 shadow-pop">
            {known.map((tag, i) => (
              <li key={tag} id={id + i} role="option" aria-selected={i === at} className="flex min-h-[32px] cursor-pointer items-center rounded-md px-2 text-[13.5px] hover:bg-accent aria-selected:bg-accent pointer-coarse:min-h-11" onPointerDown={(e) => e.preventDefault()} onClick={() => add(tag)}>
                {tag}
              </li>
            ))}
          </ul>
        )}
      </span>
    </div>
  );
}
