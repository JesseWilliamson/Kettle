"use client";

// Why the app does what it does: each rule, the research behind it, and how
// sure that is. docs/METHOD.md says the same with where in the code it happens.
import { calibration } from "@/lib/engine/memory";
import { useSettings } from "@/lib/settings";
import { useStore } from "@/lib/store";
import { Head } from "./bits";

type Rule = { rule: string; why: string; source: [name: string, url: string]; sure: string };
const parts: { title: string; rules: Rule[] }[] = [
  {
    title: "Remembering",
    rules: [
      {
        rule: "Words come back just before you’d forget them, and each time later.",
        why: "Across 48 experiments with 3,411 learners, spaced practice beat massed practice with a medium to large effect, and longer gaps did better on later tests.",
        source: ["Kim & Webb 2022", "https://ir.lib.uwo.ca/etd/8600/"],
        sure: "Pooled from many experiments",
      },
      {
        rule: "When that is gets forecast from your own answers.",
        why: "The forecast is FSRS, fitted to hundreds of millions of reviews by other people. Its sixth version predicted recall better than the older SM-2 for over 99 % of about 10,000 collections. The app uses the seventh.",
        source: ["FSRS benchmark", "https://expertium.github.io/Benchmark.html"],
        sure: "One large benchmark",
      },
      {
        rule: "A word leaves a round only after a right answer, then rests until another day.",
        why: "Getting a thing right once in each of several spaced rounds is what lasts. Going on longer in the first round helps at first, and the advantage fades within a few rounds.",
        source: ["Rawson & Dunlosky", "https://link.springer.com/article/10.1007/s10648-023-09809-2"],
        sure: "A line of studies",
      },
      {
        rule: "You’re asked both ways: what a word means, and how to write it.",
        why: "Knowing a word when you see it is easier than finding it when you need it, and conversation needs the second. The app keeps a forecast for each.",
        source: ["Webb, Yanagisawa & Uchihara 2020", "https://doi.org/10.1111/modl.12671"],
        sure: "Pooled from many experiments",
      },
      {
        rule: "The cloud groups words by kind, but words of one kind and theme aren’t taught together.",
        why: "Learning red, blue and green on one day makes them easy to mix up. In one careful study the totals came out alike, but related words brought more mix-ups.",
        source: ["Nakata & Suzuki 2019", "https://eric.ed.gov/?id=EJ1221509"],
        sure: "One study",
      },
    ],
  },
  {
    title: "Using",
    rules: [
      {
        rule: "Claude keeps to words you’ve met: about 95 in 100, or one new word at a time while you know few.",
        why: "Most listeners follow well when they know 95 % of the words, and readers do better still at 98 %. The app counts each text and sends a harder one back once.",
        source: ["van Zeeland & Schmitt 2013", "https://www.cambridge.org/core/product/1D217A56A2E0056E67802A6A8360FDDE/core-reader"],
        sure: "One study, in line with others",
      },
      {
        rule: "Every word met in conversation or a story also goes to your cards.",
        why: "Across 24 studies, people picked up only 9 to 18 % of the new words they came across in reading or listening. Meeting a word again and again helps.",
        source: ["Webb, Uchihara & Yanagisawa 2023", "https://www.cambridge.org/core/product/E38E3468FD2090B1FA3051051DE8E70C"],
        sure: "Pooled from many studies",
      },
      {
        rule: "A mistake gets a hint first. The right form comes after another try.",
        why: "In 15 classroom studies, prompting learners to correct themselves did more than repeating their sentence correctly.",
        source: ["Lyster & Saito 2010", "https://www.cambridge.org/core/product/4999EE1C8379B2BF026B148EAF373CA1"],
        sure: "Pooled, 15 studies",
      },
      {
        rule: "You talk with an AI at all.",
        why: "A review of 16 studies found a medium effect on speaking. Many of them were short, and none is about this app.",
        source: ["Hou & Min 2025", "https://www.cambridge.org/core/product/31847710516602398819C5E594038E7B/core-reader"],
        sure: "Pooled, 16 studies",
      },
      {
        rule: "Your time is meant to be split four ways: understanding, saying, studying and fluency.",
        why: "Nation’s four strands, a principle of course design by a leading researcher of vocabulary. It draws on research but isn’t itself a tested number.",
        source: ["Nation 2007", "https://core.ac.uk/download/357330216.pdf"],
        sure: "An expert’s judgement",
      },
    ],
  },
];

export function Method() {
  const { words, logs } = useStore();
  const lang = useSettings((s) => s.lang);
  const { reviews, forecast, remembered } = calibration([...logs].filter(([id]) => words.get(id)?.lang === lang).map(([, l]) => l));
  const percent = (n: number) => Math.round(n * 100) + " %";
  return (
    <div>
      <Head title="Why it works this way">Every rule in Idiolect, the research it comes from, and what kind of evidence that is.</Head>
      <section className="mb-16 border-y py-8">
        <h2 className="text-[24px]">Does it work for you?</h2>
        {reviews >= 20 ? (
          <dl className="mt-6 grid max-w-[640px] grid-cols-2">
            <div className="flex flex-col">
              <dt className="order-2 mt-3 text-soft">of your words were forecast to be remembered</dt>
              <dd className="figure text-[56px] sm:text-[76px]">{percent(forecast)}</dd>
            </div>
            <div className="flex flex-col border-l pl-5 sm:pl-8">
              <dt className="order-2 mt-3 text-soft">were, over {reviews.toLocaleString("en")} reviews on a later day</dt>
              <dd className="figure text-[56px] sm:text-[76px]">{percent(remembered)}</dd>
            </div>
          </dl>
        ) : (
          <p className="mt-3 max-w-[62ch] text-soft">After 20 reviews on a later day, this compares what was forecast with what you remembered. You’ve done {reviews}. If the two drift apart, the forecast is wrong for you, and you’ll see it here.</p>
        )}
      </section>
      {parts.map(({ title, rules }) => (
        <section key={title} className="mb-16">
          <h2 className="mb-5 text-[28px]">{title}</h2>
          <ul>
            {rules.map(({ rule, why, source: [name, url], sure }) => (
              <li key={rule} className="grid gap-x-12 gap-y-3 border-t py-6 md:grid-cols-[1fr_1.15fr]">
                <h3 className="text-[19px] leading-snug font-light">{rule}</h3>
                <div>
                  <p className="text-soft">{why}</p>
                  <p className="mt-3 flex flex-wrap gap-x-5 text-[14px]">
                    <a href={url} target="_blank" rel="noreferrer" className="link">
                      {name}
                    </a>
                    <span className="text-faint">{sure}</span>
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section>
        <h2 className="mb-5 text-[28px]">Limits</h2>
        <ul className="max-w-[68ch] list-disc space-y-3 pl-5 text-soft marker:text-red">
          <li>The rules come from research. The app as a whole has never been tested.</li>
          <li>Some numbers are its makers’ choice: eight new words a day, 30 cards a round, two turns before another new word.</li>
          <li>Tones aren’t judged in Vietnamese. A clear score says nothing about them, so compare by ear.</li>
          <li>Claude makes mistakes in every language, more in rarer ones, and it’s also what finds yours.</li>
          <li>You write to Claude and can say sentences aloud, but it doesn’t listen. Talk with people for that.</li>
          <li>Whether you knew a word’s meaning is your own word for it. Only written answers are checked.</li>
        </ul>
      </section>
    </div>
  );
}
