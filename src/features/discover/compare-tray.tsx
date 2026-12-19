import { XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCompare } from "./compare-store";

/** Ticked models, docked at the bottom of the list pane. */
export function CompareTray() {
  const entries = useCompare((s) => s.entries);
  const toggle = useCompare((s) => s.toggle);
  const clear = useCompare((s) => s.clear);
  const show = useCompare((s) => s.show);
  if (entries.length === 0) return null;
  return (
    <section
      aria-label="Compare"
      className="flex flex-col gap-2 border-t bg-pane px-4 py-3"
    >
      <ul className="flex flex-col gap-1">
        {entries.map((entry) => (
          <li key={entry.repo} className="flex items-center gap-1.5 text-sm">
            <span className="min-w-0 flex-1 truncate">{entry.name}</span>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove ${entry.name} from compare`}
              onClick={() => toggle(entry)}
            >
              <XIcon />
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={clear}>
          Clear
        </Button>
        <Button
          size="sm"
          className="ml-auto"
          disabled={entries.length < 2}
          onClick={show}
        >
          {entries.length < 2 ? "Pick one more" : `Compare ${entries.length}`}
        </Button>
      </div>
    </section>
  );
}
