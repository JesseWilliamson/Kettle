import { useEffect, useState } from "react";
import { versions, clearVersions, pendingMove, finishMove } from "./journal";
import { strToU8, zipSync } from "fflate";
import { Download, History, Trash2 } from "lucide-react";
import type { Vault } from "./vault";
type Move = Awaited<ReturnType<typeof pendingMove>>;
export function Recovery({
  vault,
  id,
  restore,
  ack,
}: {
  vault: string;
  id: string;
  restore: (path: string, text: string) => void;
  ack: () => void;
}) {
  const [list, List] = useState<Awaited<ReturnType<typeof versions>>>([]),
    [query, Q] = useState(""),
    [move, MoveState] = useState<Move>(),
    [selected, Select] = useState(0),
    [error, ErrorText] = useState("");
  useEffect(() => {
    Promise.all([versions(vault), pendingMove(vault)])
      .then(([v, m]) => {
        List(v);
        MoveState(m);
        const i = v.findIndex((x) => x.path === id);
        Select(i < 0 ? 0 : i);
      })
      .catch((e) => ErrorText(e.message));
  }, [vault, id]);
  function download(files: Vault, name: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([
        new Uint8Array(
          zipSync(
            Object.fromEntries(
              Object.entries(files).map(([k, t]) => [k, strToU8(t)]),
            ),
          ),
        ),
      ]),
    );
    a.download = name + ".zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  const entry = list[selected];
  return (
    <div>
      {move && (
        <div className="move-warning">
          <strong>Interrupted move</strong>
          <p>
            Review the affected files before making more moves. The two archives
            contain the versions before the move and the intended result.
            Closing this notice leaves files on disk unchanged.
          </p>
          <div className="row">
            <button onClick={() => download(move.original, "Before move")}>
              <Download />
              Before
            </button>
            <button onClick={() => download(move.planned, "After move")}>
              <Download />
              Planned
            </button>
            <i />
            <button
              onClick={async () => {
                if (confirm("Clear this move record? This cannot be undone."))
                  try {
                    await finishMove(vault);
                    MoveState(undefined);
                    ack();
                  } catch (e: any) {
                    ErrorText(e.message);
                  }
              }}
            >
              Mark reviewed
            </button>
          </div>
        </div>
      )}
      <p>
        Versions stay in this device’s app profile. Up to 30 edit snapshots per
        file are kept for seven days. Deleted and conflicted versions remain
        until you clear them.
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="recovery-grid">
        <div>
          <input
            placeholder="Filter files…"
            value={query}
            onChange={(e) => Q(e.target.value)}
          />
          <div className="version-list">
            {list.map(
              (x, i) =>
                x.path.toLowerCase().includes(query.toLowerCase()) && (
                  <button
                    key={i}
                    className={selected === i ? "active" : ""}
                    onClick={() => Select(i)}
                  >
                    <span>{x.path}</span>
                    <small>
                      {x.kind} · {new Date(x.time).toLocaleString()}
                    </small>
                  </button>
                ),
            )}
          </div>
        </div>
        {entry ? (
          <div className="version-text">
            <strong>{entry.path}</strong>
            <pre>{entry.text}</pre>
            <button
              className="primary"
              onClick={() => restore(entry.path, entry.text)}
            >
              <History />
              Restore as a copy
            </button>
          </div>
        ) : (
          <p>No versions saved in this vault yet.</p>
        )}
      </div>
      {list.length > 0 && (
        <button
          onClick={async () => {
            if (confirm("Permanently clear all saved versions for this vault?"))
              try {
                await clearVersions(vault);
                List([]);
              } catch (e: any) {
                ErrorText(e.message);
              }
          }}
        >
          <Trash2 /> Clear versions
        </button>
      )}
    </div>
  );
}
