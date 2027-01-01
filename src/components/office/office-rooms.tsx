import {
  Bell,
  ChevronRight,
  Clock,
  DoorOpen,
  FolderOpen,
  Heart,
  Inbox,
  Mail,
  MessageCircle,
  Send,
} from "lucide-react";
import { AgentFigure, MailParcel, TypingBubble } from "@/components/office/agent-figures";
import { PersonStack } from "@/components/office/people";
import type { OfficeData, OfficeRoomId } from "@/lib/office-data";
import { cn } from "@/lib/utils";

// ============================================================================
// THE FLOOR PLAN — six rooms around the Boss office.
// Every card is a real room in the user's workspace; clicking opens the room
// drawer with the rows behind the number. Rooms that depend on an integration
// we have not shipped yet are visibly marked "Next build" instead of showing
// invented activity.
// ============================================================================

type RoomCardProps = {
  id: Exclude<OfficeRoomId, "reception" | "didntbuy"> | "reception" | "didntbuy";
  tone: "sky" | "amber" | "orange" | "emerald" | "rose" | "stone";
  eyebrow: string;
  title: string;
  icon: React.ReactNode;
  badge?: React.ReactNode;
  locked?: boolean;
  onOpen: (room: OfficeRoomId) => void;
  children: React.ReactNode;
};

const TONE_CLASS: Record<RoomCardProps["tone"], string> = {
  sky: "border-sky-200/80 bg-gradient-to-br from-sky-50 via-sky-50/50 to-card dark:border-sky-900/60 dark:from-sky-950/45 dark:via-sky-950/20 dark:to-card",
  amber:
    "border-amber-200/80 bg-gradient-to-br from-amber-50 via-amber-50/50 to-card dark:border-amber-900/60 dark:from-amber-950/45 dark:via-amber-950/20 dark:to-card",
  orange:
    "border-orange-200/80 bg-gradient-to-br from-orange-50 via-orange-50/40 to-card dark:border-orange-900/60 dark:from-orange-950/40 dark:via-orange-950/20 dark:to-card",
  emerald:
    "border-emerald-200/80 bg-gradient-to-br from-emerald-50 via-emerald-50/50 to-card dark:border-emerald-900/60 dark:from-emerald-950/45 dark:via-emerald-950/20 dark:to-card",
  rose: "border-rose-200/80 bg-gradient-to-br from-rose-50 via-rose-50/40 to-card dark:border-rose-900/60 dark:from-rose-950/40 dark:via-rose-950/20 dark:to-card",
  stone:
    "border-stone-200/80 bg-gradient-to-br from-stone-100 via-stone-50/60 to-card dark:border-stone-800/70 dark:from-stone-900/50 dark:via-stone-900/20 dark:to-card",
};

const TONE_ICON: Record<RoomCardProps["tone"], string> = {
  sky: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  amber: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  orange: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  emerald: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  rose: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  stone: "bg-stone-500/15 text-stone-700 dark:text-stone-300",
};

function RoomCard({
  id,
  tone,
  eyebrow,
  title,
  icon,
  badge,
  locked,
  onOpen,
  children,
}: RoomCardProps) {
  return (
    <button
      type="button"
      onClick={() => onOpen(id)}
      aria-label={`Open ${title}`}
      className={cn(
        "group relative flex min-h-[188px] flex-col overflow-hidden rounded-2xl border p-3.5 text-left shadow-sm transition-all duration-200",
        "hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        TONE_CLASS[tone],
      )}
    >
      {/* floor texture */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-40 [background-image:radial-gradient(circle_at_1px_1px,var(--color-border)_1px,transparent_0)] [background-size:15px_15px]"
      />
      {/* soft wall/floor division */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/[0.035] to-transparent dark:from-black/20"
      />

      <div className="relative flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <span
            className={cn(
              "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
              TONE_ICON[tone],
            )}
          >
            {icon}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              {eyebrow}
            </p>
            <h3 className="flex items-center gap-1 text-[15px] font-semibold leading-tight tracking-tight">
              {title}
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100" />
            </h3>
          </div>
        </div>
        {badge}
      </div>

      <div className="relative mt-2.5 flex flex-1 flex-col">{children}</div>

      {locked && (
        <span className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-background/40" />
      )}
    </button>
  );
}

function CountChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="shrink-0 rounded-full border border-border/60 bg-background/75 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-foreground shadow-sm backdrop-blur-sm">
      {children}
    </span>
  );
}

function NextBuildChip() {
  return (
    <span className="shrink-0 rounded-full border border-dashed border-border bg-background/60 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
      Next build
    </span>
  );
}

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

export function RoomsArea({
  data,
  onOpenRoom,
}: {
  data: OfficeData;
  onOpenRoom: (room: OfficeRoomId) => void;
}) {
  const activeCampaigns = data.campaigns.filter((c) => c.status === "active").length;
  const repliedLeadRows = (() => {
    const seen = new Set<string>();
    const out = [];
    for (const r of data.replies) {
      const key = r.lead_id ?? r.id;
      if (seen.has(key)) continue;
      seen.add(key);
      if (r.lead) out.push(r.lead);
      if (out.length >= 6) break;
    }
    return out;
  })();

  const stepCounts = [0, 0, 0, 0];
  for (const f of data.followups) stepCounts[followupBucket(f.followup_step)] += 1;
  const nextFollowup = data.followups[0] ?? null;
  const STEP_LABELS = ["Day 3", "Day 7", "Day 14", "6 mo"];

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {/* ── RECEPTION ─────────────────────────────────────────────── */}
      <RoomCard
        id="reception"
        tone="sky"
        eyebrow="Door agent"
        title="Reception"
        icon={<DoorOpen className="h-4 w-4" />}
        badge={<NextBuildChip />}
        locked
        onOpen={onOpenRoom}
      >
        <div className="mt-auto flex items-end justify-between gap-3">
          <div className="relative flex items-end gap-1.5">
            <div className="relative">
              <div className="flex h-[86px] w-[54px] flex-col items-center justify-end">
                <div className="relative h-[72px] w-[46px] rounded-t-full border-2 border-sky-300/80 bg-gradient-to-b from-sky-100 to-sky-50 shadow-inner dark:border-sky-800 dark:from-sky-900/60 dark:to-sky-950/60">
                  <span className="absolute right-2 top-1/2 h-1.5 w-1.5 rounded-full bg-sky-500" />
                  <span className="absolute left-1/2 top-2 h-2 w-5 -translate-x-1/2 rounded-full bg-sky-200/80 dark:bg-sky-800" />
                </div>
                <div className="h-1.5 w-[62px] rounded-full bg-sky-300/60 dark:bg-sky-800" />
              </div>
            </div>
            <AgentFigure variant="door" size={50} className="-ms-2" />
          </div>
          <div className="pb-1 text-right">
            <p className="text-xs font-medium">Signups &amp; sign-ins</p>
            <p className="mt-0.5 max-w-[150px] text-[11px] leading-snug text-muted-foreground">
              Website and app visitors will walk in here.
            </p>
            <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-background/70 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
              <Bell className="h-3 w-3" /> Not connected yet
            </p>
          </div>
        </div>
      </RoomCard>

      {/* ── OUTREACH ROOM ─────────────────────────────────────────── */}
      <RoomCard
        id="outreach"
        tone="amber"
        eyebrow="Cold email agent"
        title="Outreach room"
        icon={<Send className="h-4 w-4" />}
        badge={<CountChip>{activeCampaigns} active</CountChip>}
        onOpen={onOpenRoom}
      >
        <div className="flex items-center gap-2">
          {data.recentLeads.length > 0 ? (
            <>
              <PersonStack
                people={data.recentLeads}
                max={4}
                size="sm"
                moreLabel={
                  data.contactsTotal > 4 ? `+${Math.max(0, data.contactsTotal - 4)}` : undefined
                }
              />
              <span className="truncate text-[11px] text-muted-foreground">contacts ready</span>
            </>
          ) : (
            <span className="text-[11px] text-muted-foreground">No contacts yet</span>
          )}
        </div>
        <div className="mt-auto flex items-end justify-between gap-2 pt-2">
          <div className="relative">
            <AgentFigure variant="outreach" size={60} />
            <MailParcel className="office-float absolute -right-5 top-2 h-3.5 w-5 text-amber-700/80 dark:text-amber-300/80" />
            <MailParcel className="office-float office-delay-2 absolute -left-2 top-7 h-3 w-4 text-amber-600/70 dark:text-amber-300/60" />
          </div>
          <div className="pb-1 text-right">
            <div className="text-2xl font-semibold leading-none tabular-nums">{data.sentToday}</div>
            <div className="mt-1 text-[11px] text-muted-foreground">sent today</div>
            <div className="mt-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
              {data.queuedEmails > 0
                ? `${data.queuedEmails} in the queue`
                : activeCampaigns > 0
                  ? "Agents are working"
                  : data.sentTotal > 0
                    ? `${data.sentTotal} sent all time`
                    : "Nothing sending yet"}
            </div>
          </div>
        </div>
      </RoomCard>

      {/* ── FOLLOW-UP CORRIDOR ────────────────────────────────────── */}
      <RoomCard
        id="followup"
        tone="orange"
        eyebrow="Follow-up agent"
        title="Follow-up corridor"
        icon={<Clock className="h-4 w-4" />}
        badge={<CountChip>{data.followupsTotal} active</CountChip>}
        onOpen={onOpenRoom}
      >
        <div className="relative mt-4 flex items-start justify-between px-1">
          <div
            aria-hidden="true"
            className="absolute left-5 right-5 top-3.5 border-t-2 border-dashed border-orange-300/80 dark:border-orange-900"
          />
          {STEP_LABELS.map((label, i) => (
            <div key={label} className="relative z-10 flex flex-col items-center gap-1">
              <span
                className={cn(
                  "flex h-7 min-w-7 items-center justify-center rounded-full border-2 px-1.5 text-[11px] font-bold tabular-nums shadow-sm",
                  stepCounts[i] > 0
                    ? "border-orange-400 bg-card text-orange-800 dark:border-orange-600 dark:text-orange-200"
                    : "border-orange-200 bg-card/80 text-muted-foreground dark:border-orange-900",
                )}
              >
                {stepCounts[i]}
              </span>
              <span className="text-[10px] font-medium text-muted-foreground">{label}</span>
            </div>
          ))}
        </div>
        <div className="mt-auto flex items-center gap-2 pt-3 text-[11px] text-muted-foreground">
          <MailParcel className="h-3.5 w-5 shrink-0 text-orange-700/70 dark:text-orange-300/70" />
          {nextFollowup ? (
            <span className="truncate">
              Next:{" "}
              <span className="font-medium text-foreground">
                {nextFollowup.name || nextFollowup.company || nextFollowup.email}
              </span>{" "}
              · {followupWhen(nextFollowup.next_followup_at)}
            </span>
          ) : (
            <span>No follow-ups waiting. Replies stop the sequence automatically.</span>
          )}
        </div>
      </RoomCard>

      {/* ── REPLY ROOM ────────────────────────────────────────────── */}
      <RoomCard
        id="reply"
        tone="emerald"
        eyebrow="Reply agent"
        title="Reply room"
        icon={<MessageCircle className="h-4 w-4" />}
        badge={<CountChip>{data.repliedLeads} replied</CountChip>}
        onOpen={onOpenRoom}
      >
        <div className="flex items-center gap-2">
          {repliedLeadRows.length > 0 ? (
            <>
              <PersonStack people={repliedLeadRows} max={4} size="sm" />
              <span className="truncate text-[11px] text-muted-foreground">in conversation</span>
            </>
          ) : (
            <span className="text-[11px] text-muted-foreground">No replies yet</span>
          )}
        </div>
        <div className="mt-auto flex items-end justify-between gap-2 pt-2">
          <div className="relative">
            <AgentFigure variant="reply" size={60} />
            <TypingBubble className="office-float office-delay-2 absolute -right-8 top-1 text-emerald-700/80 dark:text-emerald-300/80" />
          </div>
          <div className="pb-1 text-right">
            <div className="text-2xl font-semibold leading-none tabular-nums">
              {data.repliedLeads}
            </div>
            <div className="mt-1 text-[11px] text-muted-foreground">
              {data.repliedLeads === 1 ? "reply" : "replies"}
            </div>
            <div
              className={cn(
                "mt-1.5 text-[11px] font-medium",
                data.pausedReplies > 0
                  ? "text-amber-700 dark:text-amber-300"
                  : "text-emerald-800 dark:text-emerald-300",
              )}
            >
              {data.pausedReplies > 0
                ? `${data.pausedReplies} need${data.pausedReplies === 1 ? "s" : ""} you`
                : data.aiHandledLeads > 0
                  ? `AI answered ${data.aiHandledLeads}`
                  : data.repliedLeads > 0
                    ? "Open to read threads"
                    : "Waiting for the first reply"}
            </div>
          </div>
        </div>
      </RoomCard>

      {/* ── DIDN'T BUY YET ────────────────────────────────────────── */}
      <RoomCard
        id="didntbuy"
        tone="rose"
        eyebrow="Lifecycle agent"
        title="Didn't buy yet"
        icon={<Heart className="h-4 w-4" />}
        badge={<NextBuildChip />}
        locked
        onOpen={onOpenRoom}
      >
        <div className="mt-auto flex items-end justify-between gap-2 pt-2">
          <AgentFigure variant="lifecycle" size={58} />
          <div className="pb-1 text-right">
            <p className="text-xs font-medium">Signed up, didn&apos;t buy</p>
            <p className="mt-0.5 max-w-[160px] text-[11px] leading-snug text-muted-foreground">
              People who sign up but don&apos;t purchase will wait here.
            </p>
            <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-background/70 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
              <Inbox className="h-3 w-3" /> Needs signup events
            </p>
          </div>
        </div>
      </RoomCard>

      {/* ── RECORDS ROOM ──────────────────────────────────────────── */}
      <RoomCard
        id="records"
        tone="stone"
        eyebrow="Archive"
        title="Records room"
        icon={<FolderOpen className="h-4 w-4" />}
        badge={<CountChip>{data.contactsTotal} contacts</CountChip>}
        onOpen={onOpenRoom}
      >
        <div className="flex items-center gap-2">
          {data.recentLeads.length > 0 ? (
            <>
              <PersonStack
                people={data.recentLeads}
                max={4}
                size="sm"
                moreLabel={
                  data.contactsTotal > 4 ? `+${Math.max(0, data.contactsTotal - 4)}` : undefined
                }
              />
              <span className="truncate text-[11px] text-muted-foreground">latest files</span>
            </>
          ) : (
            <span className="text-[11px] text-muted-foreground">The filing cabinet is empty</span>
          )}
        </div>
        <div className="mt-auto flex items-end justify-between gap-2 pt-2">
          <div className="relative flex h-[74px] w-[72px] items-end justify-center">
            <div className="absolute bottom-0 h-[58px] w-[56px] rounded-xl border border-stone-300/80 bg-stone-100/80 p-1.5 shadow-inner dark:border-stone-700 dark:bg-stone-900/60">
              <div className="mb-1.5 h-[15px] rounded-md bg-stone-200/90 dark:bg-stone-800" />
              <div className="mb-1.5 h-[15px] rounded-md bg-stone-200/90 dark:bg-stone-800" />
              <div className="h-[15px] rounded-md bg-stone-200/90 dark:bg-stone-800" />
            </div>
            <FolderOpen className="relative mb-4 h-6 w-6 text-stone-600 dark:text-stone-300" />
          </div>
          <div className="pb-1 text-right">
            <div className="text-2xl font-semibold leading-none tabular-nums">
              {data.contactsTotal}
            </div>
            <div className="mt-1 text-[11px] text-muted-foreground">
              contact{data.contactsTotal === 1 ? "" : "s"} on file
            </div>
            <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-stone-700 dark:text-stone-300">
              <Mail className="h-3 w-3" />
              {data.campaigns.length} campaign{data.campaigns.length === 1 ? "" : "s"}
            </div>
          </div>
        </div>
      </RoomCard>
    </div>
  );
}
