"use client";

// What the teacher did on the calculator, as a part of its reply, with what was
// changed of the person's own.
import { ChartSpline } from "lucide-react";
import { Markdown } from "@/components/chat/markdown";
import { TaughtCard } from "@/components/draw/taught";
import type { CalculatorRef } from "@/lib/plot/hand";
import { openTaught, taughtPlot } from "@/lib/plot/teach";

export function Taught({ calculator, chatId }: { calculator: CalculatorRef; chatId?: string }) {
  return (
    <TaughtCard
      of={calculator}
      name="On the calculator"
      shows={calculator.shows}
      draw={(ref) => Promise.all([import("@/lib/plot/render"), taughtPlot(chatId, ref)]).then(([{ renderPlot }, plot]) => renderPlot(plot))}
      open={() => openTaught(chatId, calculator)}
      opener={
        <>
          <ChartSpline /> Open in the calculator
        </>
      }
    >
      {calculator.changed?.map((line, i) => (
        <div key={i} className="text-muted-foreground [&_*]:text-[13px]">
          <Markdown text={line} streaming={false} />
        </div>
      ))}
    </TaughtCard>
  );
}
