// Runs once when the server starts.
export async function register() {
  if (process.env.NODE_ENV === "development" && process.env.NEXT_RUNTIME === "nodejs")
    await (await import("@/lib/server/dev")).startDev();
}
