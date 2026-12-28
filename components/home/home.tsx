// The home page: what Learnbetter is, shown with its own parts. Its words can be
// read before any script has run; what works on it loads as one gets there.
import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "cn";
import { FrontHeader, frontMetadata, FrontTheme, frontWidth } from "@/components/auth/front";
import { Privacy } from "@/components/auth/privacy";
import { Button } from "@/components/ui/button";
import { bandOf, bands } from "@/lib/graph-data";
import { otherModels } from "@/lib/server/site";
import type { Case } from "./answer";
import { figures, type Drawing } from "./figures";
import { COIN, list, recall } from "./ideas";
import { Ideas, Rolling, Sketched, YourIdea, Yours } from "./live";
import { Outline } from "./outline";
import { Pathway } from "./pathway";
import { TryIt } from "./try-it";
import "./home.css";

const section = cn(frontWidth, "py-20 max-desk:py-13");
/** Words on the left, what they are about on the right. */
const split = "grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-x-20 max-desk:grid-cols-1 max-desk:gap-y-9";
/** Where more words follow: on a phone they come after what they are about. */
const aside = "desk:grid-rows-[auto_1fr]";
const beside = "min-w-0 desk:col-start-2 desk:row-span-2 desk:row-start-1";
const text = "text-[16px] leading-[1.6] text-pretty text-muted-foreground";

const Title = ({ children }: { children: ReactNode }) => (
  <h2 className="font-serif text-[36px] leading-[1.12] font-normal tracking-[-0.02em] text-balance max-sm:text-[30px]">{children}</h2>
);
const Words = ({ title, children }: { title: ReactNode; children: ReactNode }) => (
  <div>
    <Title>{title}</Title>
    <div className={cn(text, "mt-5 grid max-w-[56ch] gap-4")}>{children}</div>
  </div>
);
const More = ({ title, className, children }: { title: string; className?: string; children: ReactNode }) => (
  <details className={cn("group/more", className)}>
    <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-sm text-[15px] font-[550] text-foreground pointer-coarse:py-2 [&::-webkit-details-marker]:hidden">
      {title}
      <ChevronDown aria-hidden="true" className="size-4 text-faint transition-[rotate] duration-160 group-open/more:rotate-180" />
    </summary>
    <div className="mt-2.5">{children}</div>
  </details>
);
/** A place for a sketch. Where scripts are off, its words stand there and take no more room than they need. */
const Sketch = ({ drawing: { alt, ...pictures }, className, ...how }: { drawing: Drawing; className: string; most?: number; left?: boolean }) => (
  <div role="img" aria-label={alt} className={cn("relative noscript:aspect-auto! noscript:h-auto!", className)}>
    <p className={cn(text, "hidden noscript:block")}>{alt}</p>
    <Sketched {...pictures} {...how} />
  </div>
);

const cases: [title: string, what: string, when?: Case][] = [
  ["Wrong, and sure", "The teacher slows down. It names the idea behind your answer, says what makes it tempting, and shows a case where it breaks. Later, a different question checks it again.", "misconceived"],
  ["Wrong, and unsure", "It picks up your reasoning where it went off, and teaches from there.", "wrong"],
  ["Right, but unsure", "It tells you that you were right, and why, so that next time you trust it.", "doubted"],
  ["Right, for the wrong reason", "It says so, because that reasoning will let you down on the next question."],
  ["Right, and sure", "A word to say so, and on to something harder.", "right"],
  ["“I don’t know”", "That counts as an answer. It finds out what you do know and goes on from there, in smaller steps.", "unknown"],
];
const others: [title: string, what: string][] = [
  ["Draw your answer", "There is a pad beside the answer box. The teacher looks at what you drew, line by line."],
  ["Say it", "Dictate an answer, or have the whole lesson out loud. You can interrupt."],
  ["Bring your notes", "Write them in Learnbetter, or import Markdown and text files. What they say goes into your graph, marked as not tested yet. Their claims are checked, and what looks wrong is pointed out with the reason. Your words are never changed for you."],
];
const models = () =>
  otherModels() ? "Claude, Kimi or GPT, and how hard it thinks before it answers. You can change both in the middle of a chat." : "Which Claude model answers, and how hard it thinks first. You can change both in the middle of a chat.";

export const homeMetadata = () =>
  frontMetadata("/", "Learnbetter · An AI teacher that asks before it explains", "Tell Learnbetter what you want to learn. It asks you a question, reads your answer and how sure you were, and teaches from there.");

/** `account` is set for someone who is signed in. */
export async function Home({ nonce, account }: { nonce?: string; account?: string }) {
  const { coins, sheet, rolling } = await figures();
  const enter = (variant: "default" | "outline") => (
    <Button variant={variant} asChild>
      {account ? <a href="/">Open Learnbetter</a> : <a href="/auth/login">Sign in</a>}
    </Button>
  );
  return (
    <>
      <FrontTheme nonce={nonce} account={account} />
      <FrontHeader home>
        <div className="flex items-center gap-4">
          {!account && (
            <p className="text-muted-foreground">
              Invite-only<span className="max-sm:hidden"> for now</span>
            </p>
          )}
          {enter("outline")}
        </div>
      </FrontHeader>
      <main>
        <section className={cn(frontWidth, "grid grid-cols-[minmax(0,1fr)_minmax(0,560px)] gap-x-16 pt-10 pb-20 max-desk:grid-cols-1 max-sm:pt-5")}>
          <div>
            <h1 className="font-serif text-[58px] leading-[1.04] font-normal tracking-[-0.03em] text-balance max-sm:text-[clamp(34px,10.4vw,42px)]">An AI teacher that asks before it explains</h1>
            <p className="mt-6 max-w-[44ch] text-[17px] leading-[1.55] text-pretty text-muted-foreground max-sm:mt-5 max-sm:text-[16px]">
              Tell Learnbetter what you want to learn. It asks you a question about it, reads your answer and how sure you were, and teaches from there. An explanation sticks better once you have
              committed to an answer. Try it:
            </p>
            <Sketch drawing={coins} most={0.95} left className="mt-7 h-[330px] max-desk:mt-5 max-desk:mb-6 max-desk:h-[210px]" />
          </div>
          <div>
            <TryIt>
              <Outline />
            </TryIt>
            <p className="mt-4 text-[13px] leading-normal text-pretty text-faint">
              This is the card the app uses, without the box for your reasoning. In a lesson the teacher writes its replies for you. The ones here were written beforehand.
            </p>
            <p className="mt-2 hidden text-[13px] leading-normal text-faint noscript:block">The parts of this page that work need JavaScript, which is off in this browser.</p>
          </div>
        </section>

        <section id="roll" className={cn(section, split, aside)}>
          <Words title="Roll it and see">
            <p>When something is easier to move than to describe, the teacher makes a diagram of it. Drag the blue coin round the other, or press play.</p>
          </Words>
          <div className={cn("home-room", beside)}>
            <i className="diagram noscript:hidden" aria-hidden="true" />
            <p className={cn(text, "hidden noscript:block")}>{rolling.diagram.alt}</p>
            <Rolling data={rolling} />
          </div>
          <div className={cn(text, "grid max-w-[56ch] content-start gap-4 desk:mt-4")}>
            <p>Stop a quarter of the way. The coin has rolled along a quarter of the edge, and yet its arrow has made half a turn.</p>
            <More title="Where does the other turn come from?">
              Slide the coin round instead, always with the same point touching. It never rolls, and still it has turned once by the time it is back, just from going round. Rolling along an edge as long as
              its own adds the other one.
            </More>
            <p>When you write next, the teacher can see how you left the diagram.</p>
          </div>
        </section>

        <section className={cn(section, split)}>
          <Words title="The most useful answer is a wrong one you were sure of">
            <p>Right or wrong says little by itself. Together with how sure you were and how you got there, it says what should come next.</p>
            <p>When you only want a fact, Learnbetter just answers. If you would rather not be asked, say so.</p>
          </Words>
          <dl className="grid">
            {cases.map(([title, what, when]) => (
              <Row key={title} title={title} mark={when && <Yours when={when} />}>
                {what}
              </Row>
            ))}
          </dl>
        </section>

        <section className={section}>
          <div className={split}>
            <Title>Some things are quicker to draw</Title>
            <p className={cn(text, "max-w-[56ch]")}>
              In the middle of an explanation, the teacher may stop and sketch. It writes down what goes where, and the app draws it. <span className="noscript:hidden">These were drawn just now, in your browser.</span>
            </p>
          </div>
          <div className="mt-14 grid grid-cols-2 gap-x-16 gap-y-20 max-desk:mt-10 max-sm:grid-cols-1 max-sm:gap-y-12 sm:max-desk:gap-x-8 sm:max-desk:gap-y-14">
            {sheet.map(({ asks, answer, ...drawing }) => (
              <figure key={asks}>
                <Sketch drawing={drawing} most={1.15} className="aspect-[3/2] max-sm:aspect-[4/3]" />
                <figcaption className="mt-5 text-[16px] leading-[1.55] text-pretty">
                  <strong className="block font-[550]">{asks}</strong>
                  <span className="text-muted-foreground">{answer}</span>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>

        <section className={cn(section, split)}>
          <div>
            <Words title="Only what you show counts as known">
              <p>
                Having something explained doesn’t count, and neither does reading it. After each answer, Learnbetter works out which ideas you have shown you understand. They go into your graph, joined by
                the reasoning that leads from one to the next. What turned out to be missing goes in as well.
              </p>
              <p>The graph can show what is fading: the less likely you are to still know an idea, the fainter its dot. The teacher checks what has faded before it builds on it.</p>
              <p>
                Here are ideas from this page, as they might look in someone’s graph a few weeks on. <YourIdea />
              </p>
            </Words>
            <More title="Read them as a list" className="mt-5">
              <ul className="grid gap-2.5 text-[14.5px] leading-[1.55]">
                {list.map((n) => (
                  <li key={n.id} className={cn(!n.few && "max-sm:hidden")}>
                    {n.statement} <span className="text-faint">{n.id === COIN ? "The question at the top" : bands.find((b) => b.band === bandOf(recall[n.id]))!.label}.</span>
                  </li>
                ))}
              </ul>
            </More>
          </div>
          <div className="relative aspect-[8/7] overflow-hidden rounded-2xl border max-sm:aspect-[9/8] noscript:hidden">
            <Ideas />
          </div>
        </section>

        <section className={cn(section, split, aside)}>
          <Words title="A big subject becomes a map">
            <p>
              Ask for something large and the teacher splits it into pieces, each resting on the ones before. It finds out where you stand and starts there. A piece is done when your answers show it.
            </p>
            <p>This is an example, partway through. Choose a piece to see what it is about. If you know one already, say so, or skip it.</p>
          </Words>
          <Pathway map={cn("home-room", beside)} details="flex flex-col self-start overflow-hidden rounded-2xl border bg-raised desk:col-start-1 desk:mt-9 desk:min-h-[316px]" />
        </section>

        <section className={cn(section, split)}>
          <div>
            <Title>Type, talk, draw, or bring your notes</Title>
          </div>
          <dl className="grid">
            {others.map(([title, what]) => (
              <Row key={title} title={title}>
                {what}
              </Row>
            ))}
            <Row title="Choose who teaches">{models()}</Row>
          </dl>
        </section>

        <section className={cn(section, "pb-28")}>
          <Words title={account ? "You are signed in" : <>Learnbetter is <span className="whitespace-nowrap">invite-only</span> for now</>}>
            {!account && <p>If you have been added, sign in with the email address you were added with.</p>}
            <p>{enter("default")}</p>
          </Words>
        </section>
      </main>
      <footer className={frontWidth}>
        <div className="flex items-center justify-between gap-4 border-t pt-6 pb-8 text-[13px] text-faint">
          <p>Learnbetter</p>
          <Privacy others={otherModels()} />
        </div>
      </footer>
    </>
  );
}

const Row = ({ title, mark, children }: { title: string; mark?: ReactNode; children: ReactNode }) => (
  <div className="relative grid grid-cols-[190px_minmax(0,1fr)] gap-x-8 border-t py-4.5 first:border-t-0 first:pt-1 max-sm:grid-cols-1 max-sm:gap-y-1">
    <dt className="text-[15.5px] leading-[1.55] font-[550]">
      {title}
      {mark}
    </dt>
    <dd className="text-[15.5px] leading-[1.55] text-pretty text-muted-foreground">{children}</dd>
  </div>
);
