import {
  bestChoice,
  type DiscoverItem,
  type Hardware,
  sizeChoices,
} from "./discover";
import { quantOptions, type RepoInfo } from "./downloads";

/**
 * "Our pick for your PC": the first model in the curated list that runs
 * without spilling into RAM and that the person does not have or is not
 * already getting. The list order is the curator's, so no scoring here.
 */
export function pickForPc(
  items: readonly DiscoverItem[],
  skip: ReadonlySet<string>,
): DiscoverItem | null {
  return (
    items.find(
      (item) =>
        !skip.has(item.repo) && (item.fit === "gpu" || item.fit === "ram"),
    ) ?? null
  );
}

/** The files of the suggested size, ready to hand to a download. */
export function suggestedFiles(
  info: RepoInfo | undefined,
  hw: Hardware | null,
): string[] | null {
  if (!info || !hw || info.gated) return null;
  const best = bestChoice(sizeChoices(quantOptions(info.files), hw, false));
  return best ? best.option.files.map((file) => file.path) : null;
}

const QUALITY_WORDS = [
  "Lowest",
  "Fair",
  "Good",
  "Very good",
  "Near original",
] as const;

/** A plain word for 1 to 5 quality pips. */
export function qualityWord(pips: number): string {
  const index = Math.min(5, Math.max(1, Math.round(pips))) - 1;
  return QUALITY_WORDS[index] ?? "Good";
}

/** Which of the quiet cover patterns a repository gets, stable per name. */
export const COVER_VARIANTS = 4;
export function coverVariant(repo: string): number {
  let hash = 0;
  for (const char of repo) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % COVER_VARIANTS;
}
