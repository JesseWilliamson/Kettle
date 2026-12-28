"use client";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";

export default function Error() {
  return (
    <main className="flex h-dvh">
      {/* The app's page has none of its own. */}
      <title>Learnbetter</title>
      <EmptyState title="Learnbetter had a problem" actions={<Button onClick={() => location.reload()}>Try again</Button>}>
        Try again in a moment.
      </EmptyState>
    </main>
  );
}
