import { ChevronRight, RotateCcw, TriangleAlert } from "lucide-react";
import {
  Component,
  createContext,
  type ErrorInfo,
  type ReactNode,
  use,
  useState,
} from "react";
import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { type CrashReport, describeCrash } from "@/domain/crash";
import { cn } from "@/lib/utils";
import pkg from "../../package.json";

type Caught = { error: unknown; componentStack: string };

/**
 * Catches a render error below it and shows `fallback` instead of a blank
 * window. Changing `resetKey` (for example the section) clears the error.
 */
export class ErrorBoundary extends Component<
  {
    children: ReactNode;
    resetKey?: string;
    fallback: (caught: Caught, reset: () => void) => ReactNode;
  },
  { caught: Caught | null; key: string | undefined }
> {
  state: { caught: Caught | null; key: string | undefined } = {
    caught: null,
    key: this.props.resetKey,
  };

  static getDerivedStateFromError(error: unknown) {
    return { caught: { error, componentStack: "" } };
  }

  static getDerivedStateFromProps(
    props: { resetKey?: string },
    state: { caught: Caught | null; key: string | undefined },
  ) {
    return props.resetKey === state.key
      ? null
      : { caught: null, key: props.resetKey };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    // Keep the component stack for the copied details; the console keeps
    // the rest for development.
    this.setState({
      caught: { error, componentStack: info.componentStack ?? "" },
    });
    console.error(error);
  }

  reset = () => this.setState({ caught: null });

  render() {
    const { caught } = this.state;
    return caught
      ? this.props.fallback(caught, this.reset)
      : this.props.children;
  }
}

const ErrorScreenContext = createContext<CrashReport | null>(null);

function useReport(): CrashReport {
  const report = use(ErrorScreenContext);
  if (!report) throw new Error("ErrorScreen parts must be inside ErrorScreen.");
  return report;
}

/** A calm, centred page for something that went wrong. */
export function ErrorScreen({
  caught,
  where,
  className,
  children,
}: {
  caught: Caught;
  /** Where it happened, in words, for the copied details. */
  where: string;
  className?: string;
  children: ReactNode;
}) {
  const report = describeCrash(caught.error, {
    where,
    version: pkg.version,
    componentStack: caught.componentStack,
  });
  return (
    <ErrorScreenContext value={report}>
      <section
        role="alert"
        aria-labelledby="error-title"
        className={cn(
          "flex min-h-0 flex-1 items-center justify-center overflow-auto p-8",
          className,
        )}
      >
        <div className="flex w-full max-w-md flex-col items-center gap-5 text-center">
          {children}
        </div>
      </section>
    </ErrorScreenContext>
  );
}

export function ErrorScreenHeader({ title }: { title: string }) {
  const report = useReport();
  return (
    <>
      <span className="flex size-12 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
        <TriangleAlert className="size-6" aria-hidden />
      </span>
      <div className="flex flex-col gap-2">
        <h2 id="error-title" className="font-semibold text-xl tracking-tight">
          {title}
        </h2>
        <p className="text-muted-foreground text-sm/relaxed">
          Your models, downloads and the server are not affected.
        </p>
        <p className="break-words font-mono text-muted-foreground text-xs">
          {report.message}
        </p>
      </div>
    </>
  );
}

export function ErrorScreenActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap justify-center gap-2">{children}</div>;
}

export function ErrorScreenRetry({
  onRetry,
  label = "Try again",
}: {
  onRetry: () => void;
  label?: string;
}) {
  return (
    <Button onClick={onRetry} autoFocus>
      <RotateCcw aria-hidden />
      {label}
    </Button>
  );
}

/** The technical details, folded away, with Copy for a bug report. */
export function ErrorScreenDetails() {
  const report = useReport();
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="w-full">
      <div className="flex items-center justify-center gap-2">
        <CollapsibleTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
            />
          }
        >
          <ChevronRight
            aria-hidden
            className={cn(
              "transition-transform motion-reduce:transition-none",
              open && "rotate-90",
            )}
          />
          {open ? "Hide details" : "Show details"}
        </CollapsibleTrigger>
        <CopyButton text={report.details} label="Copy the error details" />
      </div>
      <CollapsibleContent>
        <pre className="mt-3 max-h-56 overflow-auto rounded-lg border bg-muted/40 p-3 text-left font-mono text-[11px] text-muted-foreground leading-relaxed whitespace-pre-wrap break-words">
          {report.details}
        </pre>
      </CollapsibleContent>
    </Collapsible>
  );
}
