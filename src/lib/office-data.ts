import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

// ============================================================================
// OFFICE DATA — the real account activity behind the visual office.
//
// Everything here is read through the signed-in user's own session (RLS is
// the tenant boundary). The office does not invent demo numbers: every room
// count comes from a real row, and rooms whose integrations do not exist yet
// (website signup events, lifecycle emails) say so instead of showing fakes.
// ============================================================================

export type OfficeRoomId = "reception" | "outreach" | "reply" | "followup" | "didntbuy" | "records";

export type OfficeProfile = {
  id: string;
  name: string | null;
  company: string | null;
  plan: string | null;
  gmail_connected: boolean | null;
  gmail_email: string | null;
  gmail_state: string | null;
  review_mode: string | null;
  website_url: string | null;
  onboarded: boolean | null;
};

export type OfficeLead = {
  id: string;
  name: string | null;
  company: string | null;
  email: string | null;
  status: string | null;
  lifecycle: string | null;
  created_at: string;
};

export type OfficeCampaign = {
  id: string;
  name: string;
  status: string;
  autopilot: boolean | null;
  created_at: string;
};

export type OfficeFollowup = {
  id: string;
  name: string | null;
  company: string | null;
  email: string | null;
  followup_step: number | null;
  followup_status: string | null;
  next_followup_at: string | null;
  campaign_id: string | null;
};

export type ReplyLead = {
  id: string;
  name: string | null;
  company: string | null;
  email: string | null;
};

export type OfficeReply = {
  id: string;
  lead_id: string | null;
  sent_at: string;
  reply_sentiment: string | null;
  autoreplied: boolean | null;
  ai_paused: boolean | null;
  ai_turns: number | null;
  subject: string | null;
  lead: ReplyLead | null;
};

export type OfficeReviewItem = {
  id: string;
  created_at: string;
  draft_subject: string | null;
  draft_body: string | null;
  campaign_id: string;
  lead_id: string;
  lead: ReplyLead | null;
  campaign: { name: string | null } | null;
};

export type OfficeAlert = {
  id: number;
  lead_id: string | null;
  kind: string | null;
  title: string;
  body: string | null;
  priority: string | null;
  read: boolean | null;
  created_at: string;
};

export type OfficeMeeting = {
  id: string;
  status: string;
  booked_at: string;
  start_time: string | null;
  invitee_email: string | null;
  lead_id: string | null;
};

export type OfficeData = {
  profile: OfficeProfile | null;
  campaigns: OfficeCampaign[];
  contactsTotal: number;
  recentLeads: OfficeLead[];
  followups: OfficeFollowup[];
  followupsTotal: number;
  sentTotal: number;
  sentToday: number;
  replies: OfficeReply[];
  repliedLeads: number;
  aiHandledLeads: number;
  pausedReplies: number;
  reviewItems: OfficeReviewItem[];
  reviewTotal: number;
  queuedEmails: number;
  alerts: OfficeAlert[];
  meetings: OfficeMeeting[];
  loadedAt: string;
};

/** PostgREST returns a to-one embed as an object, but the generated TS types
 *  sometimes widen it to an array. Normalise both shapes so the UI never has
 *  to care. */
function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export function useOfficeData() {
  const { user } = useAuth();
  const [data, setData] = useState<OfficeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const load = useCallback(
    async (mode: "initial" | "refresh" = "initial") => {
      if (!user) return;
      const req = ++requestId.current;
      if (mode === "initial") setLoading(true);
      else setRefreshing(true);
      setError(null);

      try {
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);

        const [
          profileRes,
          campaignsRes,
          leadsCountRes,
          recentLeadsRes,
          followupsRes,
          sentCountRes,
          sentTodayRes,
          repliesRes,
          queueRes,
          reviewRes,
          alertsRes,
          meetingsRes,
        ] = await Promise.all([
          supabase
            .from("profiles")
            .select(
              "id, name, company, plan, gmail_connected, gmail_email, gmail_state, review_mode, website_url, onboarded",
            )
            .eq("id", user.id)
            .maybeSingle(),
          supabase
            .from("campaigns")
            .select("id, name, status, autopilot, created_at")
            .order("created_at", { ascending: false })
            .limit(100),
          supabase.from("leads").select("id", { count: "exact", head: true }),
          supabase
            .from("leads")
            .select("id, name, company, email, status, lifecycle, created_at")
            .order("created_at", { ascending: false })
            .limit(12),
          supabase
            .from("leads")
            .select(
              "id, name, company, email, followup_step, followup_status, next_followup_at, campaign_id",
              { count: "exact" },
            )
            .eq("followup_status", "active")
            .not("next_followup_at", "is", null)
            .order("next_followup_at", { ascending: true })
            .limit(100),
          supabase.from("emails_sent").select("id", { count: "exact", head: true }),
          supabase
            .from("emails_sent")
            .select("id", { count: "exact", head: true })
            .gte("sent_at", todayStart.toISOString()),
          supabase
            .from("emails_sent")
            .select(
              "id, lead_id, sent_at, reply_sentiment, autoreplied, ai_paused, ai_turns, subject, lead:leads(id, name, company, email)",
            )
            .eq("replied", true)
            .order("sent_at", { ascending: false })
            .limit(200),
          supabase
            .from("send_queue")
            .select("id", { count: "exact", head: true })
            .in("status", ["pending", "claimed", "processing"]),
          supabase
            .from("send_queue")
            .select(
              "id, created_at, draft_subject, draft_body, campaign_id, lead_id, lead:leads(id, name, company, email), campaign:campaigns(name)",
              { count: "exact" },
            )
            .eq("status", "awaiting_review")
            .order("created_at", { ascending: true })
            .limit(20),
          supabase
            .from("owner_alerts")
            .select("id, lead_id, kind, title, body, priority, read, created_at")
            .eq("read", false)
            .order("created_at", { ascending: false })
            .limit(20),
          supabase
            .from("meetings")
            .select("id, status, booked_at, start_time, invitee_email, lead_id")
            .eq("status", "scheduled")
            .order("start_time", { ascending: true })
            .limit(20),
        ]);

        const failed = [
          profileRes,
          campaignsRes,
          leadsCountRes,
          recentLeadsRes,
          followupsRes,
          sentCountRes,
          sentTodayRes,
          repliesRes,
          queueRes,
          reviewRes,
          alertsRes,
          meetingsRes,
        ].find((r) => r.error);
        if (failed?.error) throw failed.error;

        if (req !== requestId.current) return;

        const replies: OfficeReply[] = (
          (repliesRes.data ?? []) as unknown as Array<
            Omit<OfficeReply, "lead"> & { lead: ReplyLead | ReplyLead[] | null }
          >
        ).map((r) => ({
          ...r,
          lead: one(r.lead),
        }));

        const repliedLeadIds = new Set(
          replies.map((r) => r.lead_id).filter((id): id is string => Boolean(id)),
        );
        const aiHandledLeadIds = new Set(
          replies
            .filter((r) => r.autoreplied || (r.ai_turns ?? 0) > 0)
            .map((r) => r.lead_id)
            .filter((id): id is string => Boolean(id)),
        );
        const pausedLeadIds = new Set(
          replies
            .filter((r) => r.ai_paused)
            .map((r) => r.lead_id)
            .filter((id): id is string => Boolean(id)),
        );

        const reviewItems: OfficeReviewItem[] = (
          (reviewRes.data ?? []) as unknown as Array<
            Omit<OfficeReviewItem, "lead" | "campaign"> & {
              lead: ReplyLead | ReplyLead[] | null;
              campaign: { name: string | null } | { name: string | null }[] | null;
            }
          >
        ).map((r) => ({
          ...r,
          lead: one(r.lead),
          campaign: one(r.campaign),
        }));

        const followups = (followupsRes.data ?? []) as OfficeFollowup[];

        const next: OfficeData = {
          profile: (profileRes.data as OfficeProfile | null) ?? null,
          campaigns: (campaignsRes.data ?? []) as OfficeCampaign[],
          contactsTotal: leadsCountRes.count ?? 0,
          recentLeads: (recentLeadsRes.data ?? []) as OfficeLead[],
          followups,
          followupsTotal: followupsRes.count ?? followups.length,
          sentTotal: sentCountRes.count ?? 0,
          sentToday: sentTodayRes.count ?? 0,
          replies,
          repliedLeads: repliedLeadIds.size,
          aiHandledLeads: aiHandledLeadIds.size,
          pausedReplies: pausedLeadIds.size,
          reviewItems,
          reviewTotal: reviewRes.count ?? reviewItems.length,
          queuedEmails: queueRes.count ?? 0,
          alerts: (alertsRes.data ?? []) as OfficeAlert[],
          meetings: (meetingsRes.data ?? []) as OfficeMeeting[],
          loadedAt: new Date().toISOString(),
        };

        setData(next);
      } catch (e) {
        if (req !== requestId.current) return;
        setError(e instanceof Error ? e.message : "Could not load your office.");
      } finally {
        if (req === requestId.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [user],
  );

  useEffect(() => {
    if (!user) return;
    void load("initial");
  }, [user, load]);

  return {
    data,
    loading,
    refreshing,
    error,
    refresh: () => load("refresh"),
    reload: () => load("initial"),
  };
}
