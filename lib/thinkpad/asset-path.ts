export {};
// Excalidraw asks this address for its fonts, which are copied from
// node_modules/@excalidraw/excalidraw/dist/prod/fonts into public/excalidraw/fonts
// (asset-path.test.ts keeps them the same). Imported before the editor.
(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH = "/excalidraw/";

// It also names a public CDN as a second source of every font, and has no
// setting to leave it out. Our policy refuses the CDN, with an error for each.
const Original = window.FontFace;
window.FontFace = class extends Original {
  constructor(family: string, source: string | BufferSource, descriptors?: FontFaceDescriptors) {
    super(family, typeof source === "string" ? source.replace(/,\s*url\(https:\/\/esm\.sh\/[^)]*\)( format\([^)]*\))?/g, "") : source, descriptors);
  }
};
