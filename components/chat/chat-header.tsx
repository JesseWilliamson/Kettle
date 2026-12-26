"use client";

import { useEffect, useRef, useState } from "react";
import { Ellipsis, Pencil, Trash2, Waypoints } from "lucide-react";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { api, failure } from "@/lib/api";
import { navigate } from "@/lib/route";
import type { Session } from "@/lib/sessions";
import { deleteChat, getApp, renameChat, setGraph, useApp } from "@/lib/store";

/** The chat's name in the header. Click it to rename the chat. */
export function ChatTitle({ id, title }: { id: string; title: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const start = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== id) return;
      setDraft(title);
      setEditing(true);
    };
    window.addEventListener("fillament:rename-chat", start);
    return () => window.removeEventListener("fillament:rename-chat", start);
  }, [id, title]);
  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);
  if (!editing)
    return (
      <button
        className="max-w-full min-w-0 rounded-md px-2 py-[5px] text-left hover:bg-accent"
        onClick={() => {
          setDraft(title);
          setEditing(true);
        }}
        title="Rename chat"
      >
        <h1>{title}</h1>
      </button>
    );
  const finish = (save: boolean) => {
    setEditing(false);
    if (save) void renameChat(id, draft);
  };
  return (
    <Input
      ref={input}
      className="h-8 w-[min(440px,100%)] border-brand bg-background px-2 text-[15px] font-semibold outline-none"
      aria-label="Chat name"
      value={draft}
      maxLength={120}
      autoFocus
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(true);
        else if (e.key === "Escape") finish(false);
      }}
    />
  );
}

export function ChatMenu({ id, session }: { id: string; session: Session }) {
  const busy = useApp((s) => s.busy.includes(id));
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Chat options">
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
        <DropdownMenuContent align="end" collisionPadding={8}>
          <DropdownMenuItem
            disabled={busy}
            onSelect={async () => {
              try {
                const { job } = await api.extractChat(id);
                if (!job) return void toast("Nothing new to add. Answer a question in this chat, or ask for an idea to be added.");
                const g = getApp().graph;
                if (g) setGraph({ ...g, jobs: [job, ...g.jobs.filter((j) => j.id !== job.id)] });
                toast("Checking your answers for what you understand and what’s still to learn. Follow along in Library.");
              } catch (e) {
                toast(failure(e, "Couldn’t check your answers. Try again."), { tone: "error" });
              }
            }}
          >
            <Waypoints /> Update graph from my answers
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => window.dispatchEvent(new CustomEvent("fillament:rename-chat", { detail: id }))}
          >
            <Pencil /> Rename
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => {
              session.stop();
              deleteChat(id, () => navigate({ view: "chat" }, { replace: true }));
            }}
          >
            <Trash2 /> Delete chat
          </DropdownMenuItem>
        </DropdownMenuContent>
    </DropdownMenu>
  );
}

