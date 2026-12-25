"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, AtSign, Square, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DraftDrawing, Thinkpad, ThinkpadButton } from "@/components/thinkpad/thinkpad";
import { MicButton } from "@/components/voice/mic-button";
import { useVoiceBox } from "@/components/voice/use-voice-box";
import { VoiceControls, voiceRow } from "@/components/voice/voice-controls";
import { VoiceNote } from "@/components/voice/voice-note";
import { VoiceWords } from "@/components/voice/voice-words";
import { chatAvailable } from "@/lib/account";
import { appendText, useDictation } from "@/lib/dictation";
import { chatPad, finishDraft, padInUse, usePad } from "@/lib/thinkpad/pads";
import type { Session, SessionView } from "@/lib/sessions";
import { PropositionPicker } from "./proposition-picker";

const onTouch = () => matchMedia("(pointer: coarse)").matches;
/** Longest message the server accepts, in characters. */
const MAX_MESSAGE = 32_000;
/** The text area, and the words that stand in for it while recording. */
const writing =
  "mt-1 block w-full py-1 pr-1.5 text-[15.5px] leading-6 outline-none max-sm:text-base max-sm:leading-6";
const sendButton =
  "grid size-9 place-items-center rounded-full bg-primary text-primary-foreground transition-[background-color,opacity,scale] duration-120 hover:not-disabled:bg-[color-mix(in_srgb,var(--primary)_85%,var(--background))] active:not-disabled:scale-94 disabled:bg-input disabled:text-faint max-sm:size-[38px] pointer-coarse:size-11";

/** The message box: the text, what is attached to it, and a row of actions. */
export function Composer({
  session,
  view,
  placeholder,
  autoFocus,
  noteClassName,
}: {
  session: Session;
  view: SessionView;
  placeholder: string;
  autoFocus?: boolean;
  /** Where the recording's note sits beside the box. */
  noteClassName?: string;
}) {
  const form = useRef<HTMLFormElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const [picking, setPicking] = useState(false);
  const disabled = !chatAvailable || view.status === "loading";
  const dictation = useDictation({
    onText: (words) => session.setDraft(appendText(session.view.draft, words)),
    room: () => MAX_MESSAGE - session.view.draft.length,
  });
  const recording = dictation.active;
  const refocus = useVoiceBox(dictation, form, box, disabled);
  // Words still being recognised count: they're sent with the message.
  const pad = chatPad(view.chatId);
  const { draft, marked } = usePad(pad);
  const canSend = !!(view.draft.trim() || dictation.words || draft || marked) && !view.busy && !disabled;
  // Grow with the text up to a limit, then scroll.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || recording) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight + 2, Math.max(160, innerHeight * 0.4)) + "px";
  }, [view.draft, recording]);
  useEffect(() => {
    if (autoFocus && !onTouch()) box.current?.focus();
  }, [autoFocus, session]);
  useEffect(() => {
    const focus = () => box.current?.focus();
    window.addEventListener("fillament:focus-composer", focus);
    return () => window.removeEventListener("fillament:focus-composer", focus);
  }, []);
  const send = async () => {
    if (!canSend) return;
    const drawing = padInUse(pad) ? await finishDraft(pad) : undefined;
    const text = appendText(session.view.draft, dictation.take(), MAX_MESSAGE);
    // After a recording, useVoiceBox puts the focus back.
    if (session.send(text, session.view.attachments, { drawn: drawing }) && !recording) box.current?.focus();
  };
  return (
    <Popover open={picking} onOpenChange={setPicking}>
      <Thinkpad padKey={pad} goesWith="message" />
      <VoiceNote dictation={dictation} refocus={refocus} className={noteClassName} />
      <PopoverAnchor asChild>
        <form
          ref={form}
          className={cn(
            "flex w-full cursor-text flex-col rounded-[22px] border border-input bg-raised py-2 pr-2 pl-3.5 shadow-soft transition-[border-color,box-shadow] duration-[140ms] focus-within:border-foreground/32 max-sm:rounded-[20px]",
            recording &&
              "cursor-default border-brand-line shadow-[0_0_0_3px_var(--brand-soft),var(--shadow-soft)] focus-within:border-brand-line",
            disabled && "opacity-65",
          )}
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {!!view.attachments.length && (
            <ul className="my-0.5 -ml-1 flex flex-wrap gap-1.5" aria-label="Attached propositions">
              {view.attachments.map((a) => (
                <li
                  key={a.id}
                  className="inline-flex h-[30px] max-w-full items-center rounded-full border border-brand-line bg-brand-soft pr-0.5 pl-2.5 text-[13px] font-[550] before:mr-[7px] before:size-[7px] before:flex-none before:rounded-full before:bg-brand"
                  title={a.statement}
                >
                  <span className="truncate">{a.name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="ml-0.5 size-[26px] rounded-full max-sm:size-[26px] [&_svg]:size-3.5!"
                    aria-label={"Remove " + a.name}
                    onClick={() => {
                      session.detach(a.id);
                      box.current?.focus();
                    }}
                  >
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <DraftDrawing padKey={pad} className="my-1 mr-1 -ml-1" />
          <label className="sr-only" htmlFor={"message-" + session.uid}>
            Message
          </label>
          {recording && (
            <VoiceWords
              dictation={dictation}
              text={view.draft}
              className={cn(writing, "max-h-[max(160px,40vh)] min-h-[34px] pb-1.5")}
              onEnter={() => void send()}
            />
          )}
          <textarea
            id={"message-" + session.uid}
            ref={box}
            hidden={recording}
            className={cn(writing, "min-h-[30px] resize-none placeholder:text-faint")}
            rows={1}
            value={view.draft}
            disabled={disabled}
            placeholder={chatAvailable ? placeholder : "Chat isn’t available right now"}
            onChange={(e) => session.setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !onTouch()) {
                e.preventDefault();
                void send();
              } else if (e.key === "Escape" && view.busy) {
                e.preventDefault();
                session.stop();
              }
            }}
          />
          <div className={cn(voiceRow, "mt-1.5 -ml-1.5 gap-1")}>
            {recording ? (
              <VoiceControls dictation={dictation} />
            ) : (
              <>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-[34px] items-center gap-1.5 rounded-full border pr-3 pl-2.5 text-[13px] font-[550] text-muted-foreground transition-[background-color,color] duration-120 hover:not-disabled:bg-accent hover:not-disabled:text-foreground disabled:opacity-50 data-[state=open]:bg-accent data-[state=open]:text-foreground max-sm:h-[38px]"
                    disabled={disabled || view.attachments.length >= 10}
                    aria-label="Attach propositions"
                    title="Attach propositions from your graph"
                  >
                    <AtSign className="size-4" />
                    <span>Attach</span>
                  </button>
                </PopoverTrigger>
                <ThinkpadButton
                  padKey={pad}
                  disabled={disabled}
                  className="h-[34px] gap-1.5 pr-3 pl-2.5 text-[13px] font-[550] text-muted-foreground hover:not-disabled:bg-accent hover:not-disabled:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground max-sm:h-[38px] @max-[300px]/voice:px-2.5"
                  labelClassName="@max-[300px]/voice:hidden"
                />
                <i className="flex-1" />
                <MicButton dictation={dictation} disabled={disabled} />
              </>
            )}
            {/* A stop square beside a recording would read as stopping that. */}
            {view.busy && !recording ? (
              <button
                type="button"
                className={sendButton}
                aria-label="Stop reply"
                title="Stop (Esc)"
                onClick={() => session.stop()}
              >
                <Square className="size-[13px] fill-current stroke-0" />
              </button>
            ) : (
              <button
                type="submit"
                className={sendButton}
                disabled={!canSend}
                aria-label="Send message"
                title={view.busy ? "You can send when the reply is finished" : recording ? "Send now (Enter)" : "Send (Enter)"}
              >
                <ArrowUp className="size-[19px] [stroke-width:2.4]" />
              </button>
            )}
          </div>
        </form>
      </PopoverAnchor>
      <PopoverContent
        className="w-[min(440px,calc(100vw-20px))] p-1.5"
        side="top"
        align="start"
        sideOffset={8}
        collisionPadding={10}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          box.current?.focus();
        }}
      >
        <PropositionPicker
          attached={view.attachments}
          onPick={(node) => {
            session.attach(node);
            setPicking(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
