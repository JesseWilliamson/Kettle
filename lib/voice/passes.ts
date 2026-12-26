/** A pass is good for 15 minutes. */
const FRESH_MS = 14 * 60_000;

/** Passes for a service: each opens one connection, and one can be made ahead. */
export function createPasses<Pass>(pass: () => Promise<Pass>) {
  let ready: { pass: Promise<Pass>; at: number } | undefined;
  function prepare() {
    if (ready && Date.now() - ready.at < FRESH_MS) return;
    const mine = (ready = { pass: pass(), at: Date.now() });
    mine.pass.catch(() => ready === mine && (ready = undefined));
  }
  return {
    prepare,
    take() {
      prepare();
      const { pass } = ready!;
      ready = undefined;
      return pass;
    },
  };
}
