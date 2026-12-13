import { harbour } from "./harbour.mjs";
import { zipSync, strToU8 } from "fflate";
import { writeFileSync } from "node:fs";
const files = Object.entries(harbour()).map(([path, text]) => [
  "Harbour notebook/" + path,
  strToU8(text),
]);
writeFileSync("Harbour-notebook.zip", zipSync(Object.fromEntries(files)));
