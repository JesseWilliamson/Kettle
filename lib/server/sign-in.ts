// Signing in and out through Neon Auth, for listed mailboxes only.
import { allowedUser, hasSession, isChallenge, listed, neon, normalizeEmail, requestCookies } from "./auth";
import { body, json, open } from "./http";
import { originFor, securityHeaders } from "./site";
import { members } from "./auth";

const ready = () => !!process.env.NEON_AUTH_URL && members().size > 0;
const redirect = (location: string, cookies: string[] = []) => {
  const response = new Response(null, { status: 303, headers: { ...securityHeaders, location } });
  for (const cookie of cookies) response.headers.append("set-cookie", cookie);
  return response;
};
const originOf = (request: Request) => originFor(request.headers.get("host"));

/** Sends a sign-in code, or checks one. */
export const emailCode = (verify: boolean) =>
  open(async (request) => {
    if (!ready()) return json(503);
    const input = await body(request);
    if (!input) return json(413);
    const email = normalizeEmail(input.email);
    if (!email) return json(400);
    if (!listed(email)) return json(403);
    const { otp } = input;
    if (verify && (typeof otp !== "string" || !/^\d{6}$/.test(otp))) return json(400);
    const { auth, cookies } = neon(request.headers);
    if (!verify) {
      const { error } = await auth.emailOtp.sendVerificationOtp({ email, type: "sign-in" });
      return error ? json(error.status === 429 ? 429 : 400) : json(200, { ok: true });
    }
    const { data, error } = await auth.signIn.emailOtp({ email, otp });
    if (error) return json(error.status === 429 ? 429 : 400);
    if (!allowedUser(data?.user) || normalizeEmail(data?.user.email) !== email || !hasSession(cookies))
      return json(403);
    return json(200, { ok: true }, cookies);
  });

/** Starts Google or GitHub sign-in: answers with Neon's address to go to. */
export const startSocial = open(async (request) => {
  if (!ready()) return json(503);
  const input = await body(request);
  if (!input) return json(413);
  const { provider } = input;
  if (!["google", "github"].includes(provider)) return json(400);
  // Who they are is only known, and checked, when they come back (finishSocial).
  const { auth, cookies } = neon(request.headers);
  const callbackURL = originOf(request) + "/auth/callback";
  const { data, error } = await auth.signIn.social({
    provider,
    callbackURL,
    errorCallbackURL: callbackURL,
    disableRedirect: true,
  });
  if (error || !data?.url) return json(error?.status === 429 ? 429 : 503);
  const target = new URL(data.url);
  const init = new URL(process.env.NEON_AUTH_URL + "/sign-in/social/init");
  if (
    target.origin !== init.origin ||
    target.pathname !== init.pathname ||
    target.username ||
    target.password ||
    !target.searchParams.get("token") ||
    !cookies.some(isChallenge)
  )
    return json(503);
  return json(200, { url: target.href }, cookies.filter(isChallenge));
});

/** Where Google or GitHub sign-in comes back to. */
export async function finishSocial(request: Request) {
  const failed = (why = "oauth") => redirect("/auth/login?error=" + why);
  try {
    if (!ready()) return json(503);
    const params = new URL(request.url).searchParams;
    const verifiers = params.getAll("neon_auth_session_verifier");
    if (
      params.has("error") ||
      verifiers.length !== 1 ||
      !verifiers[0] ||
      verifiers[0].length > 4096 ||
      !requestCookies(request.headers).some(isChallenge)
    )
      return failed();
    const { auth, cookies } = neon(request.headers, { only: isChallenge });
    const { data, error } = await auth.getSession({
      query: { disableCookieCache: "true", neon_auth_session_verifier: verifiers[0] } as any,
    });
    // Someone Neon knows and we don't. No session is handed on.
    if (!error && data?.user && !allowedUser(data.user)) return failed("unlisted");
    if (error || !data?.user || !hasSession(cookies)) return failed();
    return redirect("/", cookies);
  } catch {
    return failed();
  }
}
