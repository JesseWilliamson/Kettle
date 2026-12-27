// On one's own computer, the storage that signed URLs point at. Nothing in a deployed build.
const handle = async (request: Request) =>
  process.env.LOCAL_SITE === "1"
    ? (await import("@/lib/server/dev")).devStorage(request)
    : new Response(null, { status: 404 });

export { handle as GET, handle as PUT };
