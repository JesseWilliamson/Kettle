"use client";

// Every sentence here has to be true of the code. Where to look: cloud/stack.yaml
// and lib/server/graph.ts (storage), openrouter.ts, services.ts, extract.ts and
// fact-check.ts there (models), cloud/VOICE.md (speech), auth.ts and
// desktop-access.ts (sign-in),
// lib/notes.ts and lib/draw/pads.ts (what the browser keeps).
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

/** `others`: chats here can be answered by models that aren't Claude. */
const parts = (others: boolean) => [
  [
    "What Learnbetter keeps",
    "Your chats, notes, imported files, drawings, files you attach, graph and usage are stored with Amazon in Sydney. They are encrypted there, but Learnbetter itself can read them. It has to, to search your notes and answer you. A file you attach to a message is uploaded as soon as you attach it: its text, or its pictures made smaller, without where and with what they were taken. It is deleted with its chat. A chat or note that you delete is gone from storage about 30 days later. What a chat added to your graph stays in it until you delete it there. Learnbetter remembers the ideas you deleted from your graph, so that it doesn’t list them as still to learn again.",
  ],
  [
    "Who answers",
    (others
      ? "Where your messages go depends on the model. With Claude it is Anthropic. With Kimi or GPT it is OpenRouter, which passes them on to a company that runs the model. Learnbetter asks for one that doesn’t collect them."
      : "Your messages go to Anthropic, the maker of Claude, which answers them.") +
      " The chat so far goes along each time, with what is on the whiteboard and the calculator beside it, unless you leave that out. Parts of your notes and graph can too." +
      (others ? " Claude always puts formulas into words when a reply is read aloud." : ""),
  ],
  [
    "Your graph and your notes",
    (others ? "Whichever model answers, " : "") +
      "Claude also reads your answers and notes, to build your graph and to check the facts in your notes. For the checks, words from a note may go to a web search. In the settings you can turn off the web search, or the checks altogether.",
  ],
  [
    "Voice",
    "When you dictate or talk, the sound goes from your browser to ElevenLabs, with up to 30 technical terms from your chats. So does the text of replies that are read aloud. When ElevenLabs isn’t available, your browser’s own speech service does it, and many browsers send the sound to their maker. Learnbetter never keeps the sound. While you talk, a small Claude model reads what you write by hand on the whiteboard, unless you turn that off in Settings. When you did what there goes with your message and is kept in the chat. If you talked or dictated, pictures of how the whiteboard and the calculator looked since your last message go with it too, also of what you have erased. Learnbetter doesn’t keep those, and you can turn them off in Settings.",
  ],
  ["Signing in", "Neon Auth signs you in and has your email address. A cookie keeps you signed in. When you connect the desktop app, Learnbetter keeps your email address, your name and what the computer calls itself, until you remove that computer in the settings."],
  ["In this browser", "Your display settings, unsaved changes to notes, and what is on each chat’s whiteboard and calculator stay in this browser, even after you sign out."],
];

export const Privacy = ({ others, className }: { others: boolean; className?: string }) => (
  <Dialog>
    <DialogTrigger asChild>
      <Button variant="link" size="text" className={cn("rounded-sm text-[13px]", className)}>
        Privacy and storage
      </Button>
    </DialogTrigger>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
      <DialogTitle>Privacy and storage</DialogTitle>
      <DialogDescription asChild>
        <div className="mt-1 grid gap-4 text-sm leading-[1.55]">
          {parts(others).map(([title, text]) => (
            <section key={title}>
              <h3 className="font-semibold text-foreground">{title}</h3>
              <p className="mt-0.5 text-pretty">{text}</p>
            </section>
          ))}
        </div>
      </DialogDescription>
    </DialogContent>
  </Dialog>
);
