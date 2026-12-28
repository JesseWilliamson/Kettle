import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex h-dvh">
      <EmptyState
        title="There’s nothing here"
        actions={
          <Button asChild>
            <a href="/">Open Learnbetter</a>
          </Button>
        }
      >
        The address may be wrong, or what was here is gone.
      </EmptyState>
    </main>
  );
}
