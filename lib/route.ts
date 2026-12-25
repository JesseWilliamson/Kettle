"use client";

// Moving between the app's views, whose addresses are in route-path.ts.
import { usePathname } from "next/navigation";
import { useMemo } from "react";
import { href, parse, type Route, type Target } from "./route-path";

export * from "./route-path";

export function navigate(route: Target, { replace = false } = {}) {
  const target = href(route);
  if (target === location.pathname) return;
  // Next keeps usePathname() in step with these.
  if (replace) history.replaceState(null, "", target);
  else history.pushState(null, "", target);
}
export const getRoute = (): Route => parse(location.pathname) ?? { view: "chat" };
export function useRoute(): Route {
  const path = usePathname();
  return useMemo(() => parse(path) ?? { view: "chat" }, [path]);
}
/** Addresses from when the app kept its place after a "#". */
export function followOldLink() {
  if (!location.hash.startsWith("#/")) return;
  history.replaceState(null, "", href(parse(location.hash.slice(1)) ?? { view: "chat" }));
}
