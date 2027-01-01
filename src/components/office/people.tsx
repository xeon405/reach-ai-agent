import { cn } from "@/lib/utils";

// ============================================================================
// PEOPLE — tiny real-contact tokens (initials) that stand in the rooms.
// The initials are derived from the actual lead rows; hovering reveals the
// real name / company / email, so the office stays honest at a glance.
// ============================================================================

const TOKEN_TINTS = [
  "bg-amber-200 text-amber-950 dark:bg-amber-300/25 dark:text-amber-100",
  "bg-sky-200 text-sky-950 dark:bg-sky-300/25 dark:text-sky-100",
  "bg-emerald-200 text-emerald-950 dark:bg-emerald-300/25 dark:text-emerald-100",
  "bg-rose-200 text-rose-950 dark:bg-rose-300/25 dark:text-rose-100",
  "bg-violet-200 text-violet-950 dark:bg-violet-300/25 dark:text-violet-100",
  "bg-lime-200 text-lime-950 dark:bg-lime-300/25 dark:text-lime-100",
  "bg-orange-200 text-orange-950 dark:bg-orange-300/25 dark:text-orange-100",
  "bg-cyan-200 text-cyan-950 dark:bg-cyan-300/25 dark:text-cyan-100",
];

function hash(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export type TokenPerson = {
  id?: string;
  name?: string | null;
  company?: string | null;
  email?: string | null;
};

export function personLabel(p: TokenPerson): string {
  return p.name?.trim() || p.company?.trim() || p.email?.trim() || "Contact";
}

function initialsFor(p: TokenPerson): string {
  const source = personLabel(p)
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function PersonToken({
  person,
  size = "md",
  className,
}: {
  person: TokenPerson;
  size?: "sm" | "md";
  className?: string;
}) {
  const label = personLabel(person);
  const detail = [person.company && person.company !== label ? person.company : null, person.email]
    .filter(Boolean)
    .join(" · ");
  const tint =
    TOKEN_TINTS[hash(`${person.id ?? label}:${person.email ?? ""}`) % TOKEN_TINTS.length];
  return (
    <span
      title={detail ? `${label} — ${detail}` : label}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-bold ring-2 ring-card",
        size === "sm" ? "h-6 w-6 text-[9px]" : "h-8 w-8 text-[11px]",
        tint,
        className,
      )}
    >
      {initialsFor(person)}
    </span>
  );
}

export function PersonStack({
  people,
  max = 4,
  size = "md",
  moreLabel,
  className,
}: {
  people: TokenPerson[];
  max?: number;
  size?: "sm" | "md";
  /** When set, shows "+N" even when people has fewer rows than the true total. */
  moreLabel?: string;
  className?: string;
}) {
  if (people.length === 0) return null;
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <div className={cn("flex items-center", className)}>
      <div className="flex -space-x-2">
        {shown.map((p, i) => (
          <PersonToken key={p.id ?? `${personLabel(p)}-${i}`} person={p} size={size} />
        ))}
      </div>
      {(moreLabel || extra > 0) && (
        <span className="ms-1.5 text-[11px] font-medium text-muted-foreground">
          {moreLabel ?? `+${extra}`}
        </span>
      )}
    </div>
  );
}
