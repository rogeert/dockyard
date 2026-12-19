import { invoke } from "@tauri-apps/api/core";
import { toAppError } from "@/domain/app-error";

/**
 * Calls a Rust command and parses its result at the boundary. Every failure,
 * from Rust or from parsing, is rethrown as an `AppError` with a message the
 * UI can show as is.
 */
export async function call<T>(
  command: string,
  parse: (value: unknown) => T,
  args?: Record<string, unknown>,
): Promise<T> {
  let raw: unknown;
  try {
    raw = await invoke<unknown>(command, args);
  } catch (error) {
    throw toAppError(error);
  }
  try {
    return parse(raw);
  } catch (error) {
    throw toAppError(error);
  }
}
