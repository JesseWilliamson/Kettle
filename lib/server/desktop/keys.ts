// The keys of the connected models and the token of the account, by name. They
// are only ever in this process and, locked, in the system's keychain (host.ts).
import { NO_KEYCHAIN } from "@/lib/schema/desktop";
import { Conflict, Invalid } from "../errors";
import { host } from "./host";

export function createKeyring() {
  const at = host();
  const keys = { ...at.keys };
  /** Those the person didn't want stored. They are gone when the app ends. */
  const passing = new Set<string>();
  const lasting = () => Object.fromEntries(Object.entries(keys).filter(([name]) => !passing.has(name)));
  /** Whether the person has to be asked how a key may be stored. */
  const asks = (store: unknown) => store !== "session" && !at.keychain.secure && store !== "weak";
  return {
    asks,
    get: (name: string): string | undefined => keys[name],
    passes: (name: string) => passing.has(name),
    /** Stores a key before anything is said to be connected. `store`: "keychain", "weak" or "session". */
    async keep(name: string, key: string, store: unknown) {
      if (asks(store)) throw new Conflict(NO_KEYCHAIN);
      const [before, passed] = [keys[name], passing.has(name)];
      keys[name] = key;
      if (store === "session") passing.add(name);
      else passing.delete(name);
      try {
        await at.keep(lasting(), store === "weak");
      } catch (e: any) {
        if (before === undefined) delete keys[name];
        else keys[name] = before;
        if (passed) passing.add(name);
        else passing.delete(name);
        console.error("keys", e?.name);
        throw new Invalid("The key couldn’t be stored, so nothing was changed.");
      }
    },
    async forget(name: string) {
      if (keys[name] === undefined) return;
      delete keys[name];
      passing.delete(name);
      await at.keep(lasting(), false);
    },
  };
}
export type Keyring = ReturnType<typeof createKeyring>;
