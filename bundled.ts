/// <reference types="vite/client" />
import type { Theme } from "./Themes";
import dovetail from "./themes/Dovetail/theme.css?raw";
import folio from "./themes/Folio/theme.css?raw";
import mulberry from "./themes/Mulberry/theme.css?raw";
import alpine from "./themes/Alpine/theme.css?raw";

export const bundled: Theme[] = [
  { name: "Dovetail", css: dovetail },
  { name: "Folio", css: folio },
  { name: "Mulberry", css: mulberry },
  { name: "Alpine", css: alpine },
].map((theme) => ({ ...theme, author: "Fillament", version: "1.0.0" }));
