// A stand-in for the chat: one question with a thinkpad, and what was sent.
import { lazy, Suspense, useState, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import type { EditorProps } from "../../Editor.tsx";
import { SentDrawing } from "../../Drawing.tsx";
import { clearDraft, drawingTurn, finishDraft, openPad, questionPad, setDraft, toSend } from "../../pads.ts";
import { DraftDrawing, PadLayout, PadLoading, Thinkpad, ThinkpadButton } from "../../Thinkpad.tsx";
import type { Drawing } from "../../types.ts";
import "../../../ui/app/app.css";
import "./page.css";

const params = new URLSearchParams(location.search);
const theme = params.get("theme") === "light" ? "light" : "dark";
document.documentElement.dataset.theme = theme;
const padKey = questionPad("c_test", "q_1");
// As next/dynamic with ssr: false.
const editor = (): ComponentType<EditorProps> => {
  const Editor = lazy(() => import("../../Editor.tsx"));
  return (props) => (
    <Suspense fallback={<PadLoading />}>
      <Editor {...props} />
    </Suspense>
  );
};

function Page() {
  const [sent, setSent] = useState<Drawing[]>([]);
  const [undo, setUndo] = useState<() => void>();
  const onDiscard = (back: () => void) => setUndo(() => back);
  const question = <p>A block slides down a rough slope at constant speed. Draw every force on the block, with arrows whose lengths show how the forces compare.</p>;
  return (
    <main className="page">
      <PadLayout>
        <div className="page-chat">
          <div className="page-card">
            {question}
            <DraftDrawing padKey={padKey} onDiscard={onDiscard} />
            <div className="page-row">
              <ThinkpadButton padKey={padKey} />
              <button
                className="fa-btn"
                onClick={async () => {
                  const work = await finishDraft(padKey);
                  if (!work) return;
                  const local = toSend(work);
                  (window as unknown as { turn: unknown }).turn = drawingTurn(local);
                  clearDraft(padKey);
                  setSent((all) => [...all, { id: "d_" + all.length, images: local.shots, text: local.text || undefined, scene: !!local.scene, local }]);
                }}
              >
                Submit answer
              </button>
              {undo && (
                <button
                  className="fa-btn"
                  onClick={() => {
                    undo();
                    setUndo(undefined);
                  }}
                >
                  Undo
                </button>
              )}
            </div>
            <Thinkpad padKey={padKey} editor={editor} theme={theme} goesWith="answer" question={question} onDiscard={onDiscard} />
          </div>
          {sent.map((d) => (
            <SentDrawing
              key={d.id}
              drawing={d}
              load={async () => ""}
              onContinue={
                d.local?.scene
                  ? async () => {
                      const { unpack, render } = await import("../../render.ts");
                      const scene = await unpack(d.local!.scene!);
                      const marks = scene as never;
                      const work = await render([{ scene: marks, at: 0 }]);
                      if (work) setDraft(padKey, { saved: { moments: [], scene: marks, at: 0 }, work });
                      openPad(padKey);
                    }
                  : undefined
              }
            />
          ))}
        </div>
      </PadLayout>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Page />);
