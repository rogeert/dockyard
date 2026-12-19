import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/ui/badge";
import {
  type ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { scoreRows, sharedBenchmarks, shortName } from "@/domain/compare";
import { useModelScores } from "@/queries/downloads";
import { ChartCard, SERIES } from "./compare-charts";
import { useCompareView } from "./compare-view";

/** Benchmarks reported on Hugging Face, for the ones at least two models share. */
export function CompareScores() {
  const { models } = useCompareView();
  const { scores, pending, failed } = useModelScores(models.map((m) => m.repo));
  const title = "Reported scores";
  if (pending) {
    return (
      <div aria-busy="true" className="flex flex-col gap-2 px-5 py-4">
        <span className="sr-only">Loading reported scores</span>
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (failed && scores.size === 0) {
    return (
      <ChartCard
        className="border-b"
        title={title}
        description="Could not load reported scores from Hugging Face."
      />
    );
  }
  const shared = sharedBenchmarks(
    models.map((m) => ({
      name: m.name,
      scores: scores.get(m.repo)?.scores ?? [],
    })),
  );
  if (shared.length === 0) {
    return (
      <ChartCard
        className="border-b"
        title={title}
        description="No benchmark is reported for at least two of these models, so there is nothing to compare."
      />
    );
  }
  const config: ChartConfig = Object.fromEntries(
    models.map((m, i) => [
      `m${i}`,
      { label: shortName(m.name), color: SERIES[i % SERIES.length] },
    ]),
  );
  return (
    <ChartCard
      className="border-b"
      title={title}
      description="Unverified, reported on Hugging Face by the base model's authors. Scales differ between benchmarks."
    >
      <div className="flex flex-col gap-4">
        <ChartContainer config={config} className="h-[220px] w-full">
          <BarChart accessibilityLayer data={scoreRows(shared)}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="benchmark" tickLine={false} axisLine={false} />
            <YAxis tickLine={false} axisLine={false} width={40} />
            <ChartTooltip content={<ChartTooltipContent />} />
            <ChartLegend content={<ChartLegendContent />} />
            {models.map((m, i) => (
              <Bar
                key={m.repo}
                dataKey={`m${i}`}
                fill={`var(--color-m${i})`}
                radius={4}
              />
            ))}
          </BarChart>
        </ChartContainer>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Benchmark</TableHead>
              <TableHead>Model</TableHead>
              <TableHead className="text-right">Score</TableHead>
              <TableHead>Source</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shared.flatMap((row) =>
              row.scores.flatMap((score, i) => {
                const model = models[i];
                if (!score || !model) return [];
                return (
                  <TableRow key={`${row.benchmark}-${model.repo}`}>
                    <TableCell>{row.benchmark}</TableCell>
                    <TableCell className="max-w-0 truncate">
                      {model.name}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {score.value}{" "}
                      <Badge variant="outline">
                        {score.verified ? "Verified" : "Unverified"}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-w-0 truncate text-muted-foreground">
                      {score.source ?? "—"}
                    </TableCell>
                  </TableRow>
                );
              }),
            )}
          </TableBody>
        </Table>
      </div>
    </ChartCard>
  );
}
