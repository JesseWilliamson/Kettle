"use client";

import { Ellipsis, Trash2 } from "lucide-react";
import { ItemIcon } from "@/components/library/item-parts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenuAction, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { ViewLink } from "@/components/view-link";
import { linkTo, type NoteItem } from "@/lib/library";
import { deleteNote } from "@/lib/notes";
import { navigate } from "@/lib/route";

/** A note in the sidebar. `marked` tells it from the chats around it. */
export function NoteRow({ item, active, marked }: { item: NoteItem; active: boolean; marked?: boolean }) {
  const { closeDrawer } = useSidebar();
  const leave = () => active && navigate({ view: "library" }, { replace: true });
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild className={marked ? "pl-2.5" : "pl-[18px]"}>
        <ViewLink to={linkTo(item)} aria-current={active ? "page" : undefined} title={item.name} onClick={closeDrawer}>
          {marked && <ItemIcon item={item} className="size-[13px] text-[11px] opacity-70" />}
          <span className="min-w-0 flex-1 truncate">{item.name}</span>
          {/\.pdf$/i.test(item.note.path ?? "") && (
            <> <span className="flex-none text-[10px] tracking-wide text-sidebar-muted">PDF</span></>
          )}
        </ViewLink>
      </SidebarMenuButton>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <SidebarMenuAction aria-label={"Options for " + item.name}>
            <Ellipsis />
          </SidebarMenuAction>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" collisionPadding={8}>
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => deleteNote(item.id, leave)}
          >
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}
