/** A pass is good for 15 minutes. */
const FRESH_MS = 14 * 60_000;

/** Passes for a service: each opens one connection, and one can be made ahead.
    `unused` gets those that nobody took. */
export function createPasses<Pass>(pass: () => Promise<Pass>, unused: (pass: Pass) => void) {
  let ready: { pass: Promise<Pass>; at: number; made?: Pass } | undefined;
  /** At once when it is here, so that a page that closes can still say so. */
  function drop() {
    const old = ready;
    ready = undefined;
    if (old?.made) unused(old.made);
    else old?.pass.then(unused, () => {});
  }
  function prepare() {
    if (ready && Date.now() - ready.at < FRESH_MS) return;
    drop();
    const mine: typeof ready = (ready = { pass: pass(), at: Date.now() });
    mine.pass.then(
      (pass) => (mine.made = pass),
      () => ready === mine && (ready = undefined),
    );
  }
  return {
    prepare,
    drop,
    take() {
      prepare();
      const { pass } = ready!;
      ready = undefined;
      return pass;
    },
  };
}
