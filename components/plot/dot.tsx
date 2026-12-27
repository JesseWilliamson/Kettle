"use client";

// The colour of a row, which shows and hides it.
import { FolderClosed, FolderOpen, TriangleAlert } from "lucide-react";
import { cn } from "cn";
import { paint } from "@/lib/draw/palette";
import { useLook } from "@/lib/draw/theme";
import type { Folder, Look, Row } from "@/lib/plot/state";
import { usePadState, usePlot } from "./parts";

export function Dot({ row, column, small }: { row: Row; column?: number; small?: boolean }) {
  const { pad } = usePlot();
  useLook();
  const own = (row.kind === "table" ? row.columns[column ?? 1] : row) as Look;
  const tint = usePadState((s) => s.readings[row.id]?.tints?.[row.kind === "table" ? (column ?? 1) : 0]?.[0]);
  const look = { ...own, color: row.kind === "picture" ? "$ink-half" : own.tint && tint ? "$" + tint : own.color };
  const { hidden } = look;
  const toggle = () => (row.kind === "table" ? pad.column(row.id, column ?? 1, { hidden: !hidden || undefined }) : pad.patch(row.id, { hidden: !hidden || undefined }));
  return (
    <button
      type="button"
      aria-label={hidden ? "Show" : "Hide"}
      aria-pressed={!hidden}
      title={hidden ? "Show" : "Hide"}
      className={cn("group/dot grid flex-none place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-brand", small ? "size-6 pointer-coarse:size-11" : "size-7 pointer-coarse:size-11")}
      onClick={toggle}
    >
      <span
        className={cn("block rounded-full border-2 transition-[scale,background-color] duration-120 group-hover/dot:scale-112", small ? "size-3" : "size-4")}
        style={{ borderColor: paint(look.color), background: hidden ? "transparent" : paint(look.color) }}
      />
    </button>
  );
}

/** The same for all that is in a folder. */
export function FolderDot({ row }: { row: Folder }) {
  const { pad } = usePlot();
  const name = row.hidden ? "Show all in it" : "Hide all in it";
  const Icon = row.closed ? FolderClosed : FolderOpen;
  return (
    <button
      type="button"
      aria-label={name}
      aria-pressed={!row.hidden}
      title={name}
      className="grid size-7 place-items-center rounded-[7px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand aria-[pressed=false]:opacity-45 pointer-coarse:size-11"
      onClick={() => pad.patch<Folder>(row.id, { hidden: !row.hidden || undefined })}
    >
      <Icon className={row.hidden ? "size-[18px]" : "size-[18px] fill-current/20"} aria-hidden="true" />
    </button>
  );
}

export const Warning = ({ title }: { title: string }) => (
  <span className="grid size-7 place-items-center text-warn pointer-coarse:size-11" title={title}>
    <TriangleAlert className="size-4" aria-hidden="true" />
  </span>
);
