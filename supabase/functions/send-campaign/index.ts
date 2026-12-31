// SEND-CAMPAIGN — enqueue only. All sending lives in `send-worker`.
// Campaigns create jobs in send_queue; workers claim them safely.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { insertAudit } from "../_shared/audit.ts";
import { WARM_START } from "../_shared/sender-health.ts";
import { effectivePlan } from "../_shared/effective-plan.ts";
import { shouldHoldForReview } from "../_shared/review-mode.ts";
import { getKillSwitch } from "../_shared/intelligence-reads.ts";
import { enqueueWindowHold, isInstantDelivery } from "../_shared/send-window.ts";
import { isRoleAddress, isDeliverableAddress } from "../_shared/email-verifier.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const BATCH_SIZE = 40;

const PLAN_LIMITS: Record<string, { dailyEmails: number }> = {
  free: { dailyEmails: 15 },
  starter: { dailyEmails: 50 },
  growth: { dailyEmails: 200 },
  agency: { dailyEmails: 500 },
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

async function getAuthedUserId(req: Request): Promise<string> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) throw new Error("Not authenticated");
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data, error } = await admin.auth.getUser(authHeader.replace("Bearer ", ""));
  if (error || !data.user) throw new Error("Invalid or expired session");
  return data.user.id;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    let userId: string;
    const cronSecret = Deno.env.get("CRON_SECRET");
    if (cronSecret && req.headers.get("x-cron-secret") === cronSecret && typeof body.user_id === "string") {
      const { data: validUser } = await createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!).from("profiles").select("id").eq("id", body.user_id).maybeSingle();
      if (!validUser) throw new Error("Invalid user_id");
      userId = body.user_id;
    } else {
      userId = await getAuthedUserId(req);
    }
    const campaignId: string = body.campaignId ?? body.campaign_id;
    if (!campaignId) throw new Error("campaignId is required");

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // Eligibility gates at enqueue time (the worker re-checks everything again)
    const { data: campaign } = await supabase.from("campaigns").select("id, status, ab_test, delivery").eq("id", campaignId).eq("user_id", userId).single();
    if (!campaign) throw new Error("Campaign not found");
    if (campaign.status !== "active") throw new Error("Campaign is not active");

    const { data: profile } = await supabase.from("profiles").select("*").eq("id", userId).single();
    if (!profile) throw new Error("Profile not found");

    const { data: tokenRow } = await supabase.from("gmail_tokens").select("refresh_token").eq("profile_id", userId).single();
    if (!profile.gmail_connected || !tokenRow?.refresh_token) throw new Error("Gmail not connected. Connect it in Settings first.");

    const limits = PLAN_LIMITS[effectivePlan(profile)] ?? PLAN_LIMITS.starter;
    const gmailCeiling = profile.gmail_account_type === "workspace" ? 2000 : 500;
    const daysWarm = Math.max(0, Math.floor((Date.now() - new Date(profile.created_at).getTime()) / 86400000));
    // Admin/owner accounts skip the plan cap and the warm ramp. The mailbox
    // ceiling stays: it is Google's limit, not ours, and going past it gets the
    // Gmail account blocked.
    const capExempt = (
      await supabase.from("admins").select("user_id").eq("user_id", userId).maybeSingle()
    ).data;
    const dailyCap = capExempt
      ? gmailCeiling
      : Math.min(limits.dailyEmails, WARM_START + daysWarm * 5);
    const today = new Date().toISOString().split("T")[0];
    const sentTodayBase = profile.emails_sent_date === today ? (profile.emails_sent_today ?? 0) : 0;
    const remainingToday = dailyCap - sentTodayBase;
    if (remainingToday <= 0) {
      return json({ queued: 0, error: `Daily limit reached (gradual send ramp cap: ${dailyCap}/day while your sender builds reputation).` }, 429);
    }

    const { data: ruleRow } = await supabase
      .from("user_rules")
      .select("timezone")
      .eq("user_id", userId)
      .maybeSingle();
    const fallbackTz = String(ruleRow?.timezone ?? "UTC");

    const { data: leads } = await supabase
      .from("leads")
      .select("id, email, country, address, email_status, email_is_role, created_at")
      .eq("campaign_id", campaignId)
      .eq("status", "new")
      .eq("unsubscribed", false)
      .limit(Math.min(BATCH_SIZE, remainingToday));

    if (!leads || leads.length === 0) return json({ queued: 0, message: "No new leads to email" });

    // Global dedupe: never email the same person twice — across ALL campaigns
    const batchEmails = leads.map((l: { email?: string | null }) => String(l.email ?? "").toLowerCase()).filter(Boolean);
    const dupeIds = new Set<string>();
    if (batchEmails.length > 0) {
      const { data: sameEmailLeads } = await supabase.from("leads").select("id, email").eq("user_id", userId).in("email", batchEmails).limit(2000);
      const emailToLeadIds = new Map<string, string[]>();
      for (const l of sameEmailLeads ?? []) {
        const key = String(l.email).toLowerCase();
        emailToLeadIds.set(key, [...(emailToLeadIds.get(key) ?? []), l.id]);
      }
      const allRelated = [...emailToLeadIds.values()].flat();
      if (allRelated.length > 0) {
        const { data: emailed } = await supabase.from("emails_sent").select("lead_id").in("lead_id", allRelated).limit(5000);
        const emailedSet = new Set((emailed ?? []).map((r: { lead_id: string }) => r.lead_id));
        for (const l of leads) {
          const related = emailToLeadIds.get(String(l.email ?? "").toLowerCase()) ?? [];
          if (related.some((id) => emailedSet.has(id))) dupeIds.add(l.id);
        }
        if (dupeIds.size > 0) {
          await supabase.from("leads").update({ status: "skipped" }).in("id", [...dupeIds]);
          for (const id of dupeIds) await insertAudit(supabase, { user_id: userId, campaign_id: campaignId, lead_id: id, event: "lead.duplicate_blocked", payload: {} });
        }
      }
    }
    const freshLeads = (leads as Array<{
      id: string;
      email?: string | null;
      country?: string | null;
      address?: string | null;
      email_status?: string | null;
      email_is_role?: boolean | null;
    }>).filter((l) => !dupeIds.has(l.id));
    if (freshLeads.length === 0) return json({ queued: 0, message: `${dupeIds.size} duplicates skipped` });

    // Two kinds of address are never worth a send:
    //   * shared inboxes — info@, sales@, contact@, cc@ — where nobody owns the
    //     reply. Cold email to these is what makes a campaign look like a blast.
    //   * addresses the verifier already proved invalid (placeholder, dead
    //     domain, "mailtoinfo@..." scraped with the prefix glued on).
    // Both leave the "new" pool permanently, so they cannot be retried every run.
    const roleLeadIds = freshLeads
      .filter((l) => l.email_is_role === true || isRoleAddress(l.email))
      .map((l) => l.id);
    if (roleLeadIds.length > 0) {
      await supabase.from("leads").update({ status: "skipped" }).in("id", roleLeadIds);
      for (const id of roleLeadIds) {
        await insertAudit(supabase, { user_id: userId, campaign_id: campaignId, lead_id: id, event: "lead.role_inbox_skipped", payload: {} });
      }
    }
    const invalidStatusIds = freshLeads
      .filter((l) => String(l.email_status ?? "").toLowerCase() === "invalid" && !roleLeadIds.includes(l.id))
      .map((l) => l.id);
    if (invalidStatusIds.length > 0) {
      await supabase.from("leads").update({ status: "invalid" }).in("id", invalidStatusIds);
      await insertAudit(supabase, { user_id: userId, campaign_id: campaignId, event: "lead.invalid_address_skipped", payload: { count: invalidStatusIds.length } });
    }
    const candidates = freshLeads.filter((l) => !roleLeadIds.includes(l.id) && !invalidStatusIds.includes(l.id));
    if (candidates.length === 0) {
      return json({
        queued: 0,
        message: `${roleLeadIds.length} shared inbox${roleLeadIds.length === 1 ? "" : "es"} skipped · ${invalidStatusIds.length} invalid address${invalidStatusIds.length === 1 ? "" : "es"} skipped`,
      });
    }

    // Fast-fail MX pre-check (worker re-validates; bounce handling stays separate)
    const invalidLeadIds: string[] = [];
    const domainCache = new Map<string, boolean>();
    for (const l of candidates) {
      const domain = String(l.email ?? "").split("@")[1]?.toLowerCase().trim();
      if (!domain || !isDeliverableAddress(l.email)) { invalidLeadIds.push(l.id); continue; }
      if (!domainCache.has(domain)) {
        try {
          const mx = await Deno.resolveDns(domain, "MX");
          domainCache.set(domain, Array.isArray(mx) && mx.length > 0);
        } catch { domainCache.set(domain, false); }
      }
      if (!domainCache.get(domain)) invalidLeadIds.push(l.id);
    }
    if (invalidLeadIds.length > 0) {
      await supabase.from("leads").update({ status: "invalid" }).in("id", invalidLeadIds);
      await insertAudit(supabase, { user_id: userId, campaign_id: campaignId, event: "lead.invalid_mx", payload: { count: invalidLeadIds.length } });
    }
    const deliverable = candidates.filter((l) => !invalidLeadIds.includes(l.id));
    if (deliverable.length === 0) return json({ queued: 0, message: `${invalidLeadIds.length} undeliverable emails skipped` });

    const now = new Date();
    const instant = isInstantDelivery(campaign.delivery);

    // Idempotency: a relaunch must not insert a second live job for a lead that
    // already has a pending/claimed/processing/awaiting_review row (uniq_queue_job
    // covers all four). Explicit "instant" also releases jobs that were parked
    // for the recipient's local morning by the old always-smart path.
    type LiveJob = { id: string; lead_id: string; status: string; last_error: string | null; next_retry_at: string | null };
    const existingLive = new Map<string, LiveJob>();
    if (deliverable.length > 0) {
      const { data: liveRows } = await supabase
        .from("send_queue")
        .select("id, lead_id, status, last_error, next_retry_at")
        .eq("campaign_id", campaignId)
        .in("lead_id", deliverable.map((l) => l.id))
        .in("status", ["pending", "claimed", "processing", "awaiting_review"]);
      for (const row of (liveRows ?? []) as LiveJob[]) existingLive.set(row.lead_id, row);
    }
    let released = 0;
    if (instant && existingLive.size > 0) {
      const releaseIds = [...existingLive.values()]
        .filter((r) =>
          r.status === "pending" &&
          r.next_retry_at !== null &&
          (r.last_error === "outside_business_hours" || r.last_error === null)
        )
        .map((r) => r.id);
      if (releaseIds.length > 0) {
        const { data: releasedRows } = await supabase
          .from("send_queue")
          .update({ next_retry_at: null, last_error: null, updated_at: new Date().toISOString() })
          .in("id", releaseIds)
          .eq("status", "pending")
          .select("id");
        released = (releasedRows ?? []).length;
      }
    }
    const toEnqueue = deliverable.filter((l) => !existingLive.has(l.id));

    // Queue every new deliverable lead now. Default "smart" holds jobs whose
    // recipient is not in their 08:00-10:59 window (the job survives until that
    // next morning). Explicit "instant" leaves next_retry_at null so the worker
    // sends immediately; review mode, daily caps, quiet hours and eligibility
    // still apply there too.
    const windows = new Map<string, string | null>();
    for (const l of toEnqueue) {
      windows.set(l.id, enqueueWindowHold(l, campaign.delivery, now, fallbackTz)?.toISOString() ?? null);
    }
    const waiting = [...windows.values()].filter(Boolean).length;

    // Advisory queue priority (Stage 6): a fresh lead_score reorders jobs within
    // the day's send band. Gated on lead_score.enabled kill-switch — when OFF no
    // score is even read and every job takes the 0.5 default => pure FIFO, exactly
    // today's behavior. Stale/missing rows => 0.5 too. Limit + volume stay owned
    // by sender_health.
    const scoreToggle = await getKillSwitch(supabase, "lead_score.enabled", { userId, campaignId });
    const scoreByLead = new Map<string, number>();
    if (scoreToggle) {
      const { data: scoreRows } = toEnqueue.length
        ? await supabase.from("lead_score").select("lead_id, score, expires_at").in("lead_id", toEnqueue.map((e) => e.id))
        : { data: [] };
      const nowMs = Date.now();
      for (const s of scoreRows ?? []) {
        try {
          const exp = s.expires_at ? new Date(s.expires_at).getTime() : 0;
          const fresh = (exp === 0 || exp > nowMs) && (s.score != null && Number.isFinite(Number(s.score)));
          if (fresh) scoreByLead.set(s.lead_id, Math.min(1, Math.max(0, Number(s.score))));
        } catch { /* skip */ }
      }
    }
    const rows = toEnqueue.map((l, i) => ({
      user_id: userId,
      campaign_id: campaignId,
      lead_id: l.id,
      variant: campaign.ab_test ? (i % 2 === 0 ? "A" : "B") : null,
      priority: scoreByLead.get(l.id) ?? 0.5,
      next_retry_at: windows.get(l.id) ?? null,
    }));
    let inserted = rows.length;
    if (rows.length > 0) {
      const { data: insertedRows, error: qErr } = await supabase.from("send_queue").insert(rows).select("id, priority");
      if (qErr) throw new Error(`Queue error: ${qErr.message}`);
      inserted = insertedRows?.length ?? 0;
      for (const r of insertedRows ?? []) {
        await insertAudit(supabase, {
          user_id: userId, campaign_id: campaignId, event: "email.queued",
          payload: { job_id: r.id, priority: r.priority, score_advised: r.priority !== 0.5 },
        });
      }
    }
    const queuedTotal = inserted + existingLive.size;

    // Kick the worker without blocking the response
    const kickoff = fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-worker`, {
      method: "POST",
      headers: { Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json" },
      body: "{}",
    }).then((r) => r.text()).catch(() => "");
    const et = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
    if (et?.waitUntil) et.waitUntil(kickoff);

    const parts: string[] = [];
    if (queuedTotal > 0) {
      // Say what will actually happen. In review mode the email is written and
      // held, so "sending now" would be a promise the product does not keep.
      const { count: lifetimeSends } = await supabase
        .from("emails_sent")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId);
      const held = shouldHoldForReview(profile.review_mode, lifetimeSends ?? 0);
      parts.push(
        `${queuedTotal} email${queuedTotal === 1 ? "" : "s"} queued — ${
          held
            ? "each one waits in Review for your OK"
            : instant
              ? "each sends right away"
              : "each sends when it is 8–11 AM for the recipient"
        }`,
      );
    }
    if (released > 0) parts.push(`${released} holding job${released === 1 ? "" : "s"} released for instant send`);
    if (!instant && waiting > 0) parts.push(`${waiting} waiting for their local morning`);
    if (invalidLeadIds.length > 0) parts.push(`${invalidLeadIds.length} undeliverable skipped`);
    if (roleLeadIds.length > 0) parts.push(`${roleLeadIds.length} shared inbox${roleLeadIds.length === 1 ? "" : "es"} skipped`);
    if (invalidStatusIds.length > 0) parts.push(`${invalidStatusIds.length} invalid address${invalidStatusIds.length === 1 ? "" : "es"} skipped`);
    if (dupeIds.size > 0) parts.push(`${dupeIds.size} duplicates skipped`);

    await insertAudit(supabase, { user_id: userId, campaign_id: campaignId, event: "campaign.started", payload: { queued: queuedTotal, inserted, released } });

    return json({
      queued: queuedTotal,
      released,
      message: parts.join(" · ") || "Nothing new to send",
      remainingToday: Math.max(remainingToday - queuedTotal, 0),
    });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});
