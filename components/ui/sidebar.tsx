"use client"

// shadcn's sidebar, cut down to what Learnbetter uses and laid out like
// Obsidian's: under a strip, a ribbon of icons and beside it the panel with the
// lists. Below the `desk` breakpoint it is a drawer, where the ribbon's icons are
// rows with their names. Hidden means gone, not slid away.
import * as React from "react"
import { cn } from "cn"
import { Slot } from "radix-ui"

import { useIsMobile } from "@/hooks/use-mobile"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"

type SidebarContextProps = {
  /** A column that is showing, a column that is hidden, or a drawer. */
  mode: "open" | "hidden" | "drawer"
  /** Shows or hides it, whichever kind it is now. */
  toggle: () => void
  close: () => void
  /** For links: a drawer closes behind them, a column stays. */
  closeDrawer: () => void
  drawerOpen: boolean
  setDrawerOpen: (open: boolean) => void
}

const SidebarContext = React.createContext<SidebarContextProps | null>(null)

function useSidebar() {
  const context = React.useContext(SidebarContext)
  if (!context) throw new Error("useSidebar must be used within a SidebarProvider.")
  return context
}

function SidebarProvider({
  open,
  onOpenChange,
  className,
  ...props
}: React.ComponentProps<"div"> & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const isMobile = useIsMobile()
  const [drawerOpen, setDrawerOpen] = React.useState(false)
  const value: SidebarContextProps = {
    mode: isMobile ? "drawer" : open ? "open" : "hidden",
    toggle: () => (isMobile ? setDrawerOpen((o) => !o) : onOpenChange(!open)),
    close: () => (isMobile ? setDrawerOpen(false) : onOpenChange(false)),
    closeDrawer: () => setDrawerOpen(false),
    drawerOpen,
    setDrawerOpen,
  }
  return (
    <SidebarContext.Provider value={value}>
      <div data-slot="sidebar-wrapper" className={cn("flex h-dvh", className)} {...props} />
    </SidebarContext.Provider>
  )
}

function Sidebar({ className, title, ...props }: React.ComponentProps<"nav"> & { title: string }) {
  const { mode, drawerOpen, setDrawerOpen } = useSidebar()
  const nav = (
    <nav
      data-slot="sidebar"
      className={cn(
        "flex h-full min-h-0 flex-col border-r border-sidebar-border bg-sidebar text-[14px] text-sidebar-foreground desk:text-[13px]",
        className
      )}
      {...props}
    />
  )
  if (mode === "open")
    return (
      <TooltipProvider delayDuration={300} disableHoverableContent>
        <div className="w-[280px] shrink-0">{nav}</div>
      </TooltipProvider>
    )
  if (mode === "hidden") return null
  return (
    <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
      <SheetContent
        side="left"
        showCloseButton={false}
        aria-describedby={undefined}
        className="block w-[min(300px,86vw)] max-w-none border-0 bg-transparent shadow-pop sm:max-w-none [&>nav]:border-input [&>nav]:pb-[env(safe-area-inset-bottom)]"
      >
        <SheetTitle className="sr-only">{title}</SheetTitle>
        {nav}
      </SheetContent>
    </Sheet>
  )
}

/** The strip along the top. */
const SidebarHeader = ({ className, ...props }: React.ComponentProps<"div">) => (
  <div
    data-slot="sidebar-header"
    className={cn("flex h-12 flex-none items-center justify-between border-sidebar-border px-1 desk:h-10 desk:justify-start desk:border-b desk:px-0", className)}
    {...props}
  />
)
/** What is under the strip: the ribbon and the panel. */
const SidebarBody = ({ className, ...props }: React.ComponentProps<"div">) => (
  <div data-slot="sidebar-body" className={cn("flex min-h-0 flex-1", className)} {...props} />
)
const SidebarRibbon = ({ className, ...props }: React.ComponentProps<"div">) => (
  <div
    data-slot="sidebar-ribbon"
    className={cn("flex w-11 flex-none flex-col items-center justify-between border-r border-sidebar-border py-2", className)}
    {...props}
  />
)
const SidebarPanel = ({ className, ...props }: React.ComponentProps<"div">) => (
  <div data-slot="sidebar-panel" className={cn("flex min-w-0 flex-1 flex-col", className)} {...props} />
)
/** The part that scrolls. */
const SidebarContent = ({ className, ...props }: React.ComponentProps<"div">) => (
  <div
    data-slot="sidebar-content"
    className={cn("min-h-0 flex-1 overflow-y-auto border-sidebar-border px-2 pt-2.5 pb-3 max-desk:border-t max-desk:pt-2", className)}
    {...props}
  />
)
const SidebarFooter = ({ className, ...props }: React.ComponentProps<"div">) => (
  <div data-slot="sidebar-footer" className={cn("flex-none border-t border-sidebar-border p-2", className)} {...props} />
)
const SidebarMenu = ({ className, ...props }: React.ComponentProps<"ul">) => (
  <ul data-slot="sidebar-menu" className={cn("flex flex-col", className)} {...props} />
)
const SidebarMenuItem = ({ className, ...props }: React.ComponentProps<"li">) => (
  <li data-slot="sidebar-menu-item" className={cn("group/menu-item relative", className)} {...props} />
)

/** What is current is marked with `aria-current`. */
const state =
  "rounded-sm -outline-offset-2 aria-[current=page]:bg-sidebar-current aria-[current=page]:text-sidebar-current-foreground"

/** An icon to press. In the drawer it is a row, with its name beside it (SidebarName). */
function SidebarIcon({ asChild = false, className, ...props }: React.ComponentProps<"button"> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button"
  return (
    <Comp
      data-slot="sidebar-icon"
      className={cn(
        state,
        "flex h-10 w-full min-w-0 items-center gap-2.5 px-2.5 text-left text-sidebar-muted transition-colors duration-120 not-aria-[current=page]:hover:bg-sidebar-accent hover:text-sidebar-current-foreground [&_svg]:size-[17px] [&_svg]:stroke-[1.75]",
        "desk:h-[26px] desk:w-7 desk:justify-center desk:px-0 desk:pointer-coarse:size-10",
        className
      )}
      {...props}
    />
  )
}
/** An icon's name and how many there are, where there is room for them. */
function SidebarName({ children, count }: { children: React.ReactNode; count?: React.ReactNode }) {
  if (useSidebar().mode !== "drawer") return null
  return (
    <>
      <span className="min-w-0 flex-1 truncate text-sidebar-foreground in-aria-[current=page]:text-inherit">{children}</span>
      {count && <span className="flex-none text-xs tabular-nums">{count}</span>}
    </>
  )
}
/** An icon's name where it has none in sight, on hover and on keyboard focus. It
    goes as soon as the pointer leaves the icon, and lets a click through to the
    list that it covers. */
function SidebarTip({
  name,
  aside,
  more,
  side = "right",
  children,
}: {
  name: string
  /** How many there are, or its shortcut. */
  aside?: string
  /** A line under it. */
  more?: string
  side?: "right" | "bottom"
  children: React.ReactNode
}) {
  if (useSidebar().mode !== "open") return children
  return (
    <Tooltip>
      {/* Not when a menu that closes gives the focus back to a pointer. */}
      <TooltipTrigger asChild onFocus={(e) => e.currentTarget.matches(":focus-visible") || e.preventDefault()}>
        {children}
      </TooltipTrigger>
      <TooltipContent
        side={side}
        sideOffset={side === "right" ? 9 : 4}
        collisionPadding={8}
        className="pointer-events-none rounded-sm border border-input bg-popover px-2 py-1 text-popover-foreground shadow-pop [&_svg]:invisible"
      >
        {name}
        {aside && <> <span className="ml-1 text-muted-foreground tabular-nums">{aside}</span></>}
        {more && <> <span className="block text-muted-foreground tabular-nums">{more}</span></>}
      </TooltipContent>
    </Tooltip>
  )
}

/** A row of a list. It leaves room for its action while that shows. */
function SidebarMenuButton({ asChild = false, className, ...props }: React.ComponentProps<"button"> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button"
  return (
    <Comp
      data-slot="sidebar-menu-button"
      className={cn(
        state,
        "flex h-10 w-full items-center gap-1.5 px-2 text-left not-aria-[current=page]:group-hover/menu-item:bg-sidebar-accent desk:h-[27px] desk:pointer-coarse:h-10",
        "group-hover/menu-item:pr-7 group-has-focus-visible/menu-item:pr-7 group-has-data-[state=open]/menu-item:pr-7 [@media(hover:none)]:pr-10",
        className
      )}
      {...props}
    />
  )
}
/** What a row has at its right while the pointer or the keyboard is on it, and always where nothing can hover. */
function SidebarMenuAction({ asChild = false, className, ...props }: React.ComponentProps<"button"> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button"
  return (
    <Comp
      data-slot="sidebar-menu-action"
      className={cn(
        "absolute inset-y-0 right-0 my-auto flex h-10 min-w-10 items-center justify-center rounded-sm text-sidebar-muted -outline-offset-2 hover:text-sidebar-current-foreground desk:h-6 desk:min-w-6 desk:pointer-coarse:h-10 desk:pointer-coarse:min-w-10 [&_svg]:size-4",
        "opacity-0 group-hover/menu-item:opacity-100 group-has-focus-visible/menu-item:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100",
        className
      )}
      {...props}
    />
  )
}

export {
  Sidebar,
  SidebarBody,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarIcon,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarName,
  SidebarPanel,
  SidebarProvider,
  SidebarRibbon,
  SidebarTip,
  useSidebar,
}
