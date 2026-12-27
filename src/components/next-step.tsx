import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A high-contrast "here is what to do next" banner. Used on the dashboard and
 * on app screens that can otherwise be empty for a new or non-technical user.
 */
export function NextStepCard({
  step,
  eyebrow = "Next step",
  title,
  description,
  icon,
  action,
  className,
}: {
  step?: number | string;
  eyebrow?: string;
  title: string;
  description: ReactNode;
  icon?: ReactNode;
  action: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={eyebrow}
      className={cn(
        "relative shrink-0 overflow-hidden rounded-2xl border border-foreground/15 bg-primary p-4 text-primary-foreground shadow-[var(--shadow-lift)] sm:p-5",
        className,
      )}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-foreground/15 text-primary-foreground sm:h-11 sm:w-11">
            {icon ?? <Sparkles className="h-5 w-5" aria-hidden />}
          </span>
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-foreground/15 px-2.5 py-0.5 text-xs font-bold uppercase tracking-[0.12em]">
              {step ? `Step ${step}` : eyebrow}
            </span>
            <h2 className="mt-1.5 font-display text-xl font-semibold leading-snug tracking-tight sm:text-2xl">
              {title}
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-primary-foreground/85 sm:text-base">
              {description}
            </p>
          </div>
        </div>
        <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:items-end">
          {action}
        </div>
      </div>
    </section>
  );
}

/** Primary action inside a NextStepCard (inverse of the card background). */
export function NextStepButton({
  to,
  onClick,
  children,
  secondary = false,
}: {
  to?: string;
  onClick?: () => void;
  children: ReactNode;
  secondary?: boolean;
}) {
  if (secondary) {
    if (to) {
      return (
        <Link
          to={to as never}
          className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-primary-foreground underline-offset-4 hover:underline sm:w-auto"
        >
          {children}
        </Link>
      );
    }
    return (
      <button
        type="button"
        onClick={onClick}
        className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-primary-foreground underline-offset-4 hover:underline sm:w-auto"
      >
        {children}
      </button>
    );
  }

  const classes =
    "inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary-foreground px-5 text-base font-semibold text-primary shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-primary-foreground/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-foreground/70 focus-visible:ring-offset-2 focus-visible:ring-offset-primary sm:w-auto";

  if (to) {
    return (
      <Link to={to as never} className={classes}>
        {children}
        <ArrowRight className="h-4 w-4" aria-hidden />
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} className={classes}>
      {children}
      <ArrowRight className="h-4 w-4" aria-hidden />
    </button>
  );
}

export type SetupStep = {
  label: string;
  hint: string;
  done: boolean;
  to: string;
};

/**
 * Compact milestone row for the dashboard: done steps get a check, the first
 * unfinished step is highlighted as the current one.
 */
export function SetupProgress({ steps }: { steps: SetupStep[] }) {
  const currentIndex = steps.findIndex((s) => !s.done);
  return (
    <ol className="grid gap-2.5 sm:grid-cols-3" aria-label="Setup progress">
      {steps.map((s, i) => {
        const current = i === currentIndex;
        return (
          <li key={s.label}>
            <Link
              to={s.to as never}
              className={cn(
                "flex h-full items-start gap-3 rounded-2xl border bg-card p-3.5 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-foreground/25 hover:shadow-md",
                current
                  ? "border-primary ring-2 ring-primary/15"
                  : "border-border/70",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                  s.done
                    ? "bg-success text-success-foreground"
                    : current
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground",
                )}
              >
                {s.done ? <Check className="h-4 w-4" aria-hidden /> : i + 1}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold leading-snug text-foreground">
                  {s.label}
                  {current && (
                    <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                      Do this next
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block text-sm leading-snug text-muted-foreground">
                  {s.hint}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
