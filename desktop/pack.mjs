// Puts the built server into the package. electron-builder's own copying leaves
// out every node_modules, and with it what the server runs on.
import { cpSync } from "node:fs";
import { join } from "node:path";

export default ({ appOutDir, packager, electronPlatformName }) => {
  const resources = electronPlatformName === "darwin" ? join(appOutDir, packager.appInfo.productFilename + ".app/Contents/Resources") : join(appOutDir, "resources");
  // As files, not links: Windows has none that everybody may make.
  cpSync(join(import.meta.dirname, "build/server"), join(resources, "server"), { recursive: true, dereference: true });
};
