import type { ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";
import {
  type ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { formatBytes } from "@/domain/bytes";
import {
  FIT_COLOURS,
  needPoints,
  popularityPoints,
  quantRows,
  shortName,
  usableGpuGb,
} from "@/domain/compare";
import { formatCount } from "@/domain/discover";
import { cn } from "@/lib/utils";
import { useCompareView } from "./compare-view";

export const SERIES = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)"];

export function ChartCard({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={title}
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-xl border bg-card px-4 py-4",
        className,
      )}
    >
      <div className="flex flex-col gap-0.5">
        <h3 className="font-semibold text-[12.5px]">{title}</h3>
        <p className="text-muted-foreground text-xs">{description}</p>
      </div>
      {children}
    </section>
  );
}

/** Memory each model needs, against what the GPU can hold. */
export function CompareFitChart() {
  const { models, pc } = useCompareView();
  const data = needPoints(models);
  if (data.length === 0 || !pc) return null;
  const usable = pc.gpuTotal !== null ? usableGpuGb(pc.gpuTotal) : null;
  const max = Math.max(usable ?? 0, ...data.map((d) => d.need));
  const config = {
    need: { label: "Memory needed (GB)" },
  } satisfies ChartConfig;
  return (
    <ChartCard
      title={
        pc.gpuTotal !== null ? "GPU memory needed vs your GPU" : "Memory needed"
      }
      description={
        pc.gpuTotal !== null
          ? `Your GPU has ${formatBytes(pc.gpuTotal)}; the line marks what stays usable. Green fits, amber spills into RAM, red is too large.`
          : "No GPU reading, so only free RAM can be judged."
      }
    >
      <ChartContainer config={config} className="h-[170px] w-full">
        <BarChart
          accessibilityLayer
          data={data}
          layout="vertical"
          margin={{ left: 8, right: 24 }}
        >
          <CartesianGrid horizontal={false} />
          <YAxis
            dataKey="name"
            type="category"
            tickLine={false}
            axisLine={false}
            width={120}
          />
          <XAxis
            type="number"
            domain={[0, Math.ceil(max * 1.1)]}
            tickFormatter={(v: number) => `${v} GB`}
          />
          <ChartTooltip content={<ChartTooltipContent hideLabel />} />
          <Bar dataKey="need" radius={4}>
            {data.map((point) => (
              <Cell key={point.name} fill={FIT_COLOURS[point.fit]} />
            ))}
          </Bar>
          {usable !== null ? (
            <ReferenceLine
              x={usable}
              stroke="var(--foreground)"
              strokeDasharray="4 3"
              label={{
                value: "Usable",
                position: "top",
                fill: "var(--muted-foreground)",
                fontSize: 11,
              }}
            />
          ) : null}
        </BarChart>
      </ChartContainer>
    </ChartCard>
  );
}

/** File size of the quantisations the models share. */
export function CompareQuantChart() {
  const { models } = useCompareView();
  const rows = quantRows(models);
  if (rows.length === 0) {
    return (
      <ChartCard
        title="File size by quantisation"
        description="These models offer none of Q4_K_M, Q5_K_M, Q6_K or Q8_0."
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
      title="File size by quantisation"
      description="Gigabytes. A missing bar means the repository does not offer that size."
    >
      <ChartContainer config={config} className="h-[220px] w-full">
        <BarChart accessibilityLayer data={rows}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="quant" tickLine={false} axisLine={false} />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={52}
            tickFormatter={(v: number) => `${v} GB`}
          />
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
    </ChartCard>
  );
}

/** Downloads and likes on a log axis, since the two differ by orders of magnitude. */
export function ComparePopularityChart() {
  const { models } = useCompareView();
  const data = popularityPoints(models);
  const config = {
    downloads: { label: "Downloads", color: "var(--chart-1)" },
    likes: { label: "Likes", color: "var(--chart-2)" },
  } satisfies ChartConfig;
  return (
    <ChartCard
      title="Downloads and likes"
      description="Log scale, so a small count stays visible next to a large one."
    >
      <ChartContainer config={config} className="h-[220px] w-full">
        <BarChart accessibilityLayer data={data} margin={{ top: 16 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="name" tickLine={false} axisLine={false} />
          <YAxis
            scale="log"
            domain={[1, "auto"]}
            allowDataOverflow
            tickLine={false}
            axisLine={false}
            width={44}
            tickFormatter={(v: number) => formatCount(v)}
          />
          <ChartTooltip content={<ChartTooltipContent />} />
          <ChartLegend content={<ChartLegendContent />} />
          {(["downloads", "likes"] as const).map((key) => (
            <Bar
              key={key}
              dataKey={key}
              fill={`var(--color-${key})`}
              radius={4}
            >
              <LabelList
                position="top"
                className="fill-foreground text-[11px]"
                formatter={(v: unknown) =>
                  typeof v === "number" ? formatCount(v) : ""
                }
              />
            </Bar>
          ))}
        </BarChart>
      </ChartContainer>
    </ChartCard>
  );
}
