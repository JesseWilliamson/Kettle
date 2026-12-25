"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

const post = (path: string, body: object) =>
  fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
  });

const focus = "focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[#ff8965]";
const wide = cn(
  "h-12 w-full rounded-[10px] px-[15px] text-[15px] font-[550] tracking-[-.015em] transition-[background-color,border-color,transform] duration-[180ms] active:not-disabled:translate-y-px disabled:pointer-events-auto disabled:cursor-progress disabled:opacity-60",
  focus,
);
const primary = "bg-[#f6f4ef] text-[#1c1b1b] hover:bg-[#e7e2db]";
const social =
  "mb-[11px] gap-[11px] border border-[#414144] bg-[#131314] font-medium text-[#f5f4f3] hover:border-[#838387] hover:bg-[#e7e2db] hover:text-[#f5f4f3]";
const quiet = "bg-transparent font-[550] text-[#b9b7b6] hover:bg-transparent hover:text-[#f6f4ef]";
const field = cn(
  "mt-2 mb-[15px] block h-12 rounded-[10px] border-[#474749] bg-[#1a1a1c] px-[15px] py-px text-base font-normal shadow-none transition-[background-color,border-color] duration-[180ms] placeholder:text-sm placeholder:text-[#88878a] read-only:text-[#b9b7b6] focus:border-[#d3d3d3] focus-visible:border-[#d3d3d3] md:text-base dark:bg-[#1a1a1c]",
  focus,
);

export function SignInForm({ failed }: { failed?: boolean }) {
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(
    failed ? "Sign-in didn’t finish. Try again or use an email code." : "",
  );
  const emailBox = useRef<HTMLInputElement>(null);
  const codeBox = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (failed) history.replaceState(null, "", location.pathname);
    // Coming back from Google or GitHub with the browser's Back button.
    const back = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setBusy(false);
      setStatus("");
    };
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, [failed]);
  useEffect(() => {
    if (step === "code") codeBox.current?.focus();
  }, [step]);

  async function continueWith(provider: "google" | "github") {
    if (!emailBox.current?.reportValidity()) return;
    setBusy(true);
    setStatus("Opening sign-in…");
    try {
      const response = await post("/auth/social", { provider, email: email.trim() });
      if (response.status === 403) {
        setBusy(false);
        setStatus("Sign-in is limited to approved accounts.");
        return;
      }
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
      if (verify) return location.replace("/");
      setStep("code");
      setStatus("");
    } catch (e) {
      setStatus((e as Error).message);
    }
    setBusy(false);
  }

  return (
    <div className="w-full max-w-[382px] max-[820px]:max-w-none">
      <h1 id="title" className="text-[clamp(30px,2.65vw,40px)] leading-[1.2] font-[570] tracking-[-.055em]">
        {step === "email" ? "Welcome to Fillament" : "Check your email"}
      </h1>
      {step === "email" && (
        <p className="mt-[9px] mb-[29px] text-sm/[1.55] text-[#b9b7b6] max-[820px]:mb-[23px]">
          This workspace is private. Enter your approved email address to sign in.
        </p>
      )}
      <label className="block text-[13px] font-medium">
        Email address
        <Input
          ref={emailBox}
          form="sign-in"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          maxLength={254}
          required
          className={field}
          value={email}
          disabled={busy}
          readOnly={step === "code"}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      {step === "email" ? (
        <>
          <Button className={cn(wide, social)} disabled={busy} onClick={() => continueWith("google")}>
            <img alt="" src="/images/google.png" className="-m-2.5 size-10 max-w-none [clip-path:circle(10px)]" />
            Continue with Google
          </Button>
          <Button className={cn(wide, social)} disabled={busy} onClick={() => continueWith("github")}>
            <svg className="size-5 fill-current" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656" />
            </svg>
            Continue with GitHub
          </Button>
          <div className="my-6 flex items-center gap-4 text-[13px] text-[#a6a4a4] before:h-px before:flex-1 before:bg-[#38383a] after:h-px after:flex-1 after:bg-[#38383a]">
            or use a code
          </div>
        </>
      ) : (
        <p className="mb-4 text-sm/[1.55] text-[#b9b7b6]">Enter the six-digit code sent to your email.</p>
      )}
      <form
        id="sign-in"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {step === "code" && (
          <label className="block text-[13px] font-medium">
            Verification code
            <Input
              ref={codeBox}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              pattern="[0-9]{6}"
              required
              className={cn(field, "tracking-[.33em] tabular-nums")}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
        )}
        <Button
          type="submit"
          disabled={busy}
          className={cn(wide, primary, "gap-[9px] after:font-[system-ui] after:text-[21px] after:leading-none after:font-[550] after:content-['→']")}
        >
          {step === "email" ? "Send code" : "Continue"}
        </Button>
        {step === "code" && (
          <Button
            type="button"
            disabled={busy}
            className={cn(wide, quiet, "mt-2 p-0 text-[13px]")}
            onClick={() => location.reload()}
          >
            Change email or request a new code
          </Button>
        )}
      </form>
      <div role="status" className="text-sm/[1.55] text-[#ffbb9e] not-empty:mt-4">
        {status}
      </div>
      <footer className="mt-[29px] border-t border-[#38383a] pt-5 text-[13px]/[1.55] text-[#aaa9aa]">
        <p className="text-pretty">
          On a shared computer, use a private window. Sign out and close the window when you finish.
        </p>
        <Privacy />
      </footer>
    </div>
  );
}

const Privacy = () => (
  <Dialog>
    <DialogTrigger asChild>
      <Button
        className={cn(
          quiet,
          focus,
          "mt-2 h-auto p-0 text-[13px] leading-[1.55] tracking-[-.015em] underline underline-offset-3",
        )}
      >
        Privacy and storage
      </Button>
    </DialogTrigger>
    <DialogContent
      showCloseButton={false}
      className="block w-[min(440px,91vw)] max-w-none rounded-2xl border-[#38383a] bg-[#212123] p-7 text-[15px]/[1.55] text-[#f6f4ef] [font-feature-settings:normal] sm:max-w-none"
    >
      <DialogTitle className="mb-5 text-[22px] leading-[1.55] font-bold tracking-[-.035em]">
        Privacy and storage
      </DialogTitle>
      <DialogDescription asChild>
        <div className="grid gap-3.5 text-sm/[1.55] text-[#d1cfcf]">
          <p>
            Fillament uses Neon Auth for sign-in. Your account identifies your notebook. Synced notes are encrypted in
            the browser before upload to Amazon S3.
          </p>
          <p>
            Signing out can leave notes and recovery copies in this browser. Save or sync your work before closing a
            private window, as closing it can discard unsynced changes.
          </p>
          <p>
            ChatGPT opens separately. Fillament does not send your notes automatically. Text you copy can stay on the
            computer’s clipboard.
          </p>
        </div>
      </DialogDescription>
      <DialogClose asChild>
        <Button className={cn(wide, primary, "mt-6")}>Close</Button>
      </DialogClose>
    </DialogContent>
  </Dialog>
);
