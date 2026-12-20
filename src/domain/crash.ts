/** What the error screen shows about something that went wrong. */
export type CrashReport = {
  /** One plain sentence, never empty. */
  message: string;
  /** Text to copy for a bug report: message, stack and where it happened. */
  details: string;
};

const FALLBACK = "Dockyard ran into a problem it didn't expect.";

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message.trim();
  if (typeof error === "string") return error.trim();
  if (typeof error === "object" && error !== null && "message" in error) {
    const { message } = error;
    if (typeof message === "string") return message.trim();
  }
  return "";
}

/** Turns anything thrown into a short message and copyable details. */
export function describeCrash(
  error: unknown,
  context: { where: string; version: string | null; componentStack?: string },
): CrashReport {
  const raw = messageOf(error);
  const message = raw === "" ? FALLBACK : raw;
  const stack = error instanceof Error && error.stack ? error.stack.trim() : "";
  const lines = [
    `Dockyard ${context.version ?? "(version unknown)"}, ${context.where}`,
    `Error: ${message}`,
  ];
  if (stack !== "") lines.push("", stack);
  const components = context.componentStack?.trim() ?? "";
  if (components !== "") lines.push("", "Components:", components);
  return { message, details: lines.join("\n") };
}
