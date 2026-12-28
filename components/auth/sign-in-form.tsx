"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { connectPath, type ConnectRequest } from "@/lib/schema/desktop-link";
import { Privacy } from "./privacy";

const post = (path: string, body: object) =>
  fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
  });

/** Bigger under a finger, and iOS zooms in on smaller type than 16 px. */
const wide = "h-10 w-full pointer-coarse:h-11";
const field = "h-10 bg-raised pointer-coarse:h-11 pointer-coarse:text-base";
const label = "mb-2 block text-[13px] font-semibold";

type Props = {
  /** Why Google or GitHub sent them back. */
  failed?: string | string[];
  /** For the text on privacy. */
  others: boolean;
  /** The computer to connect once they are signed in. */
  connect?: ConnectRequest;
};
export function SignInForm({ failed, others, connect }: Props) {
  const here = connect ? connectPath(connect) : "/auth/login";
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(
    failed === "unlisted" ? "That account isn’t on the list. Use the one you were added with." : failed ? "Sign-in didn’t finish. Use the account you were added with, or an email code." : "",
  );
  const codeBox = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (failed) history.replaceState(null, "", here);
    // Coming back from Google or GitHub with the browser's Back button.
    const back = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setBusy(false);
      setStatus("");
    };
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, [failed, here]);
  useEffect(() => {
    if (step === "code") codeBox.current?.focus();
  }, [step]);

  async function continueWith(provider: "google" | "github") {
    setBusy(true);
    setStatus("Opening sign-in…");
    try {
      const response = await post("/auth/social", { provider, connect });
      if (!response.ok) throw Error();
      location.assign((await response.json()).url);
    } catch {
      setBusy(false);
      setStatus("Could not start sign-in. Try again or use an email code.");
    }
  }
  async function submit() {
    const verify = step === "code";
    setBusy(true);
    setStatus(verify ? "Checking code…" : "Sending code…");
    try {
      const response = await post(verify ? "/auth/verify" : "/auth/code", {
        email: email.trim(),
        otp: code,
      });
      if (!response.ok)
        throw Error(
          response.status === 403
            ? "Sign-in is limited to approved accounts."
            : response.status === 429
              ? "Please wait before trying again."
              : verify
                ? "Check the code or request a new one."
                : "Could not send a code. Try again later.",
        );
      if (verify) return location.replace(connect ? here : "/");
      setStep("code");
      setStatus("");
    } catch (e) {
      setStatus((e as Error).message);
    }
    setBusy(false);
  }

  /** Under the field, where someone is looking, on a phone too with its keyboard open. */
  const says = (
    <p role="status" className={busy ? undefined : "text-danger"}>
      {status}
    </p>
  );
  return (
    <>
      <main className="flex flex-1 flex-col items-center px-4 pt-[clamp(20px,14dvh,150px)] pb-10">
        <h1 className="flex items-center justify-center gap-3.5 font-serif text-[40px] leading-[1.1] font-normal tracking-[-0.02em] max-sm:gap-2.5 max-sm:text-[clamp(26px,8.2vw,31px)]">
          <Logo className="size-[34px] max-sm:size-7" />
          {step === "code" ? "Check your email" : connect ? "Sign in to connect" : "Welcome to Learnbetter"}
        </h1>
        <p className="mt-4 max-w-[40ch] text-center text-[15px] leading-[1.55] text-balance wrap-anywhere text-muted-foreground">
          {step === "email"
            ? connect
              ? "The desktop app can use your account once you have signed in here. Use the email address, Google or GitHub account you were added with."
              : "It is invite-only for now. Use the email address, Google or GitHub account you were added with."
            : `Enter the six-digit code sent to ${email.trim()}.`}
        </p>
        <form
          className="mt-9 w-[min(360px,100%)]"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {step === "email" ? (
            <>
              <label htmlFor="email" className={label}>
                Email address
              </label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                maxLength={254}
                required
                className={field}
                value={email}
                disabled={busy}
                onChange={(e) => setEmail(e.target.value)}
              />
              {/* As tall without a word, so the buttons stay where they are. */}
              <div className="mt-2 mb-3 min-h-[1lh] text-[13px] leading-[1.45] text-pretty text-muted-foreground">{says}</div>
              <Button type="submit" disabled={busy} className={wide}>
                Email me a code
              </Button>
              <div className="my-5 flex items-center gap-3 text-[13px] text-faint before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
                or
              </div>
              <div className="grid gap-2.5">
                <Button type="button" variant="outline" className={wide} disabled={busy} onClick={() => continueWith("google")}>
                  <img alt="" src="/images/google.png" className="size-[18px]" />
                  Continue with Google
                </Button>
                <Button type="button" variant="outline" className={wide} disabled={busy} onClick={() => continueWith("github")}>
                  <svg className="size-[18px] fill-current" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656" />
                  </svg>
                  Continue with GitHub
                </Button>
              </div>
            </>
          ) : (
            <>
              <label htmlFor="code" className={label}>
                Verification code
              </label>
              <Input
                ref={codeBox}
                id="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                pattern="[0-9]{6}"
                required
                className={cn(field, "h-12 text-[22px] tracking-[.4em] tabular-nums pointer-coarse:h-12 pointer-coarse:text-[22px]")}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <div className="mt-2 mb-3.5 min-h-[1lh] text-[13px] leading-[1.45] text-muted-foreground">{says}</div>
              <Button type="submit" disabled={busy} className={wide}>
                Continue
              </Button>
              <Button type="button" variant="ghost" disabled={busy} className={cn(wide, "mt-2")} onClick={() => location.reload()}>
                Change email or request a new code
              </Button>
            </>
          )}
        </form>
      </main>
      <footer className="px-6 pb-6 text-center text-[13px] leading-[1.55] text-faint">
        <p className="text-balance">On a shared computer, use a private window. Sign out and close the window when you finish.</p>
        <Privacy others={others} className="mt-1.5" />
      </footer>
    </>
  );
}
