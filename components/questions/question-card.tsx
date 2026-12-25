"use client";

// Not ported yet: shows the question's text only. The full card is
// ui/app/teacher/QuestionCard.tsx; this file's props are its contract.
import type { Answer, Question } from "@/lib/schema/chat";

export function QuestionCard({
  question,
}: {
  question: Question;
  /** The answer that was given, on an answered card. */
  answered?: Answer;
  /** The person replied by typing instead. */
  skipped: boolean;
  disabled: boolean;
  onSubmit: (answer: Answer) => void;
}) {
  return (
    <form aria-label="Question" data-question-card className="rounded-xl border p-4">
      {question.question}
    </form>
  );
}
