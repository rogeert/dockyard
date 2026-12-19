/** One file of a model split into numbered parts. */
export type Shard = {
  /** The filename without the shard suffix and extension. */
  stem: string;
  /** 1-based. */
  index: number;
  total: number;
};

const SHARD = /^(.+)-(\d{5})-of-(\d{5})\.gguf$/i;

/**
 * Reads llama.cpp's split naming (`name-00001-of-00003.gguf`). Returns null
 * for a single-file model or a name that only looks like a shard.
 */
export function parseShard(filename: string): Shard | null {
  const match = SHARD.exec(filename);
  if (!match) return null;
  const [, stem = "", index = "", total = ""] = match;
  const shard = { stem, index: Number(index), total: Number(total) };
  if (shard.index < 1 || shard.total < 2 || shard.index > shard.total) {
    return null;
  }
  return shard;
}

// Matches the quantisation tokens llama.cpp and common uploaders use, such as
// Q4_K_M, IQ3_XXS, Q8_0, TQ1_0, BF16, MXFP4 and Unsloth's UD-Q4_K_XL.
const QUANT =
  /(?:^|[-._])((?:UD-)?(?:I?Q\d(?:_(?:K|\d|[SMLX]{1,3}|NL))+|TQ\d_\d|BF16|F16|FP16|F32|MXFP4(?:_MOE)?))(?=[-._]|$)/gi;

/**
 * Finds the quantisation in a GGUF filename, upper-cased, or null when the
 * name does not say. The last match wins because model names can contain
 * tokens like "Q2" earlier on.
 */
export function parseQuantisation(filename: string): string | null {
  const shard = parseShard(filename);
  const base = shard ? shard.stem : filename.replace(/\.gguf$/i, "");
  let last: string | null = null;
  for (const match of base.matchAll(QUANT)) {
    last = match[1] ?? last;
  }
  return last ? last.toUpperCase() : null;
}
