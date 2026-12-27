import { Zap } from "lucide-react";

/**
 * `showText` is passed explicitly by the collapsed sidebar instead of relying
 * on the `group-data-[collapsible=icon]` CSS variant. That variant depends on
 * an ancestor carrying both `.group` and `data-collapsible="icon"`, and when
 * it failed to match the wordmark stayed visible and wrapped onto a second
 * line inside the 64px icon rail. Passing it as a prop makes the collapsed
 * state deterministic, and `whitespace-nowrap` guarantees the word can never
 * break onto two lines.
 */
export function Logo({
  className = "",
  showText = true,
}: {
  className?: string;
  showText?: boolean;
}) {
  return (
    <div
      className={`flex items-center gap-2 whitespace-nowrap font-semibold tracking-tight ${className}`}
    >
      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-primary shadow-glow">
        <Zap className="h-[18px] w-[18px] text-primary-foreground" strokeWidth={2.5} />
      </span>
      {showText && <span className="truncate text-xl">OutshipAi</span>}
    </div>
  );
}
