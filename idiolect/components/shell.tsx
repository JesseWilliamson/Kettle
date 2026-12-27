"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpenText, LibraryBig, MessagesSquare, Settings2, SquareStack, Sun } from "lucide-react";
import { askServer, useSettings } from "@/lib/settings";
import { load, useStore } from "@/lib/store";
import { Start } from "./start";

const places = [
  { to: "/", name: "Today", icon: Sun },
  { to: "/cards", name: "Cards", icon: SquareStack },
  { to: "/talk", name: "Talk", icon: MessagesSquare },
  { to: "/read", name: "Read", icon: BookOpenText },
  { to: "/words", name: "Words", icon: LibraryBig },
];

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { ready, failed } = useStore();
  const lang = useSettings((s) => s.lang);
  useEffect(() => void load(), []);
  useEffect(() => {
    if (ready) void askServer(lang || "vi");
  }, [ready, lang]);
  const open = path === "/method" || path === "/settings";
  return (
    <div className="mx-auto flex min-h-dvh max-w-[1080px] flex-col px-5 sm:px-8">
      <header className="flex h-[72px] flex-none items-center gap-8">
        <Link href="/" className="text-[19px] font-medium tracking-[-0.02em]">
          Idiolect
        </Link>
        {lang && (
          <nav aria-label="Main" className="hidden gap-6 sm:flex">
            {places.map(({ to, name }) => (
              <Link key={to} href={to} aria-current={path === to ? "page" : undefined} className="py-2 text-soft hover:text-ink aria-[current]:text-ink aria-[current]:shadow-[0_2px_0_var(--red)]">
                {name}
              </Link>
            ))}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-5">
          <Link href="/method" className="py-2 text-soft hover:text-ink">
            Method
          </Link>
          <Link href="/settings" aria-label="Settings" className="-mr-2 grid size-11 place-items-center text-soft hover:text-ink">
            <Settings2 size={19} aria-hidden />
          </Link>
        </div>
      </header>
      <main className="flex flex-1 flex-col pt-4 pb-32 sm:pt-10 sm:pb-20">
        {failed ? (
          <p role="alert">This browser doesn’t let Idiolect keep anything, so it can’t remember your words. Open it in an ordinary window, not a private one.</p>
        ) : !ready ? null : lang || open ? (
          children
        ) : (
          <Start />
        )}
      </main>
      {lang && ready && (
        <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t bg-paper pb-[env(safe-area-inset-bottom)] sm:hidden">
          {places.map(({ to, name, icon: Icon }) => (
            <Link key={to} href={to} aria-current={path === to ? "page" : undefined} className="flex h-16 flex-col items-center justify-center gap-1 text-[12px] text-faint aria-[current]:text-ink">
              <Icon size={20} strokeWidth={path === to ? 2 : 1.5} aria-hidden />
              {name}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
