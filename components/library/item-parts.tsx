"use client";

import { MessageSquare, NotebookPen } from "lucide-react";
import { cn } from "cn";
import type { Item } from "@/lib/library";

/** A chat, or a note with the icon it was given. */
export function ItemIcon({ item, className }: { item: Item; className?: string }) {
  if (item.kind === "note" && item.note.icon)
    return (
      <span className={cn("grid size-4 flex-none place-items-center text-[14px] leading-none", className)} aria-hidden="true">
        {item.note.icon}
      </span>
    );
  const Icon = item.kind === "chat" ? MessageSquare : NotebookPen;
  return <Icon className={className} aria-hidden="true" />;
}
