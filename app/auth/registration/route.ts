// All members are provisioned beforehand. Neon calls this before creating a
// user: a constant denial that never trusts what it is sent.
export const POST = () =>
  Response.json({
    allowed: false,
    error_code: "REGISTRATION_CLOSED",
    error_message: "This workspace is private.",
  });
