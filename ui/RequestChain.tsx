import { useState } from "react";
import { ChevronDown, Workflow } from "lucide-react";
export type Step = {
  label: string;
  detail?: string;
  paths?: string[];
  edges?: { from: string; to: string }[];
  nodes?: { path: string; via: string; depth: number }[];
};
function Route({ step }: { step: Step }) {
  const nodes = step.nodes!,
    levels = Math.max(...nodes.map((n) => n.depth), 1);
  const positions = new Map(
    nodes.map((n) => {
      const layer = nodes.filter((x) => x.depth === n.depth);
      return [
        n.path,
        {
          x: 15 + (250 * n.depth) / levels,
          y: 9 + (82 * (layer.indexOf(n) + 0.5)) / layer.length,
          depth: n.depth,
        },
      ];
    }),
  );
  return (
    <svg
      className="km-route"
      viewBox="0 0 280 100"
      role="img"
      aria-label={"Connections from " + nodes[0].path}
    >
      {step.edges?.map(({ from, to }, i) => {
        const a = positions.get(from)!,
          b = positions.get(to)!;
        return (
          <line
            key={i}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            pathLength="1"
            style={{
              animationDelay:
                Math.max(0, Math.max(a.depth, b.depth) - 1) * 260 + "ms",
            }}
          />
        );
      })}
      {[...positions].map(([name, p]) => (
        <circle
          key={name}
          cx={p.x}
          cy={p.y}
          r={p.depth ? 2.7 : 5}
          style={{ animationDelay: p.depth * 260 + "ms" }}
        >
          <title>{name}</title>
        </circle>
      ))}
    </svg>
  );
}
export function RequestChain({
  steps,
  busy,
  color,
  live,
}: {
  steps: Step[];
  busy: boolean;
  color: string;
  live: boolean;
}) {
  const [expanded, toggle] = useState<boolean>();
  const open = expanded ?? live;
  return (
    <div
      className={
        "km-trace" + (live && expanded === undefined ? " km-live" : "")
      }
      style={{ "--bot": color } as React.CSSProperties}
    >
      <button aria-expanded={open} onClick={() => toggle(!open)}>
        <Workflow />
        Request chain · {steps.length}
        <ChevronDown />
      </button>
      {open && (
        <ol>
          {steps.map((s, i) => (
            <li key={i}>
              <strong>{s.label}</strong>
              {s.detail && <span>{s.detail}</span>}
              {s.nodes && s.nodes.length > 1 && <Route step={s} />}
              {!!s.edges?.length ? (
                <details>
                  <summary>
                    {s.edges.length} {s.edges.length === 1 ? "link" : "links"}
                  </summary>
                  {s.edges.map((e, k) => (
                    <div key={k}>
                      {e.from} → {e.to}
                    </div>
                  ))}
                </details>
              ) : s.paths?.length ? (
                <details>
                  <summary>
                    {s.paths.length} {s.paths.length === 1 ? "note" : "notes"}
                  </summary>
                  {s.paths.map((p) => (
                    <div key={p}>{p}</div>
                  ))}
                </details>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {busy && (
        <div role="status">{open ? "Working" : steps.at(-1)?.label}…</div>
      )}
    </div>
  );
}
