import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getAccessToken, sendGmailRaw, buildRawEmail } from "../_shared/gmail.ts";
import { insertAudit } from "../_shared/audit.ts";
import { APP_BASE_URL } from "../_shared/app-base-url.ts";
import {
  countInterestedLeads,
  countRepliedLeads,
  fetchReplyRows,
  isInterestedReply,
  type ReplyMetricRow,
} from "../_shared/reply-metrics.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  try {
    const secret = Deno.env.get("CRON_SECRET");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const auth = req.headers.get("authorization") ?? "";
    const isCron = !!secret && req.headers.get("x-cron-secret") === secret;
    const isService = !!serviceKey && auth === `Bearer ${serviceKey}`;
    if (!isCron && !isService) return json({ error: "Unauthorized" }, 401);

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);

    // Run-marker: unconditional proof this invocation EXECUTED (health-check's
    // cron probe judges freshness on this, never on dispatch 'succeeded' alone).
    try {
      await insertAudit(supabase, {
        user_id: null,
        event: "digest.run",
        payload: { at: new Date().toISOString() },
      });
    } catch { /* marker is best-effort; the digest is authoritative */ }

    const today = new Date().toISOString().split("T")[0];
    const since = new Date(Date.now() - 86400000).toISOString();
    const { data: digestProfiles } = await supabase
      .from("profiles")
      .select("id, email, gmail_email, last_digest_date")
      .or(`last_digest_date.is.null,last_digest_date.neq.${today}`);
    let digestsSent = 0;

    for (const dp of digestProfiles ?? []) {
      try {
        const sentRows = await fetchReplyRows(supabase, { userId: dp.id, sinceIso: since }).catch(() => null);
        if (!sentRows || sentRows.length === 0) continue;

        const { count: failed24 } = await supabase.from("send_queue").select("id", { count: "exact", head: true })
          .eq("user_id", dp.id).in("status", ["failed", "dead"]).gte("updated_at", since);
        const { count: bounced24 } = await supabase.from("audit_events").select("id", { count: "exact", head: true })
          .eq("user_id", dp.id).eq("event", "email.bounced").gte("created_at", since);
        const { count: unsubs24 } = await supabase.from("audit_events").select("id", { count: "exact", head: true })
          .eq("user_id", dp.id).in("event", ["lead.unsubscribed", "lead.suppressed"]).gte("created_at", since);
        const { count: bookings24 } = await supabase.from("audit_events").select("id", { count: "exact", head: true })
          .eq("user_id", dp.id).eq("event", "booking.detected").gte("created_at", since);
        const { count: meetings24 } = await supabase.from("meetings").select("id", { count: "exact", head: true })
          .eq("user_id", dp.id).eq("status", "scheduled").gte("booked_at", since);
        const { count: takeovers24 } = await supabase.from("audit_events").select("id", { count: "exact", head: true })
          .eq("user_id", dp.id).eq("event", "human.takeover").gte("created_at", since);

        const opens = sentRows.filter((r) => r.opened).length;
        // Distinct leads with a real human reply; auto-replies are never
        // marked replied, so they cannot appear here or as "hot".
        const replyCount = countRepliedLeads(sentRows);
        const hot = countInterestedLeads(sentRows);
        const hotLead = sentRows.find((r) => isInterestedReply(r) && !!r.lead_id);
        const hotLeadEditUrl = hotLead?.lead_id
          ? `${APP_BASE_URL}/lead-edit/${hotLead.lead_id}`
          : `${APP_BASE_URL}/leads`;
        const aiSent = sentRows.filter((r) => r.autoreplied).length;

        const perCamp = new Map<string, ReplyMetricRow[]>();
        for (const r of sentRows) {
          const k = r.campaign_id ?? "none";
          const list = perCamp.get(k) ?? [];
          list.push(r);
          perCamp.set(k, list);
        }
        const campLines = [...perCamp.entries()]
          .map(([cid, rows]) => `   • ${cid.slice(0, 8)}…: ${rows.length} sent · ${countRepliedLeads(rows)} replies`)
          .join("\n");

        const self = dp.gmail_email || dp.email;
        if (!self) continue;
        const tok = await getAccessToken(supabase, dp.id);
        if (!tok) continue;
        await sendGmailRaw(tok.accessToken, buildRawEmail(self,
          `☀️ Your agent's last 24h: ${sentRows.length} sent · ${replyCount} replies · ${hot} hot 🔥`,
          `Morning report from your OutshipAi agent:

• Emails sent: ${sentRows.length}
• Failed/dead queue jobs: ${failed24 ?? 0}
• Bounces: ${bounced24 ?? 0}
• Opens: ${opens}
• Replies (distinct leads): ${replyCount}
• 🔥 Interested: ${hot}
• Open them now: ${hotLeadEditUrl}
• 📅 Booking-intent conversations: ${bookings24 ?? 0}
• ✅ Meetings booked: ${meetings24 ?? 0}
• 🚫 Unsubscribes: ${unsubs24 ?? 0}
• 🤖 AI replies sent: ${aiSent}
• 🤝 Human takeovers: ${takeovers24 ?? 0}

Campaign performance (last 24h):
${campLines || "   • (none)"}

${hot > 0 || (bookings24 ?? 0) > 0 || (meetings24 ?? 0) > 0 ? "You have HOT leads waiting — check Gmail now!" : "Keep the pipeline full — import fresh leads today."}

— OutshipAi Agent`,
          self));
        await supabase.from("profiles").update({ last_digest_date: today }).eq("id", dp.id);
        await insertAudit(supabase, { user_id: dp.id, event: "digest.sent", payload: { sent: sentRows.length, replies: replyCount, hot, meetings_booked: meetings24 } });
        digestsSent++;
      } catch (digestErr) {
        console.error("[daily-digest] profile failed:", digestErr instanceof Error ? digestErr.message : digestErr);
      }
    }

    return json({ ok: true, digestsSent });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
