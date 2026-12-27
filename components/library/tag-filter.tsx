"use client";

// The tags of all notes: choosing one filters, and they can be renamed and taken off.
import { useMemo, useState } from "react";
import { cn } from "cn";
import { Ellipsis, Pencil, Tag, Trash2, X } from "lucide-react";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api, failure } from "@/lib/api";
import { plural } from "@/lib/format";
import { tagOf } from "@/lib/editor/scan";
import { useTag } from "@/lib/library";
import { loadNotes, useNotes } from "@/lib/notes";

type Change = { tag: string; rename: boolean };
export function TagFilter() {
  const list = useNotes((s) => s.list);
  const tag = useTag((s) => s.tag);
  const [open, setOpen] = useState(false);
  const [change, setChange] = useState<Change>();
  const tags = useMemo(() => {
    const counts = new Map<string, { tag: string; n: number }>();
    for (const note of list ?? [])
      for (const tag of note.tags ?? []) {
        const known = counts.get(tag.toLowerCase());
        if (known) known.n++;
        else counts.set(tag.toLowerCase(), { tag, n: 1 });
      }
    return [...counts.values()].sort((a, b) => a.tag.localeCompare(b.tag));
  }, [list]);
  if (!tags.length && !tag) return null;
  const choose = (tag?: string) => (useTag.setState({ tag }), setOpen(false));
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <span className={cn("flex h-[34px] items-center rounded-full max-sm:h-10", tag && "bg-brand-soft text-brand-ink")}>
          <PopoverTrigger asChild>
            <Button variant="ghost" className={cn("h-full gap-1.5 rounded-full px-3 text-[13.5px] font-normal", !tag && "text-muted-foreground")} aria-label={tag ? "Filter by tag: " + tag : "Filter by tag"}>
              <Tag /> <span className="max-w-[140px] truncate">{tag ?? "Tags"}</span>
            </Button>
          </PopoverTrigger>
          {tag && (
            <Button variant="ghost" size="icon" className="mr-0.5 size-7 rounded-full max-sm:size-9" aria-label="Show all tags" onClick={() => choose()}>
              <X className="size-3.5" />
            </Button>
          )}
        </span>
        <PopoverContent align="end" className="max-h-[min(420px,60dvh)] w-[250px] overflow-y-auto p-1.5" aria-label="Tags">
          <ul>
            {tags.map(({ tag: t, n }) => (
              <li key={t} className="group/tag flex items-center rounded-md hover:bg-accent focus-within:bg-accent">
                <button type="button" className="flex min-h-[34px] min-w-0 flex-1 items-center justify-between gap-3 px-2.5 text-left text-[13.5px] pointer-coarse:min-h-11" aria-pressed={t === tag} onClick={() => choose(t)}>
                  <span className="truncate">{t}</span>
                  <span className="text-[12px] text-faint tabular-nums">{n}</span>
                </button>
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="mr-0.5 size-[30px] opacity-0 group-focus-within/tag:opacity-100 group-hover/tag:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-100" aria-label={"Options for tag " + t}>
                      <Ellipsis />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" collisionPadding={8}>
                    <DropdownMenuItem onSelect={() => (setOpen(false), setChange({ tag: t, rename: true }))}>
                      <Pencil /> Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onSelect={() => (setOpen(false), setChange({ tag: t, rename: false }))}>
                      <Trash2 /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
      {change && <ChangeTag {...change} count={tags.find((t) => t.tag === change.tag)?.n ?? 0} known={tags.map((t) => t.tag)} onClose={() => setChange(undefined)} />}
    </>
  );
}
function ChangeTag({ tag, rename, count, known, onClose }: Change & { count: number; known: string[]; onClose: () => void }) {
  const [name, setName] = useState(tag);
  const [busy, setBusy] = useState(false);
  const to = tagOf(name);
  const joins = to.toLowerCase() !== tag.toLowerCase() && known.some((t) => t.toLowerCase() === to.toLowerCase());
  const save = async () => {
    setBusy(true);
    try {
      await api.renameTag(tag, rename ? to : null);
      const { tag: shown } = useTag.getState();
      if (shown === tag) useTag.setState({ tag: rename ? to : undefined });
      await loadNotes();
      onClose();
    } catch (e) {
      setBusy(false);
      toast(`Couldn’t ${rename ? "rename" : "delete"} the tag. ` + failure(e), { tone: "error" });
    }
  };
  return (
    <Dialog open onOpenChange={(open) => open || onClose()}>
      <DialogContent className="sm:max-w-[400px]" aria-describedby={undefined}>
        <form className="grid gap-4" onSubmit={(e) => (e.preventDefault(), void save())}>
          <DialogHeader>
            <DialogTitle className="leading-snug">{rename ? "Rename tag" : `Delete “${tag}” from ${plural(count, "note")}?`}</DialogTitle>
          </DialogHeader>
          {rename && <Input autoFocus aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} />}
          {rename && joins && <p className="text-[13px] text-muted-foreground">“{to}” exists already. Both become one.</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant={rename ? "default" : "destructive"} disabled={busy || (rename && (!to || to === tag))}>{rename ? "Rename" : "Delete"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
