import { ViewHeader } from "@/components/shell/view-header";
import { Button } from "@/components/ui/button";
import { ViewLink } from "@/components/view-link";

/** The first thing in the app on one's own computer, until a model is connected. */
export default function Welcome({ leave }: { leave: () => void }) {
  return (
    <section className="flex flex-col" aria-labelledby="welcome-title">
      <ViewHeader />
      <div className="grid flex-1 place-items-center overflow-y-auto px-6 pb-20">
        <div className="max-w-[480px]">
          <svg viewBox="0 0 100 100" className="mb-6 size-12" aria-hidden="true">
            <path className="stroke-brand" transform="translate(1 3)" fill="none" strokeWidth="7.2" strokeLinejoin="round" strokeLinecap="round" d="M40.8 39.3 C30.2 -6.4 69.3 -5.6 57.2 37.5 C88.2 4 116.6 39.3 64.3 48.9 C110 77 76.6 105.5 50 60.3 C25.5 108.7 -3.9 84.2 36.6 52.5 C-13 59.4 1.1 16 40.8 39.3Z" />
          </svg>
          <h1 id="welcome-title" className="mb-3 text-[26px] leading-tight font-[650] tracking-[-0.02em]">
            Choose who teaches you
          </h1>
          <p className="mb-3 text-[15px] leading-[1.6] text-pretty">
            Learnbetter needs an AI model to talk with. Use a key of your own, a model that runs on this computer, or an agent you already have, such as Claude Code or Codex.
          </p>
          <p className="mb-6 text-[15px] leading-[1.6] text-pretty text-muted-foreground">Your chats, notes and graph are kept on this computer. There is no account.</p>
          <div className="flex flex-wrap gap-2.5">
            <Button asChild>
              <ViewLink to={{ view: "settings", section: "models" }}>Connect a model</ViewLink>
            </Button>
            <Button variant="outline" onClick={leave}>
              Look around first
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
