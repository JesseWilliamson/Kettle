import "katex/dist/katex.min.css";
import { cn } from "cn";
import { renderInline } from "@/components/questions/question-markdown";

/** What a proposition or a claim says, with its maths typeset. */
export const Statement = ({ text, className }: { text: string; className?: string }) => (
  <span className={cn("question-md wrap-anywhere", className)} dangerouslySetInnerHTML={{ __html: renderInline(text) }} />
);
