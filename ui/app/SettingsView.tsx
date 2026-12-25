import { Check, Gauge, Palette, PlugZap, UserRound } from "lucide-react";
import { AccountPanel } from "../../AccountPanel";
import { AgentAccess } from "../../AgentAccess";
import { UsageMeters } from "../../UsageMeters";
import { accents, setAppearance, useAppearance, type Theme } from "./appearance";
import { href, type Section } from "./route";
import { ViewHeader } from "./shell";

const sections: { id: Section; label: string; Icon: typeof Gauge }[] = [
  { id: "account", label: "Account", Icon: UserRound },
  { id: "usage", label: "Usage & limits", Icon: Gauge },
  { id: "agents", label: "Agent access", Icon: PlugZap },
  { id: "appearance", label: "Appearance", Icon: Palette },
];

export function SettingsView({ section }: { section: Section }) {
  const current = sections.find((s) => s.id === section) || sections[0];
  return (
    <section className="fa-page" aria-labelledby="fa-settings-title">
      <ViewHeader />
      <div className="fa-page-body fa-settings">
        <header className="fa-page-head">
          <h1 id="fa-settings-title">Settings</h1>
        </header>
        <div className="fa-settings-layout">
          <nav className="fa-settings-nav" aria-label="Settings sections">
            {sections.map(({ id, label, Icon }) => (
              <a key={id} href={href({ view: "settings", section: id })} aria-current={id === current.id ? "page" : undefined}>
                <Icon aria-hidden="true" />
                <span>{label}</span>
              </a>
            ))}
          </nav>
          <div className="fa-settings-panel" key={current.id}>
            <h2>{current.label}</h2>
            {current.id === "account" && (
              <div className="fa-card fa-reused fa-account">
                <AccountPanel disabled={false} />
              </div>
            )}
            {current.id === "usage" && (
              <>
                <div className="fa-card fa-reused">
                  <UsageMeters />
                </div>
                <p className="fa-disclosure">
                  Replies come from Claude, an AI model made by Anthropic. Your messages, the chat so far, and any
                  propositions or sources a reply draws on are sent to Anthropic to write them. Sources
                  you import are sent there too, to be read.
                </p>
              </>
            )}
            {current.id === "agents" && (
              <div className="fa-card fa-reused">
                <AgentAccess />
              </div>
            )}
            {current.id === "appearance" && <Appearance />}
          </div>
        </div>
      </div>
    </section>
  );
}

function Appearance() {
  const appearance = useAppearance();
  const themes: [Theme, string][] = [
    ["dark", "Dark"],
    ["light", "Light"],
    ["system", "Match system"],
  ];
  return (
    <div className="fa-card fa-rows">
      <fieldset className="fa-row">
        <legend>Theme</legend>
        <div className="fa-segmented">
          {themes.map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name="fa-theme"
                value={value}
                checked={appearance.theme === value}
                onChange={() => setAppearance({ theme: value })}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="fa-row">
        <legend>Accent colour</legend>
        <div className="fa-swatches">
          {accents.map(([name, color]) => (
            <label key={color} title={name} style={{ "--swatch": color } as React.CSSProperties}>
              <input
                type="radio"
                name="fa-accent"
                value={color}
                aria-label={name}
                checked={appearance.accent.toLowerCase() === color}
                onChange={() => setAppearance({ accent: color })}
              />
              <span aria-hidden="true">{appearance.accent.toLowerCase() === color && <Check />}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
