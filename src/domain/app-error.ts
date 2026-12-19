import { isRecord } from "./parse";

/** Mirrors `AppError` in `src-tauri/src/error.rs`. */
export const APP_ERROR_KINDS = [
  "modelsFolder",
  "outsideModelsFolder",
  "settings",
  "invalidInput",
  "io",
  "server",
  "network",
] as const;

/** `unknown` covers anything Rust did not send as an `AppError`, such as a
 * failed argument conversion or a missing command. */
export type AppErrorKind = (typeof APP_ERROR_KINDS)[number] | "unknown";

export class AppError extends Error {
  override name = "AppError";

  constructor(
    readonly kind: AppErrorKind,
    message: string,
  ) {
    super(message);
  }
}

function isKind(value: unknown): value is AppErrorKind {
  return APP_ERROR_KINDS.some((kind) => kind === value);
}

/** Turns whatever a failed command rejected with into an `AppError`. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (
    isRecord(error) &&
    isKind(error.kind) &&
    typeof error.message === "string"
  ) {
    return new AppError(error.kind, error.message);
  }
  // A kind this build does not know still carries a readable message.
  if (isRecord(error) && typeof error.message === "string") {
    return new AppError("unknown", error.message);
  }
  if (typeof error === "string") return new AppError("unknown", error);
  if (error instanceof Error) return new AppError("unknown", error.message);
  return new AppError("unknown", "Something went wrong.");
}
