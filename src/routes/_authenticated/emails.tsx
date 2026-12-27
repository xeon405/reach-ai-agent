import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { countBotAutoReplies } from "@/lib/reply-metrics";
import {
  Loader2, Send, RefreshCw, ShieldCheck, ShieldAlert, ShieldX, Shield,
  MessageSquare, User, Bot, AlertTriangle, Bell, CheckCircle, XCircle,
  Hand, Clock, Eye, RotateCcw, ArrowLeft,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/emails")({
  // Lets a notification deep-link straight to the thread it is about, e.g.
  // /emails?lead=<id> or /emails?thread=<email id>, instead of dumping the
  // owner on an undifferentiated inbox list.
  validateSearch: (s: Record<string, unknown>) => ({
    lead: typeof s.lead === "string" && s.lead ? s.lead : undefined,
    thread: typeof s.thread === "string" && s.thread ? s.thread : undefined,
  }),
  head: () => ({
    meta: [{ title: "Emails — OutshipAi" }],
  }),
  component: EmailsPage,
});

type EmailRow = {
  id: string; subject: string | null; body: string | null; sent_at: string;
  opened: boolean; replied: boolean; reply_sentiment: string | null;
  ai_draft: string | null; ai_turns: number | null; ai_paused: boolean;
  autoreplied: boolean; gmail_thread_id: string | null;
  last_lead_msg_at: string | null; last_ai_msg_at: string | null;
  lead_id: string | null; campaign_id: string | null;
  lead?: {
    id: string; name: string | null; email: string | null; company: string | null;
    status: string; lifecycle: string | null; conv_mode: string | null;
  } | null;
};

type Classification = {
  id: number; lead_id: string | null; message_id: string | null;
  intent: string | null; confidence: number | null;
  interested: boolean | null; booking_intent: boolean | null;
  unsubscribe: boolean | null; sentiment: string | null;
  requires_human: boolean | null; suggested_action: string | null;
  created_at: string;
};

type OwnerAlert = {
  id: number; lead_id: string | null; kind: string; title: string;
  body: string | null; priority: string; read: boolean; created_at: string;
};

type AuditEvent = {
  id: number; lead_id: string | null; event: string;
  payload: Record<string, unknown> | null; created_at: string;
};

const INTENT_STYLE: Record<string, { label: string; icon: React.ReactNode; cls: string }> = {
  interested: { label: "Interested", icon: <CheckCircle className="h-3.5 w-3.5" />, cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" },
  booking: { label: "Booking", icon: <Clock className="h-3.5 w-3.5" />, cls: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400" },
  question: { label: "Question", icon: <MessageSquare className="h-3.5 w-3.5" />, cls: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400" },
  objection: { label: "Objection", icon: <ShieldAlert className="h-3.5 w-3.5" />, cls: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400" },
  not_interested: { label: "Not Interested", icon: <XCircle className="h-3.5 w-3.5" />, cls: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" },
  unsubscribe: { label: "Unsubscribe", icon: <XCircle className="h-3.5 w-3.5" />, cls: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" },
  unclear: { label: "Unclear", icon: <Eye className="h-3.5 w-3.5" />, cls: "bg-gray-100 text-gray-700 dark:bg-gray-900/30 dark:text-gray-400" },
  autoresponder: { label: "Bot reply", icon: <Bot className="h-3.5 w-3.5" />, cls: "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400" },
  other: { label: "Other", icon: <Shield className="h-3.5 w-3.5" />, cls: "bg-gray-100 text-gray-700 dark:bg-gray-900/30 dark:text-gray-400" },
};

const LIFECYCLE_STYLE: Record<string, string> = {
  CONTACTED: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
  REPLIED: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
  INTERESTED: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
  BOOKING: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400",
  UNSUBSCRIBED: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  BOUNCED: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  HUMAN_TAKEOVER: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
};

/** Three buckets, not ten labels. The detailed intent is still shown, but the
 *  owner only has to make one decision: talk now, follow up later, or stop. */
type Bucket = "interested" | "not_now" | "stop" | "other";

const BUCKET_STYLE: Record<Bucket, { label: string; cls: string }> = {
  interested: { label: "Interested", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300" },
  not_now: { label: "Not now", cls: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300" },
  stop: { label: "Stop", cls: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300" },
  other: { label: "Other", cls: "bg-muted text-muted-foreground" },
};

const BUCKET_RANK: Record<Bucket, number> = { interested: 0, not_now: 1, stop: 2, other: 3 };

function bucketOf(email: EmailRow, cls?: Classification): Bucket {
  if (
    email.lead?.lifecycle === "UNSUBSCRIBED" ||
    cls?.unsubscribe === true ||
    cls?.intent === "unsubscribe"
  ) {
    return "stop";
  }
  // Automatic out-of-office replies are not a human "not now" verdict: they
  // stay neutral and surface as the purple Auto-reply label, never Not now.
  if (cls?.intent === "autoresponder") return "other";
  if (
    cls?.interested === true ||
    cls?.booking_intent === true ||
    ["interested", "booking", "question", "objection"].includes(cls?.intent ?? "")
  ) {
    return "interested";
  }
  if (cls?.intent === "not_interested" || cls?.interested === false) return "not_now";
  return "other";
}

/** One conversation card per lead/canonical thread, not one per emails_sent row. */
type Conversation = {
  id: string; // canonical (latest) emails_sent row id
  leadId: string | null;
  latest: EmailRow;
  rows: EmailRow[];
};

function EmailsPage() {
  const { lead: leadParam, thread: threadParam } = Route.useSearch();
  const [emails, setEmails] = useState<EmailRow[]>([]);
  const [classifications, setClassifications] = useState<Classification[]>([]);
  const [alerts, setAlerts] = useState<OwnerAlert[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [bucket, setBucket] = useState<Bucket | "all">("all");
  const [editing, setEditing] = useState<Record<string, string>>({});
  const [sending, setSending] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAlerts, setShowAlerts] = useState(false);

  useEffect(() => { loadAll(); }, []);

  async function loadAll() {
    setLoading(true);
    try {
    const [emailRes, clsRes, alertRes, auditRes] = await Promise.all([
      supabase.from("emails_sent")
        .select("id, subject, body, sent_at, opened, replied, reply_sentiment, ai_draft, ai_turns, ai_paused, autoreplied, gmail_thread_id, last_lead_msg_at, last_ai_msg_at, lead_id, campaign_id, lead:leads(id, name, email, company, status, lifecycle, conv_mode)")
        .order("sent_at", { ascending: false })
        .limit(100),
      supabase.from("ai_classifications")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200),
      supabase.from("owner_alerts")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase.from("audit_events")
        .select("id, lead_id, event, payload, created_at")
        .order("created_at", { ascending: false })
        .limit(200),
    ]);
    setEmails((emailRes.data as EmailRow[]) ?? []);
    setClassifications((clsRes.data as Classification[]) ?? []);
    setAlerts((alertRes.data as OwnerAlert[]) ?? []);
    setAuditEvents((auditRes.data as AuditEvent[]) ?? []);
    } catch (e) {
      console.error("emails: failed to load inbox", e);
    } finally {
      setLoading(false);
    }
  }

  const conversations = useMemo<Conversation[]>(() => {
    // Group every outbound row by lead (rows arrive newest first). The latest
    // sent row is the canonical thread state; older follow-up rows never get
    // their own card, reply flag or alert.
    const map = new Map<string, Conversation>();
    for (const e of emails) {
      const key = e.lead_id ? `lead:${e.lead_id}` : `email:${e.id}`;
      const prev = map.get(key);
      if (!prev) {
        map.set(key, { id: e.id, leadId: e.lead_id, latest: e, rows: [e] });
      } else {
        prev.rows.push(e);
        if (new Date(e.sent_at).getTime() > new Date(prev.latest.sent_at).getTime()) {
          prev.latest = e;
          prev.id = e.id;
        }
      }
    }
    return [...map.values()];
  }, [emails]);

  const conversationByRowId = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of conversations) for (const r of c.rows) map.set(r.id, c.id);
    return map;
  }, [conversations]);

  const selectedEmail = useMemo(
    () => conversations.find((c) => c.id === selected)?.latest,
    [conversations, selected],
  );

  const latestClsFor = (e: EmailRow) =>
    e.lead_id ? classifications.find((c) => c.lead_id === e.lead_id) : undefined;

  const buckets = useMemo(() => {
    const map = new Map<string, Bucket>();
    for (const c of conversations) map.set(c.id, bucketOf(c.latest, latestClsFor(c.latest)));
    return map;
    // latestClsFor only reads classifications; listing it keeps the memo honest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations, classifications]);

  const counts = useMemo(() => {
    const c: Record<Bucket | "all", number> = { all: conversations.length, interested: 0, not_now: 0, stop: 0, other: 0 };
    for (const conv of conversations) c[buckets.get(conv.id) ?? "other"] += 1;
    return c;
  }, [conversations, buckets]);

  const visibleConversations = useMemo(() => {
    const time = (c: Conversation) => new Date(c.latest.last_lead_msg_at ?? c.latest.sent_at).getTime();
    return conversations
      .filter((c) => bucket === "all" || buckets.get(c.id) === bucket)
      .sort((a, b) => {
        const ra = BUCKET_RANK[buckets.get(a.id) ?? "other"];
        const rb = BUCKET_RANK[buckets.get(b.id) ?? "other"];
        return ra - rb || time(b) - time(a);
      });
  }, [conversations, bucket, buckets]);

  // Deep-link from a notification: once the inbox has loaded, open the thread
  // the owner actually clicked on. ?thread=<any sequence row id> resolves to
  // its grouped lead conversation; ?lead= opens the same canonical card.
  // Cleared afterwards so choosing another thread by hand is not overridden.
  const deepLinkHandled = useRef(false);
  useEffect(() => {
    if (deepLinkHandled.current || loading || conversations.length === 0) return;
    if (!threadParam && !leadParam) return;
    deepLinkHandled.current = true;
    const target = threadParam
      ? (() => {
          const convId = conversationByRowId.get(threadParam);
          return convId ? conversations.find((c) => c.id === convId) : undefined;
        })()
      : conversations.find((c) => c.leadId === leadParam);
    if (target) setSelected(target.id);
  }, [loading, conversations, conversationByRowId, leadParam, threadParam]);

  const selectedClassifications = useMemo(() => {
    if (!selectedEmail?.lead_id) return [];
    return classifications.filter((c) => c.lead_id === selectedEmail.lead_id);
  }, [classifications, selectedEmail]);

  // Out-of-office replies are not human replies: show them in their own
  // neutral timeline event, never inside the "Lead replied" event.
  const selectedHumanClassifications = useMemo(
    () => selectedClassifications.filter((c) => c.intent !== "autoresponder"),
    [selectedClassifications],
  );
  const selectedAutoClassifications = useMemo(
    () => selectedClassifications.filter((c) => c.intent === "autoresponder"),
    [selectedClassifications],
  );

  // Bot replies are counted separately from human replies: an out-of-office
  // autoresponder is an automatic bot message, never a real human reply.
  const botReplyCount = useMemo(() => countBotAutoReplies(classifications), [classifications]);

  const selectedAlerts = useMemo(() => {
    if (!selectedEmail?.lead_id) return [];
    return alerts.filter((a) => a.lead_id === selectedEmail.lead_id);
  }, [alerts, selectedEmail]);

  const selectedAudit = useMemo(() => {
    if (!selectedEmail?.lead_id) return [];
    return auditEvents.filter((a) => a.lead_id === selectedEmail.lead_id);
  }, [auditEvents, selectedEmail]);

  const unreadAlerts = useMemo(() => alerts.filter((a) => !a.read).length, [alerts]);

  async function sendReply(e: EmailRow) {
    const text = editing[e.id] ?? "";
    const usingCustom = text.trim().length > 0;
    setSending(e.id);
    try {
      const { data, error } = await supabase.functions.invoke("send-reply", {
        body: usingCustom ? { emailId: e.id, body: text } : { emailId: e.id, regenerate: true },
      });
      if (error) throw new Error(error.message);
      toast.success(`Reply sent to ${e.lead?.email ?? "lead"}`);
      setEditing((p) => ({ ...p, [e.id]: "" }));
      await loadAll();
      return data;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send reply");
    } finally {
      setSending(null);
    }
  }

  async function markAlertRead(id: number) {
    await supabase.from("owner_alerts").update({ read: true }).eq("id", id);
    setAlerts((prev) => prev.map((a) => a.id === id ? { ...a, read: true } : a));
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-4 w-64" />
          </div>
        </div>
        <div className="space-y-2">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="flex items-center gap-4 rounded-xl border border-border/50 p-4">
              <Skeleton className="h-10 w-10 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-3 w-2/3" />
              </div>
              <Skeleton className="h-8 w-24" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold tracking-tight">Conversations</h1>
          <p className="mt-1 text-base text-muted-foreground">
            {conversations.length} threads · {conversations.filter((c) => c.rows.some((r) => r.replied)).length} human replies · {botReplyCount} bot replies · {conversations.filter((c) => c.rows.some((r) => r.ai_draft)).length} drafts ready · {conversations.filter((c) => c.latest.ai_paused).length} paused
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Replies land here and in your Gmail. Open a thread to read it and answer personally.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="rounded-full" onClick={() => setShowAlerts(!showAlerts)}>
            <Bell className="h-3.5 w-3.5" />
            Alerts
            {unreadAlerts > 0 && <Badge variant="secondary" className="inline-flex h-4 min-w-4 items-center justify-center px-1 text-xs">{unreadAlerts}</Badge>}
          </Button>
          <Button variant="outline" size="sm" className="rounded-full px-3" onClick={loadAll} aria-label="Refresh conversations">
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Three buckets: talk now, follow up later, stop. Interested threads
          always rise to the top of "All". */}
      <div className="no-scrollbar -mx-1 flex shrink-0 items-center gap-1.5 overflow-x-auto px-1 pb-0.5">
        {([
          ["all", "All"],
          ["interested", "Interested"],
          ["not_now", "Not now"],
          ["stop", "Stop"],
          ["other", "Other"],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setBucket(key)}
            className={`min-h-10 shrink-0 rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
              bucket === key
                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                : "border-border/70 bg-card text-muted-foreground hover:border-foreground/20 hover:text-foreground"
            }`}
          >
            {label}
            <span className="ml-1.5 opacity-70">{counts[key]}</span>
          </button>
        ))}
      </div>
      {bucket === "interested" && counts.interested > 0 && (
        <p className="text-sm text-muted-foreground">
          These people asked to keep talking. Reply yourself or open the thread to take over.
        </p>
      )}
      {bucket === "stop" && counts.stop > 0 && (
        <p className="text-sm text-muted-foreground">
          These asked us to stop. They are suppressed and will not be contacted again.
        </p>
      )}

      {/* Alerts Panel */}
      {showAlerts && (
        <div className="space-y-3 rounded-2xl border border-border/70 bg-card p-4 shadow-[var(--shadow-card)]">
          <h2 className="text-sm font-semibold text-foreground/80">Owner Alerts</h2>
          {alerts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No alerts yet.</p>
          ) : (
            <div className="divide-y divide-border">
              {alerts.map((a) => (
                <div key={a.id} className={`flex items-start gap-3 py-2 ${a.read ? "opacity-50" : ""}`}>
                  <div className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${a.read ? "bg-muted" : a.priority === "high" ? "bg-red-500" : "bg-blue-500"}`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">{a.title}</span>
                      <Badge variant="secondary" className="text-xs">{a.kind}</Badge>
                      {!a.read && (
                        <Button variant="ghost" size="sm" className="h-6 text-xs" onClick={() => markAlertRead(a.id)}>
                          Mark read
                        </Button>
                      )}
                    </div>
                    {a.body && <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{a.body}</p>}
                    <span className="text-xs text-muted-foreground/60">{new Date(a.created_at).toLocaleString()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_420px]">
        {/* Email list */}
        <div className={`min-w-0 space-y-2.5 ${selectedEmail ? "hidden lg:block" : ""}`}>
          {visibleConversations.length === 0 ? (
            conversations.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center sm:p-10">
                <MessageSquare className="mx-auto h-8 w-8 text-muted-foreground" />
                <p className="mt-3 text-lg font-semibold">No conversations yet</p>
                <p className="mx-auto mt-1 max-w-md text-base text-muted-foreground">
                  When your campaign sends its first emails — and when anyone replies — the threads
                  appear here. Replies also land in your real Gmail inbox.
                </p>
                <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
                  <Button asChild>
                    <Link to="/campaigns">
                      <Send className="h-4 w-4" /> Go to campaigns
                    </Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link to="/review">
                      <CheckCircle className="h-4 w-4" /> Check email review
                    </Link>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
                <p className="text-base font-medium">No threads in this bucket.</p>
                <Button variant="outline" className="mt-3" onClick={() => setBucket("all")}>
                  Show all threads
                </Button>
              </div>
            )
          ) : visibleConversations.map((conv) => {
            const e = conv.latest;
            const lead = e.lead;
            const latestCls = latestClsFor(e);
            const rowBucket = buckets.get(conv.id) ?? "other";
            const hasDraft = !!e.ai_draft;
            const hasReplied = conv.rows.some((r) => r.replied);
            return (
              <button
                key={conv.id}
                onClick={() => { setSelected(conv.id); setShowAlerts(false); }}
                className={`w-full rounded-2xl border p-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-card)] ${
                  selected === conv.id ? "border-primary bg-primary/5 shadow-sm" : "border-border/70 bg-card"
                } ${hasDraft ? "ring-2 ring-emerald-500/25" : ""}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    {lead?.lifecycle && LIFECYCLE_STYLE[lead.lifecycle] ? (
                      <Badge className={`text-xs shrink-0 ${LIFECYCLE_STYLE[lead.lifecycle]}`}>{lead.lifecycle}</Badge>
                    ) : (
                      <Badge variant="secondary" className="text-xs shrink-0">{lead?.status ?? "sent"}</Badge>
                    )}
                    <span className="min-w-0 truncate text-sm font-medium">{lead?.company ?? lead?.name ?? "Unknown"}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className={`rounded-full px-1.5 py-0.5 text-xs font-medium ${BUCKET_STYLE[rowBucket].cls}`}>
                      {BUCKET_STYLE[rowBucket].label}
                    </span>
                    {e.ai_turns != null && e.ai_turns > 0 && (
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <MessageSquare className="h-3 w-3" /> {e.ai_turns}
                      </span>
                    )}
                    {e.ai_paused && <Hand className="h-3.5 w-3.5 text-amber-500" />}
                    {hasDraft && <Bot className="h-3.5 w-3.5 text-emerald-500" />}
                  </div>
                </div>
                <div className="mt-1 flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                  <span className="min-w-0 truncate">{e.subject ?? "(no subject)"}</span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  <span className="min-w-0 max-w-full truncate">{lead?.email}</span>
                  {hasReplied && <span className="shrink-0 text-emerald-600">· Replied</span>}
                  {latestCls && (
                    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-xs font-medium ${INTENT_STYLE[latestCls.intent ?? "other"]?.cls ?? ""}`}>
                      {INTENT_STYLE[latestCls.intent ?? "other"]?.icon}
                      {INTENT_STYLE[latestCls.intent ?? "other"]?.label ?? latestCls.intent}
                    </span>
                  )}
                  <span className="ml-auto shrink-0">{new Date(e.sent_at).toLocaleDateString()}</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Detail panel */}
        <div className={`min-w-0 space-y-4 ${selectedEmail ? "" : "hidden lg:block"}`}>
          {selectedEmail ? (
            <>
              <button
                onClick={() => setSelected(null)}
                className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card px-3.5 py-1.5 text-xs font-medium text-muted-foreground shadow-sm transition-colors hover:text-foreground lg:hidden"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> All conversations
              </button>
              {/* Lead info */}
              <div className="space-y-3 rounded-2xl border border-border/70 bg-card p-4 shadow-[var(--shadow-card)] sm:p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-foreground/80">Lead</h2>
                  {selectedEmail.lead?.conv_mode && (
                    <Badge variant={
                      selectedEmail.lead.conv_mode === "HUMAN" || selectedEmail.lead.conv_mode === "AI_OVERRIDDEN" ? "destructive"
                        : selectedEmail.lead.conv_mode === "PAUSED" ? "secondary"
                        : "default"
                    }>
                      {selectedEmail.lead.conv_mode === "HUMAN" ? "Owner taking over" :
                       selectedEmail.lead.conv_mode === "AI_OVERRIDDEN" ? "Needs owner" :
                       selectedEmail.lead.conv_mode === "PAUSED" ? "Paused" :
                       selectedEmail.lead.conv_mode === "AI_AUTOPILOT" ? "AI Autopilot" :
                       selectedEmail.lead.conv_mode}
                    </Badge>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2 sm:gap-2">
                  <div className="min-w-0 break-words"><span className="text-muted-foreground">Name:</span> {selectedEmail.lead?.name ?? "—"}</div>
                  <div className="min-w-0 break-words"><span className="text-muted-foreground">Email:</span> {selectedEmail.lead?.email ?? "—"}</div>
                  <div className="min-w-0 break-words"><span className="text-muted-foreground">Company:</span> {selectedEmail.lead?.company ?? "—"}</div>
                  <div className="min-w-0 break-words"><span className="text-muted-foreground">Lifecycle:</span> {selectedEmail.lead?.lifecycle ?? "—"}</div>
                </div>
                {/* Takeover status */}
                {(selectedEmail.lead?.conv_mode === "HUMAN" || selectedEmail.lead?.conv_mode === "AI_OVERRIDDEN") && (
                  <div className="rounded-lg bg-amber-50 dark:bg-amber-950/20 p-3 text-xs text-amber-700 dark:text-amber-400">
                    {selectedEmail.lead.conv_mode === "HUMAN"
                      ? "AI has stopped replying — you took over this conversation manually."
                      : "Booking intent detected but no website link configured. AI stepped back — reply from your Gmail."}
                  </div>
                )}
              </div>

              {/* Conversation timeline */}
              <div className="space-y-3 rounded-2xl border border-border/70 bg-card p-4 shadow-[var(--shadow-card)] sm:p-5">
                <h2 className="text-sm font-semibold text-foreground/80">Conversation</h2>
                <div className="space-y-3">
                  {/* Original email */}
                  <TimelineEvent
                    icon={<Send className="h-3.5 w-3.5" />}
                    label="You sent"
                    time={selectedEmail.sent_at}
                    color="text-blue-500"
                  >
                    <p className="text-sm font-medium">{selectedEmail.subject ?? "(no subject)"}</p>
                    {selectedEmail.body && <p className="text-xs text-muted-foreground line-clamp-3 mt-1">{selectedEmail.body}</p>}
                  </TimelineEvent>

                  {/* AI reply (if any) */}
                  {selectedEmail.ai_draft && (
                    <TimelineEvent
                      icon={<Bot className="h-3.5 w-3.5" />}
                      label={selectedEmail.autoreplied ? "AI replied" : "AI drafted"}
                      time={selectedEmail.last_ai_msg_at ?? undefined}
                      color="text-emerald-500"
                    >
                      <p className="text-sm whitespace-pre-wrap">{selectedEmail.ai_draft}</p>
                      {selectedEmail.ai_turns != null && selectedEmail.ai_turns > 0 && (
                        <p className="text-xs text-muted-foreground mt-1">Turn {selectedEmail.ai_turns}</p>
                      )}
                    </TimelineEvent>
                  )}

                  {/* Lead reply (if any) */}
                  {selectedEmail.replied && selectedEmail.last_lead_msg_at && (
                    <TimelineEvent
                      icon={<User className="h-3.5 w-3.5" />}
                      label={`${selectedEmail.lead?.name ?? "Lead"} replied`}
                      time={selectedEmail.last_lead_msg_at}
                      color="text-orange-500"
                    >
                      {selectedHumanClassifications.length > 0 && (
                        <div className="space-y-1">
                          {selectedHumanClassifications.slice(0, 5).map((c) => (
                            <div key={c.id} className="flex items-center gap-2 flex-wrap">
                              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${INTENT_STYLE[c.intent ?? "other"]?.cls ?? ""}`}>
                                {INTENT_STYLE[c.intent ?? "other"]?.icon}
                                {INTENT_STYLE[c.intent ?? "other"]?.label ?? c.intent}
                              </span>
                              {c.confidence != null && (
                                <span className="text-xs text-muted-foreground">
                                  {Math.round(c.confidence * 100)}%
                                </span>
                              )}
                              {c.requires_human && <Badge variant="destructive" className="text-xs">Needs human</Badge>}
                              <span className="text-xs text-muted-foreground/60">{new Date(c.created_at).toLocaleString()}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </TimelineEvent>
                  )}

                  {/* Automatic out-of-office reply: informational only, never
                      counted as a human reply, never advances the lead. */}
                  {selectedAutoClassifications.length > 0 && (
                    <TimelineEvent
                      icon={<Bot className="h-3.5 w-3.5" />}
                      label="Bot reply (auto-reply — not a human reply)"
                      time={selectedAutoClassifications[0]?.created_at}
                      color="text-purple-500"
                    >
                      <div className="space-y-1">
                        {selectedAutoClassifications.slice(0, 3).map((c) => (
                          <div key={c.id} className="flex items-center gap-2 flex-wrap">
                            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${INTENT_STYLE.autoresponder.cls}`}>
                              {INTENT_STYLE.autoresponder.icon}
                              Bot reply
                            </span>
                            <span className="text-xs text-muted-foreground">
                              Automatic out-of-office reply from a bot — follow-ups continue as scheduled.
                            </span>
                            <span className="text-xs text-muted-foreground/60">{new Date(c.created_at).toLocaleString()}</span>
                          </div>
                        ))}
                      </div>
                    </TimelineEvent>
                  )}

                  {/* Audit trail */}
                  {selectedAudit.length > 0 && (
                    <TimelineEvent
                      icon={<Clock className="h-3.5 w-3.5" />}
                      label="Events"
                      color="text-gray-500"
                    >
                      <div className="space-y-1">
                        {selectedAudit.slice(0, 10).map((a) => (
                          <div key={a.id} className="flex items-center gap-2 text-xs">
                            <Badge variant="secondary" className="text-xs">{a.event}</Badge>
                            <span className="text-muted-foreground/60">{new Date(a.created_at).toLocaleString()}</span>
                          </div>
                        ))}
                      </div>
                    </TimelineEvent>
                  )}
                </div>
              </div>

              {/* Send reply */}
              {selectedEmail.replied && !selectedEmail.ai_paused && selectedEmail.lead?.conv_mode !== "HUMAN" && (
                <div className="space-y-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 sm:p-5">
                  <h2 className="text-sm font-semibold text-emerald-600">Send Reply</h2>
                  <textarea
                    value={editing[selectedEmail.id] ?? selectedEmail.ai_draft ?? ""}
                    onChange={(ev) => setEditing((p) => ({ ...p, [selectedEmail.id]: ev.target.value }))}
                    rows={5}
                    placeholder="Type a custom reply or edit the AI draft..."
                    className="w-full rounded-xl border border-input bg-card p-3 text-sm shadow-sm outline-none focus:ring-2 focus:ring-ring/25"
                  />
                  <Button
                    onClick={() => sendReply(selectedEmail)}
                    disabled={sending === selectedEmail.id}
                    className="w-full bg-primary"
                  >
                    {sending === selectedEmail.id
                      ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Sending...</>
                      : <><Send className="mr-2 h-4 w-4" /> Send from my Gmail</>}
                  </Button>
                  <p className="text-xs text-muted-foreground text-center">
                    This marks you as the conversation owner. AI will stop auto-replying.
                  </p>
                </div>
              )}

              {/* Takeover badge */}
              {selectedEmail.ai_paused && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-center dark:border-amber-800 dark:bg-amber-950/20">
                  <Hand className="h-5 w-5 text-amber-500 mx-auto mb-2" />
                  <p className="text-sm font-medium text-amber-700 dark:text-amber-400">AI Paused</p>
                  <p className="text-xs text-muted-foreground">
                    {selectedEmail.lead?.conv_mode === "AI_OVERRIDDEN"
                      ? "Booking detected without a website link. Reply from your Gmail."
                      : "Owner took over or turn budget exhausted. AI is standing down."}
                  </p>
                </div>
              )}
            </>
          ) : (
            <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
              <MessageSquare className="h-8 w-8 mx-auto mb-3 opacity-30" />
              <p>Select a conversation to view details</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TimelineEvent({ icon, label, time, color, children }: {
  icon: React.ReactNode; label: string; time?: string; color: string; children: React.ReactNode;
}) {
  return (
    <div className="flex gap-3">
      <div className="flex flex-col items-center">
        <div className={`flex h-7 w-7 items-center justify-center rounded-full border border-border bg-background ${color}`}>
          {icon}
        </div>
        <div className="h-full w-px bg-border" />
      </div>
      <div className="min-w-0 flex-1 pb-4">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
          {time && <span className="text-xs text-muted-foreground/60">{new Date(time).toLocaleString()}</span>}
        </div>
        <div className="mt-1 min-w-0 break-words">{children}</div>
      </div>
    </div>
  );
}
