import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  buildManualMeetingRow,
  defaultMeetingTimeLocal,
  formatMeetingTime,
  meetingLinkList,
  splitMeetings,
} from "@/lib/meetings";
import {
  CalendarCheck,
  CalendarDays,
  Check,
  Clock,
  ExternalLink,
  Loader2,
  Mail,
  MapPin,
  RefreshCw,
  User,
} from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/meetings")({
  head: () => ({
    meta: [{ title: "Meetings — OutshipAi" }],
  }),
  component: MeetingsPage,
});

type LeadLite = {
  id: string;
  name: string | null;
  company: string | null;
  email: string | null;
  job_title: string | null;
  campaign_id: string | null;
  status: string | null;
  lifecycle: string | null;
};

type CampaignLite = { id: string; name: string };

type MeetingRow = {
  id: string;
  lead_id: string | null;
  campaign_id: string | null;
  status: string;
  provider: string | null;
  provider_event_id: string | null;
  booked_at: string;
  start_time: string | null;
  end_time: string | null;
  timezone: string | null;
  invitee_email: string | null;
  metadata: unknown;
};

type ClassificationRow = {
  id: number;
  lead_id: string | null;
  intent: string | null;
  confidence: number | null;
  reason: string | null;
  suggested_action: string | null;
  booking_intent: boolean | null;
  created_at: string;
};

type MarkTarget = {
  source: "booking_request" | "manual";
  leadId?: string;
  classificationId?: number | null;
};

const TERMINAL_LIFECYCLES = new Set([
  "UNSUBSCRIBED",
  "BOUNCED",
  "SUPPRESSED",
  "LOST",
  "HUMAN_TAKEOVER",
  "CUSTOMER",
]);

function statusBadge(status: string) {
  const s = String(status ?? "scheduled").toLowerCase();
  if (s === "scheduled") return "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400";
  if (s === "cancelled") return "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400";
  if (s === "completed") return "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400";
  if (s === "no_show") return "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400";
  return "bg-muted text-muted-foreground";
}

function leadLabel(lead: LeadLite | undefined, fallback?: string | null): string {
  if (lead) {
    if (lead.name && lead.company && lead.name.toLowerCase() !== lead.company.toLowerCase()) {
      return `${lead.name} · ${lead.company}`;
    }
    return lead.name || lead.company || lead.email || fallback || "Unknown lead";
  }
  return fallback || "Unknown lead";
}

function MeetingsPage() {
  const [userId, setUserId] = useState<string | null>(null);
  const [meetings, setMeetings] = useState<MeetingRow[]>([]);
  const [classifications, setClassifications] = useState<ClassificationRow[]>([]);
  const [leads, setLeads] = useState<LeadLite[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<"upcoming" | "past">("upcoming");

  const [markOpen, setMarkOpen] = useState(false);
  const [markTarget, setMarkTarget] = useState<MarkTarget>({ source: "manual" });
  const [markLeadId, setMarkLeadId] = useState("");
  const [markTime, setMarkTime] = useState("");
  const [markTimezone, setMarkTimezone] = useState("");
  const [markLink, setMarkLink] = useState("");
  const [markNote, setMarkNote] = useState("");
  const [marking, setMarking] = useState(false);

  const loadAll = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    try {
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData.user?.id ?? null;
      setUserId(uid);
      if (!uid) return;
      const [meetRes, clsRes, leadsRes, campsRes] = await Promise.all([
        supabase
          .from("meetings")
          .select(
            "id, lead_id, campaign_id, status, provider, provider_event_id, booked_at, start_time, end_time, timezone, invitee_email, metadata",
          )
          .order("booked_at", { ascending: false })
          .limit(500),
        supabase
          .from("ai_classifications")
          .select(
            "id, lead_id, intent, confidence, reason, suggested_action, booking_intent, created_at",
          )
          .order("created_at", { ascending: false })
          .limit(500),
        supabase
          .from("leads")
          .select("id, name, company, email, job_title, campaign_id, status, lifecycle")
          .order("created_at", { ascending: false })
          .limit(1000),
        supabase.from("campaigns").select("id, name"),
      ]);
      if (meetRes.error) throw meetRes.error;
      if (leadsRes.error) throw leadsRes.error;
      setMeetings((meetRes.data as MeetingRow[] | null) ?? []);
      setClassifications((clsRes.data as ClassificationRow[] | null) ?? []);
      setLeads((leadsRes.data as LeadLite[] | null) ?? []);
      setCampaigns((campsRes.data as CampaignLite[] | null) ?? []);
    } catch (e) {
      console.error("meetings: failed to load", e);
      toast.error("Could not load meetings. Please try again.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const leadsById = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);
  const campaignName = useMemo(
    () => new Map(campaigns.map((c) => [c.id, c.name])),
    [campaigns],
  );

  const { upcoming, past } = useMemo(() => splitMeetings(meetings), [meetings]);

  const bookingRequests = useMemo(() => {
    // Latest classification per lead decides whether the request is still open.
    const latestByLead = new Map<string, ClassificationRow>();
    for (const c of classifications) {
      if (!c.lead_id || latestByLead.has(c.lead_id)) continue;
      latestByLead.set(c.lead_id, c);
    }
    // Leads that already have an active/settled meeting are no longer open requests.
    const bookedLeads = new Set(
      meetings
        .filter((m) => m.lead_id && (m.status === "scheduled" || m.status === "completed"))
        .map((m) => m.lead_id as string),
    );
    return [...latestByLead.values()].filter((c) => {
      if (!c.booking_intent || !c.lead_id) return false;
      if (bookedLeads.has(c.lead_id)) return false;
      const lead = leadsById.get(c.lead_id);
      if (!lead) return false;
      return !["UNSUBSCRIBED", "BOUNCED", "SUPPRESSED"].includes(
        String(lead.lifecycle ?? "").toUpperCase(),
      );
    });
  }, [classifications, meetings, leadsById]);

  function openMark(target?: MarkTarget) {
    const t = target ?? { source: "manual" as const };
    setMarkTarget(t);
    setMarkLeadId(t.leadId ?? "");
    setMarkTime(defaultMeetingTimeLocal());
    try {
      setMarkTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    } catch {
      setMarkTimezone("UTC");
    }
    setMarkLink("");
    setMarkNote("");
    setMarkOpen(true);
  }

  async function submitMark() {
    if (!userId) {
      toast.error("Please sign in first.");
      return;
    }
    const leadId = markTarget.source === "booking_request" ? markTarget.leadId ?? "" : markLeadId;
    const lead = leadsById.get(leadId);
    if (!lead) {
      toast.error("Pick a lead first.");
      return;
    }
    let startTimeIso: string | null = null;
    if (markTime) {
      const d = new Date(markTime);
      if (!Number.isFinite(d.getTime())) {
        toast.error("Enter a valid meeting date and time.");
        return;
      }
      startTimeIso = d.toISOString();
    }
    const built = buildManualMeetingRow({
      userId,
      leadId: lead.id,
      campaignId: lead.campaign_id ?? null,
      inviteeEmail: lead.email ?? null,
      startTimeIso,
      timezone: markTimezone.trim() || null,
      joinUrl: markLink.trim() || null,
      note: markNote.trim() || null,
      source: markTarget.source,
      classificationId: markTarget.classificationId ?? null,
    });
    if (!built.ok) {
      toast.error(built.error);
      return;
    }
    setMarking(true);
    try {
      const { error } = await supabase.from("meetings").insert(built.row);
      if (error) throw error;

      // Stop pending follow-ups and advance the lead to booked, without
      // overwriting a terminal lifecycle (unsubscribed, bounced, customer...).
      const lc = String(lead.lifecycle ?? "").toUpperCase();
      const advanceLifecycle = !TERMINAL_LIFECYCLES.has(lc);
      const { error: leadErr } = await supabase
        .from("leads")
        .update({
          status: "booked",
          followup_status: "cancelled",
          next_followup_at: null,
          ...(advanceLifecycle ? { lifecycle: "BOOKING" } : {}),
        })
        .eq("id", lead.id);
      if (leadErr) console.error("meetings: lead update failed", leadErr);

      toast.success("Meeting saved as booked.");
      setMarkOpen(false);
      await loadAll(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the meeting. Please try again.");
    } finally {
      setMarking(false);
    }
  }

  function renderMeeting(m: MeetingRow) {
    const lead = m.lead_id ? leadsById.get(m.lead_id) : undefined;
    const links = meetingLinkList(m.metadata);
    const meta = m.metadata && typeof m.metadata === "object" && !Array.isArray(m.metadata)
      ? (m.metadata as Record<string, unknown>)
      : {};
    const note = typeof meta.note === "string" && meta.note.trim() ? meta.note.trim() : null;
    const when = formatMeetingTime(m.start_time ?? m.booked_at, m.timezone ?? undefined);
    const provider = (m.provider ?? "manual").toLowerCase();
    const status = (m.status ?? "scheduled").toLowerCase();
    return (
      <div key={m.id} className="rounded-xl border border-border/70 bg-card p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-base font-semibold">
                {leadLabel(lead, m.invitee_email)}
              </h3>
              <Badge className={`text-xs capitalize ${statusBadge(status)}`}>
                {status.replace("_", " ")}
              </Badge>
              <Badge variant="secondary" className="text-xs capitalize">
                {provider}
              </Badge>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 shrink-0" />
                {when}
              </span>
              {m.timezone && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  {m.timezone}
                </span>
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {m.lead_id && (
              <Link
                to="/lead-edit/$leadId"
                params={{ leadId: m.lead_id }}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <User className="h-3.5 w-3.5" /> Lead
              </Link>
            )}
            {m.campaign_id && (
              <Link
                to="/campaign-edit/$campaignId"
                params={{ campaignId: m.campaign_id }}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                Campaign
              </Link>
            )}
            {links.map((l) => (
              <a
                key={`${l.label}-${l.url}`}
                href={l.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                {l.label} <ExternalLink className="h-3 w-3" />
              </a>
            ))}
          </div>
        </div>

        <div className="mt-3 grid gap-x-4 gap-y-1.5 text-sm text-muted-foreground sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0 truncate">
            <span className="text-muted-foreground/70">Lead:</span>{" "}
            <span className="text-foreground">
              {lead?.name || lead?.company || "—"}
            </span>
          </div>
          <div className="min-w-0 truncate">
            <span className="text-muted-foreground/70">Company:</span>{" "}
            <span className="text-foreground">{lead?.company || "—"}</span>
          </div>
          <div className="min-w-0 truncate">
            <span className="text-muted-foreground/70">Invitee:</span>{" "}
            <span className="text-foreground">{m.invitee_email || lead?.email || "—"}</span>
          </div>
          <div className="min-w-0 truncate">
            <span className="text-muted-foreground/70">Campaign:</span>{" "}
            <span className="text-foreground">
              {m.campaign_id ? campaignName.get(m.campaign_id) ?? "—" : "—"}
            </span>
          </div>
        </div>
        <div className="mt-1.5 text-xs text-muted-foreground">
          Booked {formatMeetingTime(m.booked_at, m.timezone ?? undefined)}
        </div>
        {note && (
          <p className="mt-2 rounded-lg bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
            {note}
          </p>
        )}
      </div>
    );
  }

  const visible = tab === "upcoming" ? upcoming : past;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Meetings</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Booked calls from Calendly and manual bookings, plus reply requests waiting to be booked.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            aria-label="Refresh meetings"
            onClick={() => void loadAll(true)}
            disabled={refreshing || loading}
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          </Button>
          <Button onClick={() => openMark()} disabled={leads.length === 0}>
            <CalendarCheck className="mr-2 h-4 w-4" />
            Mark as booked
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <>
          {/* Booking requests */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Mail className="h-4 w-4 text-orange-500" />
                Booking requests
                {bookingRequests.length > 0 && (
                  <Badge className="bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400">
                    {bookingRequests.length}
                  </Badge>
                )}
              </h2>
            </div>
            {bookingRequests.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">
                No open booking requests. Replies asking for a call will show up here.
              </p>
            ) : (
              <div className="space-y-2.5">
                {bookingRequests.map((c) => {
                  const lead = c.lead_id ? leadsById.get(c.lead_id) : undefined;
                  const campaign = lead?.campaign_id ? campaignName.get(lead.campaign_id) : null;
                  return (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-orange-500/30 bg-orange-500/5 p-4"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold">{leadLabel(lead, lead?.email)}</span>
                          {c.intent && (
                            <Badge variant="secondary" className="text-xs capitalize">
                              {c.intent.replace("_", " ")}
                            </Badge>
                          )}
                          <span className="text-xs text-muted-foreground">
                            {new Date(c.created_at).toLocaleDateString()}
                            {c.confidence != null
                              ? ` · ${Math.round(c.confidence * 100)}% confidence`
                              : ""}
                          </span>
                        </div>
                        <div className="text-sm text-muted-foreground">
                          {lead?.email ?? "—"}
                          {campaign ? ` · ${campaign}` : ""}
                        </div>
                        {c.reason && (
                          <p className="text-sm text-foreground/80">&ldquo;{c.reason}&rdquo;</p>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {c.lead_id && (
                          <Link
                            to="/emails"
                            search={{ lead: c.lead_id, thread: undefined }}
                            className="inline-flex h-9 items-center rounded-md border border-border px-3 text-sm font-medium transition-colors hover:bg-accent"
                          >
                            View conversation
                          </Link>
                        )}
                        <Button
                          size="sm"
                          onClick={() =>
                            openMark({
                              source: "booking_request",
                              leadId: c.lead_id ?? undefined,
                              classificationId: c.id,
                            })
                          }
                          disabled={!c.lead_id || !lead}
                        >
                          <CalendarCheck className="mr-1.5 h-3.5 w-3.5" />
                          Mark as booked
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Upcoming / Past tabs */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 border-b border-border/70 pb-2">
              <button
                type="button"
                onClick={() => setTab("upcoming")}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  tab === "upcoming"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                }`}
              >
                Upcoming ({upcoming.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("past")}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  tab === "past"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                }`}
              >
                Past ({past.length})
              </button>
            </div>

            {visible.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center">
                <CalendarDays className="mx-auto mb-2 h-8 w-8 text-muted-foreground/50" />
                <p className="text-sm text-muted-foreground">
                  {tab === "upcoming"
                    ? "No upcoming meetings yet. Mark a booking request or any lead as booked."
                    : "No past meetings yet."}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">{visible.map(renderMeeting)}</div>
            )}
          </section>
        </>
      )}

      {/* Mark as booked dialog */}
      <Dialog
        open={markOpen}
        onOpenChange={(open) => {
          if (!marking) setMarkOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarCheck className="h-4 w-4" />
              Mark as booked
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {markTarget.source === "booking_request" ? (
              <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
                <div className="font-medium">
                  {leadLabel(
                    markTarget.leadId ? leadsById.get(markTarget.leadId) : undefined,
                    "Booking request",
                  )}
                </div>
                <div className="mt-0.5 text-muted-foreground">
                  {markTarget.leadId
                    ? leadsById.get(markTarget.leadId)?.email ?? "No email on file"
                    : "No lead"}
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label htmlFor="meeting-lead" className="text-sm font-medium">
                  Lead
                </label>
                <select
                  id="meeting-lead"
                  value={markLeadId}
                  onChange={(e) => setMarkLeadId(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">Select a lead…</option>
                  {leads.map((l) => (
                    <option key={l.id} value={l.id}>
                      {leadLabel(l, l.email)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="meeting-time" className="text-sm font-medium">
                  Date &amp; time
                </label>
                <Input
                  id="meeting-time"
                  type="datetime-local"
                  value={markTime}
                  onChange={(e) => setMarkTime(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="meeting-timezone" className="text-sm font-medium">
                  Timezone
                </label>
                <Input
                  id="meeting-timezone"
                  value={markTimezone}
                  onChange={(e) => setMarkTimezone(e.target.value)}
                  placeholder="e.g. Asia/Kolkata"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="meeting-link" className="text-sm font-medium">
                Meeting link (optional)
              </label>
              <Input
                id="meeting-link"
                value={markLink}
                onChange={(e) => setMarkLink(e.target.value)}
                placeholder="https://meet.google.com/..."
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="meeting-note" className="text-sm font-medium">
                Note (optional)
              </label>
              <Textarea
                id="meeting-note"
                value={markNote}
                onChange={(e) => setMarkNote(e.target.value)}
                rows={3}
                placeholder="Anything to remember about this call"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMarkOpen(false)} disabled={marking}>
              Cancel
            </Button>
            <Button onClick={() => void submitMark()} disabled={marking}>
              {marking ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Check className="mr-2 h-4 w-4" />
              )}
              Save as booked
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
