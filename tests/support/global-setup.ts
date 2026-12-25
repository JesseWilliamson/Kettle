import { startNext } from "./next-site";

/** Starts the server under test. TEST_APP=old tests the app being replaced. */
export default async function setup() {
  if (process.env.TEST_APP === "old") return;
  const site = await startNext();
  process.env.TEST_ORIGIN = site.origin;
  return site.close;
}
