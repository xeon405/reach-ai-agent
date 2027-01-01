import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Bell, Check, CircleAlert, Loader2, MailQuestion, Send } from "lucide-react";
import { toast } from "sonner";
import { AgentFigure } from "@/components/office/agent-figures";
import { Button } from "@/components/ui/button";
import { invokeJson } from "@/lib/invoke";
import type { OfficeAlert, OfficeData } from "@/lib/office-data";
import { cn } from "@/lib/utils";

// ============================================================================
// BOSS OFFICE — the one room where everything lands.
//
// Specialists never talk to the owner directly. Their work is summarised here
// by the Boss, and anything that needs a decision arrives as a permission slip
// with a real Approve / Skip action. The chat below is the same server agent
// used on /agent, so every write still asks for a server-checked yes.
// ============================================================================

type BossOfficeProps = {
  data: OfficeData;
  onApproveReview: (id: string) => Promise<void>;
  onSkipReview: (id: string) => Promise<void>;
  onMarkAlertRead: (id: number) => Promise<void>;
};

type AgentOption = { label: string; message?: string; href?: string };
type AgentRow = { label: string; value: string };

type ChatMessage = {
  id: string;
  role: "user" | "boss";
  text: string;
  rows?: AgentRow[];
  pending?: boolean;
  options?: AgentOption[];
  error?: boolean;
};

let chatSeq = 0;
const nid = () => `boss-${Date.now()}-${chatSeq++}`;

const QUICK_ASKS = [
  "Show my results",
  "Who should I email?",
  "Show my campaigns",
  "Create a new campaign",
];

function timeAgo(iso: string | null): string {
  if (!iso) return "";
  const secs = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (secs < 60) return "just now";
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  if (secs < 86_400) return `${Math.floor(secs / 3600)}h ago`;
  return `${Math.floor(secs / 86_400)}d ago`;
}

function alertHref(alert: OfficeAlert): string {
  const lead = alert.lead_id;
  switch (alert.kind) {
    case "booking":
      return lead ? `/lead-edit/${lead}` : "/meetings";
    case "referral_reward":
    case "gmail_error":
    case "gmail_token":
    case "system":
    case "warmup":
    case "reputation":
    case "bounce_spike":
      return "/settings";
    case "first_reply":
    case "reply":
    case "handoff":
    case "takeover":
    case "question":
    case "objection":
    case "review":
      return lead ? `/emails?lead=${lead}` : "/emails";
    case "opt_out":
    case "bounce":
    case "interested":
    case "not_interested":
    case "unsubscribe":
      return lead ? `/lead-edit/${lead}` : "/emails";
    default:
      return lead ? `/lead-edit/${lead}` : "/emails";
  }
}

function gmailStatus(profile: OfficeData["profile"]): {
  ok: boolean;
  title: string;
  body: string;
} {
  if (!profile) return { ok: true, title: "", body: "" };
  if (!profile.gmail_connected) {
    return {
      ok: false,
      title: "Gmail isn't connected",
      body: "No agent can send until you connect your Gmail.",
    };
  }
  const state = profile.gmail_state ?? "CONNECTED";
  if (state === "CONNECTED") return { ok: true, title: "", body: "" };
  if (state === "TOKEN_REFRESH_FAILED") {
    return {
      ok: false,
      title: "Gmail needs reconnecting",
      body: "The access token stopped refreshing, so sending is paused.",
    };
  }
  if (state === "REAUTH_REQUIRED" || state === "ACCESS_REVOKED") {
    return {
      ok: false,
      title: "Gmail access was removed",
      body: "Reconnect your Gmail to let the agents work again.",
    };
  }
  return {
    ok: false,
    title: "Gmail needs attention",
    body: `The mailbox reported “${state}”. Reconnect to be safe.`,
  };
}

function greetingForNow(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

export function BossOffice({
  data,
  onApproveReview,
  onSkipReview,
  onMarkAlertRead,
}: BossOfficeProps) {
  const gmail = gmailStatus(data.profile);
  const activeCampaigns = data.campaigns.filter((c) => c.status === "active").length;

  // Optimistic hides so a decided slip leaves the desk immediately. The next
  // refresh also drops it server-side.
  const [hiddenReview, setHiddenReview] = useState<Set<string>>(new Set());
  const [hiddenAlerts, setHiddenAlerts] = useState<Set<number>>(new Set());
  const [slipBusy, setSlipBusy] = useState<string | null>(null);

  const reviewItems = data.reviewItems.filter((r) => !hiddenReview.has(r.id));
  const alerts = data.alerts.filter((a) => !hiddenAlerts.has(a.id));
  const visibleReview = reviewItems.slice(0, 2);
  const visibleAlerts = alerts.slice(0, 2);
  const slipsCount = data.reviewTotal + data.alerts.length;

  const firstName =
    data.profile?.name?.trim().split(/\s+/)[0] ||
    data.profile?.company?.trim().split(/\s+/)[0] ||
    "there";

  const briefing = useMemo(() => {
    if (!gmail.ok) {
      return "I can't send anything until Gmail is reconnected. Bring it back and the team will start moving.";
    }
    const bits: string[] = [];
    if (slipsCount > 0) {
      bits.push(
        `${slipsCount} thing${slipsCount === 1 ? "" : "s"} on your desk ${slipsCount === 1 ? "needs" : "need"} your OK.`,
      );
    }
    if (data.sentToday > 0) {
      bits.push(`The office sent ${data.sentToday} email${data.sentToday === 1 ? "" : "s"} today.`);
    } else if (data.sentTotal > 0) {
      bits.push("Nothing has gone out yet today.");
    }
    if (data.contactsTotal === 0) {
      bits.push("The rooms are empty — bring in some contacts and I'll put the team to work.");
    } else if (data.campaigns.length === 0) {
      bits.push(
        `${data.contactsTotal} contact${data.contactsTotal === 1 ? " is" : "s are"} on file, but there is no campaign yet.`,
      );
    } else if (bits.length === 0) {
      bits.push(
        `${activeCampaigns} campaign${activeCampaigns === 1 ? "" : "s"} and ${data.contactsTotal} contact${data.contactsTotal === 1 ? "" : "s"} are ready. Nothing needs you right now.`,
      );
    } else if (data.repliedLeads > 0) {
      bits.push(`${data.repliedLeads} lead${data.repliedLeads === 1 ? "" : "s"} replied so far.`);
    }
    return bits.slice(0, 2).join(" ");
  }, [gmail.ok, slipsCount, data, activeCampaigns]);

  async function runSlip(key: string, action: () => Promise<void>) {
    if (slipBusy) return;
    setSlipBusy(key);
    try {
      await action();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save that decision.");
    } finally {
      setSlipBusy(null);
    }
  }

  async function approve(id: string) {
    await runSlip(`approve-${id}`, async () => {
      await onApproveReview(id);
      setHiddenReview((s) => new Set(s).add(id));
      toast.success("Approved. The email will go out shortly.");
    });
  }

  async function skip(id: string) {
    await runSlip(`skip-${id}`, async () => {
      await onSkipReview(id);
      setHiddenReview((s) => new Set(s).add(id));
      toast.success("Skipped. Nothing was sent.");
    });
  }

  async function doneAlert(id: number) {
    await runSlip(`alert-${id}`, async () => {
      await onMarkAlertRead(id);
      setHiddenAlerts((s) => new Set(s).add(id));
    });
  }

  // ── Boss chat ───────────────────────────────────────────────────────
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, busy]);

  async function ask(text: string, confirm = false) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setInput("");
    if (!confirm) {
      setMessages((m) => [...m, { id: nid(), role: "user", text: trimmed }]);
    }
    try {
      const res = await invokeJson<{
        conversationId?: string;
        text?: string;
        rows?: AgentRow[];
        pending?: unknown;
        options?: AgentOption[];
      }>("agent", {
        message: trimmed,
        conversationId,
        confirm,
      });
      if (res.conversationId) setConversationId(res.conversationId);
      setMessages((m) => [
        ...m,
        {
          id: nid(),
          role: "boss",
          text: res.text || "Done.",
          rows: res.rows,
          pending: Boolean(res.pending),
          options: Array.isArray(res.options) && res.options.length > 0 ? res.options : undefined,
        },
      ]);
    } catch (e) {
      setMessages((m) => [
        ...m,
        {
          id: nid(),
          role: "boss",
          text: e instanceof Error ? e.message : "The Boss could not answer just now.",
          error: true,
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    void ask(input);
  }

  return (
    <section className="relative flex flex-col overflow-hidden rounded-2xl border border-violet-200/80 bg-gradient-to-b from-violet-50 via-card to-card shadow-sm dark:border-violet-900/60 dark:from-violet-950/40 dark:via-card dark:to-card">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-35 [background-image:radial-gradient(circle_at_1px_1px,var(--color-border)_1px,transparent_0)] [background-size:15px_15px]"
      />
      <div className="relative flex flex-col gap-3.5 p-4">
        {/* Header */}
        <div className="flex items-start gap-3">
          <div className="relative shrink-0">
            <AgentFigure variant="boss" size={56} />
            <span className="absolute bottom-2 right-0.5 h-3 w-3 rounded-full border-2 border-card bg-emerald-500" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              Boss office
            </p>
            <h2 className="text-base font-semibold leading-tight tracking-tight">Boss Agent</h2>
            <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
              Every agent reports to me. I bring only what needs you.
            </p>
          </div>
          <Link
            to="/agent"
            title="Open the full Boss chat"
            className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full border border-border/60 bg-background/60 px-2 py-1 text-[10px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
          >
            Full chat <ArrowUpRight className="h-3 w-3" />
          </Link>
        </div>

        {/* Spoken briefing */}
        <div className="rounded-2xl rounded-tl-md border border-violet-200/70 bg-background/80 px-3.5 py-2.5 text-sm leading-relaxed shadow-sm dark:border-violet-900/60">
          <span className="font-semibold">
            {greetingForNow()}, {firstName}.
          </span>{" "}
          <span className="text-muted-foreground">{briefing}</span>
        </div>

        {!gmail.ok && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-300/70 bg-amber-50/80 p-2.5 text-xs dark:border-amber-900/70 dark:bg-amber-950/30">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{gmail.title}</p>
              <p className="mt-0.5 text-muted-foreground">{gmail.body}</p>
            </div>
            <a
              href="/settings"
              className="shrink-0 text-xs font-semibold underline underline-offset-2"
            >
              Fix
            </a>
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 gap-2">
          <StatCard label="Sent today" value={data.sentToday} />
          <StatCard label="Replies" value={data.repliedLeads} />
          <StatCard label="Follow-ups" value={data.followupsTotal} />
          <StatCard label="Waiting on you" value={slipsCount} highlight={slipsCount > 0} />
        </div>

        {/* On your desk */}
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              On your desk
            </h3>
            {data.reviewTotal > 0 && (
              <Link
                to="/review"
                className="text-[11px] font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
              >
                Review page
              </Link>
            )}
          </div>

          {visibleReview.length === 0 && visibleAlerts.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-background/60 px-3 py-2 text-xs text-muted-foreground">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                <Check className="h-3 w-3" />
              </span>
              Desk is clear — nothing needs your OK.
            </div>
          ) : (
            <div className="max-h-60 space-y-2 overflow-y-auto pe-1">
              {visibleReview.map((item) => {
                const leadLabel =
                  item.lead?.name || item.lead?.company || item.lead?.email || "a contact";
                const busyThis =
                  slipBusy === `approve-${item.id}` || slipBusy === `skip-${item.id}`;
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-amber-300/70 bg-amber-50/80 p-2.5 dark:border-amber-900/70 dark:bg-amber-950/30"
                  >
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300">
                        <MailQuestion className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                          Permission slip · send email?
                        </p>
                        <p className="truncate text-sm font-medium">{leadLabel}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {item.draft_subject || "Draft email"}
                        </p>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <Button
                        size="sm"
                        className="h-8 px-3 text-xs"
                        disabled={busyThis}
                        onClick={() => void approve(item.id)}
                      >
                        {busyThis && slipBusy === `approve-${item.id}` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 px-3 text-xs"
                        disabled={busyThis}
                        onClick={() => void skip(item.id)}
                      >
                        Skip
                      </Button>
                      <Link
                        to="/review"
                        className="ms-auto text-[11px] font-medium underline underline-offset-2 text-muted-foreground hover:text-foreground"
                      >
                        Read it
                      </Link>
                    </div>
                  </div>
                );
              })}

              {visibleAlerts.map((alert) => {
                const busyThis = slipBusy === `alert-${alert.id}`;
                return (
                  <div
                    key={alert.id}
                    className="rounded-xl border border-border/70 bg-background/75 p-2.5"
                  >
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                        <Bell className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium leading-snug">{alert.title}</p>
                        {alert.body && (
                          <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                            {alert.body}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label="Mark update as done"
                        title="Got it"
                        disabled={busyThis}
                        onClick={() => void doneAlert(alert.id)}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border/60 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                      >
                        {busyThis ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        {timeAgo(alert.created_at)}
                      </span>
                      <a
                        href={alertHref(alert)}
                        className="text-[11px] font-medium underline underline-offset-2 text-muted-foreground hover:text-foreground"
                      >
                        Open
                      </a>
                    </div>
                  </div>
                );
              })}

              {(reviewItems.length > visibleReview.length ||
                alerts.length > visibleAlerts.length) && (
                <p className="text-[11px] text-muted-foreground">
                  {Math.max(0, data.reviewTotal - visibleReview.length) +
                    Math.max(0, alerts.length - visibleAlerts.length)}{" "}
                  more on the desk — the full list is in Review and your notifications.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Chat */}
        <div className="border-t border-border/60 pt-3">
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Ask the Boss
          </h3>

          {messages.length === 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {QUICK_ASKS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={busy}
                  onClick={() => void ask(q)}
                  className="rounded-full border border-border/70 bg-background/70 px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-foreground disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          ) : (
            <div
              ref={logRef}
              className="max-h-56 space-y-2 overflow-y-auto rounded-xl border border-border/50 bg-background/50 p-2.5"
            >
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={cn("flex", msg.role === "user" ? "justify-end" : "justify-start")}
                >
                  <div
                    className={cn(
                      "max-w-[88%] rounded-2xl px-3 py-2 text-xs leading-relaxed",
                      msg.role === "user"
                        ? "bg-primary text-primary-foreground"
                        : msg.error
                          ? "border border-destructive/40 bg-destructive/5 text-destructive"
                          : "border border-border/70 bg-card",
                    )}
                  >
                    <p className="whitespace-pre-wrap">{msg.text}</p>
                    {msg.rows && msg.rows.length > 0 && (
                      <dl className="mt-1.5 space-y-0.5 border-t border-border/60 pt-1.5">
                        {msg.rows.map((r, i) => (
                          <div key={i} className="flex justify-between gap-3">
                            <dt className="truncate text-muted-foreground">{r.label}</dt>
                            <dd className="shrink-0 font-medium">{r.value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {msg.options && msg.options.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {msg.options.map((o) => (
                          <button
                            key={o.label}
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              if (o.href) window.location.href = o.href;
                              else if (o.message) void ask(o.message);
                            }}
                            className="rounded-full border border-border bg-background px-2.5 py-1 text-[11px] font-medium hover:bg-muted disabled:opacity-50"
                          >
                            {o.label}
                          </button>
                        ))}
                      </div>
                    )}
                    {msg.pending && (
                      <div className="mt-2 flex gap-1.5">
                        <Button
                          size="sm"
                          className="h-7 px-2.5 text-[11px]"
                          disabled={busy}
                          onClick={() => void ask("yes", true)}
                        >
                          Yes, do it
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-[11px]"
                          disabled={busy}
                          onClick={() => void ask("no", true)}
                        >
                          No
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {busy && (
                <div className="flex justify-start">
                  <div className="flex items-center gap-1.5 rounded-2xl border border-border/70 bg-card px-3 py-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3 w-3 animate-spin" /> Boss is checking…
                  </div>
                </div>
              )}
            </div>
          )}

          <form onSubmit={onSubmit} className="mt-2 flex items-center gap-2">
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Tell the Boss what you need…"
              aria-label="Ask the Boss"
              className="h-9 min-w-0 flex-1 rounded-full border border-border bg-background px-3.5 text-xs outline-none placeholder:text-muted-foreground focus:border-primary"
            />
            <Button
              type="submit"
              size="icon"
              aria-label="Send to Boss"
              className="h-9 w-9 shrink-0 rounded-full"
              disabled={busy || !input.trim()}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
            </Button>
          </form>
        </div>
      </div>
    </section>
  );
}

function StatCard({
  label,
  value,
  highlight,
}: {
  label: string;
  value: number;
  highlight?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border px-3 py-2",
        highlight
          ? "border-amber-300/70 bg-amber-50/80 dark:border-amber-900/70 dark:bg-amber-950/30"
          : "border-border/60 bg-background/65",
      )}
    >
      <div className="text-xl font-semibold leading-none tabular-nums">{value}</div>
      <div className="mt-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
    </div>
  );
}
