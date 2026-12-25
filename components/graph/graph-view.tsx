"use client";

import { ViewHeader } from "@/components/shell/view-header";

// Not ported yet: see ui/app/GraphView.tsx.
export default function GraphView(_: { nodeId?: string }) {
  return (
    <section aria-label="Graph">
      <ViewHeader title={<h1>Graph</h1>} />
    </section>
  );
}
