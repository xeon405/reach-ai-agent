import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { SendingHealthCard } from "@/components/sending-health";
import { ReviewWaitingCard } from "@/components/review-waiting";
import {
  Users,
  Send,
  Mail,
  Reply,
  MousePointerClick,
  CalendarCheck,
  AlertTriangle,
  Bot,
  Hand,
  Eye,
  TrendingUp,
  ArrowRight,
  BarChart3,
  Bell,
  Clock,
  Filter,
  ChevronDown,
  Rocket,
  Shield,
  MessageSquare,
  CheckCircle,
  XCircle,
  ShieldAlert,
  ShieldX,
  Zap,
  Pause,
  Globe,
} from "lucide-react";
import { toast } from "sonner";
import { ReplyTrendChart, TREND_COLORS } from "@/components/dashboard-charts";
import { buildReplyTrend, trendTotals, type ReplyTrendPoint } from "@/lib/trend";
import {
  countBotAutoReplies,
  countBotAutoReplyLeads,
  countContactedLeads,
  countInterestedLeads,
  countRepliedLeads,
  leadReplyRate,
} from "@/lib/reply-metrics";
import { SendGate } from "@/components/send-gate";
import { NextStepButton, NextStepCard, SetupProgress, type SetupStep } from "@/components/next-step";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — OutshipAi" },
      { name: "description", content: "Your outreach numbers, replies and campaign health." },
    ],
  }),
  component: Dashboard,
});

type LeadRow = {
  id: string;
  user_id: string;
  campaign_id: string | null;
  status: string;
  lifecycle: string | null;
  conv_mode: string | null;
  email_status: string | null;
  email_confidence: number | null;
  unsubscribed: boolean;
  created_at: string;
  lead_source: string | null;
};

type EmailRow = {
  id: string;
  user_id: string;
  lead_id: string | null;
  campaign_id: string | null;
  sent_at: string;
  opened: boolean;
  replied: boolean;
  autoreplied: boolean;
  ai_paused: boolean;
  ai_turns: number;
  reply_sentiment: string | null;
  follow_up_sent: boolean;
  gmail_message_id: string | null;
  last_lead_msg_at: string | null;
};

type CampaignRow = {
  id: string;
  name: string;
  status: string;
  autopilot: boolean;
  created_at: string;
};

type ClsRow = {
  id: number;
  lead_id: string | null;
  message_id: string | null;
  intent: string | null;
  confidence: number | null;
  sentiment: string | null;
  requires_human: boolean | null;
  booking_intent: boolean | null;
  interested: boolean | null;
  created_at: string;
};

type AuditRow = {
  id: number;
  lead_id: string | null;
  campaign_id: string | null;
  event: string;
  payload: Record<string, unknown> | null;
  created_at: string;
};

type AlertRow = {
  id: number;
  lead_id: string | null;
  kind: string;
  title: string;
  body: string | null;
  priority: string;
  read: boolean;
  created_at: string;
};

type TrackRow = {
  id: number;
  email_id: string | null;
  event: string;
  occurred_at: string;
};

type SuppressRow = {
  id: string;
  email: string;
  reason: string;
  created_at: string;
};

type MeetingRow = {
  id: string;
  campaign_id: string | null;
  status: string;
  booked_at: string;
  start_time: string | null;
  provider: string | null;
};

const DATE_RANGES = [
  { label: "Today", days: 1 },
  { label: "7 days", days: 7 },
  { label: "30 days", days: 30 },
  { label: "3 months", days: 90 },
  { label: "All time", days: 3650 },
] as const;

const INTENT_META: Record<string, { label: string; icon: React.ReactNode; color: string }> = {
  interested: {
    label: "Interested",
    icon: <CheckCircle className="h-3.5 w-3.5" />,
    color: "text-emerald-600 dark:text-emerald-400",
  },
  booking: {
    label: "Booking",
    icon: <CalendarCheck className="h-3.5 w-3.5" />,
    color: "text-orange-600 dark:text-orange-400",
  },
  question: {
    label: "Question",
    icon: <MessageSquare className="h-3.5 w-3.5" />,
    color: "text-blue-600 dark:text-blue-400",
  },
  objection: {
    label: "Objection",
    icon: <ShieldAlert className="h-3.5 w-3.5" />,
    color: "text-amber-600 dark:text-amber-400",
  },
  not_interested: {
    label: "Not Interested",
    icon: <XCircle className="h-3.5 w-3.5" />,
    color: "text-red-600 dark:text-red-400",
  },
  unsubscribe: {
    label: "Unsubscribe",
    icon: <ShieldX className="h-3.5 w-3.5" />,
    color: "text-red-600 dark:text-red-400",
  },
  unclear: {
    label: "Unclear",
    icon: <Eye className="h-3.5 w-3.5" />,
    color: "text-gray-500 dark:text-gray-400",
  },
  autoresponder: {
    label: "Bot reply",
    icon: <Bot className="h-3.5 w-3.5" />,
    color: "text-purple-600 dark:text-purple-400",
  },
  other: {
    label: "Other",
    icon: <Shield className="h-3.5 w-3.5" />,
    color: "text-gray-400 dark:text-gray-500",
  },
};

function Dashboard() {
  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [emails, setEmails] = useState<EmailRow[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [classifications, setClassifications] = useState<ClsRow[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditRow[]>([]);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [tracking, setTracking] = useState<TrackRow[]>([]);
  const [suppressions, setSuppressions] = useState<SuppressRow[]>([]);
  const [meetings, setMeetings] = useState<MeetingRow[]>([]);
  const [profile, setProfile] = useState<{ gmail_connected: boolean | null } | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [dateRange, setDateRange] = useState<number>(3650);
  const [campaignFilter, setCampaignFilter] = useState<string>("all");
  const [alertPanelOpen, setAlertPanelOpen] = useState(false);

  useEffect(() => {
    loadAll();
  }, []);

  // Keep alerts and the unread badge in sync with the notification bell (and
  // with owner_alerts changes from other sends/tabs) instead of a stale mount
  // snapshot.
  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel("dashboard_alerts_live_" + userId)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "owner_alerts",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const row = payload.new as AlertRow;
            setAlerts((prev) => (prev.some((a) => a.id === row.id) ? prev : [row, ...prev].slice(0, 100)));
          } else if (payload.eventType === "UPDATE") {
            const row = payload.new as AlertRow;
            setAlerts((prev) => prev.map((a) => (a.id === row.id ? { ...a, ...row } : a)));
          } else if (payload.eventType === "DELETE") {
            const old = payload.old as { id?: number };
            if (old.id) setAlerts((prev) => prev.filter((a) => a.id !== old.id));
          }
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId]);

  async function refreshAlerts() {
    const { data } = await supabase
      .from("owner_alerts")
      .select("id, lead_id, kind, title, body, priority, read, created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (data) setAlerts((data as AlertRow[]) ?? []);
  }

  async function markAlertRead(id: number) {
    setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, read: true } : a)));
    const { error } = await supabase.from("owner_alerts").update({ read: true }).eq("id", id);
    if (error) {
      toast.error("Could not mark alert read");
      void refreshAlerts();
    }
  }

  async function markAllAlertsRead() {
    if (!userId) return;
    setAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
    const { error } = await supabase.from("owner_alerts").update({ read: true }).eq("user_id", userId);
    if (error) {
      toast.error("Could not mark alerts read");
      void refreshAlerts();
    }
  }

  async function loadAll() {
    setLoading(true);
    try {
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData.user?.id;
      setUserId(uid ?? null);
      const [leadsR, emailsR, campsR, clsR, auditR, alertR, trackR, supR, meetR, profileR] =
        await Promise.all([
          supabase
            .from("leads")
            .select(
              "id, user_id, campaign_id, status, lifecycle, conv_mode, email_status, email_confidence, unsubscribed, created_at, lead_source",
            )
            .order("created_at", { ascending: false })
            .limit(1000),
          supabase
            .from("emails_sent")
            .select(
              "id, user_id, lead_id, campaign_id, sent_at, opened, replied, autoreplied, ai_paused, ai_turns, reply_sentiment, follow_up_sent, gmail_message_id, last_lead_msg_at",
            )
            .order("sent_at", { ascending: false })
            .limit(1000),
          supabase
            .from("campaigns")
            .select("id, name, status, autopilot, created_at")
            .order("created_at", { ascending: false }),
          supabase
            .from("ai_classifications")
            .select(
              "id, lead_id, message_id, intent, confidence, sentiment, requires_human, booking_intent, interested, created_at",
            )
            .order("created_at", { ascending: false })
            .limit(500),
          supabase
            .from("audit_events")
            .select("id, lead_id, campaign_id, event, payload, created_at")
            .order("created_at", { ascending: false })
            .limit(500),
          supabase
            .from("owner_alerts")
            .select("id, lead_id, kind, title, body, priority, read, created_at")
            .order("created_at", { ascending: false })
            .limit(100),
          supabase
            .from("tracking_events")
            .select("id, email_id, event, occurred_at")
            .order("occurred_at", { ascending: false })
            .limit(500),
          supabase
            .from("suppressions")
            .select("id, email, reason, created_at")
            .order("created_at", { ascending: false })
            .limit(100),
          supabase
            .from("meetings")
            .select("id, campaign_id, status, provider, booked_at, start_time")
            .order("booked_at", { ascending: false })
            .limit(500),
          uid
            ? supabase
                .from("profiles")
                .select("gmail_connected")
                .eq("id", uid)
                .maybeSingle()
            : Promise.resolve({ data: null }),
        ]);
      setLeads((leadsR.data as LeadRow[]) ?? []);
      setEmails((emailsR.data as EmailRow[]) ?? []);
      setCampaigns((campsR.data as CampaignRow[]) ?? []);
      setClassifications((clsR.data as ClsRow[]) ?? []);
      setAuditEvents((auditR.data as AuditRow[]) ?? []);
      setAlerts((alertR.data as AlertRow[]) ?? []);
      setTracking((trackR.data as TrackRow[]) ?? []);
      setSuppressions((supR.data as SuppressRow[]) ?? []);
      setMeetings((meetR.data as MeetingRow[]) ?? []);
      setProfile((profileR.data as { gmail_connected: boolean | null } | null) ?? null);
    } catch (e) {
      console.error("dashboard: failed to load analytics", e);
    } finally {
      setLoading(false);
    }
  }

  const cutoff = useMemo(() => {
    // "Today" must mean today, not the last 24 hours: a rolling window would
    // count last night's sends as today's.
    if (dateRange === 1) {
      const now = new Date();
      return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    }
    return new Date(Date.now() - dateRange * 86400000).toISOString();
  }, [dateRange]);

  const fLeads = useMemo(
    () =>
      leads.filter(
        (l) =>
          l.created_at >= cutoff && (campaignFilter === "all" || l.campaign_id === campaignFilter),
      ),
    [leads, cutoff, campaignFilter],
  );
  const fEmails = useMemo(
    () =>
      emails.filter(
        (e) =>
          e.sent_at >= cutoff && (campaignFilter === "all" || e.campaign_id === campaignFilter),
      ),
    [emails, cutoff, campaignFilter],
  );
  const fCls = useMemo(
    () => classifications.filter((c) => c.created_at >= cutoff),
    [classifications, cutoff],
  );
  const fAudit = useMemo(
    () => auditEvents.filter((a) => a.created_at >= cutoff),
    [auditEvents, cutoff],
  );
  const fAlerts = useMemo(() => alerts.filter((a) => a.created_at >= cutoff), [alerts, cutoff]);
  const fTracking = useMemo(
    () => tracking.filter((t) => t.occurred_at >= cutoff),
    [tracking, cutoff],
  );
  const fSuppressions = useMemo(
    () => suppressions.filter((s) => s.created_at >= cutoff),
    [suppressions, cutoff],
  );
  const fMeetings = useMemo(
    () => meetings.filter((m) => m.booked_at >= cutoff),
    [meetings, cutoff],
  );

  // Automatic bot replies (out-of-office/vacation responders) are counted in
  // their own bucket, never folded into human replies or the reply rate.
  const botReplyStats = useMemo(() => {
    let clsRows = fCls;
    if (campaignFilter !== "all") {
      const campaignLeadIds = new Set(
        emails
          .filter((e) => e.campaign_id === campaignFilter && e.lead_id)
          .map((e) => e.lead_id as string),
      );
      clsRows = fCls.filter((c) => !!c.lead_id && campaignLeadIds.has(c.lead_id));
    }
    return {
      count: countBotAutoReplies(clsRows),
      leads: countBotAutoReplyLeads(clsRows),
    };
  }, [fCls, emails, campaignFilter]);

  const kpis = useMemo(() => {
    const totalLeads = fLeads.length;
    const verifiedLeads = fLeads.filter((l) => l.email_status === "verified").length;
    const totalSent = fEmails.length;
    const sentSuccess = fEmails.filter((e) => !!e.gmail_message_id).length;
    // Count opened emails, not open events. track-open also flips
    // emails_sent.opened, so adding both counted one open twice and could push
    // the open rate over 100%. The set keeps it at most one per sent email.
    const sentIds = new Set(fEmails.map((e) => e.id));
    const openedEmails = new Set<string>();
    for (const e of fEmails) if (e.opened) openedEmails.add(e.id);
    for (const t of fTracking) {
      if (t.event === "open" && t.email_id && sentIds.has(t.email_id)) openedEmails.add(t.email_id);
    }
    const opens = openedEmails.size;
    const clicks = fTracking.filter((t) => t.event === "click").length;
    // Replies are distinct LEADS: one human reply is one reply, regardless of
    // how many follow-ups the sequence sent to that lead. Auto-replies are
    // never marked replied by the inbox agents.
    const replies = countRepliedLeads(fEmails);
    // One definition of "interested" across the whole page: a distinct lead
    // whose real reply was classified interested. The old count used raw
    // classification rows, which grow with every conversation turn (11 rows for
    // 2 emails), so the KPI and the graph disagreed and the funnel showed more
    // interested replies than emails sent.
    const positiveReplies = countInterestedLeads(fEmails);
    const bookingIntents = fCls.filter((c) => c.booking_intent).length;
    const confirmedBookings = fMeetings.filter((m) => m.status === "scheduled").length;
    const bounces = fAudit.filter((a) => a.event === "email.bounced").length;
    const suppressed = fSuppressions.length;
    const aiReplies = fAudit.filter((a) => a.event === "ai.reply_sent").length;
    const humanHandoffs = fAudit.filter((a) => a.event === "agent.handoff").length;
    const takeovers = fAudit.filter((a) => a.event === "human.takeover").length;
    return {
      totalLeads,
      verifiedLeads,
      totalSent,
      sentSuccess,
      opens,
      clicks,
      replies,
      positiveReplies,
      bookingIntents,
      confirmedBookings,
      bounces,
      suppressed,
      aiReplies,
      humanHandoffs,
      takeovers,
    };
  }, [fLeads, fEmails, fCls, fAudit, fSuppressions, fTracking, fMeetings]);

  const humanConversion = useMemo(() => {
    const handoffs = fAudit.filter((a) => a.event === "agent.handoff").length;
    const takeovers = fAudit.filter((a) => a.event === "human.takeover").length;
    const bookingConfirmed = fMeetings.filter((m) => m.status === "scheduled").length;
    const totalHumanActions = handoffs + takeovers + bookingConfirmed;
    const repliedLeads = countRepliedLeads(fEmails);
    const humanManagedLeads = new Set(
      fAudit
        .filter(
          (a) =>
            (a.event === "agent.handoff" ||
              a.event === "human.takeover" ||
              a.event === "booking.detected") &&
            a.lead_id,
        )
        .map((a) => a.lead_id),
    ).size;
    const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
    return {
      handoffs,
      takeovers,
      bookingConfirmed,
      totalHumanActions,
      repliedLeads,
      humanManagedLeads,
      humanConversionRate: pct(humanManagedLeads, repliedLeads),
      handoffRate: pct(handoffs, repliedLeads),
      takeoverRate: pct(takeovers, repliedLeads),
      bookingRate: pct(bookingConfirmed, repliedLeads),
    };
  }, [fAudit, fEmails, fMeetings]);

  const funnel = useMemo(() => {
    const found = fLeads.length;
    const verified = fLeads.filter(
      (l) => l.email_status === "verified" || l.email_status === "risky",
    ).length;
    const inCampaign = fLeads.filter((l) => !!l.campaign_id).length;
    const sent = fEmails.length;
    const contactedLeads = countContactedLeads(fEmails);
    const opened = kpis.opens;
    const replied = kpis.replies;
    const interested = kpis.positiveReplies;
    const booking = kpis.confirmedBookings;
    const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
    return [
      { label: "Leads Found", value: found, pct: 100 },
      { label: "Verified", value: verified, pct: pct(verified, found) },
      { label: "In Campaigns", value: inCampaign, pct: pct(inCampaign, found) },
      { label: "Emails Sent", value: sent, pct: pct(sent, found) },
      { label: "Opens", value: opened, pct: pct(opened, sent) },
      // Reply/interested stages are per contacted lead (distinct leads emailed).
      { label: "Replies", value: replied, pct: pct(replied, contactedLeads) },
      { label: "Interested", value: interested, pct: pct(interested, contactedLeads) },
      { label: "Bookings", value: booking, pct: pct(booking, sent) },
      {
        label: "Human Conversion",
        value: humanConversion.humanManagedLeads,
        pct: humanConversion.humanConversionRate,
      },
    ];
  }, [fLeads, fEmails, kpis, humanConversion]);

  const emailPerf = useMemo(() => {
    const sent = fEmails.length;
    const contacted = countContactedLeads(fEmails);
    const opened = fEmails.filter((e) => e.opened).length;
    const clicked = fTracking.filter((t) => t.event === "click").length;
    const replied = countRepliedLeads(fEmails);
    const bounced = kpis.bounces;
    const positive = countInterestedLeads(fEmails);
    const booking = kpis.confirmedBookings;
    // Per-email rates use emails sent; reply/interested rates use contacted
    // leads so sequence follow-ups never inflate or dilute a lead's outcome.
    const r = (n: number) => (sent > 0 ? ((n / sent) * 100).toFixed(1) : "0.0");
    const rl = (n: number) => (contacted > 0 ? ((n / contacted) * 100).toFixed(1) : "0.0");
    return {
      sent,
      openRate: r(opened),
      clickRate: r(clicked),
      replyRate: rl(replied),
      bounceRate: r(bounced),
      positiveRate: rl(positive),
      bookingRate: r(booking),
    };
  }, [fEmails, kpis, fTracking]);

  const campaignPerf = useMemo(() => {
    return campaigns.map((c) => {
      const cLeads = fLeads.filter((l) => l.campaign_id === c.id).length;
      const cEmails = fEmails.filter((e) => e.campaign_id === c.id);
      const sent = cEmails.length;
      const contacted = countContactedLeads(cEmails);
      const opens = cEmails.filter((e) => e.opened).length;
      const replies = countRepliedLeads(cEmails);
      const positives = countInterestedLeads(cEmails);
      const bounces = fAudit.filter(
        (a) => a.campaign_id === c.id && a.event === "email.bounced",
      ).length;
      const bookings = fMeetings.filter(
        (m) => m.campaign_id === c.id && m.status === "scheduled",
      ).length;
      const rr = contacted > 0 ? ((replies / contacted) * 100).toFixed(1) : "0.0";
      const br = sent > 0 ? ((bookings / sent) * 100).toFixed(1) : "0.0";
      return {
        ...c,
        cLeads,
        sent,
        opens,
        replies,
        positives,
        bounces,
        bookings,
        replyRate: rr,
        bookingRate: br,
      };
    });
  }, [campaigns, fLeads, fEmails, fAudit, fMeetings]);

  const aiPerf = useMemo(() => {
    const totalCls = fCls.length;
    const intentDist: Record<string, number> = {};
    fCls.forEach((c) => {
      intentDist[c.intent ?? "other"] = (intentDist[c.intent ?? "other"] || 0) + 1;
    });
    const lowConf = fCls.filter((c) => (c.confidence ?? 1) < 0.55).length;
    const requiresHuman = fCls.filter((c) => c.requires_human).length;
    return {
      totalCls,
      intentDist,
      lowConf,
      requiresHuman,
      aiReplies: kpis.aiReplies,
      handoffs: kpis.humanHandoffs,
      takeovers: kpis.takeovers,
    };
  }, [fCls, kpis]);

  const unreadAlerts = useMemo(() => alerts.filter((a) => !a.read).length, [alerts]);

  const replyTrendData = useMemo<ReplyTrendPoint[]>(() => {
    // Nothing to plot is a real empty state, not a flat line.
    if (fEmails.length === 0) return [];
    // "All time" starts at the oldest send, so a new account is not given a
    // decade of empty months. The bucket size then follows that real span.
    const oldestSend = fEmails.reduce(
      (min, e) => (e.sent_at < min ? e.sent_at : min),
      fEmails[0].sent_at,
    );
    const fromIso = dateRange >= 3650 ? oldestSend : cutoff;
    return buildReplyTrend(fEmails, { fromIso, nowIso: new Date().toISOString() });
  }, [fEmails, cutoff, dateRange]);

  // Totals straight from the plotted buckets, so the headline numbers and the
  // graph speak from the same data. No separate query, no second definition.
  const trendTotalsData = useMemo(() => trendTotals(replyTrendData), [replyTrendData]);

  const rangeHint =
    dateRange === 1
      ? "today"
      : dateRange >= 3650
        ? "all time"
        : `last ${(
            DATE_RANGES.find((r) => r.days === dateRange)?.label ?? "30 days"
          ).toLowerCase()}`;

  const replyStats = useMemo(() => {
    const rate = (list: EmailRow[]) => leadReplyRate(list);
    const current = rate(fEmails);
    let delta: number | null = null;
    if (dateRange < 3650) {
      const prevStart = new Date(Date.now() - 2 * dateRange * 86400000).toISOString();
      const prevEmails = emails.filter(
        (e) =>
          e.sent_at >= prevStart &&
          e.sent_at < cutoff &&
          (campaignFilter === "all" || e.campaign_id === campaignFilter),
      );
      if (prevEmails.length > 0) delta = (current - rate(prevEmails)) * 100;
    }
    return { rate: current, delta };
  }, [fEmails, emails, cutoff, dateRange, campaignFilter]);

  // Getting-started milestones — the same three things support walks a new
  // user through, checked against real data loaded above (no extra guesses).
  const setupSteps: SetupStep[] = [
    {
      label: "Connect Gmail",
      hint: "Send from your own real inbox",
      done: Boolean(profile?.gmail_connected),
      to: "/settings",
    },
    {
      label: "Add contacts",
      hint: "Import a CSV or find leads with AI",
      done: leads.length > 0,
      to: "/leads",
    },
    {
      label: "Create a campaign",
      hint: "We write the first email for you",
      done: campaigns.length > 0,
      to: "/campaigns",
    },
  ];
  const setupDoneCount = setupSteps.filter((s) => s.done).length;
  const setupComplete = setupDoneCount === setupSteps.length;
  const allRepliedLeads = countRepliedLeads(emails);
  const allInterestedLeads = countInterestedLeads(emails);
  const hasActiveCampaign = campaigns.some((c) => c.status === "active");

  let guide: {
    step?: number;
    title: string;
    description: string;
    to: string;
    cta: string;
    icon: React.ReactNode;
  } | null = null;
  if (profile) {
    if (!profile.gmail_connected) {
      guide = {
        step: 1,
        title: "Connect your Gmail to start sending",
        description:
          "OutshipAi writes and sends from your own inbox. It takes one click in Settings — nothing sends until you connect, and you can disconnect anytime.",
        to: "/settings",
        cta: "Connect Gmail",
        icon: <Mail className="h-5 w-5" aria-hidden />,
      };
    } else if (leads.length === 0) {
      guide = {
        step: 2,
        title: "Add your first contacts",
        description:
          "Import a CSV or use Find Leads with AI to build a list of people to email. Start with 10–25 people in one niche.",
        to: "/leads",
        cta: "Add contacts",
        icon: <Users className="h-5 w-5" aria-hidden />,
      };
    } else if (campaigns.length === 0) {
      guide = {
        step: 3,
        title: "Create your first campaign",
        description:
          "Tell us who to target and the AI writes a personal first email for each contact. You review every email before it sends.",
        to: "/campaigns",
        cta: "Create a campaign",
        icon: <Send className="h-5 w-5" aria-hidden />,
      };
    } else if (allInterestedLeads > 0) {
      guide = {
        title: `${allInterestedLeads} interested ${allInterestedLeads === 1 ? "person is" : "people are"} waiting`,
        description:
          "Open Conversations to read their reply and send a personal answer while it is warm.",
        to: "/emails",
        cta: "Open conversations",
        icon: <MessageSquare className="h-5 w-5" aria-hidden />,
      };
    } else if (allRepliedLeads > 0) {
      guide = {
        title: "Read and answer your replies",
        description: `${allRepliedLeads} human ${allRepliedLeads === 1 ? "reply has" : "replies have"} arrived so far. Conversations is where replies land — open it to read and respond.`,
        to: "/emails",
        cta: "Open conversations",
        icon: <Reply className="h-5 w-5" aria-hidden />,
      };
    } else if (emails.length === 0) {
      guide = hasActiveCampaign
        ? {
            title: "Approve your first emails in Review",
            description:
              "New accounts hold each email for review before sending. Read the first drafts and approve them — after your first 5 sends, emails go out automatically.",
            to: "/review",
            cta: "Open Review",
            icon: <CheckCircle className="h-5 w-5" aria-hidden />,
          }
        : {
            title: "Launch your campaign to start sending",
            description:
              "Your campaign is ready. Open Campaigns and start it — the first emails will wait in Review for your OK.",
            to: "/campaigns",
            cta: "Open campaigns",
            icon: <Rocket className="h-5 w-5" aria-hidden />,
          };
    } else {
      guide = {
        title: "Keep your pipeline moving",
        description:
          "Emails are out and follow-ups run automatically. Add more contacts to reach more people, and check Conversations for new replies.",
        to: "/leads",
        cta: "Add more contacts",
        icon: <Users className="h-5 w-5" aria-hidden />,
      };
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <Skeleton className="h-8 w-44" />
            <Skeleton className="h-4 w-64" />
          </div>
        </div>
        <Skeleton className="h-12 w-full rounded-2xl" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
          {[...Array(10)].map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
        <div className="space-y-2">
          <Skeleton className="h-6 w-48" />
          <div className="mt-4 space-y-3">
            {[...Array(6)].map((_, i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold tracking-tight">Dashboard</h1>
          <p className="mt-1 text-base text-muted-foreground">
            Here is what to do next, and how your outreach is doing.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            className="rounded-full"
            onClick={() => {
              const next = !alertPanelOpen;
              setAlertPanelOpen(next);
              if (next) void refreshAlerts();
            }}
          >
            <Bell className="h-4 w-4" /> Alerts
            {unreadAlerts > 0 && (
              <Badge
                variant="secondary"
                className="inline-flex h-5 min-w-5 items-center justify-center px-1.5 text-xs"
              >
                {unreadAlerts}
              </Badge>
            )}
          </Button>
        </div>
      </div>

      {/* Toolbar */}
      <SendGate />

      {guide && (
        <NextStepCard
          step={guide.step}
          eyebrow={guide.step ? "Next step" : "Next step"}
          title={guide.title}
          description={guide.description}
          icon={guide.icon}
          action={<NextStepButton to={guide.to}>{guide.cta}</NextStepButton>}
        />
      )}

      {profile && !setupComplete && (
        <section aria-label="Getting started" className="shrink-0">
          <h2 className="mb-3 text-base font-semibold tracking-tight">
            Getting started{" "}
            <span className="font-normal text-muted-foreground">
              — {setupDoneCount} of {setupSteps.length} done
            </span>
          </h2>
          <SetupProgress steps={setupSteps} />
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Filter className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <select
            value={campaignFilter}
            onChange={(e) => setCampaignFilter(e.target.value)}
            aria-label="Filter dashboard by campaign"
            className="h-11 appearance-none rounded-full border border-border/70 bg-card pl-10 pr-10 text-sm font-medium shadow-sm outline-none transition-colors hover:bg-accent focus:ring-[3px] focus:ring-ring/25"
          >
            <option value="all">All campaigns</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        </div>
      </div>

      {/* Alerts Panel */}
      {alertPanelOpen && (
        <div className="max-h-96 space-y-3 overflow-y-auto rounded-2xl border border-border/70 bg-card p-4 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">Recent alerts</h2>
            {fAlerts.some((a) => !a.read) && (
              <Button variant="ghost" size="sm" onClick={() => void markAllAlertsRead()}>
                Mark all read
              </Button>
            )}
          </div>
          {fAlerts.length === 0 ? (
            <p className="text-base text-muted-foreground">No alerts in this period.</p>
          ) : (
            <div className="divide-y divide-border">
              {fAlerts.slice(0, 20).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => { if (!a.read) void markAlertRead(a.id); }}
                  disabled={a.read}
                  title={a.read ? "Read" : "Click to mark read"}
                  className={`flex w-full items-start gap-3 py-2.5 text-left ${a.read ? "cursor-default opacity-50" : "hover:bg-muted/40"}`}
                >
                  <div
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${a.read ? "bg-muted" : a.priority === "high" ? "bg-red-500" : "bg-blue-500"}`}
                  />
                  <div className="flex-1 min-w-0">
                    <span className="text-base font-medium">{a.title}</span>
                    {a.body && (
                      <p className="mt-0.5 text-sm text-muted-foreground line-clamp-2">{a.body}</p>
                    )}
                    <span className="text-xs text-muted-foreground/70">
                      {new Date(a.created_at).toLocaleString()}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* KPIs — the main outcomes. Automation detail lives in the sections below. */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard icon={<Users className="h-4 w-4" />} label="Total Leads" value={kpis.totalLeads} />
        <KpiCard icon={<Send className="h-4 w-4" />} label="Emails Sent" value={kpis.totalSent} />
        <KpiCard icon={<Eye className="h-4 w-4" />} label="Opens" value={kpis.opens} />
        <KpiCard
          icon={<Reply className="h-4 w-4" />}
          label="Human Replies"
          value={kpis.replies}
          accent={kpis.replies > 0}
        />
        <KpiCard
          icon={<CheckCircle className="h-4 w-4 text-emerald-500" />}
          label="Interested"
          value={kpis.positiveReplies}
        />
        <KpiCard
          icon={<CalendarCheck className="h-4 w-4 text-orange-500" />}
          label="Bookings"
          value={kpis.confirmedBookings}
          accent={kpis.confirmedBookings > 0}
        />
        <KpiCard
          icon={<AlertTriangle className="h-4 w-4 text-red-500" />}
          label="Bounces"
          value={kpis.bounces}
        />
        <KpiCard
          icon={<Shield className="h-4 w-4 text-red-500" />}
          label="Suppressed"
          value={kpis.suppressed}
        />
      </div>

      <SendingHealthCard />
      <ReviewWaitingCard />

      {/* Time range lives next to the numbers it changes. */}
      <Section title="Outreach totals" icon={<TrendingUp className="h-4 w-4" />}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-sm font-semibold text-muted-foreground">
              Time range
            </span>
            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-background p-1">
              {DATE_RANGES.map((dr) => (
                <button
                  key={dr.days}
                  onClick={() => setDateRange(dr.days)}
                  aria-pressed={dateRange === dr.days}
                  className={`min-h-9 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    dateRange === dr.days
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  {dr.label}
                </button>
              ))}
            </div>
          </div>
          <div className="text-sm text-muted-foreground">
            Reply rate{" "}
            <span className="font-semibold text-foreground">
              {(replyStats.rate * 100).toFixed(1)}%
            </span>
            {replyStats.delta != null && (
              <span
                className={
                  replyStats.delta >= 0
                    ? "ml-1.5 text-emerald-600 dark:text-emerald-400"
                    : "ml-1.5 text-red-600 dark:text-red-400"
                }
              >
                {replyStats.delta >= 0 ? "▲" : "▼"} {Math.abs(replyStats.delta).toFixed(1)} pts vs
                prev
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <TrendTotal
            label="Emails sent"
            value={trendTotalsData.sends}
            hint={rangeHint}
            color={TREND_COLORS.sends}
          />
          <TrendTotal
            label="Human replies"
            value={trendTotalsData.replies}
            hint={`${share(trendTotalsData.replies, countContactedLeads(fEmails))}% of leads emailed`}
            color={TREND_COLORS.replies}
          />
          <TrendTotal
            label="Bot replies"
            value={botReplyStats.count}
            hint={`${botReplyStats.leads} lead${botReplyStats.leads === 1 ? "" : "s"} · auto-replies, not counted as human replies`}
            color="#a855f7"
          />
          <TrendTotal
            label="Interested"
            value={trendTotalsData.interested}
            hint={`${share(trendTotalsData.interested, countContactedLeads(fEmails))}% of leads emailed`}
            color={TREND_COLORS.interested}
          />
        </div>

        {replyTrendData.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-border p-6 text-center text-base text-muted-foreground">
            No emails sent in this period yet. These are real zeros, not a loading state.
          </p>
        ) : (
          <div className="mt-4">
            <div className="mb-2 flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
              {[
                { label: "Sent", color: TREND_COLORS.sends, dash: undefined },
                { label: "Replied", color: TREND_COLORS.replies, dash: "8 4" },
                { label: "Interested", color: TREND_COLORS.interested, dash: undefined },
              ].map((item) => (
                <span key={item.label} className="flex items-center gap-1.5">
                  <svg width="18" height="6" aria-hidden="true">
                    <line
                      x1="0"
                      y1="3"
                      x2="18"
                      y2="3"
                      stroke={item.color}
                      strokeWidth={2.5}
                      strokeDasharray={item.dash}
                    />
                  </svg>
                  {item.label}
                </span>
              ))}
              <span className="ml-auto">Lines are counts. Hover a point for exact numbers.</span>
            </div>
            <ReplyTrendChart data={replyTrendData} />
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Each point counts distinct leads: sends by send day, human replies and interested by
              reply day. Bot replies are counted separately and never in the reply rate.
            </p>
          </div>
        )}
      </Section>

      {/* Two-column workspace */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex min-h-0 flex-col gap-4">
          {/* Conversion Funnel */}
          <Section title="Conversion Funnel" icon={<TrendingUp className="h-4 w-4" />}>
            <div className="space-y-4">
              {funnel.map((stage) => (
                <div key={stage.label} className="space-y-2">
                  <div className="flex items-center justify-between gap-3 text-base">
                    <span className="text-muted-foreground">{stage.label}</span>
                    <span className="tabular-nums">
                      <span className="font-semibold">{stage.value}</span>
                      <span className="ml-2 text-sm text-muted-foreground">{stage.pct}%</span>
                    </span>
                  </div>
                  <Progress value={stage.pct} className="h-2.5" />
                </div>
              ))}
            </div>
            {funnel[0].value === 0 && (
              <p className="mt-4 text-center text-base text-muted-foreground">
                Nothing found in this period. Start a campaign to see your results.
              </p>
            )}
          </Section>

          {/* Human Conversion Analytics */}
          <Section title="Human Conversion Analytics" icon={<Hand className="h-4 w-4" />}>
            {fAudit.length === 0 && fEmails.length === 0 ? (
              <p className="text-center text-base text-muted-foreground">
                No data yet. Human conversion analytics appear after replies are received.
              </p>
            ) : (
              <div className="space-y-5">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <StatCard label="Replied Leads" value={humanConversion.repliedLeads} />
                  <StatCard
                    label="Human-Managed Leads"
                    value={humanConversion.humanManagedLeads}
                    accent={humanConversion.humanManagedLeads > 0}
                  />
                  <StatCard
                    label="Human Conversion Rate"
                    value={`${humanConversion.humanConversionRate}%`}
                    accent={humanConversion.humanConversionRate > 20}
                  />
                  <StatCard label="Total Human Actions" value={humanConversion.totalHumanActions} />
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-border/60 bg-muted/25 p-4">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Hand className="h-3.5 w-3.5 text-amber-500" /> AI Handoffs
                    </div>
                    <div className="mt-1.5 text-2xl font-semibold tabular-nums">
                      {humanConversion.handoffs}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {humanConversion.handoffRate}% of replies
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground/70">
                      AI detected complex intent and transferred to human
                    </p>
                  </div>
                  <div className="rounded-xl border border-border/60 bg-muted/25 p-4">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Users className="h-3.5 w-3.5 text-orange-500" /> Owner Takeovers
                    </div>
                    <div className="mt-1.5 text-2xl font-semibold tabular-nums">
                      {humanConversion.takeovers}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {humanConversion.takeoverRate}% of replies
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground/70">
                      Owner manually took control of the conversation
                    </p>
                  </div>
                  <div className="rounded-xl border border-border/60 bg-muted/25 p-4">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <CalendarCheck className="h-3.5 w-3.5 text-emerald-500" /> Bookings Confirmed
                    </div>
                    <div className="mt-1.5 text-2xl font-semibold tabular-nums">
                      {humanConversion.bookingConfirmed}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {humanConversion.bookingRate}% of replies
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground/70">
                      Confirmed bookings from tracked calendars
                    </p>
                  </div>
                </div>

                {humanConversion.repliedLeads > 0 && (
                  <div className="rounded-xl border border-border/60 bg-muted/25 p-4">
                    <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Conversion Breakdown
                    </h3>
                    <div className="space-y-2">
                      {[
                        {
                          label: "AI Autopilot reply",
                          count: humanConversion.repliedLeads - humanConversion.humanManagedLeads,
                          color: "bg-purple-500",
                        },
                        {
                          label: "AI Handoff to Human",
                          count: humanConversion.handoffs,
                          color: "bg-amber-500",
                        },
                        {
                          label: "Owner Takeover",
                          count: humanConversion.takeovers,
                          color: "bg-orange-500",
                        },
                        {
                          label: "Booking Confirmed",
                          count: humanConversion.bookingConfirmed,
                          color: "bg-emerald-500",
                        },
                      ].map((row) => (
                        <div key={row.label} className="flex items-center gap-3">
                          <div className={`h-2.5 w-2.5 shrink-0 rounded-full ${row.color}`} />
                          <span className="text-sm flex-1">{row.label}</span>
                          <span className="text-sm font-medium w-12 text-right">{row.count}</span>
                          <div className="hidden w-32 sm:block">
                            <Progress
                              value={
                                humanConversion.repliedLeads > 0
                                  ? Math.round((row.count / humanConversion.repliedLeads) * 100)
                                  : 0
                              }
                              className="h-2"
                            />
                          </div>
                          <span className="w-10 text-right text-xs text-muted-foreground">
                            {humanConversion.repliedLeads > 0
                              ? Math.round((row.count / humanConversion.repliedLeads) * 100)
                              : 0}
                            %
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </Section>

          {/* Email Performance */}
          <Section title="Email Performance" icon={<Mail className="h-4 w-4" />}>
            <div className="grid gap-4 sm:grid-cols-3">
              <StatCard label="Open Rate" value={`${emailPerf.openRate}%`} />
              <StatCard
                label="Reply Rate"
                value={`${emailPerf.replyRate}%`}
                accent={parseFloat(emailPerf.replyRate) > 5}
              />
              <StatCard
                label="Bounce Rate"
                value={`${emailPerf.bounceRate}%`}
                warn={parseFloat(emailPerf.bounceRate) > 5}
              />
              <StatCard label="Click Rate" value={`${emailPerf.clickRate}%`} />
              <StatCard label="Positive Rate" value={`${emailPerf.positiveRate}%`} />
              <StatCard label="Booking Rate" value={`${emailPerf.bookingRate}%`} />
            </div>
            {emailPerf.sent === 0 && (
              <p className="mt-3 text-center text-base text-muted-foreground">
                No emails sent in this period.
              </p>
            )}
          </Section>
        </div>
        <div className="flex min-h-0 flex-col gap-4">
          {/* AI Performance + Reply Intelligence */}
          <div className="flex flex-col gap-4">
            <Section title="AI Performance" icon={<Bot className="h-4 w-4" />}>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <StatCard label="Classifications" value={aiPerf.totalCls} />
                  <StatCard label="AI Replies Sent" value={aiPerf.aiReplies} />
                  <StatCard label="Human Handoffs" value={aiPerf.handoffs} />
                  <StatCard label="Owner Takeovers" value={aiPerf.takeovers} />
                  <StatCard
                    label="Low Confidence"
                    value={aiPerf.lowConf}
                    warn={aiPerf.lowConf > 0}
                  />
                  <StatCard label="Requires Human" value={aiPerf.requiresHuman} />
                </div>
                {aiPerf.totalCls > 0 && (
                  <div>
                    <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                      Intent Distribution
                    </h3>
                    <div className="space-y-1.5">
                      {Object.entries(aiPerf.intentDist)
                        .sort(([, a], [, b]) => b - a)
                        .map(([intent, count]) => {
                          const meta = INTENT_META[intent] ?? INTENT_META.other;
                          const pct = Math.round((count / aiPerf.totalCls) * 100);
                          return (
                            <div key={intent} className="flex items-center gap-2">
                              <span className={`w-4 ${meta.color}`}>{meta.icon}</span>
                              <span className="flex-1 truncate text-sm">{meta.label}</span>
                              <div className="hidden w-24 sm:block">
                                <Progress value={pct} className="h-2" />
                              </div>
                              <span className="w-8 text-right text-xs text-muted-foreground">
                                {count}
                              </span>
                              <span className="w-9 text-right text-xs text-muted-foreground">
                                {pct}%
                              </span>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}
                {aiPerf.totalCls === 0 && (
                  <p className="text-center text-base text-muted-foreground">
                    No AI classifications yet.
                  </p>
                )}
              </div>
            </Section>

            <Section title="Reply Intelligence" icon={<Zap className="h-4 w-4" />}>
              <div className="space-y-4">
                {/* Hot leads */}
                <IntelligenceGroup
                  title="Hot Leads"
                  icon={<CheckCircle className="h-3.5 w-3.5 text-emerald-500" />}
                  items={fCls
                    .filter((c) => c.interested && !c.booking_intent)
                    .slice(0, 5)
                    .map((c) => ({
                      id: String(c.id),
                      label: `Interested (conf: ${Math.round((c.confidence ?? 0) * 100)}%)`,
                      link: "/emails",
                      color:
                        "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
                    }))}
                  empty="No interested people in this period."
                />
                <IntelligenceGroup
                  title="Booking Requests"
                  icon={<CalendarCheck className="h-3.5 w-3.5 text-orange-500" />}
                  items={fCls
                    .filter((c) => c.booking_intent)
                    .slice(0, 5)
                    .map((c) => ({
                      id: String(c.id),
                      label: `Booking (conf: ${Math.round((c.confidence ?? 0) * 100)}%)`,
                      link: "/emails",
                      color:
                        "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400",
                    }))}
                  empty="No booking requests."
                />
                <IntelligenceGroup
                  title="Needs Human Attention"
                  icon={<Hand className="h-3.5 w-3.5 text-amber-500" />}
                  items={fCls
                    .filter((c) => c.requires_human)
                    .slice(0, 5)
                    .map((c) => ({
                      id: String(c.id),
                      label: `${c.intent ?? "unknown"} (conf: ${Math.round((c.confidence ?? 0) * 100)}%)`,
                      link: "/emails",
                      color: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
                    }))}
                  empty="No items requiring human attention."
                />
                <IntelligenceGroup
                  title="Suppressed / Unsubscribed"
                  icon={<ShieldX className="h-3.5 w-3.5 text-red-500" />}
                  items={fSuppressions.slice(0, 5).map((s) => ({
                    id: s.id,
                    label: `${s.email} (${s.reason})`,
                    link: "/leads",
                    color: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
                  }))}
                  empty="No suppressions."
                />
              </div>
            </Section>
          </div>
        </div>
      </div>

      {/* Campaign Performance */}
      <Section title="Campaign Performance" icon={<BarChart3 className="h-4 w-4" />}>
        {campaignPerf.length === 0 ? (
          <p className="text-center text-base text-muted-foreground">No campaigns created yet.</p>
        ) : (
          <>
            {/* Phone: one card per campaign, no sideways scrolling */}
            <div className="space-y-3 md:hidden">
              {campaignPerf.map((c) => (
                <div key={c.id} className="rounded-xl border border-border/60 bg-muted/25 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-base font-semibold">{c.name}</div>
                      <div className="text-sm text-muted-foreground">
                        {c.autopilot ? "Autopilot" : "Manual"} · {c.cLeads} leads
                      </div>
                    </div>
                    <Badge
                      variant={c.status === "active" ? "default" : "secondary"}
                      className={
                        c.status === "active"
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
                          : ""
                      }
                    >
                      {c.status}
                    </Badge>
                  </div>
                  <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                    {[
                      ["Sent", c.sent],
                      ["Opens", c.opens],
                      ["Replies", c.replies],
                      ["Interested", c.positives],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-lg bg-card px-1 py-2">
                        <div className="text-base font-semibold tabular-nums">{value}</div>
                        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          {label}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      {c.bookings} bookings · {c.bounces} bounces
                    </span>
                    <span>
                      Reply {c.replyRate}% · Booking {c.bookingRate}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden max-h-72 overflow-auto rounded-xl border border-border/60 md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs font-semibold uppercase text-muted-foreground">
                  <th className="pb-2 pr-4">Campaign</th>
                  <th className="pb-2 pr-4 text-right">Leads</th>
                  <th className="pb-2 pr-4 text-right">Sent</th>
                  <th className="pb-2 pr-4 text-right">Opens</th>
                  <th className="pb-2 pr-4 text-right">Replies</th>
                  <th className="pb-2 pr-4 text-right">Interested</th>
                  <th className="pb-2 pr-4 text-right">Bookings</th>
                  <th className="pb-2 pr-4 text-right">Bounces</th>
                  <th className="pb-2 pr-4 text-right">Reply %</th>
                  <th className="pb-2 pr-4 text-right">Booking %</th>
                  <th className="pb-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {campaignPerf.map((c) => (
                  <tr key={c.id} className="hover:bg-muted/30">
                    <td className="py-2.5 pr-4">
                      <div className="font-medium">{c.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {c.autopilot ? "Autopilot" : "Manual"}
                      </div>
                    </td>
                    <td className="py-2.5 pr-4 text-right">{c.cLeads}</td>
                    <td className="py-2.5 pr-4 text-right">{c.sent}</td>
                    <td className="py-2.5 pr-4 text-right">{c.opens}</td>
                    <td className="py-2.5 pr-4 text-right">{c.replies}</td>
                    <td className="py-2.5 pr-4 text-right">{c.positives}</td>
                    <td className="py-2.5 pr-4 text-right">{c.bookings}</td>
                    <td className="py-2.5 pr-4 text-right">{c.bounces}</td>
                    <td className="py-2.5 pr-4 text-right">{c.replyRate}%</td>
                    <td className="py-2.5 pr-4 text-right">{c.bookingRate}%</td>
                    <td className="py-2.5 text-right">
                      <Badge
                        variant={c.status === "active" ? "default" : "secondary"}
                        className={
                          c.status === "active"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
                            : ""
                        }
                      >
                        {c.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
      </Section>

      {/* Activity Timeline */}
      <Section title="Activity Timeline" icon={<Clock className="h-4 w-4" />}>
        {fAudit.length === 0 ? (
          <p className="text-center text-base text-muted-foreground">No activity in this period.</p>
        ) : (
          <div className="space-y-0 max-h-96 overflow-y-auto">
            {fAudit.slice(0, 50).map((a) => {
              const icon = auditIcon(a.event);
              return (
                <div key={a.id} className="flex gap-3 py-2">
                  <div className="flex flex-col items-center">
                    <div
                      className={`flex h-6 w-6 items-center justify-center rounded-full border border-border bg-background text-xs ${icon.color}`}
                    >
                      {icon.node}
                    </div>
                    <div className="h-full w-px bg-border" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                        {a.event}
                      </span>
                      {a.campaign_id && (
                        <Badge variant="secondary" className="text-xs">
                          campaign
                        </Badge>
                      )}
                      <span className="text-xs text-muted-foreground/60">
                        {new Date(a.created_at).toLocaleString()}
                      </span>
                    </div>
                    {a.payload &&
                      typeof a.payload === "object" &&
                      Object.keys(a.payload).length > 0 && (
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          {Object.entries(a.payload)
                            .slice(0, 3)
                            .map(([k, v]) => (
                              <span key={k} className="text-xs text-muted-foreground/70">
                                {k}: {String(v).slice(0, 40)}
                              </span>
                            ))}
                        </div>
                      )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Section>
    </div>
  );
}

function Section({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-[var(--shadow-card)] sm:p-6">
      <h2 className="mb-4 flex items-center gap-2.5 text-base font-semibold tracking-tight text-foreground sm:text-lg">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground">
          {icon}
        </span>
        {title}
      </h2>
      {children}
    </div>
  );
}

function share(part: number, whole: number): string {
  return whole > 0 ? ((part / whole) * 100).toFixed(1) : "0.0";
}

function TrendTotal({
  label,
  value,
  hint,
  color,
}: {
  label: string;
  value: number;
  hint: string;
  color: string;
}) {
  return (
    <div className="rounded-xl border border-border/60 bg-muted/25 p-4">
      <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <span className="h-2 w-2 rounded-full" style={{ background: color }} />
        {label}
      </div>
      <div className="mt-1 text-3xl font-semibold tabular-nums">{value}</div>
      <div className="mt-1 text-sm leading-relaxed text-muted-foreground">{hint}</div>
    </div>
  );
}

function KpiCard({
  icon,
  label,
  value,
  accent,
  warn,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  accent?: boolean;
  warn?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border p-4 shadow-[var(--shadow-card)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift ${
        accent
          ? "border-emerald-500/25 bg-gradient-to-br from-card to-emerald-50/50 dark:to-emerald-950/15"
          : warn
            ? "border-red-500/25 bg-gradient-to-br from-card to-red-50/50 dark:to-red-950/15"
            : "border-border/70 bg-card"
      }`}
    >
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted/70 text-foreground/80 [&_svg]:h-5 [&_svg]:w-5">
        {icon}
      </div>
      <div className="mt-3 text-3xl font-semibold tracking-tight tabular-nums">{value}</div>
      <div className="mt-1 text-sm font-medium text-muted-foreground">{label}</div>
    </div>
  );
}

function StatCard({
  label,
  value,
  accent,
  warn,
}: {
  label: string;
  value: string | number;
  accent?: boolean;
  warn?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-4 ${
        warn
          ? "border-amber-500/25 bg-amber-50/40 dark:bg-amber-950/15"
          : "border-border/60 bg-muted/25"
      }`}
    >
      <div className="text-sm font-medium text-muted-foreground">{label}</div>
      <div
        className={`mt-1 text-2xl font-semibold tabular-nums tracking-tight ${accent ? "text-emerald-600 dark:text-emerald-400" : warn ? "text-amber-600 dark:text-amber-400" : ""}`}
      >
        {value}
      </div>
    </div>
  );
}

function IntelligenceGroup({
  title,
  icon,
  items,
  empty,
}: {
  title: string;
  icon: React.ReactNode;
  items: Array<{ id: string; label: string; link: string; color: string }>;
  empty: string;
}) {
  return (
    <div>
      <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase text-muted-foreground">
        {icon} {title}
      </h3>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground/60 pl-5">{empty}</p>
      ) : (
        <ul className="space-y-1">
          {items.map((item) => (
            <li key={item.id}>
              <Link
                to={item.link}
                className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-muted/50 transition-colors"
              >
                <Badge className={`text-xs ${item.color}`}>{item.label}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function auditIcon(event: string): { node: React.ReactNode; color: string } {
  if (event.includes("lead.created") || event.includes("lead.searched"))
    return { node: <Users className="h-3 w-3" />, color: "text-blue-500" };
  if (event.includes("email.sent") || event.includes("email.queued"))
    return { node: <Send className="h-3 w-3" />, color: "text-blue-500" };
  if (event.includes("email.opened"))
    return { node: <Eye className="h-3 w-3" />, color: "text-blue-400" };
  if (event.includes("email.replied"))
    return { node: <Reply className="h-3 w-3" />, color: "text-emerald-500" };
  if (event.includes("ai.classified"))
    return { node: <Bot className="h-3 w-3" />, color: "text-purple-500" };
  if (event.includes("ai.reply_sent"))
    return { node: <Bot className="h-3 w-3" />, color: "text-purple-500" };
  if (event.includes("ai.reply_generated"))
    return { node: <Bot className="h-3 w-3" />, color: "text-purple-400" };
  if (event.includes("booking.confirmed"))
    return { node: <CalendarCheck className="h-3 w-3" />, color: "text-emerald-500" };
  if (event.includes("booking.detected"))
    return { node: <CalendarCheck className="h-3 w-3" />, color: "text-orange-500" };
  if (event.includes("email.bounced"))
    return { node: <AlertTriangle className="h-3 w-3" />, color: "text-red-500" };
  if (event.includes("lead.suppressed") || event.includes("lead.unsubscribed"))
    return { node: <ShieldX className="h-3 w-3" />, color: "text-red-500" };
  if (event.includes("human.takeover") || event.includes("agent.handoff"))
    return { node: <Hand className="h-3 w-3" />, color: "text-amber-500" };
  if (event.includes("campaign"))
    return { node: <Rocket className="h-3 w-3" />, color: "text-blue-500" };
  if (event.includes("loop"))
    return { node: <Pause className="h-3 w-3" />, color: "text-amber-500" };
  if (event.includes("gmail"))
    return { node: <Globe className="h-3 w-3" />, color: "text-gray-500" };
  if (event.includes("email.failed"))
    return { node: <XCircle className="h-3 w-3" />, color: "text-red-400" };
  return { node: <Clock className="h-3 w-3" />, color: "text-gray-400" };
}
