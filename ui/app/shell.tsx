import { createContext, useContext, type ReactNode } from "react";
import { Menu, PanelLeftOpen, SquarePen } from "lucide-react";
import { startChat } from "./sessions";
import { mod } from "./Sidebar";

/** How the sidebar is shown: inline, hidden by the user, or as a drawer on narrow screens. */
export type SidebarMode = "open" | "hidden" | "drawer";
export const Shell = createContext<{ sidebar: SidebarMode; showSidebar: () => void }>({
  sidebar: "open",
  showSidebar: () => {},
});

/** The bar at the top of each view. Shows the sidebar and New chat buttons when the sidebar is out of sight. */
export function ViewHeader({ title, children, overlay }: { title?: ReactNode; children?: ReactNode; overlay?: boolean }) {
  const { sidebar, showSidebar } = useContext(Shell);
  return (
    <header className="fa-view-head" data-overlay={overlay || undefined}>
      {sidebar !== "open" && (
        <div className="fa-view-nav">
          <button
            className="fa-icon-btn"
            onClick={showSidebar}
            aria-label={sidebar === "drawer" ? "Open menu" : "Show sidebar"}
            title={sidebar === "drawer" ? "Menu" : "Show sidebar (" + mod + "+Shift+S)"}
          >
            {sidebar === "drawer" ? <Menu /> : <PanelLeftOpen />}
          </button>
          <button
            className="fa-icon-btn"
            onClick={() => startChat()}
            aria-label="New chat"
            title={"New chat (" + mod + "+Shift+O)"}
          >
            <SquarePen />
          </button>
        </div>
      )}
      <div className="fa-view-title">{title}</div>
      {children && <div className="fa-view-actions">{children}</div>}
    </header>
  );
}
