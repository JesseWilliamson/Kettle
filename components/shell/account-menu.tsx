"use client";

// The person's account: who is signed in, how much of the month's budget is
// used, and a menu with settings and signing out.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Gauge, LogOut, Settings } from "lucide-react";
import { cn } from "cn";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarIcon, SidebarName, SidebarTip, useSidebar } from "@/components/ui/sidebar";
import { ViewLink } from "@/components/view-link";
import { accountName, isLocal } from "@/lib/account";
import { failure } from "@/lib/api";
import { offered, useMind } from "@/lib/mind";
import { firstSection } from "@/lib/route-path";
import { ownModel } from "@/lib/schema/models";
import type { Usage } from "@/lib/schema/usage";
import { signOut } from "@/lib/session";
import { useApp } from "@/lib/store";
import { level, resetDay, share, spent } from "@/lib/usage";

const Avatar = ({ className }: { className?: string }) => (
  <span
    className={cn(
      "grid size-6 flex-none place-items-center rounded-full bg-[color-mix(in_oklab,var(--brand)_62%,black)] text-[11.5px] font-semibold text-white uppercase",
      className,
    )}
    aria-hidden="true"
  >
    {[...accountName][0] ?? "?"}
  </span>
);

const summary = (usage: Usage) =>
  spent(usage) + " used this month" + { ok: "", high: ", almost all of it", full: ", limit reached" }[level(usage)];

/** Fills up with the month's budget. Near the limit it gains a mark, and at the
    limit it turns solid, so colour isn't the only sign. */
function Ring({ usage, size = 20, mark = true }: { usage?: Usage; size?: number; mark?: boolean }) {
  const state = usage && level(usage);
  // A little use still shows as a dot.
  const used = usage && share(usage) > 0 ? Math.max(0.02, share(usage)) : 0;
  const width = mark ? 2.6 : 2;
  const r = 10 - width / 2;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      data-usage={state}
      className={state === "full" ? "text-danger" : state === "high" ? "text-warn" : "text-brand"}
    >
      {state === "full" && mark ? (
        <circle cx="10" cy="10" r="10" fill="currentColor" />
      ) : (
        <>
          <circle cx="10" cy="10" r={r} strokeWidth={width} className="stroke-foreground/18" />
          {used > 0 && (
            <circle
              cx="10"
              cy="10"
              r={r}
              strokeWidth={width}
              stroke="currentColor"
              strokeLinecap={used < 1 ? "round" : "butt"}
              pathLength={1}
              strokeDasharray={used + " 1"}
              transform="rotate(-90 10 10)"
              className="transition-[stroke-dasharray] duration-500 ease-app"
            />
          )}
        </>
      )}
      {mark && (state === "high" || state === "full") && (
        <path
          d="M10 5.9v4.6M10 13.6v.1"
          stroke={state === "full" ? "var(--sidebar)" : "currentColor"}
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

function AccountMenu({ children, ...place }: { children: ReactNode; side: "top" | "right" | "bottom"; align: "start" | "end" }) {
  const { closeDrawer } = useSidebar();
  const usage = useApp((s) => s.usage);
  return (
    <DropdownMenu modal={false}>
      <SidebarTip name={accountName}>
        <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      </SidebarTip>
      <DropdownMenuContent {...place} sideOffset={6} collisionPadding={8} className="w-[246px]">
        <DropdownMenuItem asChild>
          <ViewLink to={{ view: "settings", section: "account" }} onClick={closeDrawer}>
            <Settings /> Settings
          </ViewLink>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <ViewLink to={{ view: "settings", section: "usage" }} onClick={closeDrawer}>
            <Gauge /> Usage
            {usage && <small className="ml-auto text-xs text-muted-foreground tabular-nums">{spent(usage)}</small>}
          </ViewLink>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => void signOut().catch((e) => toast(failure(e), { tone: "error" }))}
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** In the desktop app nobody needs an account, so what is about one is in
    Settings, and this is the way there. */
const onComputer = process.env.DESKTOP_SITE === "1";
/** Whether there is money to count: the account's, or that of a key of one's own. */
function useMoney() {
  useMind();
  return !isLocal || offered.some((m) => (ownModel(m.id)?.price ?? "known") === "known");
}
function SettingsLink() {
  const { closeDrawer } = useSidebar();
  return (
    <SidebarTip name="Settings">
      <SidebarIcon asChild>
        <ViewLink to={{ view: "settings", section: firstSection }} onClick={closeDrawer} aria-label="Settings">
          <Settings aria-hidden="true" />
          <SidebarName>Settings</SidebarName>
        </ViewLink>
      </SidebarIcon>
    </SidebarTip>
  );
}
function AccountLink() {
  const drawer = useSidebar().mode === "drawer";
  return (
    <AccountMenu side={drawer ? "top" : "right"} align={drawer ? "start" : "end"}>
      {/* A tip on it has a state of its own, so an open menu is known by aria-expanded. */}
      <SidebarIcon className="group/account aria-expanded:bg-sidebar-accent" aria-label={accountName + ", account menu"}>
        <Avatar className="desk:size-5 desk:text-[10.5px]" />
        <SidebarName>{accountName}</SidebarName>
        {drawer && <ChevronDown className="transition-transform duration-150 group-aria-expanded/account:rotate-180" />}
      </SidebarIcon>
    </AccountMenu>
  );
}

/** The bottom of the ribbon, or of the drawer. */
export function AccountRow() {
  const money = useMoney();
  return (
    <div className="flex items-center gap-0.5 desk:flex-col desk:gap-1">
      {onComputer ? <SettingsLink /> : <AccountLink />}
      {money && <UsageRing />}
    </div>
  );
}

/** The ring opens a small card with the amounts: on hover, on focus and on a
    tap. The card follows the ring in the page, so Tab goes on to its link. */
function UsageRing() {
  const usage = useApp((s) => s.usage);
  const { closeDrawer } = useSidebar();
  const [over, setOver] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const leaving = useRef(0);
  const open = !!usage && (over || focused || pinned);
  const close = () => {
    setOver(false);
    setFocused(false);
    setPinned(false);
  };
  useEffect(() => () => window.clearTimeout(leaving.current), []);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close();
    };
    // Before the drawer hears it: Escape closes the card first.
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      close();
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", escape, true);
    };
  }, [open]);
  if (!usage) return <span className="size-10 flex-none desk:h-[26px] desk:w-7" />;
  const state = level(usage);
  return (
    <div
      ref={box}
      className="relative flex-none"
      onPointerEnter={(e) => {
        window.clearTimeout(leaving.current);
        if (e.pointerType === "mouse") setOver(true);
      }}
      onPointerLeave={() => {
        // Time to cross the gap to the card.
        leaving.current = window.setTimeout(() => setOver(false), 180);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setFocused(false);
          setPinned(false);
        }
      }}
    >
      <SidebarIcon
        className="max-desk:w-10 max-desk:justify-center max-desk:px-0 max-desk:[&_svg]:size-5"
        aria-label={"Usage: " + summary(usage)}
        aria-expanded={open}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && setFocused(true)}
        onClick={() => setPinned((p) => !p)}
      >
        <Ring usage={usage} />
      </SidebarIcon>
      {open && (
        <div
          role="group"
          aria-label="Usage this month"
          className="absolute bottom-0 left-full z-20 ml-2 w-[246px] animate-pop max-desk:right-0 max-desk:bottom-full max-desk:left-auto max-desk:mb-1.5 rounded-[12px] border border-input bg-popover px-3.5 py-3 text-[13px] leading-[1.45] text-popover-foreground shadow-pop"
        >
          <p className="font-[550] tabular-nums">{spent(usage)} this month</p>
          <p className="mt-0.5 text-balance text-muted-foreground">
            {state === "full"
              ? "Limit reached. Chat resumes on " + resetDay(usage.month) + "."
              : (state === "high" ? "Almost used up. Resets " : "Resets ") + resetDay(usage.month) + "."}
          </p>
          <ViewLink
            to={{ view: "settings", section: "usage" }}
            className="mt-2 inline-block text-brand-ink underline-offset-2 hover:underline"
            onClick={() => {
              close();
              closeDrawer();
            }}
          >
            See usage and limits
          </ViewLink>
        </div>
      )}
    </div>
  );
}

/** The same menu in a view's header while the sidebar is hidden. */
export function AccountButton() {
  if (onComputer)
    return (
      <Button asChild variant="ghost" size="icon">
        <ViewLink to={{ view: "settings", section: firstSection }} aria-label="Settings" title="Settings">
          <Settings />
        </ViewLink>
      </Button>
    );
  return <AvatarButton />;
}
function AvatarButton() {
  const usage = useApp((s) => s.usage);
  const label = accountName + ", account menu" + (usage ? ". Usage: " + summary(usage) : "");
  return (
    <AccountMenu side="bottom" align="end">
      <Button
        variant="ghost"
        size="icon"
        className="relative rounded-full"
        aria-label={label}
        title={usage ? spent(usage) + " used this month" : undefined}
      >
        <span className="absolute inset-0.5 grid place-items-center">
          <Ring usage={usage} size={30} mark={false} />
        </span>
        <Avatar className="size-[22px] text-[11px]" />
        {usage && level(usage) !== "ok" && (
          <span
            className={cn(
              "absolute -right-0.5 -bottom-0.5 grid size-3.5 place-items-center rounded-full text-[10px] leading-none font-bold text-background ring-2 ring-background",
              level(usage) === "full" ? "bg-danger" : "bg-warn",
            )}
            aria-hidden="true"
          >
            !
          </span>
        )}
      </Button>
    </AccountMenu>
  );
}
