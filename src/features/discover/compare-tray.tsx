import { XIcon } from "lucide-react";
import { Shortcut } from "@/components/shortcut";
import { Button } from "@/components/ui/button";
import { MAX_COMPARE } from "@/domain/compare";
import { DISCOVER_KEYS } from "@/domain/discover-keys";
import { useCompare } from "./compare-store";

/** Ticked models, docked at the bottom of the list. */
export function CompareTray() {
  const entries = useCompare((s) => s.entries);
  const toggle = useCompare((s) => s.toggle);
  const clear = useCompare((s) => s.clear);
  const show = useCompare((s) => s.show);
  if (entries.length === 0) return null;
  const left = MAX_COMPARE - entries.length;
  return (
    <section
      aria-label="Compare"
      className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-[10px] border bg-card px-3 py-2"
    >
      <span className="text-muted-foreground text-xs">Compare</span>
      <ul className="flex min-w-0 flex-wrap items-center gap-1.5">
        {entries.map((entry) => (
          <li
            key={entry.repo}
            className="flex min-w-0 items-center gap-0.5 rounded-[4px] bg-rail py-0.5 pr-0.5 pl-1.5 font-mono text-[11.5px]"
          >
            <span className="truncate" title={entry.name}>
              {entry.name}
            </span>
            <button
              type="button"
              aria-label={`Remove ${entry.name} from compare`}
              onClick={() => toggle(entry)}
              className="flex size-4 items-center justify-center rounded-[3px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <XIcon className="size-3" />
            </button>
          </li>
        ))}
      </ul>
      <span className="text-muted-foreground text-xs">
        {left > 0 ? `${left} ${left === 1 ? "slot" : "slots"} left` : "Full"}
      </span>
      <Button variant="ghost" size="xs" className="ml-auto" onClick={clear}>
        Clear
      </Button>
      <Button
        size="sm"
        disabled={entries.length < 2}
        onClick={show}
        aria-keyshortcuts="Control+M Meta+M"
      >
        {entries.length < 2 ? "Pick one more" : "Compare"}
        {entries.length >= 2 ? (
          <Shortcut
            keys={DISCOVER_KEYS.compare}
            className="border-current bg-transparent text-inherit opacity-80"
          />
        ) : null}
      </Button>
    </section>
  );
}
