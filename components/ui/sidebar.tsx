"use client"

// shadcn's sidebar, cut down to what Learnbetter uses: a column beside the page,
// or a drawer below the `desk` breakpoint. Hidden means gone, not slid away.
import * as React from "react"
import { cn } from "cn"
import { Slot } from "radix-ui"

import { useIsMobile } from "@/hooks/use-mobile"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"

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
      className={cn("flex h-full min-h-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground", className)}
      {...props}
    />
  )
  if (mode === "open") return <div className="w-[264px] shrink-0">{nav}</div>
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

const SidebarHeader = ({ className, ...props }: React.ComponentProps<"div">) => (
  <div
    data-slot="sidebar-header"
    className={cn("flex h-[52px] flex-none items-center justify-between gap-2 pr-2 pl-3.5", className)}
    {...props}
  />
)
const SidebarContent = ({ className, ...props }: React.ComponentProps<"div">) => (
  <div
    data-slot="sidebar-content"
    className={cn("min-h-0 flex-1 overflow-y-auto border-t px-2 pt-1.5 pb-3", className)}
    {...props}
  />
)
const SidebarFooter = ({ className, ...props }: React.ComponentProps<"div">) => (
  <div data-slot="sidebar-footer" className={cn("flex-none border-t p-2", className)} {...props} />
)
const SidebarMenu = ({ className, ...props }: React.ComponentProps<"ul">) => (
  <ul data-slot="sidebar-menu" className={cn("flex flex-col", className)} {...props} />
)
const SidebarMenuItem = ({ className, ...props }: React.ComponentProps<"li">) => (
  <li data-slot="sidebar-menu-item" className={cn("group/menu-item relative", className)} {...props} />
)

/** The current page's row is marked with `aria-current`. */
function SidebarMenuButton({
  asChild = false,
  className,
  ...props
}: React.ComponentProps<"button"> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button"
  return (
    <Comp
      data-slot="sidebar-menu-button"
      className={cn(
        "flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13.5px] font-medium group-hover/menu-item:bg-sidebar-accent aria-[current=page]:bg-secondary max-sm:h-10 [&>svg]:size-[17px] [&>svg]:text-muted-foreground aria-[current=page]:[&>svg]:text-foreground",
        className
      )}
      {...props}
    />
  )
}
const SidebarMenuBadge = ({ className, ...props }: React.ComponentProps<"small">) => (
  <small
    data-slot="sidebar-menu-badge"
    className={cn("ml-auto inline-flex items-center text-xs text-faint tabular-nums", className)}
    {...props}
  />
)

export {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  useSidebar,
}
