// The question's card before its script has come: as big as the real one, so that
// nothing moves, and readable without it. tests/browser/home.spec.ts compares them.
import { cn } from "cn";
import { inner, Letter, letter, shell } from "@/components/questions/parts";
import { Button } from "@/components/ui/button";
import { question } from "./lesson";
import { Tex } from "./tex";
import "@/components/questions/question-card.css";

export const Outline = () => (
  <div className={shell}>
    <div className={inner}>
      <div className="question-md text-[15.5px] leading-[1.55] font-[550] tracking-[-0.008em] text-pretty wrap-anywhere @max-[460px]/card:text-[15px]">
        {question.question.split("\n\n").map((p) => (
          <p key={p}>
            <Tex>{p}</Tex>
          </p>
        ))}
      </div>
      <ul className="mt-4 grid gap-2">
        {question.options.map((option, i) => (
          <Option key={option} mark={letter(i)} text={option} />
        ))}
        <Option mark="?" text="I don't know" unknown />
      </ul>
      <div className="mt-5" aria-hidden="true">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[13px] leading-[1.4] font-semibold">How sure are you?</span>
          <span className="text-xs leading-normal text-faint">Not set</span>
        </div>
        <input type="range" disabled data-unset className="confidence mt-0.5 block h-[30px] w-full bg-transparent" />
        <div className="-mt-0.5 flex justify-between gap-3 text-[11.5px] text-faint">
          <span>Guessing</span>
          <span>Certain</span>
        </div>
      </div>
      <div className="mt-4 flex justify-end" aria-hidden="true">
        <Button disabled className="h-[38px] border-0 px-[18px] font-semibold disabled:bg-input disabled:text-faint disabled:opacity-100 pointer-coarse:h-11 pointer-coarse:px-[22px]">
          Submit answer
        </Button>
      </div>
    </div>
  </div>
);

const Option = ({ mark, text, unknown }: { mark: string; text: string; unknown?: boolean }) => (
  <li
    className={cn(
      "flex min-h-12 items-start gap-3 rounded-[12px] border border-input bg-[color-mix(in_srgb,var(--foreground)_2%,var(--raised))] px-3.5 py-3 text-[14.5px] leading-normal font-[450] @max-[460px]/card:gap-[11px] @max-[460px]/card:px-3 @max-[460px]/card:py-[11px]",
      unknown && "min-h-[46px] border-dashed bg-transparent text-muted-foreground",
    )}
  >
    <Letter className={cn(unknown && "border-dashed")}>{mark}</Letter>
    <span className="min-w-0 flex-1">
      <Tex>{text}</Tex>
    </span>
  </li>
);
