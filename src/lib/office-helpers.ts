// Small shared helpers for the visual office. Kept free of React so both the
// game floor and the room detail drawer can use them.

function dayDiff(iso: string | null): number | null {
  if (!iso) return null;
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const due = new Date(iso);
  const dueDay = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const ms = dueDay.getTime() - start.getTime();
  if (!Number.isFinite(ms)) return null;
  return Math.round(ms / 86_400_000);
}

export function followupWhen(iso: string | null): string {
  const d = dayDiff(iso);
  if (d === null) return "scheduled";
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  if (d > 1) return `in ${d} day${d === 1 ? "" : "s"}`;
  if (d === -1) return "1 day overdue";
  return `${Math.abs(d)} days overdue`;
}

export function followupBucket(step: number | null | undefined): 0 | 1 | 2 | 3 {
  const s = step ?? 1;
  if (s <= 1) return 0;
  if (s === 2) return 1;
  if (s === 3) return 2;
  return 3;
}

export const FOLLOWUP_STAGE_LABELS = ["Day 3", "Day 7", "Day 14", "6 mo"] as const;
