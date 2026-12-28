// Runs once when the server starts.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.DESKTOP_SITE === "1") await (await import("@/lib/server/desktop/start")).startDesktop();
  else if (process.env.LOCAL_SITE === "1") await (await import("@/lib/server/dev")).startDev();
}
