"use client";

import { useState } from "react";
import { Ellipsis, Trash2 } from "lucide-react";
import { DeleteFile, ItemIcon } from "@/components/library/item-parts";
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { ViewLink } from "@/components/view-link";
import { linkTo, type NoteItem } from "@/lib/library";
import { deleteNote } from "@/lib/notes";
import { navigate } from "@/lib/route";

/** A note in the sidebar. */
export function NoteRow({ item, active }: { item: NoteItem; active: boolean }) {
  const { closeDrawer } = useSidebar();
  const [confirming, setConfirming] = useState(false);
  const leave = () => active && navigate({ view: "library" }, { replace: true });
  const reading = item.kind === "file" && ["queued", "extracting"].includes(item.source.status);
  return (
    <SidebarMenuItem data-active={active || undefined}>
      <SidebarMenuButton asChild className="h-[34px] pr-[34px] font-normal">
        <ViewLink to={linkTo(item)} aria-current={active ? "page" : undefined} title={item.name} onClick={closeDrawer}>
          <ItemIcon kind={item.kind} />
          <span className="min-w-0 flex-1 truncate opacity-88 in-aria-[current=page]:opacity-100">{item.name}</span>
          {reading && <Spinner label="Adding to your graph" className="size-3 text-brand" />}
        </ViewLink>
      </SidebarMenuButton>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="absolute top-[3px] right-[3px] size-7 opacity-0 group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 group-data-active/menu-item:opacity-100 data-[state=open]:opacity-100 max-sm:top-1 max-sm:size-8 [@media(hover:none)]:opacity-100"
            aria-label={"Options for " + item.name}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" collisionPadding={8}>
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => (item.kind === "file" ? setConfirming(true) : deleteNote(item.id, leave))}
          >
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {item.kind === "file" && (
        <DeleteFile source={confirming ? item.source : undefined} onClose={() => setConfirming(false)} onDeleted={leave} />
      )}
    </SidebarMenuItem>
  );
}
