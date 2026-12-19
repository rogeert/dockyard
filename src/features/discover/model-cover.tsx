import { coverVariant } from "@/domain/discover-pick";
import { cn } from "@/lib/utils";

const PATTERNS = [
  <path key="0" d="M14 0l44 44M28 0l30 30M42 0l16 16" />,
  <path key="1" d="M0 14h58M16 26h42M32 38h26" />,
  <g key="2">
    <circle cx="50" cy="8" r="14" />
    <circle cx="50" cy="8" r="26" />
  </g>,
  <g key="3">
    <rect x="22" y="-8" width="44" height="44" rx="4" />
    <rect x="34" y="4" width="20" height="20" rx="2" />
  </g>,
];

/** A quiet tile with a line pattern that is the same for the same repository. */
export function ModelCover({
  repo,
  className,
}: {
  repo: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative block shrink-0 overflow-hidden rounded-[9px] border border-cover-line bg-cover",
        className,
      )}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 58 58"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        className="absolute inset-0 size-full text-cover-line"
      >
        {PATTERNS[coverVariant(repo)]}
      </svg>
    </span>
  );
}
