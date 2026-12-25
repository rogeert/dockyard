import { HullChip } from "@/components/hold";
import { modelByRequestName, modelTitle } from "@/domain/models";
import { requestModelName } from "@/domain/requests";
import { useHullColours } from "@/queries/hold";
import { useModelScan } from "@/queries/models";

/**
 * The model that answered a request: its colour and its title. The name the
 * app sent, which the log carries, is in the tooltip.
 */
export function RequestModel({
  model,
  servedName,
}: {
  model: string | null;
  servedName: string | null;
}) {
  const models = useModelScan().data?.models;
  const colours = useHullColours();
  const name = requestModelName(model, servedName);
  const local = models ? modelByRequestName(models, name) : undefined;
  const colour = local ? colours.get(local.id) : undefined;
  return (
    <span title={name} className="flex min-w-0 items-center gap-2">
      <HullChip colour={colour ?? 1} filled={colour !== undefined} />
      <span className="min-w-0 truncate">
        {local ? modelTitle(local) : name}
      </span>
    </span>
  );
}
