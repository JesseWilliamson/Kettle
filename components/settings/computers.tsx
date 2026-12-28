import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Confirm } from "@/components/confirm";
import { Button } from "@/components/ui/button";
import { api, failure, type Computer } from "@/lib/api";
import { Panel, Problem } from "./panel";

/** The computers that the desktop app connected to the account. Nothing, while there are none. */
export function Computers() {
  const [computers, setComputers] = useState<Computer[]>([]);
  const [removing, setRemoving] = useState<Computer>();
  const [error, setError] = useState("");
  useEffect(() => {
    api.computers().then(setComputers, (e) => setError(failure(e)));
  }, []);
  async function remove(computer: Computer) {
    await api.removeComputer(computer.id);
    setComputers((list) => list.filter((c) => c.id !== computer.id));
  }
  if (!computers.length && !error) return null;
  return (
    <Panel className="mt-4" aria-labelledby="computers">
      <h3 id="computers" className="text-[14.5px] font-semibold">
        Connected computers
      </h3>
      <p className="mt-0.5 mb-3 text-muted-foreground">The Learnbetter app on these computers uses your account.</p>
      <ul>
        {computers.map((computer) => (
          <li key={computer.id} className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-0.5 border-t py-2 last:pb-0">
            <span className="wrap-anywhere">
              <bdi>{computer.name}</bdi>
            </span>
            <small className="col-start-1 text-[0.8333em] opacity-70">
              {computer.current && "This computer · "}connected {new Date(computer.created).toLocaleDateString()}
            </small>
            <Button variant="ghost" size="icon" className="col-start-2 row-span-2 row-start-1" aria-label={"Remove " + computer.name} onClick={() => setRemoving(computer)}>
              <Trash2 className="size-[15px]" />
            </Button>
          </li>
        ))}
      </ul>
      {error && <Problem>{error}</Problem>}
      <Confirm open={!!removing} onOpenChange={(open) => !open && setRemoving(undefined)} title={"Remove " + (removing?.name ?? "") + "?"} action="Remove" run={() => remove(removing!)}>
        <p>The app there is signed out. A reply that a model of its own is writing can still be saved for up to 15 minutes. Nothing in your account is deleted.</p>
      </Confirm>
    </Panel>
  );
}
