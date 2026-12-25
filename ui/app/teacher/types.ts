// Teacher questions and answers (cloud/TEACHER.md). Keep in step with the
// server: these are the public shapes; `correct` and `explanation` never
// reach the client.

export type Question =
  | { id: string; kind: "choice"; question: string; options: string[]; confidence: boolean }
  | { id: string; kind: "open"; question: string; placeholder?: string; confidence: boolean };

export type Answer = {
  questionId: string;
  choice?: number | "unknown"; // choice questions: option index or "I don't know"
  text?: string; // open questions: the answer
  confidence?: number; // 0–100
  thinking?: string; // typed or dictated, may be long and messy
  dictated?: boolean; // thinking came from the mic
};
