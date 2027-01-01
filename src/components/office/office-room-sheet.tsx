import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  BellOff,
  Clock,
  DoorOpen,
  FolderOpen,
  Heart,
  Mail,
  MessageCircle,
  Send,
  Users,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { AgentFigure } from "@/components/office/agent-figures";
import { PersonToken, personLabel } from "@/components/office/people";
import { followupWhen } from "@/components/office/office-rooms";
import type { OfficeData, OfficeReply, OfficeRoomId } from "@/lib/office-data";
import { cn } from "@/lib/utils";

// ============================================================================
// ROOM DETAILS — what is actually inside each room, row by row.
// Opening a room shows the real rows behind the number on the floor plan.
// Rooms whose integration has not shipped yet explain what is missing instead
// of pretending to have visitors.
// ============================================================================

type SheetRoomId = OfficeRoomId;

const STEP_LABELS: Record<number, string> = {
  1: "Day 3 follow-up",
  2: "Day 7 follow-up",
  3: "Day 14 follow-up",
};

function stepLabel(step: number | null | undefined): string {
  const s = step ?? 1;
  if (s >= 4) return "6-month check-in";
  return STEP_LABELS[s] ?? `Step ${s}`;
}

function humanize(value: string | null | undefined): string {
  if (!value) return "—";
  const clean = value.replace(/_/g, " ").toLowerCase();
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function relativeTime(iso: string | null): string {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "";
  if (ms < 60_000) return "just now";
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

const ROOM_ICONS: Record<SheetRoomId, React.ReactNode> = {
  reception: <DoorOpen className="h-4 w-4" />,
  outreach: <Send className="h-4 w-4" />,
  followup: <Clock className="h-4 w-4" />,
  reply: <MessageCircle className="h-4 w-4" />,
  didntbuy: <Heart className="h-4 w-4" />,
  records: <FolderOpen className="h-4 w-4" />,
};

const ROOM_TONE: Record<SheetRoomId, string> = {
  reception: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  outreach: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  followup: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  reply: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  didntbuy: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  records: "bg-stone-500/15 text-stone-700 dark:text-stone-300",
};

function StatRow({ items }: { items: Array<{ label: string; value: string | number }> }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {items.map((item) => (
        <div key={item.label} className="rounded-xl border border-border/60 bg-card px-3 py-2.5">
          <div className="text-xl font-semibold leading-none tabular-nums">{item.value}</div>
          <div className="mt-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            {item.label}
          </div>
        </div>
      ))}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
      {children}
    </h4>
  );
}

function EmptyNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-muted/30 px-3 py-4 text-xs leading-relaxed text-muted-foreground">
      {children}
    </div>
  );
}

function FutureBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-border bg-background/70 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
      <BellOff className="h-3 w-3" /> Next build
    </span>
  );
}

function PendingRoom({
  title,
  body,
  needs,
  figure,
}: {
  title: string;
  body: string;
  needs: string[];
  figure: "door" | "lifecycle";
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 rounded-2xl border border-border/60 bg-muted/20 p-3">
        <AgentFigure variant={figure} size={58} />
        <div className="min-w-0 flex-1">
          <FutureBadge />
          <p className="mt-1.5 text-sm font-semibold leading-snug">{title}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{body}</p>
        </div>
      </div>

      <div>
        <SectionTitle>What this room needs</SectionTitle>
        <ul className="space-y-2">
          {needs.map((need) => (
            <li
              key={need}
              className="flex items-start gap-2 rounded-xl border border-border/60 bg-card px-3 py-2.5 text-xs leading-snug"
            >
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/60" />
              {need}
            </li>
          ))}
        </ul>
      </div>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Nothing is shown here until real events feed this room — the office never displays invented
        visitors or demo numbers.
      </p>
    </div>
  );
}

function ReplyRow({ reply }: { reply: OfficeReply }) {
  const label = reply.lead ? personLabel(reply.lead) : "Contact";
  const aiHandled = reply.autoreplied || (reply.ai_turns ?? 0) > 0;
  const sentiment = reply.reply_sentiment;
  const href = reply.lead_id ? `/emails?lead=${reply.lead_id}` : "/emails";

  return (
    <li className="rounded-xl border border-border/60 bg-card p-3">
      <div className="flex items-start gap-2.5">
        {reply.lead ? (
          <PersonToken person={reply.lead} />
        ) : (
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Users className="h-4 w-4" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="truncate text-sm font-medium">{label}</p>
            <span className="shrink-0 text-[10px] text-muted-foreground">
              {relativeTime(reply.sent_at)}
            </span>
          </div>
          <p className="truncate text-xs text-muted-foreground">
            {reply.subject || reply.lead?.email || "Reply received"}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {sentiment && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                {humanize(sentiment)}
              </span>
            )}
            {reply.ai_paused ? (
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                Needs you
              </span>
            ) : aiHandled ? (
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                AI answered
              </span>
            ) : (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                Waiting on you
              </span>
            )}
          </div>
        </div>
      </div>
      <a
        href={href}
        className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-foreground underline underline-offset-2 hover:text-muted-foreground"
      >
        Open conversation <ArrowUpRight className="h-3 w-3" />
      </a>
    </li>
  );
}

function RoomBody({ room, data }: { room: SheetRoomId; data: OfficeData }) {
  if (room === "reception") {
    return (
      <PendingRoom
        figure="door"
        title="The front door is not wired to your website or app yet."
        body="When someone signs up or signs in on your site or app, they will walk in here and the Door Agent will greet them."
        needs={[
          "A small website/app event that reports sign-up and sign-in moments",
          "A place to store visitors before they become contacts",
          "The Door Agent's permission rules — what it may ask before doing anything",
        ]}
      />
    );
  }

  if (room === "didntbuy") {
    return (
      <PendingRoom
        figure="lifecycle"
        title="People who sign up but do not buy will wait here."
        body="The Lifecycle Agent will remember them and run gentle follow-up sequences until they purchase or opt out."
        needs={[
          "Website/app sign-up events (the front door must be connected first)",
          "Purchase and plan events from billing",
          "Your custom follow-up timing — for example day 3, 7, 14, then monthly",
        ]}
      />
    );
  }

  if (room === "outreach") {
    const activeCampaigns = data.campaigns.filter((c) => c.status === "active");
    return (
      <div className="space-y-4">
        <StatRow
          items={[
            { label: "Sent today", value: data.sentToday },
            { label: "Sent all time", value: data.sentTotal },
            { label: "In the queue", value: data.queuedEmails },
            { label: "Active campaigns", value: activeCampaigns.length },
          ]}
        />

        <div>
          <SectionTitle>Campaigns</SectionTitle>
          {data.campaigns.length === 0 ? (
            <EmptyNote>
              No campaigns yet. Campaigns decide who the Outreach Agent emails and which offer it
              shares.
            </EmptyNote>
          ) : (
            <ul className="space-y-2">
              {data.campaigns.slice(0, 8).map((campaign) => (
                <li
                  key={campaign.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{campaign.name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {campaign.autopilot ? "Autopilot on" : "Autopilot off"} ·{" "}
                      {relativeTime(campaign.created_at)}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                      campaign.status === "active"
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {humanize(campaign.status)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <SectionTitle>Contacts ready to email</SectionTitle>
          {data.recentLeads.length === 0 ? (
            <EmptyNote>
              No contacts yet. The Outreach Agent has nobody to write to until contacts are added
              from Lead Finder or imported.
            </EmptyNote>
          ) : (
            <ul className="space-y-1.5">
              {data.recentLeads.slice(0, 8).map((lead) => (
                <li
                  key={lead.id}
                  className="flex items-center gap-2.5 rounded-xl border border-border/60 bg-card px-3 py-2"
                >
                  <PersonToken person={lead} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{personLabel(lead)}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {lead.email || lead.company || "No email"}
                    </p>
                  </div>
                  <span className="shrink-0 text-[10px] font-medium text-muted-foreground">
                    {humanize(lead.status)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            to="/campaigns"
            className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
          >
            Campaigns <ArrowUpRight className="h-3 w-3" />
          </Link>
          <Link
            to="/leads"
            className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
          >
            Contacts <ArrowUpRight className="h-3 w-3" />
          </Link>
          <Link
            to="/lead-finder"
            className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
          >
            Lead finder <ArrowUpRight className="h-3 w-3" />
          </Link>
        </div>
      </div>
    );
  }

  if (room === "followup") {
    const upcoming = data.followups.slice(0, 25);
    return (
      <div className="space-y-4">
        <StatRow
          items={[
            { label: "Active sequences", value: data.followupsTotal },
            {
              label: "Due today or overdue",
              value: data.followups.filter((f) => {
                if (!f.next_followup_at) return false;
                const due = new Date(f.next_followup_at);
                const endOfToday = new Date();
                endOfToday.setHours(23, 59, 59, 999);
                return due.getTime() <= endOfToday.getTime();
              }).length,
            },
          ]}
        />

        <div>
          <SectionTitle>Waiting in the corridor</SectionTitle>
          {upcoming.length === 0 ? (
            <EmptyNote>
              No follow-ups are scheduled. Every sent contact enters this corridor automatically,
              and a reply stops the sequence.
            </EmptyNote>
          ) : (
            <ul className="space-y-1.5">
              {upcoming.map((f) => (
                <li
                  key={f.id}
                  className="flex items-center gap-2.5 rounded-xl border border-border/60 bg-card px-3 py-2.5"
                >
                  <PersonToken person={f} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{personLabel(f)}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {stepLabel(f.followup_step)}
                      {f.email ? ` · ${f.email}` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-orange-500/10 px-2 py-0.5 text-[10px] font-semibold text-orange-700 dark:text-orange-300">
                    {followupWhen(f.next_followup_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            to="/leads"
            className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
          >
            Contacts <ArrowUpRight className="h-3 w-3" />
          </Link>
          <Link
            to="/emails"
            search={{ lead: undefined, thread: undefined }}
            className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
          >
            Conversations <ArrowUpRight className="h-3 w-3" />
          </Link>
        </div>
      </div>
    );
  }

  if (room === "reply") {
    // One row per lead, newest reply first.
    const seen = new Set<string>();
    const latest: OfficeReply[] = [];
    for (const r of data.replies) {
      const key = r.lead_id ?? r.id;
      if (seen.has(key)) continue;
      seen.add(key);
      latest.push(r);
      if (latest.length >= 25) break;
    }

    return (
      <div className="space-y-4">
        <StatRow
          items={[
            { label: "Leads who replied", value: data.repliedLeads },
            { label: "Answered by AI", value: data.aiHandledLeads },
            { label: "Waiting on you", value: data.pausedReplies },
            { label: "Meetings booked", value: data.meetings.length },
          ]}
        />

        <div>
          <SectionTitle>Recent replies</SectionTitle>
          {latest.length === 0 ? (
            <EmptyNote>
              No replies yet. When a contact answers an email, their thread lands here and the Reply
              Agent takes over if Autopilot replies is on.
            </EmptyNote>
          ) : (
            <ul className="space-y-2">
              {latest.map((reply) => (
                <ReplyRow key={reply.id} reply={reply} />
              ))}
            </ul>
          )}
        </div>

        {data.meetings.length > 0 && (
          <div>
            <SectionTitle>Upcoming meetings</SectionTitle>
            <ul className="space-y-1.5">
              {data.meetings.slice(0, 6).map((m) => (
                <li
                  key={m.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{m.invitee_email || "Invitee"}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {m.start_time
                        ? new Date(m.start_time).toLocaleString(undefined, {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          })
                        : "Time to confirm"}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                    {humanize(m.status)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Link
            to="/emails"
            search={{ lead: undefined, thread: undefined }}
            className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
          >
            All conversations <ArrowUpRight className="h-3 w-3" />
          </Link>
          <Link
            to="/meetings"
            className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
          >
            Meetings <ArrowUpRight className="h-3 w-3" />
          </Link>
        </div>
      </div>
    );
  }

  // Records
  return (
    <div className="space-y-4">
      <StatRow
        items={[
          { label: "Contacts on file", value: data.contactsTotal },
          { label: "Campaigns", value: data.campaigns.length },
          { label: "Emails sent", value: data.sentTotal },
          { label: "Replied leads", value: data.repliedLeads },
        ]}
      />

      <div>
        <SectionTitle>Latest files</SectionTitle>
        {data.recentLeads.length === 0 ? (
          <EmptyNote>
            The filing cabinet is empty. Every contact you add is kept here with its full history.
          </EmptyNote>
        ) : (
          <ul className="space-y-1.5">
            {data.recentLeads.map((lead) => (
              <li
                key={lead.id}
                className="flex items-center gap-2.5 rounded-xl border border-border/60 bg-card px-3 py-2"
              >
                <PersonToken person={lead} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{personLabel(lead)}</p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {lead.email || lead.company || "No email"}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                  {humanize(lead.lifecycle || lead.status)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Link
          to="/leads"
          className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
        >
          All contacts <ArrowUpRight className="h-3 w-3" />
        </Link>
        <Link
          to="/activity"
          className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
        >
          Email log <ArrowUpRight className="h-3 w-3" />
        </Link>
      </div>
    </div>
  );
}

const ROOM_HEADINGS: Record<SheetRoomId, { eyebrow: string; title: string; description: string }> =
  {
    reception: {
      eyebrow: "Door agent",
      title: "Reception",
      description: "Website and app visitors arrive through this door.",
    },
    outreach: {
      eyebrow: "Cold email agent",
      title: "Outreach room",
      description: "Campaigns and contacts the Outreach Agent is working on.",
    },
    followup: {
      eyebrow: "Follow-up agent",
      title: "Follow-up corridor",
      description: "Scheduled follow-ups that stop automatically on a reply.",
    },
    reply: {
      eyebrow: "Reply agent",
      title: "Reply room",
      description: "Real replies from contacts and who is handling them.",
    },
    didntbuy: {
      eyebrow: "Lifecycle agent",
      title: "Didn't buy yet",
      description: "People who signed up but have not purchased yet.",
    },
    records: {
      eyebrow: "Archive",
      title: "Records room",
      description: "Every contact, campaign and email on file.",
    },
  };

export function OfficeRoomSheet({
  room,
  data,
  onClose,
}: {
  room: SheetRoomId | null;
  data: OfficeData;
  onClose: () => void;
}) {
  const heading = room ? ROOM_HEADINGS[room] : null;
  return (
    <Sheet open={room !== null} onOpenChange={(open) => !open && onClose()}>
      {room && heading && (
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
        >
          <SheetHeader className="space-y-1.5 border-b border-border/60 bg-gradient-to-b from-muted/40 to-card p-5 pe-12 text-left">
            <div className="flex items-center gap-2.5">
              <span
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                  ROOM_TONE[room],
                )}
              >
                {ROOM_ICONS[room]}
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  {heading.eyebrow}
                </p>
                <SheetTitle className="text-lg leading-tight">{heading.title}</SheetTitle>
              </div>
            </div>
            <SheetDescription className="text-xs leading-relaxed text-muted-foreground">
              {heading.description}
            </SheetDescription>
          </SheetHeader>

          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <RoomBody room={room} data={data} />
          </div>
        </SheetContent>
      )}
    </Sheet>
  );
}
