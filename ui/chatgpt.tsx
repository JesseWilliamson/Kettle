import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Dialog, DropdownMenu } from "radix-ui";
import { Check, ChevronDown, ArrowUpRight } from "lucide-react";
import { Button } from "./button";
import type { Turn } from "./Chat";

type Session = {
  connected: boolean;
  sharing: boolean;
  profileId: string;
  profiles: { id: string; label: string; pending?: boolean }[];
  models: { slug: string; label: string }[];
  error?: string;
};
type Bridge = {
  status(): Promise<Session>;
  signIn(profileId?: string): Promise<Session>;
  signOut(): Promise<Session>;
  add(): Promise<Session>;
  select(profileId: string): Promise<Session>;
  usage(): Promise<void>;
  prompt(request: {
    id: string;
    profileId: string;
    model: string;
    input: string;
  }): Promise<string>;
  cancel(id: string): Promise<void>;
};
const api = (window as Window & { slate?: { chatgpt?: Bridge } }).slate
  ?.chatgpt;
const empty: Session = {
  connected: false,
  sharing: false,
  profileId: "",
  profiles: [],
  models: [],
};
// Desktop uses one active account. Changes invalidate the context in every open tab.
let state = { session: empty, busy: "", loaded: false, context: "" };
const subscribers = new Set<() => void>();
function subscribe(fn: () => void) {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}
function update(patch: Partial<typeof state>) {
  state = { ...state, ...patch };
  subscribers.forEach((fn) => fn());
}
function message(e: unknown) {
  return e instanceof Error
    ? e.message.replace(
        /^Error invoking remote method '[^']+': (?:Error: )?/,
        "",
      )
    : "Check your ChatGPT connection and try again.";
}
async function run(busy: string, operation: () => Promise<Session>) {
  if (state.busy) return;
  update({ busy });
  let session: Session;
  try {
    session = await operation();
  } catch (error) {
    session = { ...empty, error: message(error) };
  }
  const changed =
    busy !== "Refreshing…" ||
    state.session.profileId !== session.profileId ||
    !session.connected;
  update({
    session,
    busy: "",
    loaded: true,
    context: changed ? crypto.randomUUID() : state.context,
  });
}
export function useChatGPT(active: boolean) {
  const { session, busy, loaded, context } = useSyncExternalStore(
    subscribe,
    () => state,
  );
  const [selected, select] = useState({ profileId: "", slug: "" });
  useEffect(() => {
    if (api && active && !loaded) void run("Refreshing…", () => api.status());
  }, [active, loaded]);
  const model =
    session.models.find(
      (m) =>
        selected.profileId === session.profileId && m.slug === selected.slug,
    ) ?? session.models[0];
  const valid = !!(
    api &&
    session.connected &&
    session.sharing &&
    session.profileId &&
    model?.slug &&
    !busy
  );
  async function send(
    question: string,
    source: string,
    history: Turn[],
    signal: AbortSignal,
  ) {
    if (!api || !valid || state.context !== context || state.busy)
      throw Error("Check the selected ChatGPT account.");
    const id = crypto.randomUUID();
    const input =
      source || history.length
        ? JSON.stringify({
            ...(history.length
              ? {
                  history: history.map((t) => ({
                    question: t.q,
                    answer: t.answer?.slice(0, 2500),
                  })),
                }
              : {}),
            question,
            ...(source ? { attachedNote: source } : {}),
          })
        : question;
    const cancel = () => void api.cancel(id).catch(() => {});
    signal.throwIfAborted();
    signal.addEventListener("abort", cancel, { once: true });
    try {
      const reply = await api.prompt({
        id,
        profileId: session.profileId,
        model: model.slug,
        input,
      });
      signal.throwIfAborted();
      if (!reply.trim()) throw Error("ChatGPT returned an empty reply.");
      return reply;
    } catch (error) {
      throw Error(message(error));
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  }
  return {
    available: !!api,
    session,
    busy,
    valid,
    context,
    model,
    send,
    choose: (slug: string) => select({ profileId: session.profileId, slug }),
  };
}
function Picker({
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string;
  options: { id: string; label: string }[];
  value: string;
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          disabled={disabled}
          variant="outline"
          size="sm"
          aria-label={label}
          className="sc-gpt-picker"
        >
          <span>{options.find((o) => o.id === value)?.label || label}</span>
          <ChevronDown />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="sc-gpt-menu"
          sideOffset={4}
          collisionPadding={8}
        >
          {options.map((o) => (
            <DropdownMenu.Item key={o.id} onSelect={() => onChange(o.id)}>
              <span>{o.label}</span>
              {o.id === value && <Check size={14} />}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
export function ManageUsage({ inline = false }: { inline?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!api) return null;
  return (
    <>
      <Button
        variant={inline ? "link" : "outline"}
        size={inline ? "xs" : "sm"}
        onClick={() => {
          setFailed(false);
          api.usage().catch(() => setFailed(true));
        }}
      >
        Manage usage <ArrowUpRight />
      </Button>
      {failed && <span role="alert">Open Settings → Usage in ChatGPT.</span>}
    </>
  );
}

const welcomeKey = "kettle-chatgpt-plan-welcome";
function PlanWelcome() {
  const [open, setOpen] = useState(() => {
    try {
      return !localStorage.getItem(welcomeKey);
    } catch {
      return true;
    }
  });
  function dismiss() {
    setOpen(false);
    try {
      localStorage.setItem(welcomeKey, "seen");
    } catch {
      // A storage failure must not prevent the user from continuing.
    }
  }
  return (
    <Dialog.Root open={open} onOpenChange={dismiss}>
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content className="dialog sc-gpt-welcome">
          <Dialog.Title>You’re using your ChatGPT plan</Dialog.Title>
          <Dialog.Description>
            When you choose ChatGPT in Kettle, eligible requests use your plan
            allowance or credits. You can review your usage and limits in
            ChatGPT settings.
          </Dialog.Description>
          <div className="sc-gpt-actions">
            <Dialog.Close asChild>
              <Button size="sm">Got it</Button>
            </Dialog.Close>
            <ManageUsage />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function TestModel({
  send,
  disabled,
}: {
  send: ReturnType<typeof useChatGPT>["send"];
  disabled: boolean;
}) {
  const pending = useRef<AbortController | null>(null);
  const [result, setResult] = useState("");
  const [testing, setTesting] = useState(false);
  useEffect(() => () => pending.current?.abort(), []);
  async function test() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setTesting(true);
    setResult("");
    try {
      await send("Reply with just the word Ready.", "", [], controller.signal);
      setResult("Test passed. The model returned a reply.");
    } catch (error) {
      if (!controller.signal.aborted) setResult(message(error));
    } finally {
      pending.current = null;
      setTesting(false);
    }
  }
  return (
    <div className="sc-gpt-test">
      <Button
        size="sm"
        variant="outline"
        disabled={disabled || testing}
        onClick={test}
      >
        {testing ? "Testing…" : "Test model"}
      </Button>
      <p role="status">
        {result ||
          "Uses your plan for one short prompt without notes or chat history."}
      </p>
    </div>
  );
}

export function ChatGPTSettings({
  client,
  thinking,
}: {
  client: ReturnType<typeof useChatGPT>;
  thinking: boolean;
}) {
  if (!api) return null;
  const { session: s, busy, choose, model } = client;
  const disabled = thinking || !!busy;
  return (
    <div className="sc-gpt">
      <h4>ChatGPT plan</h4>
      {s.sharing ? (
        <PlanWelcome />
      ) : (
        <p>
          Connect an eligible ChatGPT account in your browser. Allow plan usage
          to send messages without an API key.
        </p>
      )}
      {!!s.profiles.length && (
        <Picker
          label="ChatGPT account"
          disabled={disabled}
          value={s.profileId}
          options={s.profiles}
          onChange={(id) =>
            s.profiles.find((p) => p.id === id)?.pending
              ? run("Waiting for your browser…", () => api.signIn(id))
              : run("Switching…", () => api.select(id))
          }
        />
      )}
      {busy && <p role="status">{busy}</p>}
      {s.error && <p role="alert">{s.error}</p>}
      {s.connected && (
        <p>
          {s.sharing
            ? "Connected · Using ChatGPT plan"
            : "Connected · Plan usage is off"}
        </p>
      )}
      {(!s.connected || !s.sharing) && (
        <Button
          className="sc-gpt-login"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() =>
            run("Waiting for your browser…", () =>
              api.signIn(s.profileId || undefined),
            )
          }
        >
          Continue with ChatGPT
        </Button>
      )}
      {s.connected &&
        s.sharing &&
        (model ? (
          <Picker
            label="ChatGPT model"
            value={model.slug}
            options={s.models.map((m) => ({
              id: m.slug,
              label: m.label || m.slug,
            }))}
            onChange={choose}
            disabled={disabled}
          />
        ) : (
          <p>No models available for this connection.</p>
        ))}
      {client.valid && (
        <TestModel
          key={client.context + model.slug}
          send={client.send}
          disabled={disabled}
        />
      )}
      <div className="sc-gpt-actions">
        {s.connected && <ManageUsage />}
        {(s.connected || s.error) && (
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => run("Refreshing…", () => api.status())}
          >
            Refresh
          </Button>
        )}
        {!!s.profiles.length && (
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => run("Waiting for your browser…", () => api.add())}
          >
            Add account
          </Button>
        )}
        {s.connected && (
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => run("Signing out…", () => api.signOut())}
          >
            Sign out
          </Button>
        )}
      </div>
      <p>
        All ChatGPT tabs use the selected account. Sending shares your question,
        up to four prior exchanges in the same context and the first 18,000
        characters of any attached note with OpenAI.
      </p>
    </div>
  );
}
