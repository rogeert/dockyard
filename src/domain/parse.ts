/** Thrown when data from outside the webview does not have the expected shape. */
export class ParseError extends Error {
  override name = "ParseError";
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function record(value: unknown, what: string): Record<string, unknown> {
  if (!isRecord(value)) throw new ParseError(`${what} is not an object.`);
  return value;
}

export function string(value: unknown, what: string): string {
  if (typeof value !== "string") throw new ParseError(`${what} is not text.`);
  return value;
}

export function integer(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new ParseError(`${what} is not a whole number.`);
  }
  return value;
}
