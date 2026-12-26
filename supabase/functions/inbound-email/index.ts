// Inbound reply webhook. SendGrid Inbound Parse POSTs here for any mail sent
// to r-<leadId>@<EMAIL_INBOUND_DOMAIN>. We resolve the lead, classify once per
// message_id (global dedupe), persist the reply, and only real human replies
// mark the canonical outbound row replied / advance the lead. Automatic
// out-of-office replies are recorded as non-replies (never replied, never
// REPLIED) with at most one informational alert; opt-outs suppress immediately.
//
// Deployed with verify_jwt OFF (the provider cannot send our JWT).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { insertAudit } from "../_shared/audit.ts";
import { nextLifecycle, parseClassification, type Classification } from "../_shared/policy.ts";
import { parseInboundLeadId } from "../_shared/reply-address.ts";
import { isOptOutMessage, newReplyText } from "../_shared/opt-out.ts";
import {
  autoresponderClassification,
  classificationColumns,
  detectAutoresponder,
  isDuplicateKeyError,
  normalizeClassification,
  optOutClassification,
  pickAttributionRow,
} from "../_shared/reply-attribution.ts";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** Accepts SendGrid's multipart/form-data body, or a JSON body for testing. */
async function readFields(req: Request): Promise<Record<string, string>> {
  const ct = req.headers.get("content-type") ?? "";
  if (ct.includes("multipart/form-data") || ct.includes("application/x-www-form-urlencoded")) {
    const form = await req.formData();
    const out: Record<string, string> = {};
    for (const [k, v] of form.entries()) if (typeof v === "string") out[k] = v;
    return out;
  }
  const j = await req.json().catch(() => ({}));
  return j as Record<string, string>;
}

/** Parse SendGrid's raw `headers` block (folded lines handled). */
function parseRawHeaders(raw: string): Array<{ name: string; value: string }> {
  const out: Array<{ name: string; value: string }> = [];
  let current: { name: string; value: string } | null = null;
  for (const line of String(raw ?? "").split(/\r?\n/)) {
    if (/^\s/.test(line) && current) {
      current.value = `${current.value} ${line.trim()}`.trim();
      continue;
    }
    const m = line.match(/^([^:]+):\s*(.*)$/);
    if (m) {
      current = { name: m[1].trim(), value: m[2].trim() };
      out.push(current);
    }
  }
  return out;
}

function extractMessageId(rawHeaders: string, fields: Record<string, string>, fallback: string): string {
  const m = String(rawHeaders ?? "").match(/^message-id:\s*(.+?)\s*$/im);
  const raw = String(m?.[1] ?? fields["message-id"] ?? fields["Message-Id"] ?? "")
    .trim()
    .replace(/^<|>$/g, "");
  if (raw) return raw.slice(0, 200);
  return `inbound-${fallback.slice(0, 80)}`;
}

serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const f = await readFields(req);
    const to = String(f.to ?? "");
    const from = String(f.from ?? "");
    const subject = String(f.subject ?? "");
    let text = String(f.text ?? "");
    const html = String(f.html ?? "");
    if (!text.trim() && html) text = htmlToText(html);

    const leadId = parseInboundLeadId(to);
    if (!leadId) return json({ ok: false, reason: "no_lead_token" }, 200);

    const { data: lead } = await supabase
      .from("leads")
      .select("id, user_id, campaign_id, email, name, lifecycle, status, unsubscribed")
      .eq("id", leadId)
      .maybeSingle();
    if (!lead) return json({ ok: false, reason: "lead_not_found" }, 200);

    const fromEmail = (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase();
    const clean = text.replace(/\s+/g, " ").trim();
    const contentHash = await sha256(`${fromEmail}|${to}|${subject}|${clean}`.toLowerCase());

    const { data: existing } = await supabase
      .from("inbound_emails").select("id").eq("content_hash", contentHash).maybeSingle();
    if (existing) return json({ ok: true, duplicate: true });

    const rawHeaders = String(f.headers ?? "");
    const headers = parseRawHeaders(rawHeaders);
    const messageId = extractMessageId(rawHeaders, f, contentHash);
    const snippet = clean.slice(0, 280);
    const replyBody = newReplyText(text) || clean;

    // Deterministic opt-out check (English/Arabic vocabulary + plain "no").
    // An explicit opt-out always beats an automatic-reply label.
    const wantsUnsub = isOptOutMessage(text);
    const isAutoresponder =
      !wantsUnsub &&
      detectAutoresponder({ headers, subject, body: replyBody });

    // Structured classification (pure heuristics here; no model call).
    let cls: Classification;
    if (isAutoresponder) {
      cls = autoresponderClassification();
    } else if (wantsUnsub) {
      cls = optOutClassification();
    } else {
      cls = normalizeClassification(parseClassification("", `${subject}\n${replyBody}`), false);
    }

    // Insert the classification FIRST as the global message_id dedupe gate.
    // Duplicate/failed insert => no inbound row, lead update, alert or audit.
    const { error: clsErr } = await supabase.from("ai_classifications").insert({
      user_id: lead.user_id,
      lead_id: lead.id,
      message_id: messageId,
      ...classificationColumns(cls),
      raw: {
        subject: subject.slice(0, 150),
        source: "inbound_email",
        from: fromEmail,
        snip: snippet.slice(0, 150),
      },
    });
    if (clsErr) {
      if (isDuplicateKeyError(clsErr)) return json({ ok: true, duplicate: true });
      console.error("[inbound-email] classification failed:", clsErr.message);
      return json({ ok: false, error: "classification_failed" });
    }

    await supabase.from("inbound_emails").insert({
      user_id: lead.user_id,
      lead_id: lead.id,
      campaign_id: lead.campaign_id,
      message_id: messageId,
      from_email: fromEmail,
      to_email: to,
      subject: subject.slice(0, 400),
      body_text: text.slice(0, 20000),
      body_html: html.slice(0, 50000),
      content_hash: contentHash,
    });

    const nowIso = new Date().toISOString();
    const { data: outboundRows } = await supabase
      .from("emails_sent").select("id, sent_at").eq("lead_id", lead.id)
      .order("sent_at", { ascending: false });
    const target = pickAttributionRow(
      (outboundRows ?? []) as Array<{ id: string; sent_at: string }>,
      Date.now(),
    );

    // Automatic out-of-office / vacation reply: NOT a human reply. Never mark
    // the outbound row replied, never advance lifecycle, never cancel
    // follow-ups. Advance the pointer and raise at most one informational alert.
    if (cls.intent === "autoresponder" && !cls.unsubscribe) {
      if (target) {
        await supabase.from("emails_sent").update({ last_lead_msg_at: nowIso }).eq("id", target.id);
      }
      await insertAudit(supabase, {
        user_id: lead.user_id, campaign_id: lead.campaign_id, lead_id: lead.id,
        event: "ai.classified",
        payload: {
          intent: cls.intent, sentiment: cls.sentiment, confidence: cls.confidence,
          source: "inbound_email_autoresponder", message_id: messageId,
        },
      });
      await supabase.from("owner_alerts").insert({
        user_id: lead.user_id, lead_id: lead.id, kind: "review",
        title: `🤖 Autoresponder detected: ${lead.name ?? lead.email}`,
        body: (subject || snippet).slice(0, 200), priority: "normal",
      });
      return json({ ok: true, action: "autoresponder" });
    }

    // Explicit opt-out: suppress immediately, honouring the legal stop.
    if (wantsUnsub || cls.unsubscribe) {
      await supabase.from("leads").update({
        unsubscribed: true,
        status: "unsubscribed",
        conv_mode: "PAUSED",
        lifecycle: nextLifecycle(lead.lifecycle ?? "CONTACTED", "lead.unsubscribed"),
      }).eq("id", lead.id);
      await supabase.from("suppressions").upsert({
        user_id: lead.user_id, lead_id: lead.id,
        email: String(lead.email ?? fromEmail).toLowerCase(),
        reason: "unsubscribed", source: "inbound_reply",
      }, { onConflict: "user_id,email" });
      await supabase.from("send_queue").update({
        status: "cancelled", last_error: "unsubscribed", updated_at: nowIso,
      }).eq("lead_id", lead.id).in("status", ["pending", "claimed"]);
      await supabase.from("owner_alerts").insert({
        user_id: lead.user_id, lead_id: lead.id, kind: "opt_out",
        title: `🚫 ${lead.name ?? lead.email} opted out`, body: snippet, priority: "normal",
      });
      await insertAudit(supabase, {
        user_id: lead.user_id, campaign_id: lead.campaign_id, lead_id: lead.id,
        event: "email.unsubscribed",
        payload: { source: "inbound-email", from: fromEmail, message_id: messageId },
      });
      return json({ ok: true, action: "unsubscribed" });
    }

    // Human reply: mark the canonical outbound row (latest sent at/before the
    // reply) + lead status/lifecycle + one alert + one audit.
    if (target) {
      await supabase.from("emails_sent").update({
        replied: true,
        last_lead_msg_at: nowIso,
        reply_sentiment: cls.sentiment,
      }).eq("id", target.id);
    }

    if (!["replied", "unsubscribed", "UNSUBSCRIBED", "BOUNCED", "SUPPRESSED"].includes(String(lead.status ?? "")) &&
        !["UNSUBSCRIBED", "BOUNCED", "SUPPRESSED", "HUMAN_TAKEOVER"].includes(String(lead.lifecycle ?? ""))) {
      await supabase.from("leads").update({
        status: "replied",
        lifecycle: nextLifecycle(lead.lifecycle ?? "CONTACTED", "email.replied"),
      }).eq("id", lead.id);
    }

    await supabase.from("owner_alerts").insert({
      user_id: lead.user_id, lead_id: lead.id, kind: "first_reply",
      title: `💬 ${lead.name ?? lead.email} replied`,
      body: `${snippet || "(no readable text)"}${cls.reason ? `\n\nBecause: ${cls.reason}` : ""}`,
      priority: cls.interested ? "high" : "normal",
    });

    await insertAudit(supabase, {
      user_id: lead.user_id, campaign_id: lead.campaign_id, lead_id: lead.id,
      event: "email.replied",
      payload: {
        source: "inbound-email", from: fromEmail, subject: subject.slice(0, 150),
        message_id: messageId, email_row: target?.id ?? null,
        intent: cls.intent, sentiment: cls.sentiment,
      },
    });

    return json({ ok: true, action: "recorded" });
  } catch (err) {
    return json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 200);
  }
});
