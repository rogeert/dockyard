import type { CSSProperties, ReactNode } from "react";
import { formatBytes } from "@/domain/bytes";
import { FIT_LABELS, fitOf, type Hardware } from "@/domain/discover";
import {
  type Hold,
  type HoldItem,
  holdBoxes,
  hullFor,
  scaleMarks,
} from "@/domain/hold";
import { cn } from "@/lib/utils";

function hullStyle(colour: number): CSSProperties {
  return { "--hull": `var(--hull-${colour})` } as CSSProperties;
}

/** "3.1 GB", or "about 10.5 GB" when it is an estimate. */
export function holdSize(item: HoldItem): string {
  if (item.loading) return "Loading…";
  if (item.asleep) return "Asleep";
  if (item.bytes === null) return "Size unknown";
  return `${item.estimated ? "about " : ""}${formatBytes(item.bytes)}`;
}

/**
 * The small square beside a model's name: filled in the model's colour while
 * it is in memory, an outline otherwise.
 */
export function HullChip({
  colour,
  filled = true,
  className,
}: {
  colour: number;
  filled?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      style={hullStyle(colour)}
      className={cn(
        "size-3 shrink-0 rounded-xs",
        filled ? "bg-(--hull)" : "border border-muted-foreground",
        className,
      )}
    />
  );
}

/**
 * Memory drawn as a ship's hold: each loaded model is a container at its true
 * share of the memory. `children` adds what goes inside a container.
 */
export function HoldBar({
  hold,
  colours,
  className,
  children,
}: {
  hold: Hold;
  colours: Map<string, number>;
  className?: string;
  children?: (item: HoldItem, narrow: boolean) => ReactNode;
}) {
  const { boxes, other } = holdBoxes(hold);
  const names = boxes.map(({ item }) => `${item.name} ${holdSize(item)}`);
  const label = `${hold.kind === "gpu" ? "GPU memory" : "Memory"}: ${
    names.length > 0 ? names.join(", ") : "no model loaded"
  }${hold.free === null ? "" : `, ${formatBytes(hold.free)} free`}`;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would announce a form.
    <div
      role="group"
      aria-label={label}
      className={cn(
        "flex gap-0.5 rounded-b-lg border border-t-0 bg-chrome p-1",
        className,
      )}
    >
      {boxes.map(({ item, share, narrow }) =>
        item.asleep ? null : (
          <div
            key={item.id}
            title={`${item.name}, ${holdSize(item)}`}
            style={{
              ...hullStyle(colours.get(item.id) ?? hullFor(item.id)),
              width: `${share * 100}%`,
            }}
            className={cn(
              "hull min-w-2 overflow-hidden rounded-sm",
              item.loading && "[background-image:none]",
            )}
          >
            {children?.(item, narrow)}
          </div>
        ),
      )}
      {other > 0.005 ? (
        <div
          title="Other programs"
          style={{ width: `${other * 100}%` }}
          className="min-w-1 overflow-hidden rounded-sm bg-muted"
        />
      ) : null}
    </div>
  );
}

/** Whole-GB marks along the bar. */
export function HoldScale({ total }: { total: number }) {
  return (
    <div
      aria-hidden="true"
      className="relative h-4 overflow-hidden text-muted-foreground text-xs"
    >
      {scaleMarks(total).map((mark) => (
        <span
          key={mark.gb}
          style={{ left: `${mark.at * 100}%` }}
          className={cn(
            "absolute whitespace-nowrap tabular-nums",
            mark.at > 0.95 && "-translate-x-full",
            mark.at > 0 && mark.at <= 0.95 && "-translate-x-1/2",
          )}
        >
          {mark.gb === 0 ? "0" : `${mark.gb} GB`}
        </span>
      ))}
    </div>
  );
}

/**
 * How one model sits in this PC's memory: the GPU's, then free RAM, with the
 * model as a container laid over them from the left.
 */
export function FitYard({
  name,
  need,
  measured = false,
  hardware,
  colour,
}: {
  name: string;
  need: number;
  /** True when `need` was read from the GPU and is not an estimate. */
  measured?: boolean;
  hardware: Hardware;
  colour: number;
}) {
  const gpu = hardware.gpu ?? 0;
  const whole = Math.max(gpu + hardware.ramFree, 1);
  const width = Math.min(1, need / whole);
  const size = `${measured ? "" : "about "}${formatBytes(need)}`;
  const fit = measured ? "gpu" : fitOf(need, hardware);
  const note = {
    gpu: "Runs fully on the GPU",
    split:
      need > gpu
        ? `About ${formatBytes(need - gpu)} goes to RAM, so answers are slower`
        : "Close to the GPU's limit, so part of it may go to RAM",
    ram: "Runs from RAM. No GPU reports its memory on this PC",
    none: `Needs ${formatBytes(need - whole)} more memory than this PC has free`,
  }[fit];
  return (
    <div className="flex flex-col gap-2">
      <div
        role="img"
        aria-label={`${name} needs ${size}. ${FIT_LABELS[fit]}. ${note}`}
        className="relative flex h-24 text-muted-foreground text-xs"
      >
        {hardware.gpu === null ? null : (
          <div
            style={{ width: `${(gpu / whole) * 100}%` }}
            className="flex min-w-0 items-end overflow-hidden rounded-bl-lg border border-t-0 border-r-0 bg-chrome px-2 py-1"
          >
            <span className="truncate">GPU memory, {formatBytes(gpu)}</span>
          </div>
        )}
        <div
          className={cn(
            "flex min-w-0 flex-1 items-end justify-end overflow-hidden rounded-br-lg border border-t-0 bg-chrome px-2 py-1",
            hardware.gpu === null
              ? "rounded-bl-lg"
              : "border-l-2 border-l-line-strong",
          )}
        >
          <span className="truncate">
            Free RAM, {formatBytes(hardware.ramFree)}
          </span>
        </div>
        <div
          style={{ ...hullStyle(colour), width: `calc(${width * 100}% - 8px)` }}
          className="hull absolute top-1 left-1 h-16 min-w-3 rounded-sm"
        >
          <div className="flex w-max max-w-full flex-col overflow-hidden px-3 py-2">
            <span className="truncate font-medium text-sm">{name}</span>
            <span className="truncate">{size}</span>
          </div>
        </div>
      </div>
      <p className="text-[13px] text-muted-foreground">{note}</p>
    </div>
  );
}
