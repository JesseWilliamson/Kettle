// The home page: what Learnbetter is, in words and with the app's own parts. Its
// words can be read before any script has run; what works on it loads as one gets
// there. The lesson at the top is a picture of the app (tests/pictures).
import type { ReactNode } from "react";
import type { Metadata } from "next";
import { cn } from "cn";
import { FrontTheme } from "@/components/auth/front";
import { Privacy } from "@/components/auth/privacy";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { otherModels, siteOrigin } from "@/lib/server/site";
import { Day } from "./day";
import { Forgetting } from "./forgetting";
import graph from "./graph/graph.json";
import { Graph } from "./near";
import { Outline } from "./outline";
import narrowDark from "./pictures/lesson-narrow-dark.webp";
import narrowLight from "./pictures/lesson-narrow-light.webp";
import wideDark from "./pictures/lesson-wide-dark.webp";
import wideLight from "./pictures/lesson-wide-light.webp";
import { chain } from "./statements";
import { Tex } from "./tex";
import { TryIt } from "./try-it";
import { TwoGraphs } from "./two-graphs";
import "./home.css";

const NAME = "Learnbetter";
const title = "An AI teacher that finds the lemma you are missing";
const description = "Learnbetter is for learning mathematics. It asks until it sees where your reasoning gives out, teaches from there, and brings back what you are about to forget.";

export function homeMetadata(): Metadata {
  const origin = siteOrigin();
  return {
    title: `${NAME} · ${title}`,
    description,
    metadataBase: origin ? new URL(origin) : null,
    alternates: { canonical: "/" },
    openGraph: { type: "website", siteName: NAME, url: "/", title: `${NAME} · ${title}`, description, images: [{ url: "/images/home.png", width: 1200, height: 630, alt: `${NAME}. ${title}.` }] },
    twitter: { card: "summary_large_image" },
  };
}

const number = (n: number) => n.toLocaleString("en");
const names = new Map(chain.map(({ key }, i) => [key, graph.ideas[graph.chain[i]][0] as string]));

const studies: { found: string; by: string; url: string }[] = [
  {
    found: "Once students had a foreign word right, reading it again did nothing for what they knew a week later. Being asked for it again did a great deal.",
    by: "Karpicke and Roediger, 2008",
    url: "https://doi.org/10.1126/science.1152408",
  },
  {
    found: "Practice spread out beats the same practice in one go, and the longer it has to last, the longer the best gap. This is from 317 experiments.",
    by: "Cepeda and others, 2006",
    url: "https://doi.org/10.1037/0033-2909.132.3.354",
  },
  {
    found: "People who tried a question, failed, and were then told the answer kept it better than those who were told at once.",
    by: "Kornell, Hays and Bjork, 2009",
    url: "https://doi.org/10.1037/a0015729",
  },
  {
    found: "The mistakes that people had been surest of were the likeliest to be put right later. The authors had expected the opposite.",
    by: "Butterfield and Metcalfe, 2001",
    url: "https://doi.org/10.1037/0278-7393.27.6.1491",
  },
];

const section = "home-wide pt-(--apart)";
const Words = ({ title, children, className }: { title: string; children: ReactNode; className?: string }) => (
  <div className={className}>
    <h2>{title}</h2>
    <div className="home-text mt-[1.1em]">{children}</div>
  </div>
);

/** `account` is set for someone who is signed in. */
export function Home({ nonce, account }: { nonce?: string; account?: string }) {
  const enter = (variant: "default" | "outline", className?: string) => (
    <Button variant={variant} className={className} asChild>
      {account ? <a href="/">Open {NAME}</a> : <a href="/auth/login">Sign in</a>}
    </Button>
  );
  const picture = (theme: "dark" | "light", wide: { src: string }, narrow: { src: string }) => (
    <picture className={theme + "-only"}>
      <source media="(max-width: 639px)" srcSet={narrow.src} width={narrowDark.width} height={narrowDark.height} />
      <img src={wide.src} width={wideDark.width} height={wideDark.height} loading="lazy" alt={lesson} />
    </picture>
  );
  return (
    <div className="home">
      {/* The picture at the top waits for the theme. The browser can already fetch the one it will be. */}
      {([["dark", wideDark, narrowDark], ["light", wideLight, narrowLight]] as const).flatMap(([theme, wide, narrow]) => [
        <link key={theme} rel="preload" as="image" href={wide.src} media={`(prefers-color-scheme: ${theme}) and (min-width: 640px)`} />,
        <link key={theme + " narrow"} rel="preload" as="image" href={narrow.src} media={`(prefers-color-scheme: ${theme}) and (max-width: 639px)`} />,
      ])}
      <FrontTheme nonce={nonce} account={account} />
      <header className="home-wide flex h-[72px] items-center justify-between gap-4 max-sm:h-16">
        <p className="flex items-center gap-2.5 text-[17px] font-semibold">
          <Logo /> {NAME}
        </p>
        <div className="flex items-center gap-4">
          {!account && <p className="whitespace-nowrap text-muted-foreground max-[370px]:hidden">Invite-only</p>}
          {enter("outline")}
        </div>
      </header>
      <main>
        <section className="home-wide grid grid-cols-[minmax(0,4.4fr)_minmax(0,7.6fr)] gap-x-[clamp(32px,4.6vw,100px)] pt-[clamp(20px,2.6vw,56px)] max-desk:grid-cols-1 max-desk:gap-y-11">
          <div className="desk:pt-[clamp(0px,2.4vw,56px)]">
            <h1>{title}</h1>
            <div className="home-text mt-[1.7em]">
              <p>{NAME} is for learning mathematics. Tell it what you want to understand. It asks until it sees where your reasoning gives out, and teaches from there.</p>
              <p>Then it brings back what you are about to forget.</p>
            </div>
            <p className="mt-[clamp(26px,2.4vw,44px)] flex items-center gap-4 text-[15px] text-muted-foreground">
              {enter("default", "h-10 px-5 text-[15px] pointer-coarse:h-11")}
              {!account && "Invite-only for now"}
            </p>
          </div>
          <figure>
            <div className="home-app">
              {picture("dark", wideDark, narrowDark)}
              {picture("light", wideLight, narrowLight)}
            </div>
            <figcaption className="mt-3.5 text-[13.5px] text-faint">The app, partway through a lesson. What the teacher says on this page was written beforehand.</figcaption>
          </figure>
        </section>

        <section className={cn(section, "grid grid-cols-[minmax(0,4.4fr)_minmax(0,7.6fr)] gap-x-[clamp(32px,4.6vw,100px)] gap-y-12 max-desk:grid-cols-1")}>
          <Words title="Your notes know more analysis than you do">
            <p>A second brain holds what you put into it. That says little about the first one. You can link two hundred notes on measure theory and still not be able to prove Fatou’s lemma.</p>
            <p>What you know is what you can bring back and use. Getting there takes effort, and software can’t take it off you. It can see to it that the effort goes where it counts: to the step you are missing, to what you were sure of and had wrong, to what is about to go.</p>
          </Words>
          <TwoGraphs />
        </section>

        <section className={cn(section, "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-[clamp(32px,7vw,150px)] gap-y-12 max-desk:grid-cols-1")}>
          <Words title="It asks before it explains">
            <p>“Does that make sense?” has only one answer, so {NAME} doesn’t ask it. It asks something you can get wrong, how you got there, and how sure you are.</p>
            <p>If you were wrong and sure, it shows you a case where your idea breaks. If you were unsure, it picks up your reasoning where it went off. If you were right for the wrong reason, it says so.</p>
            <p>And if the gap is further down, it goes further down, to something you do know, and builds up from there.</p>
          </Words>
          <div>
            <TryIt>
              <Outline />
            </TryIt>
            <p className="mt-3.5 text-[13.5px] text-faint">The app’s own card, without the box for your reasoning.</p>
          </div>
        </section>

        <section className={section}>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-[clamp(32px,7vw,150px)] gap-y-6 max-desk:grid-cols-1">
            <h2>Everything rests on something</h2>
            <div className="home-text">
              <p>
                Here are {number(graph.ideas.length)} ideas of mathematics and what each of them rests on. The line is one way down, from the convergence of gradient descent to the empty set. Most ideas rest on several others, and the line follows
                one.
              </p>
              <p>In the app the graph is your own. It starts empty and grows from your answers: with what you have shown you know, and with what turned out to be missing.</p>
            </div>
          </div>
          <div className="mt-[clamp(28px,3.4vw,64px)]">
            <Graph />
          </div>
          <details className="mt-8 text-[15px]">
            <summary className="w-fit cursor-pointer rounded-sm text-muted-foreground hover:text-foreground">The line as a list</summary>
            <ol className="home-chain mt-6 grid gap-x-16 gap-y-7 leading-[1.6] sm:columns-2 sm:block sm:*:mb-7 sm:*:break-inside-avoid">
              {chain.map(({ key, says, on }) => (
                <li key={key}>
                  <strong className="block font-[550]">{names.get(key)}</strong>
                  <Tex>{says}</Tex>{" "}
                  <span className="text-muted-foreground">
                    <Tex>{on}</Tex>
                  </span>
                </li>
              ))}
            </ol>
          </details>
        </section>

        <section className={section}>
          <div className="grid grid-cols-[minmax(0,4.4fr)_minmax(0,7.6fr)] gap-x-[clamp(32px,4.6vw,100px)] gap-y-12 max-desk:grid-cols-1">
            <div>
              <Words title="You will forget it, so it asks again">
                <p>What you don’t use fades, and its dot in your graph fades with it. Each day has a review: the ideas you are least sure to still have, ten at most. What went well is left alone for longer.</p>
                <p>When the ring closes, that was it for the day.</p>
              </Words>
              <div className="mt-9">
                <Day />
              </div>
            </div>
            <figure>
              <Forgetting />
              <figcaption className="mt-3 max-w-[62ch] text-[13.5px] leading-[1.55] text-pretty text-faint">
                The chance that you still have an idea, answered rightly each time, as the app works it out with FSRS-7. That model was fitted to flashcards, and a theorem is not a flashcard, so the app uses it to choose what to ask first.
              </figcaption>
            </figure>
          </div>
          <ul className="mt-[clamp(56px,6vw,120px)] grid grid-cols-4 gap-x-[clamp(24px,3vw,64px)] gap-y-10 max-desk:grid-cols-2 max-sm:grid-cols-1">
            {studies.map(({ found, by, url }) => (
              <li key={url} className="flex flex-col gap-3 border-t pt-4 text-[clamp(15px,0.3vw+11px,17.5px)] leading-[1.55] text-pretty">
                {found}
                <a href={url} className="mt-auto text-[14px] text-muted-foreground underline decoration-input underline-offset-[3px] hover:decoration-current">
                  {by}
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-[13.5px] text-faint">These were words and facts, not proofs. Proofs are harder to get into a laboratory.</p>
        </section>

        <section className={cn(section, "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-[clamp(32px,7vw,150px)] gap-y-10 pb-[calc(var(--apart)*0.8)] max-desk:grid-cols-1")}>
          <div>
            <h2>{account ? "You are signed in" : `${NAME} is invite-only`}</h2>
            <div className="home-text mt-[1.1em]">
              {!account && <p>If you have been added, sign in with the email address, Google or GitHub account you were added with.</p>}
              <p>{enter("default", "h-10 px-5 text-[15px] pointer-coarse:h-11")}</p>
            </div>
          </div>
          <p className="home-text text-muted-foreground">
            The teacher sketches, plots, and shares a whiteboard with you. You can answer with a drawing or out loud, bring your notes as Markdown, text or PDF, and choose the model
            {otherModels() ? ": Claude, Kimi or GPT" : " that teaches"}.
          </p>
        </section>
      </main>
      <footer className="home-wide">
        <div className="flex items-center justify-between gap-4 border-t pt-6 pb-8 text-[13px] text-faint">
          <p>{NAME}</p>
          <Privacy others={otherModels()}/>
        </div>
      </footer>
    </div>
  );
}

const lesson =
  "A lesson called Why gradient descent converges, at the descent lemma, the fourth of seven steps. The teacher has just derived f(y) ≤ f(x) + ∇f(x)·(y − x) + (L/2)‖y − x‖², has sketched f under the parabola that touches it at x, and asks for which step sizes η the lemma promises that f goes down. The answer chosen is η ≤ 1/L and no others, 70 % sure, with the reasoning: The bound is lowest at 1/L, so beyond that f goes up again?";
