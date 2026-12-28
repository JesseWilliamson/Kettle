// The keys of the connected models, locked by the system's keychain through
// Electron's safeStorage. The file holds nothing readable without it. On Linux
// without a keychain Electron can only hide them badly, with a key that is the
// same everywhere, and says "available" all the same (seen with 45.7.0, 28
// December 2026). What it made tells: "v10" at the beginning is that key, "v11"
// one from the keychain. The weak way is taken when the person agreed to it.
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";

const NAMES = { gnome_libsecret: "GNOME Keyring", kwallet: "KWallet", kwallet5: "KWallet", kwallet6: "KWallet" };

export function openKeys({ file, storage, platform = process.platform }) {
  const backend = () => (platform === "linux" ? storage.getSelectedStorageBackend() : platform);
  const weakly = (locked) => platform === "linux" && locked.subarray(0, 3).toString("latin1") !== "v11";
  const secure = async () => (await storage.isAsyncEncryptionAvailable()) && backend() !== "basic_text" && !weakly(await storage.encryptStringAsync("probe"));
  return {
    async keychain() {
      const name = platform === "darwin" ? "Keychain" : platform === "win32" ? "Windows Data Protection" : (NAMES[backend()] ?? "none");
      return { secure: await secure(), name };
    },
    /** The keys by connection, or none when they can't be unlocked. */
    async read() {
      let kept;
      try {
        kept = JSON.parse(readFileSync(file, "utf8"));
      } catch (e) {
        if (e.code !== "ENOENT") console.error("keys: the file can't be read");
        return {};
      }
      try {
        if (kept.weak && !(await secure())) storage.setUsePlainTextEncryption(true);
        const { result } = await storage.decryptStringAsync(Buffer.from(kept.locked, "base64"));
        return JSON.parse(result);
      } catch {
        // Another keychain, say. They have to be given again.
        console.error("keys: they can't be unlocked");
        return {};
      }
    },
    async keep(keys, weak) {
      if (!Object.keys(keys).length) return rmSync(file, { force: true });
      let was;
      try {
        was = JSON.parse(readFileSync(file, "utf8")).weak;
      } catch {} // there is none yet
      const safe = await secure();
      // What was stored weakly by agreement may be stored so again, as when another key is removed.
      if (!safe && !weak && !was) throw Error("There is no keychain.");
      if (!safe) storage.setUsePlainTextEncryption(true);
      const locked = await storage.encryptStringAsync(JSON.stringify(keys));
      // Looked at again: the keychain can have gone away in between.
      if (safe && weakly(locked)) throw Error("The keychain is gone.");
      writeFileSync(file + ".new", JSON.stringify({ version: 1, weak: !safe, locked: locked.toString("base64") }), { mode: 0o600 });
      renameSync(file + ".new", file);
    },
  };
}
