// In local dev, the storage that signed URLs point at. Nothing in production.
const handle = async (request: Request) =>
  process.env.NODE_ENV === "development"
    ? (await import("@/lib/server/dev")).devStorage(request)
    : new Response(null, { status: 404 });

export { handle as GET, handle as PUT };
