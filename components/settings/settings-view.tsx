"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef } from "react";
import { AudioLines, Blocks, Gauge, Languages, Laptop, NotebookPen, Palette, PlugZap, UserRound } from "lucide-react";
import { Page } from "@/components/page";
import { ViewLink } from "@/components/view-link";
import { isLocal } from "@/lib/account";
import type { Section } from "@/lib/route";
import { AccountPanel } from "./account-panel";
import { AgentAccess } from "./agent-access";
import { Appearance } from "./appearance";
import { LanguageSettings } from "./language-settings";
import { NoteSettings } from "./note-settings";
import { UsageMeters } from "./usage-meters";
import { VoiceSettings } from "./voice-settings";

// The app on one's own computer has models of its own, and an account only for
// those who want one. Next to it no other program reaches the server, so
// without an account there is no access to give either.
const ofComputer =
  process.env.DESKTOP_SITE === "1"
    ? [
        { id: "models" as const, label: "Models", Icon: Blocks, Panel: dynamic(() => import("@/components/desktop/models")) },
        { id: "computer" as const, label: "This computer", Icon: Laptop, Panel: dynamic(() => import("@/components/desktop/computer")) },
        { id: "account" as const, label: "Account", Icon: UserRound, Panel: dynamic(() => import("@/components/desktop/account")) },
      ]
    : [];

const all = [
  ...ofComputer,
  ...(process.env.DESKTOP_SITE === "1" ? [] : [{ id: "account" as const, label: "Account", Icon: UserRound, Panel: AccountPanel }]),
  { id: "usage", label: "Usage & limits", Icon: Gauge, Panel: UsageMeters },
  { id: "notes", label: "Notes", Icon: NotebookPen, Panel: NoteSettings },
  { id: "voice", label: "Voice", Icon: AudioLines, Panel: VoiceSettings },
  { id: "languages", label: "Languages", Icon: Languages, Panel: LanguageSettings },
  { id: "agents", label: "Agent access", Icon: PlugZap, Panel: AgentAccess },
  { id: "appearance", label: "Appearance", Icon: Palette, Panel: Appearance },
] satisfies { id: Section; [key: string]: unknown }[];
const sections = all.filter(({ id }) => !isLocal || id !== "agents");

export default function SettingsView({ section }: { section: Section }) {
  const { id: current, label, Panel } = sections.find((s) => s.id === section) ?? sections[0];
  const nav = useRef<HTMLElement>(null);
  // On a phone they are one long line, and a link may lead to the end of it.
  useEffect(() => void nav.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" }), [current]);
  return (
    <Page title="Settings" className="mb-[18px]">
      <div className="grid grid-cols-[200px_minmax(0,1fr)] items-start gap-9 max-desk:grid-cols-1 max-desk:gap-[18px]">
        <nav
          ref={nav}
          className="sticky top-0 flex flex-col gap-0.5 max-desk:static max-desk:-mx-5 max-desk:scrollbar-none max-desk:flex-row max-desk:overflow-x-auto max-desk:px-5 max-desk:pb-0.5 max-sm:-mx-4 max-sm:px-4"
          aria-label="Settings sections"
        >
          {sections.map(({ id, label, Icon }) => (
            <ViewLink
              key={id}
              to={{ view: "settings", section: id }}
              aria-current={id === current ? "page" : undefined}
              className="flex h-9 flex-none scroll-mx-10 items-center gap-2.5 rounded-md px-3 text-[13.5px] font-[550] whitespace-nowrap text-muted-foreground hover:bg-accent hover:text-foreground aria-[current=page]:bg-secondary aria-[current=page]:text-foreground"
            >
              <Icon className="size-4" aria-hidden="true" />
              <span>{label}</span>
            </ViewLink>
          ))}
        </nav>
        <div key={current} className="min-w-0 animate-in duration-160 fade-in">
          <h2 className="mt-1 mb-3.5 text-lg font-[650] tracking-[-0.01em]">{label}</h2>
          <Panel />
        </div>
      </div>
    </Page>
  );
}
