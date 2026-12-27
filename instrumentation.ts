// Runs once when the server starts.
export async function register() {
  if (process.env.LOCAL_SITE === "1" && process.env.NEXT_RUNTIME === "nodejs")
    await (await import("@/lib/server/dev")).startDev();
}
