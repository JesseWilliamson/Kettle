import {
  Clock3,
  Link2,
  Bookmark,
  Scan,
  Minus,
  Plus,
  ListFilter,
  FilePlus2,
} from "lucide-react";
import { Button } from "./button";

const mark = new URL("../hosted/slate.svg?inline", import.meta.url).href;
export function SlateMark() {
  return <img className="slate-mark" alt="" src={mark} />;
}
const commandKey = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
export function NoteInfo({
  minutes,
  links,
  onLinks,
  starred,
  onStar,
}: {
  minutes: number;
  links: number;
  onLinks: () => void;
  starred: boolean;
  onStar: () => void;
}) {
  return (
    <div className="studio-meta" contentEditable={false}>
      <span>
        <Clock3 />
        {minutes} min read
      </span>
      <b>·</b>
      <button
        onClick={onLinks}
        title="Show linked mentions"
        aria-label="Show linked mentions"
      >
        <Link2 />
        {links} {links === 1 ? "backlink" : "backlinks"}
      </button>
      <b>·</b>
      <button
        onClick={onStar}
        aria-pressed={starred}
        aria-label={starred ? "Remove note bookmark" : "Bookmark this note"}
      >
        <Bookmark fill={starred ? "currentColor" : "none"} />
        {starred ? "Bookmarked" : "Bookmark"}
      </button>
    </div>
  );
}
export function NewNote({ onClick }: { onClick: () => void }) {
  return (
    <Button
      className="studio-new"
      size="sm"
      variant="outline"
      onClick={onClick}
    >
      <FilePlus2 />
      New note
      <i />
      <kbd>{commandKey} N</kbd>
    </Button>
  );
}
export function MapControls({
  zoom,
  fit,
  browse,
  count,
  connections,
}: {
  zoom: (by: number) => void;
  fit: () => void;
  browse: () => void;
  count: number;
  connections: number;
}) {
  return (
    <>
      <div className="map-totals">
        <span>{count} nodes</span>
        <b>·</b>
        {connections} links
      </div>
      <div className="map-controls" role="toolbar" aria-label="Graph controls">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Zoom out graph"
          title="Zoom out"
          onClick={() => zoom(1 / 1.4)}
        >
          <Minus />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Zoom in graph"
          title="Zoom in"
          onClick={() => zoom(1.4)}
        >
          <Plus />
        </Button>
        <span className="studio-rule" />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Fit graph"
          title="Fit graph (0)"
          onClick={fit}
        >
          <Scan />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Browse graph nodes"
          title="Browse graph nodes"
          onClick={browse}
        >
          <ListFilter />
        </Button>
      </div>
    </>
  );
}
