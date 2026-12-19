import { useState } from "react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { buildSpecRows } from "@/domain/compare";
import { useServer } from "@/state/server";
import { useCompareView } from "./compare-view";

/** The side-by-side spec table, with the best value in each row highlighted. */
export function CompareSpecs() {
  const { models, pc } = useCompareView();
  const [onlyDifferences, setOnlyDifferences] = useState(false);
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const loaded = routerModels.filter((m) => m.state === "loaded");
  const router = status.state === "running" && status.model.mode === "router";
  const beside =
    router && loaded.length > 0 && pc?.gpuTotal != null
      ? {
          loadedBytes: loaded.reduce((sum, m) => sum + (m.gpuMemory ?? 0), 0),
          gpuTotal: pc.gpuTotal,
        }
      : null;
  const rows = buildSpecRows(models, { nowMs: Date.now(), beside }).filter(
    (row) => !onlyDifferences || row.differs,
  );

  return (
    <section
      aria-label="Specs"
      className="flex flex-col gap-2.5 rounded-xl border bg-card px-4 py-4"
    >
      <div className="flex items-center gap-3">
        <h3 className="flex-1 font-semibold text-[12.5px]">Specs</h3>
        <Switch
          id="only-differences"
          checked={onlyDifferences}
          onCheckedChange={setOnlyDifferences}
        />
        <Label htmlFor="only-differences">Only show differences</Label>
      </div>
      <div className="overflow-hidden rounded-lg border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-48">
                <span className="sr-only">Spec</span>
              </TableHead>
              {models.map((m) => (
                <TableHead key={m.repo} className="max-w-0 truncate">
                  {m.name}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={models.length + 1}
                  className="text-muted-foreground"
                >
                  These models match on every spec.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow key={row.key}>
                  <TableCell className="text-muted-foreground">
                    {row.label}
                  </TableCell>
                  {row.cells.map((cell, i) => (
                    <TableCell
                      key={models[i]?.repo ?? cell}
                      className={
                        row.best[i]
                          ? "font-semibold text-accent-text"
                          : undefined
                      }
                    >
                      {cell}
                      {row.best[i] ? (
                        <span className="sr-only"> (best)</span>
                      ) : null}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
