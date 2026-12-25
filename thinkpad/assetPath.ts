// Excalidraw asks this address for its fonts, which are copied from
// node_modules/@excalidraw/excalidraw/dist/prod/fonts into public/excalidraw/fonts
// (copy-fonts.mjs). Imported before the editor.
export const assetPath = "/excalidraw/";
(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH = assetPath;
