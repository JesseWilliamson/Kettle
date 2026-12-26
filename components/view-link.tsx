"use client";

import type { ComponentProps } from "react";
import { href, navigate, type Target } from "@/lib/route";

/** A link to a view. A plain click switches views in the page (see lib/route.ts). */
export const ViewLink = ({ to, onClick, ...props }: Omit<ComponentProps<"a">, "href"> & { to: Target }) => (
  <a
    href={href(to)}
    onClick={(e) => {
      onClick?.(e);
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      navigate(to);
    }}
    {...props}
  />
);
