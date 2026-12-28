// The page the desktop app opens in the system's browser, for someone who is signed in.
import { Button } from "@/components/ui/button";
import type { ConnectRequest } from "@/lib/schema/desktop-link";
import { ConnectForm } from "./connect-form";
import { FrontHeader, FrontTheme } from "./front";

/** `asked`: undefined when the address isn't one that the app makes. */
export const Connect = ({ asked, who, nonce }: { asked?: ConnectRequest; who?: { account: string; email: string }; nonce?: string }) => (
  <div className="flex min-h-dvh flex-col">
    <FrontTheme nonce={nonce} account={who?.account} />
    <FrontHeader>
      {who && (
        <Button variant="ghost" className="-mr-3.5" asChild>
          <a href="/">Open Learnbetter</a>
        </Button>
      )}
    </FrontHeader>
    <main className="flex flex-1 flex-col items-center px-4 pt-[clamp(20px,14dvh,150px)] pb-10">
      <h1 className="text-center font-serif text-[40px] leading-[1.1] font-normal tracking-[-0.02em] text-balance max-sm:text-[clamp(26px,8.2vw,31px)]">
        {asked && who ? "Connect the desktop app?" : "This link doesn’t work"}
      </h1>
      {asked && who ? (
        <ConnectForm asked={asked} who={who} />
      ) : (
        <p className="mt-4 max-w-[44ch] text-center text-[15px] leading-[1.55] text-balance text-muted-foreground">
          It isn’t complete. Go back to the Learnbetter app on your computer and choose “Sign in” again.
        </p>
      )}
    </main>
  </div>
);
