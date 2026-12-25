"use client";

import { ViewHeader } from "@/components/shell/view-header";

// Not ported yet: see ui/app/SourcesView.tsx.
export default function SourcesView(_: { sourceId?: string }) {
  return (
    <section aria-label="Sources">
      <ViewHeader title={<h1>Sources</h1>} />
    </section>
  );
}
