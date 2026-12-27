// What the server has worked out and would otherwise work out or pay for again.
// Nothing about the learner is here: their words and reviews stay in the browser.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

export type Files = { read(name: string): Promise<Buffer | undefined>; write(name: string, data: string | Buffer): Promise<void> };
export const createFiles = (folder: string): Files => ({
  read: (name) => readFile(join(/* turbopackIgnore: true */ folder, name)).catch(() => undefined),
  async write(name, data) {
    const path = join(/* turbopackIgnore: true */ folder, name);
    const part = path + "." + randomUUID();
    try {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(part, data);
      await rename(part, path);
    } catch (e: any) {
      console.error("files", e?.code);
    }
  },
});
export const files = createFiles(process.env.IDIOLECT_DATA || ".data");
