"use client";

// Practice (cloud/PRACTICE.md): the page with the days and what comes next, and
// a session, one question at a time.
import { Home } from "./home";
import { Session } from "./session";

export default function PracticeView({ sessionId }: { sessionId?: string }) {
  return sessionId ? <Session key={sessionId} id={sessionId} /> : <Home />;
}
