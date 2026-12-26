"use client";

// The style drawings are shown in: the app's own, or the one being tried out in
// the drawing lab.
import { createContext, useContext, type CSSProperties } from "react";
import { style, type Style } from "@/lib/figures/style";

const Context = createContext<Style | null>(null);
export const StyleProvider = Context.Provider;
export const useStyle = () => useContext(Context) ?? style();

/** What diagram.css draws with. */
export const varsOf = ({ line, label, number, fill }: Style["live"]) =>
  ({ "--dg-line": line, "--dg-label": label + "px", "--dg-number": number + "px", "--dg-fill": fill + "%" }) as CSSProperties;
