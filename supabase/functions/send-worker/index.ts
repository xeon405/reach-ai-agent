// ============================================================
// SEND WORKER — the ONLY component that puts outreach email on the wire.
// Queue processing · eligibility · limits · MX · Gmail send · follow-ups.
// AI generates content here, but every decision is deterministic.
// Auth: CRON_SECRET header or service-role bearer only.
// ============================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { APP_BASE_URL } from "../_shared/app-base-url.ts";
import { groqChat, sanitizeForPrompt } from "../_shared/groq.ts";
import { buildBIContext } from "../_shared/business-context.ts";
import { openAiCall, type AiCallHandle } from "../_shared/ai-cost-gate.ts";
import { encodeHeaderValue, getAccessToken, sendGmailRaw } from "../_shared/gmail.ts";
import { insertAudit } from "../_shared/audit.ts";
import { effectivePlan } from "../_shared/effective-plan.ts";
import { resolveDailyCap } from "../_shared/sender-health.ts";
import { getLeadScore, getNextSequenceHint, getOpenerHint, getSequenceCutoff, getSubjectHint, sequenceHintSuffix, strategyRef, type CampaignHint } from "../_shared/intelligence-reads.ts";
import { signToken } from "../_shared/crypto.ts";
import { businessWindow, isInstantDelivery } from "../_shared/send-window.ts";
import { isRoleAddress, isDeliverableAddress } from "../_shared/email-verifier.ts";
import {
  buildLeadFacts,
  containsArabic,
  detectLeadLanguage,
  hashString,
  openerByKey,
  openerDirectiveFor,
  pickOpener,
} from "../_shared/ai-lib.ts";
import {
  ensureGreetingLine,
  factsFromLead,
  guardDraft,
  parseWriterJson,
  prettifyName,
  recipientGreeting,
  recipientPhrase,
} from "../_shared/fact-writer.ts";
import { fallbackEmail, sanitizeSubject } from "../_shared/fallback-email.ts";
import { buildColdEmailPrompt, scrubVoiceClaims, toneInstruction } from "../_shared/cold-email-prompt.ts";
import {
  COLD_SUBJECT_MAX_CHARS,
  coldEmailOffer,
  coldEmailPoints,
  finalizeColdEmailBody,
  isColdSubject,
  normalizeColdSubject,
  profileCtaLink,
  profileEmailOffer,
  profileEmailPoints,
  profileEmailSenderName,
  profileEmailSignature,
  separateGreetingLine,
  shortFollowUpArc,
} from "../_shared/cold-email-style.ts";
import { contactName } from "../_shared/contact-name.ts";
import { coldEmailProfile, inferNicheForLead, type NicheGuidance, nicheFollowUpBlock } from "../_shared/niche.ts";
import { type Claim, type Fact } from "../_shared/fact-layer.ts";
import { shouldHoldJob } from "../_shared/review-mode.ts";
import {
  DEFAULT_RULES,
  getUserRules,
  inQuietHours,
  isNeverEmail,
  type UserRules,
} from "../_shared/developer.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const BATCH_SIZE = 40;
const DELAY_MS = 8000;
const RUNTIME_MS = 50_000;
const MAX_ATTEMPTS = 4;

const PLAN_LIMITS: Record<string, { dailyEmails: number }> = {
  free: { dailyEmails: 15 },
  starter: { dailyEmails: 50 },
  growth: { dailyEmails: 200 },
  agency: { dailyEmails: 500 },
};

/**
 * Accounts in public.admins are exempt from the plan cap and from the warm-up
 * ramp. That table has no client write path, so this cannot be self-granted.
 *
 * It does NOT lift the Gmail ceiling (500 consumer / 2,000 Workspace). That
 * number is Google's, not ours: a mailbox that exceeds it gets blocked, and
 * writing a larger plan number here would only change the claim.
 */
async function fetchCapExempt(
  db: ReturnType<typeof createClient<any>>,
  userIds: string[],
): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const { data } = await db.from("admins").select("user_id").in("user_id", userIds);
  return new Set((data ?? []).map((r: { user_id: string }) => r.user_id));
}

async function isCapExempt(
  db: ReturnType<typeof createClient<any>>,
  userId: string,
): Promise<boolean> {
  return (await fetchCapExempt(db, [userId])).has(userId);
}

/** The unknown-sender period: a new account's first 5 emails are held for
 *  review by default. The rule itself lives in _shared/review-mode.ts so it is
 *  testable without a mailbox. */

const SITE = APP_BASE_URL;

/** Deterministic follow-up template (conserve path and empty AI response).
 *  Same short plain shape as the AI follow-up: acknowledges the earlier note,
 *  restates the offer and any free-start/pricing points once. The CTA link,
 *  signature, disclosure and opt-out are appended by finalizeColdEmailBody. */
function templateFollowUp(
  senderName: string,
  leadName: string,
  leadCompany: string,
  userOffer: string,
  currentStep: number,
  totalSteps: number,
  arabic: boolean,
  niche: NicheGuidance | null = null,
  points: string[] = [],
  leadEmail = "",
): { subject: string; body: string } {
  const rawName = prettifyName(sanitizeForPrompt(leadName, 80));
  const safeName = rawName.toLowerCase() === "there" ? "" : rawName;
  const company = sanitizeForPrompt(leadCompany, 120);
  const offer = sanitizeForPrompt(coldEmailOffer(userOffer), 320).replace(/[.\s]+$/, "");
  const cleanedPoints = coldEmailPoints(points.join("\n"));
  const usablePoints = (arabic
    ? cleanedPoints.filter((p) => /[\u0600-\u06FF]/.test(p) || /\d/.test(p))
    : cleanedPoints).slice(0, 2);
  const pointLine = usablePoints.length
    ? ` ${usablePoints.map((p) => /[.!?]$/.test(p) ? p : `${p}.`).join(" ")}`
    : "";
  const last = currentStep >= totalSteps;
  const subject = sanitizeSubject(
    "",
    offer,
    company,
    arabic,
    niche?.subjectIdeas ?? [],
    [leadName, company].filter(Boolean),
  );
  const greeting = recipientGreeting(safeName, company, arabic, leadEmail);
  const body = arabic
    ? `${greeting}\n\n${
      last
        ? `آخر ملاحظة مني. ما نقوم به: ${offer}.${pointLine} بلا أي إحراج في كل الأحوال.`
        : `رسالة قصيرة بخصوص بريدي السابق. ما نقوم به: ${offer}.${pointLine} بلا عقد طويل وبلا أي إحراج.`
    }`
    : `${greeting}\n\n${
      last
        ? `Last note from me. What we do: ${offer}.${pointLine} No hard feelings either way.`
        : `Just a short note on my earlier email. What we do: ${offer}.${pointLine} No long contract, and no hard feelings either way.`
    }`;
  return { subject, body };
}



function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Campaign tone, allowlisted so a stored value can never inject prompt text.
 *  Lives in cold-email-prompt.ts now so Preview and Send share one allowlist. */

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function wrapUrlsForTracking(html: string, trackingBase: string, signer: (url: string) => Promise<string>): Promise<string> {
  // Wrap plain-text URLs / href links in the HTML body with click-tracking redirects
  // Only wrap http/https URLs that are NOT already tracking pixels or unsubscribe links.
  const tokenRegex = /(href=["'])?(https?:\/\/(?!zvohdvopmvzsujktrdmu\.supabase\.co\/functions\/v1\/track-|.*unsubscribe)[^\s"']+)/gi;
  const matches = html.matchAll(tokenRegex);
  const jobs: Array<{ start: number; end: number; replaceWith: string }> = [];
  for (const m of Array.from(matches)) {
    const prefix = m[1] ?? "";
    const url = m[2];
    const sig = await signer(url);
    const tracked = `${trackingBase}${encodeURIComponent(url)}&s=${sig}`;
    // A bare URL in the HTML text becomes a real anchor so the reader sees the
    // clean destination (e.g. https://out-ship.com) while clicks still pass
    // through the tracking redirect. Previously the raw tracking URL was
    // printed in the email body.
    const replaceWith = prefix
      ? `${prefix}${tracked}"`
      : `<a href="${tracked}" style="color:#1a56db">${url}</a>`;
    jobs.push({
      start: m.index ?? 0,
      end: (m.index ?? 0) + m[0].length,
      replaceWith,
    });
  }
  let out = "";
  let cursor = 0;
  for (const j of jobs) {
    out += html.slice(cursor, j.start) + j.replaceWith;
    cursor = j.end;
  }
  return out + html.slice(cursor);
}

function buildHtmlBody(plain: string, pixel?: string, rtl = false): string {
  const html = escapeHtml(plain).replace(/\n/g, "<br>");
  if (rtl) {
    return `<html lang="ar" dir="rtl"><body style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#222;text-align:right">${html}${pixel ?? ""}</body></html>`;
  }
  return `<html><body style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#222">${html}${pixel ?? ""}</body></html>`;
}

function buildRawEmail(
  to: string,
  subject: string,
  plainBody: string,
  htmlBody: string,
  fromEmail: string,
  unsubUrl: string,
  arabic = false
): string {
  const boundary = "oai-alt-" + Math.random().toString(36).slice(2);

  // Visible opt-out is the plain-text line finalizeColdEmailBody put at the
  // bottom of the body. No unsubscribe URL or HTML link is injected here; the
  // List-Unsubscribe headers below remain for one-click clients and compliance.
  const plain = plainBody;
  const html = htmlBody;

  const headers = [
    `To: ${to}`,
    // Gmail fills From in from the authenticated account when omitted, but an
    // explicit one keeps the sender identity stable across filters.
    ...(fromEmail ? [`From: ${fromEmail}`] : []),
    `Subject: ${encodeHeaderValue(subject)}`,
    `MIME-Version: 1.0`,
    ...(fromEmail
      ? [`List-Unsubscribe: <${unsubUrl}>, <mailto:${fromEmail}?subject=unsubscribe>`]
      : [`List-Unsubscribe: <${unsubUrl}>`]),
    `List-Unsubscribe-Post: List-Unsubscribe=One-Click`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    ``,
  ];
  const email = [
    ...headers,
    `--${boundary}`,
    `Content-Type: text/plain; charset=utf-8`,
    `Content-Transfer-Encoding: 8bit`,
    ``,
    plain,
    ``,
    `--${boundary}`,
    `Content-Type: text/html; charset=utf-8`,
    `Content-Transfer-Encoding: 8bit`,
    ``,
    html,
    ``,
    `--${boundary}--`,
    ``,
  ].join("\n");
  return toBase64Url(email);
}

/**
 * Consumers share these domains, so "same domain" does not mean "same
 * company". Domain dedupe is skipped for them.
 */
const SHARED_MAILBOX_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.uk", "ymail.com",
  "outlook.com", "hotmail.com", "live.com", "msn.com", "aol.com",
  "icloud.com", "me.com", "proton.me", "protonmail.com", "gmx.com",
  "mail.com", "zoho.com", "yandex.com",
]);

/**
 * "mohammed" -> "Mohammed".
 *
 * Lead imports are frequently all-lowercase, and the greeting is the first
 * line the recipient reads. "Hi mohammed," looks like a database dump.
 *
 * Deliberately narrow: it only touches strings that are entirely lowercase
 * ASCII, so "McDonald", "أحمد" and "d'Angelo" are returned exactly as given.
 */
/** The writer's output plus its proof. The proof travels with the draft so a
 *  held email can show why each sentence exists, not only at preview time. */
type GeneratedEmail = {
  subject: string;
  body: string;
  openerKey: string | null;
  facts: Fact[];
  claims: Claim[];
  blocked: Array<{ sentence: string; reason: string }>;
  /** True only when the deterministic fallback wrote the email, not when an
   *  AI draft simply made no checkable claim about the business. */
  template: boolean;
};

async function generateEmail(
  senderName: string,
  lead: Record<string, any>,
  userOffer: string,
  _bookingLink = "",
  biContext = "",
  arabic = false,
  avoidHint = "",
  sequenceSuffix = "",
  gate?: AiCallHandle,
  openerOverride: string | null = null,
  tone = "",
  voice = "",
  points: string[] = [],
  niche: NicheGuidance | null = null,
): Promise<GeneratedEmail> {
  const offerText = coldEmailOffer(userOffer);
  const safePoints = coldEmailPoints(points.join("\n"));
  if (gate && gate.mode !== "ai") {
    return {
      ...fallbackEmail({ senderName, lead, offer: offerText, points: safePoints, arabic, niche }),
      facts: [],
      claims: [],
      blocked: [{ sentence: "", reason: "AI budget is paused, so the fixed template was used" }],
      template: true,
    };
  }
  const leadName = prettifyName(sanitizeForPrompt(lead.name, 80));
  const leadEmail = String(lead.email ?? "").trim();
  const realCompany = sanitizeForPrompt(lead.company ?? "", 120);
  const leadCompany = sanitizeForPrompt(lead.company ?? lead.category ?? "your company", 120);
  const leadJobTitle = sanitizeForPrompt(lead.job_title, 80);
  const contact = contactName(leadName, leadCompany, leadEmail);
  // The angle is normally chosen by hash. Campaign learning can overrule it once
  // it has proven one angle beats the campaign average — that override is the
  // whole point of recording opener_key in the first place.
  const opener =
    openerByKey(openerOverride) ??
    pickOpener(`${leadName}-${leadCompany}-${leadJobTitle}`, {
      hasLeadFacts: Boolean(lead.category && lead.city),
    });
  const openerKey = opener.key;
  const openerDirective = openerDirectiveFor(opener);
  // The only business input to the model: verified facts, wrapped as data.
  // A lead row field that is missing simply produces no fact, and therefore
  // no sentence about it.
  const facts = factsFromLead(lead, {
    extra: [{ kind: "offer", value: offerText, source: "you" }],
  });
  const promptContent = buildColdEmailPrompt({
    facts,
    senderName,
    leadName,
    leadCompany,
    leadJobTitle,
    leadEmail,
    offer: offerText,
    biContext,
    tone,
    voice,
    avoidHint,
    sequenceSuffix,
    openerDirective,
    sellingPoints: safePoints,
    niche,
    arabic,
  });
  const text = gate
    ? (await gate.run(promptContent, { maxTokens: 700, temperature: 0.8, json: true })) ?? ""
    : await groqChat([{ role: "user", content: promptContent }], { maxTokens: 700, temperature: 0.8, json: true });
  if (gate && !text.trim()) {
    return {
      ...fallbackEmail({ senderName, lead, offer: offerText, points: safePoints, arabic, niche }),
      facts,
      claims: [],
      blocked: [{ sentence: "", reason: "the writer returned nothing, so the fixed template was used" }],
      template: true,
    };
  }

  // Enforce before use. A sentence that asserts something checkable about this
  // business must point at a verified fact; the pitch and the next-step
  // question do not, so they are not deleted for lacking a citation. Anything
  // that survives as a fragment (one line, no ask) falls back to the template.
  const parsed = parseWriterJson(text);
  const outcome = parsed
    ? guardDraft(text, facts, {
      lenient: true,
      anchors: [leadName, contact, leadCompany, String(lead.city ?? ""), String(lead.category ?? "")]
        .map((v) => String(v ?? "").trim())
        .filter((v) => v.length >= 4),
      greeting: recipientGreeting(contact, leadCompany, arabic, leadEmail),
      points: safePoints,
    })
    : null;
  if (parsed && outcome && !outcome.empty) {
    const subj = sanitizeSubject(
      parsed.subject || "",
      offerText,
      realCompany,
      arabic,
      niche?.subjectIdeas ?? [],
      [contact, leadName].filter(Boolean),
    );
    return {
      subject: subj,
      body: outcome.content,
      openerKey,
      facts: outcome.facts,
      claims: outcome.claims,
      blocked: outcome.blocked,
      template: false,
    };
  }
  return {
    ...fallbackEmail({ senderName, lead, offer: offerText, points: safePoints, arabic, niche }),
    facts,
    claims: [],
    blocked: outcome?.blocked?.length
      ? outcome.blocked
      : [{ sentence: "", reason: "no citable sentence survived, so the fixed template was used" }],
    template: true,
  };
}

function localSpamScore(
  subject: string,
  body: string,
  opts: { followUp?: boolean; arabic?: boolean; points?: string[] } = {},
): { score: number; hint: string } {
  let s = 100;
  const hints: string[] = [];
  const subj = String(subject ?? "").trim();
  const bodyLower = String(body ?? "").toLowerCase();
  if (!opts.followUp) {
    if (/^(?:re|fwd):/i.test(subj)) {
      s -= 15;
      hints.push("Never start a first-touch subject with \"Re:\" or \"Fwd:\".");
    }
    if (!isColdSubject(subj, Boolean(opts.arabic))) {
      s -= 10;
      hints.push(
        "Subject must be a natural 2-6 words about their work or the outreach topic (no company or person name, no punctuation, no hype, free, AI or quick-question wording).",
      );
    }
  }
  const capsWords = subj.match(/\b[A-Z]{4,}\b/g) ?? [];
  if (capsWords.length > 0) { s -= Math.min(20, capsWords.length * 8); hints.push("Do not use ANY all-caps words in the subject."); }
  if (/!{2,}|\$/.test(subj)) { s -= 12; hints.push("Remove \"!!!\" or \"$\" from the subject."); }
  if (subj.length > COLD_SUBJECT_MAX_CHARS) { s -= 8; hints.push(`Keep the subject under ${COLD_SUBJECT_MAX_CHARS} characters.`); }
  // "free" is allowed only when the owner's own points contain a free-start
  // fact (for example 100 free emails). Every other spam trigger still counts.
  const ownerHasFree = (opts.points ?? []).join(" ").toLowerCase().includes("free");
  const triggers = ["free", "guarantee", "act now", "limited time", "risk-free", "urgent", "buy now",
    "cheap", "loan", "click here", "100%", "make money", "congratulations", "dear friend", "instant"]
    .filter((w) => !(w === "free" && ownerHasFree));
  const found = triggers.filter((w) => bodyLower.includes(w));
  if (found.length > 0) { s -= Math.min(25, found.length * 7); hints.push(`Never use these words in the body: ${found.join(", ")}.`); }
  if (/^dear (sir|madam|friend)/im.test(body)) { s -= 8; hints.push("Greet by first name only — never \"Dear Sir/Madam\"."); }
  if (/\[your name\]|\[name\]/i.test(body)) { s -= 30; hints.push("Sign off with the sender's REAL name — placeholders are forbidden."); }
  const links = (body.match(/https?:\/\//g) ?? []).length;
  if (links > 0) { s -= Math.min(24, links * 8); hints.push("Do not put links in the body; the sending layer adds the one CTA link."); }
  return { score: Math.max(0, Math.min(100, s)), hint: hints.join(" ") };
}

/** True when the first body sentence is about us, the product, or the email
 *  itself instead of the lead's niche pain. The old opener detector expected
 *  the lead's name in the first sentence, which the new pain-first structure
 *  deliberately does not do. */
function firstBodySentence(body: string): string {
  return String(body ?? "")
    .replace(/^(?:hi|hello|hey|dear|good\s+(?:morning|afternoon)|greetings)\b[^\n]*\n+/i, "")
    .replace(/^(?:السلام عليكم|مرحباً|مرحبا|أهلاً|تحياتي)[^\n]*\n+/u, "")
    .trim()
    .split(/\n+/)[0]
    .split(/(?<=[.!?])\s+/)[0]
    .trim();
}

function openerIsBad(body: string): boolean {
  const first = firstBodySentence(body).toLowerCase();
  if (!first) return false;
  if (/^(?:i|we|our|my|outshipai)\b/.test(first)) return true;
  if (/\b(?:quick one|i'?ll keep (?:this|it) brief|hope this finds you well|just checking in|touching base|reaching out)\b/.test(first)) return true;
  if (/^(?:are you|do you|is your|have you|would you|want to|what if|imagine)\b/.test(first)) return true;
  return false;
}

const abCache = new Map<string, { subs: string[]; at: number }>();
async function getAltSubjects(
  campaignId: string,
  offer: string,
  biContext = "",
  gate?: AiCallHandle,
  nicheIdeas: string[] = [],
): Promise<string[]> {
  const hit = abCache.get(campaignId);
  if (hit && Date.now() - hit.at < 600_000) return hit.subs;
  let subs: string[] = [];
  if (!gate || gate.mode === "ai") {
    const promptContent = `${biContext}Our cold outreach offer: ${sanitizeForPrompt(coldEmailOffer(offer), 320)}
Write 5 alternative email subject lines for this offer. Rules: natural 2-6 plain words in normal capitalization, concrete about the topic or their work (examples: "outreach follow ups", "new client emails"). Letters and spaces only; no punctuation, no emojis, no ALL CAPS words, no "Re:", no hype, no "free", no "AI", no "quick question", no company or person names, no jargon. Return one per line, no numbering.`;
    try {
      const altText = gate
        ? (await gate.run(promptContent, { maxTokens: 200, temperature: 0.9 })) ?? ""
        : await groqChat([{ role: "user", content: promptContent }], { maxTokens: 200, temperature: 0.9 });
      const seen = new Set<string>();
      subs = altText.split("\n")
        .map((l: string) => l.replace(/^[\d.\-\s"']+/, "").trim())
        .filter(Boolean)
        .map((l: string) => sanitizeSubject(l, offer, "", false, nicheIdeas))
        .filter((l: string) => {
          if (seen.has(l)) return false;
          seen.add(l);
          return true;
        })
        .slice(0, 5);
    } catch (_e) { /* variant B falls back to A */ }
  }
  abCache.set(campaignId, { subs, at: Date.now() });
  return subs;
}

// Per-invocation next_sequence_hint cache (mirrors styleCache in inbox-agent:
// read once per campaign per invocation, never across invocations). Missing/
// stale/kill-switched => null => prompts stay byte-identical to today.
// note: CONSUMER BUILT, PRODUCER DEFERRED — learning-loop never populates the
// key, so this is always null in production (see AUDIT-FOLLOWUP.md).
const sequenceHintCache = new Map<string, CampaignHint | null>();
async function sequenceHintFor(db: ReturnType<typeof createClient<any>>, campaignId: string): Promise<CampaignHint | null> {
  if (!campaignId) return null;
  if (!sequenceHintCache.has(campaignId)) {
    try {
      sequenceHintCache.set(campaignId, await getNextSequenceHint(db, campaignId));
    } catch {
      sequenceHintCache.set(campaignId, null);
    }
  }
  return sequenceHintCache.get(campaignId)!;
}

// Learned follow-up cutoff (see foldCampaigns): cached per campaign per
// invocation, because a follow-up run walks many leads in one campaign.
const seqCutoffCache = new Map<string, number | null>();
async function seqCutoffFor(db: ReturnType<typeof createClient<any>>, campaignId: string): Promise<number | null> {
  if (!campaignId) return null;
  if (!seqCutoffCache.has(campaignId)) {
    try {
      const c = await getSequenceCutoff(db, campaignId);
      seqCutoffCache.set(campaignId, c?.cutoff ?? null);
    } catch {
      seqCutoffCache.set(campaignId, null);
    }
  }
  return seqCutoffCache.get(campaignId) ?? null;
}

type QueueJob = {
  id: string;
  user_id: string;
  campaign_id: string;
  lead_id: string;
  variant: string | null;
  attempts: number;
  review_state: string | null;
  draft_subject: string | null;
  draft_body: string | null;
  draft_meta: Record<string, any> | null;
  last_error: string | null;
};

interface UserCtx {
  profile: Record<string, any>;
  rules: UserRules;
  dailyCap: number;
  today: string;
  sentToday: number;
  /** All emails ever sent by this account, follow-ups included. Used only to
   *  decide whether the account is still in its review period. */
  lifetimeSends: number;
  exhausted: boolean;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method === "GET" && new URL(req.url).searchParams.has("health")) {
    return json({ ok: true, service: "send-worker" });
  }

  const secret = Deno.env.get("CRON_SECRET");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const auth = req.headers.get("authorization") ?? "";
  const isCron = !!secret && req.headers.get("x-cron-secret") === secret;
  const isService = !!serviceKey && auth === `Bearer ${serviceKey}`;
  if (!isCron && !isService) return json({ error: "Unauthorized" }, 401);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey!);

  // Dry-run (service-role OR cron-secret only — this project deploys with
  // verify_jwt=false and the service key is not recoverable, so the cron secret
  // is the only injected credential): PASS 1 executes the full decision pipeline
  // but performs NO sends and NO writes — evaluation without touching the wire or
  // production rows. `x-followup-only` additionally scopes it to specific leads
  // (also credential-gated; ignored unless dry).
  const dry = (isService || isCron) &&
    (req.headers.get("x-followup-dry-run") === "1" || new URL(req.url).searchParams.get("dry") === "1");
  const onlyIds = dry
    ? (req.headers.get("x-followup-only") ?? "").split(",").map((s) => s.trim()).filter(Boolean)
    : null;

  // Run-marker: unconditional proof this invocation EXECUTED (health-check's
  // cron probe judges freshness on this, never on dispatch 'succeeded' alone).
  if (!dry) {
    try {
      await insertAudit(supabase as any, {
        user_id: null,
        event: "send.worker.run",
        payload: { at: new Date().toISOString() },
      });
    } catch { /* marker is best-effort; the send pipeline is authoritative */ }
  }

  const startedAt = Date.now();

  // FOLLOW-UP AI CONTEXT (must be before try block to avoid TDZ)
  const FOLLOWUP_COPY_CONTEXT = [
    "You are writing a short follow-up in an ongoing cold outreach thread.",
    "This is NOT the first email: the lead already received the earlier note and did not reply.",
    "Write 1-2 plain sentences (25-55 words total). No fluff, no new feature list, no pressure.",
    "Briefly acknowledge the earlier note in your own words. Never say \"just following up\", \"bumping this\", or apologize.",
    "Restate what we do once, plainly, from the offer and the owner's points below. If the owner's points mention a free start or prices, repeat that fact with the same exact numbers; never add a number or claim that is not in the offer or owner's points.",
    "If useful, add one short low-pressure line; no long contract, no hard feelings either way.",
    "Do NOT include any URL, link, booking link, sign-off, signature, opt-out line, PS disclosure, or product name unless the offer names it. The sending layer adds the CTA link and those footer lines automatically.",
    "Do NOT repeat the original email's opener, facts or wording. Do NOT invent websites, products, prices or company facts. Do NOT promise results, clients, meetings or data.",
    "Do NOT use spam words, ALL CAPS, emojis or exclamation marks.",
  ].join("\n");

  try {
    // ---------------- PASS 1: due FOLLOW-UPS (re-checked, never blind) ----------
    const fuStats = await processDueFollowUps(supabase, dry, onlyIds);
    if (dry) {
      return json({ dry: true, at: new Date().toISOString(), ...fuStats, dryDecisions: fuStats.dryDecisions ?? [] });
    }

    // ---------------- PASS 2: claimed queue jobs --------------------------------
    let sent = 0, failed = 0, retried = 0, dead = 0, held = 0, deferred = 0;
    const ctxs = new Map<string, UserCtx>();

    while (Date.now() - startedAt < RUNTIME_MS) {
      const { data: jobs, error: claimErr } = await supabase.rpc("claim_queue_jobs_v2", { p_limit: 3, p_lease_minutes: 10 });
      if (claimErr || !jobs || jobs.length === 0) break;

      for (const job of jobs as QueueJob[]) {
        let slotHeld = false;
        try {
          // Advisory lead-score read (Stage 5): behind the agent_config kill-switch,
          // stale/missing => null => logged as such. Purely observational here —
          // priority shaping of the queue ORDER happens at enqueue (send-campaign)
          // and at claim (claim_queue_jobs_v2); volume stays owned by sender_health.
          const leadScore = await getLeadScore(supabase, { userId: job.user_id, campaignId: job.campaign_id, leadId: job.lead_id });
          await insertAudit(supabase, { user_id: job.user_id, campaign_id: job.campaign_id, lead_id: job.lead_id, event: "email.claimed", payload: { job_id: job.id, attempt: job.attempts, ...(leadScore ? { lead_score: leadScore.score, lead_tier: leadScore.tier, lead_score_version: leadScore.score_version, lead_score_at: leadScore.computed_at } : { lead_score: null }) } });
          let ctx = ctxs.get(job.user_id);
          if (!ctx) {
            const fresh = await getUserCtx(supabase, job.user_id).catch(() => null);
            if (!fresh) { await failJob(supabase, job, "gmail_disconnected", MAX_ATTEMPTS); failed++; continue; }
            ctx = fresh; ctxs.set(job.user_id, ctx);
          }
          if (ctx.exhausted) {
            await supabase.from("send_queue").update({
              status: "pending", lease_until: null,
              next_retry_at: new Date(Date.now() + 3600_000).toISOString(),
              updated_at: new Date().toISOString(),
            }).eq("id", job.id);
            retried++;
            continue;
          }

          // Quiet hours: hold the job, never cancel it. The user said "do not
          // send between these hours"; the job simply waits.
          if (inQuietHours(ctx.rules, new Date())) {
            const retryAt = new Date(Date.now() + 15 * 60_000).toISOString();
            await supabase.from("send_queue").update({
              status: "pending",
              lease_until: null,
              last_error: "quiet_hours",
              next_retry_at: retryAt,
              updated_at: new Date().toISOString(),
            }).eq("id", job.id);
            if (job.last_error !== "quiet_hours") {
              await insertAudit(supabase, {
                user_id: job.user_id,
                campaign_id: job.campaign_id,
                lead_id: job.lead_id,
                event: "email.deferred",
                payload: {
                  job_id: job.id,
                  reason: "quiet_hours",
                  timezone: ctx.rules.timezone,
                  window: [ctx.rules.quiet_start, ctx.rules.quiet_end],
                  retry_at: retryAt,
                },
              });
            }
            retried++;
            continue;
          }

          // ATOMIC daily-cap reservation — no read/then/write race across workers.
          const { data: reserved } = await supabase.rpc("reserve_send_slot", { p_user: job.user_id, p_cap: ctx.dailyCap });
          if (!reserved) {
            ctx!.exhausted = true;
            await supabase.from("send_queue").update({
              status: "pending", lease_until: null,
              next_retry_at: new Date(Date.now() + 3600_000).toISOString(),
              updated_at: new Date().toISOString(),
            }).eq("id", job.id);
            retried++;
            continue;
          }
          slotHeld = true;

          const outcome = await processJob(supabase, job, ctx!, startedAt);
          if (outcome === "sent") { sent++; ctx!.sentToday++; }
          else {
            // A held draft, a deferred job or a skipped job did not use the
            // slot. A held draft is a success for the owner, not a failure.
            try { await supabase.rpc("release_send_slot", { p_user: job.user_id }); } catch (_e) { /* best effort */ }
            if (outcome === "held") held++;
            else if (outcome === "deferred") deferred++;
            else failed++;
          }
          await new Promise((r) => setTimeout(r, DELAY_MS));
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          // Release the reserved daily slot even on throw (prevent cap inflation).
          if (slotHeld) { try { await supabase.rpc("release_send_slot", { p_user: job.user_id }); } catch (_e) { /* best effort */ } }
          const d = await failJob(supabase, job, msg, MAX_ATTEMPTS);
          if (d === "dead") dead++; else retried++;
          failed++;
        }
        if (Date.now() - startedAt > RUNTIME_MS) break;
      }
    }

    // usage_limits mirror only — profiles counters are owned by reserve_send_slot RPC.
    for (const [uid, ctx] of ctxs) {
      if (ctx.sentToday > 0) {
        try {
          await supabase.from("usage_limits").upsert({ user_id: uid, emails_sent_today: ctx.sentToday, limit_date: ctx.today, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
        } catch (_e) { /* mirror only */ }
      }
    }

    return json({ ok: true, sent, held, failed, retried, dead, deferred, ...fuStats });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }

  // ------------------------------------------------------------------
  async function getUserCtx(db: ReturnType<typeof createClient<any>>, uid: string): Promise<UserCtx | null> {
    const { data: profile } = await db.from("profiles").select("*").eq("id", uid).single();
    if (!profile?.gmail_connected) return null;
    const tok = await getAccessToken(db, uid).catch(() => null);
    if (!tok) return null;
    const limits = PLAN_LIMITS[effectivePlan(profile)] ?? PLAN_LIMITS.starter;
    const ceil = profile.gmail_account_type === "workspace" ? 2000 : 500;
    const rules = await getUserRules(db, uid);
    // Admin/owner accounts skip the plan cap and the warm ramp; the mailbox
    // ceiling still applies because Google enforces it.
    const exempt = await isCapExempt(db, uid);
    const healthCap = exempt ? ceil : await resolveDailyCap(db, profile, limits.dailyEmails, ceil);
    // A user-set cap can only lower the plan/health cap, never raise it.
    const dailyCap = rules.daily_cap ? Math.min(healthCap, rules.daily_cap) : healthCap;
    const today = new Date().toISOString().split("T")[0];
    // One count per user per worker run, not per job. This decides review mode
    // only; the daily cap stays owned by reserve_send_slot.
    const { count: lifetimeSends } = await db
      .from("emails_sent")
      .select("id", { count: "exact", head: true })
      .eq("user_id", uid);
    return {
      profile,
      rules,
      dailyCap,
      today,
      sentToday: profile.emails_sent_date === today ? (profile.emails_sent_today ?? 0) : 0,
      lifetimeSends: lifetimeSends ?? 0,
      exhausted: false,
    };
  }

  /** Deterministic failure handling: exponential backoff → dead-letter. */
  async function failJob(db: ReturnType<typeof createClient<any>>, job: QueueJob, errMsg: string, maxAttempts: number): Promise<"retry" | "dead"> {
    const attempts = (job.attempts ?? 1);
    const isDead = attempts >= maxAttempts;
    const backoffMs = Math.min(60 * 60000, Math.pow(2, attempts) * 5 * 60000);
    await db.from("send_queue").update({
      status: isDead ? "dead" : "failed",
      last_error: errMsg.slice(0, 300),
      lease_until: null,
      next_retry_at: isDead ? null : new Date(Date.now() + backoffMs).toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("id", job.id);
    await insertAudit(db, { user_id: job.user_id, campaign_id: job.campaign_id, lead_id: job.lead_id, event: "email.failed", payload: { job_id: job.id, error: errMsg.slice(0, 200), attempt: attempts, dead: isDead } });
    return isDead ? "dead" : "retry";
  }

  /** THE 13-point eligibility gate. Returns null when eligible, else reason. */
  async function eligibilityBlock(db: ReturnType<typeof createClient<any>>, job: QueueJob, profile: Record<string, any>, rules: UserRules, dailyCap: number): Promise<string | null> {
    const { data: campaign } = await db.from("campaigns").select("id,status,autopilot").eq("id", job.campaign_id).maybeSingle();
    if (!campaign) return "campaign_missing";
    if (campaign.status !== "active") return "campaign_not_active";                       // 3
    const { data: lead } = await db.from("leads").select("*").eq("id", job.lead_id).maybeSingle();
    if (!lead) return "lead_missing";                                                     // 4
    // Shared inboxes (info@, sales@, contact@, cc@) have no owner to reply.
    // The stored flag only exists for rows verified after the checker was added,
    // so the local-part rule is the backstop for older imports.
    if (lead.email_is_role === true || isRoleAddress(lead.email)) return "role_inbox";     // 4b
    if (lead.status === "suppressed" || lead.lifecycle === "SUPPRESSED") return "lead_suppressed"; // 7
    if (lead.unsubscribed || lead.status === "unsubscribed" || lead.lifecycle === "UNSUBSCRIBED") return "lead_unsubscribed"; // 6
    if (lead.status === "bounced" || lead.lifecycle === "BOUNCED") return "lead_bounced";  // 7b
    if ((lead.conv_mode ?? "AI_AUTOPILOT") === "HUMAN") return "human_takeover";           // 8
    if (isNeverEmail(lead.email ?? "", rules.never_emails)) return "never_email";          // user rule
    const { data: sup } = await db.from("suppressions").select("id")
      .eq("user_id", job.user_id).ilike("email", lead.email).limit(1).maybeSingle();
    if (sup) return "lead_suppressed_db";                                                  // 5/7 (DB truth)
    if (!profile.gmail_connected) return "gmail_disconnected";                             // 1/2
    // The cap was already resolved once for this user in getUserCtx; re-deriving
    // it here was a second round trip and could disagree with the reservation
    // below. Use the same number.
    const cap = dailyCap;
    const today = new Date().toISOString().split("T")[0];
    const used = profile.emails_sent_date === today ? (profile.emails_sent_today ?? 0) : 0;
    if (used >= cap) return "daily_limit";                                                 // 9/10
    return null;
  }

  type JobOutcome = "sent" | "held" | "skipped" | "deferred";

  async function processJob(db: ReturnType<typeof createClient<any>>, job: QueueJob, ctx: UserCtx, _start: number): Promise<JobOutcome> {
    const blockReason = await eligibilityBlock(db, job, ctx.profile, ctx.rules, ctx.dailyCap);
    if (blockReason) {
      await db.from("send_queue").update({ status: "cancelled", last_error: blockReason, lease_until: null, updated_at: new Date().toISOString() }).eq("id", job.id);
      await insertAudit(db, { user_id: job.user_id, campaign_id: job.campaign_id, lead_id: job.lead_id, event: "email.cancelled", payload: { reason: blockReason } });
      return "skipped";
    }

    const { data: lead } = await db.from("leads").select("*").eq("id", job.lead_id).single();
    if (!lead) return "skipped";

    const { data: deliveryCampaign } = await db.from("campaigns").select("delivery").eq("id", job.campaign_id).maybeSingle();
    const instant = isInstantDelivery(deliveryCampaign?.delivery);

    // Recipient business hours apply to the default "smart" delivery. A job
    // outside 08:00-10:59 waits; it is never cancelled. Explicit "instant"
    // bypasses this window (the campaign UI warns it may land off-hours), while
    // every safety gate above still ran for both modes. For smart, the retry is
    // the exact next 8 AM, not a blind "+1 hour" that wakes up at night.
    if (!instant) {
      const win = businessWindow(lead, new Date(), ctx.rules.timezone || "UTC");
      if (!win.open) {
        const retryAt = win.nextOpenAt.toISOString();
        await db.from("send_queue").update({
          status: "pending",
          lease_until: null,
          last_error: "outside_business_hours",
          next_retry_at: retryAt,
          // Claiming increments `attempts`; a deferral is not a delivery attempt
          // and must not eat into the retry budget that marks a job dead.
          attempts: Math.max(0, (job.attempts ?? 1) - 1),
          updated_at: new Date().toISOString(),
        }).eq("id", job.id);
        if (job.last_error !== "outside_business_hours") {
          await insertAudit(db, {
            user_id: job.user_id,
            campaign_id: job.campaign_id,
            lead_id: job.lead_id,
            event: "email.deferred",
            payload: {
              job_id: job.id,
              reason: "outside_business_hours",
              country: win.country,
              local_hour: Number(win.localHour.toFixed(2)),
              window: [8, 11],
              source: win.source,
              retry_at: retryAt,
            },
          });
        }
        return "deferred";
      }
    }

    // Idempotency: never double-send a first touch
    const { data: prior } = await db.from("emails_sent").select("id")
      .eq("campaign_id", job.campaign_id).eq("lead_id", lead.id).eq("sequence", 1).limit(1).maybeSingle();
    if (prior) {
      await db.from("send_queue").update({ status: "sent", lease_until: null, updated_at: new Date().toISOString() }).eq("id", job.id);
      return "sent";
    }

    // One cold email per company per 30 days. This path is first touches only
    // (follow-ups run elsewhere), so the check catches the same firm being
    // reached from two leads or two campaigns — which is how three Beacon
    // contacts were emailed in two days and all three unsubscribed.
    const sharedDomain = String(lead.email ?? "").split("@")[1]?.toLowerCase().trim() ?? "";
    if (sharedDomain && !SHARED_MAILBOX_DOMAINS.has(sharedDomain)) {
      const cutoff = new Date(Date.now() - 30 * 86400000).toISOString();
      const { data: sameCompany } = await db.from("leads")
        .select("id")
        .eq("user_id", job.user_id)
        .ilike("email", `%@${sharedDomain}`);
      const siblingIds = (sameCompany ?? []).map((r: { id: string }) => r.id);
      if (siblingIds.length) {
        const { data: recent } = await db.from("emails_sent")
          .select("id")
          .in("lead_id", siblingIds)
          .gte("sent_at", cutoff)
          .limit(1);
        if (recent && recent.length) {
          await db.from("send_queue").update({ status: "cancelled", last_error: "domain_contacted_30d", lease_until: null, updated_at: new Date().toISOString() }).eq("id", job.id);
          await insertAudit(db, {
            user_id: job.user_id,
            campaign_id: job.campaign_id,
            lead_id: job.lead_id,
            event: "email.cancelled",
            payload: { reason: "domain_contacted_30d", domain: sharedDomain },
          });
          return "skipped";
        }
      }
    }

    // Domain syntax + MX pre-check (pre-check only — bounces handled separately)
    const domain = String(lead.email ?? "").split("@")[1]?.toLowerCase().trim();
    if (!domain || !isDeliverableAddress(lead.email)) {
      await db.from("leads").update({ status: "invalid" }).eq("id", lead.id);
      await db.from("send_queue").update({ status: "cancelled", last_error: "invalid_email", lease_until: null, updated_at: new Date().toISOString() }).eq("id", job.id);
      return "skipped";
    }
    try {
      const mx = await Deno.resolveDns(domain, "MX");
      if (!Array.isArray(mx) || mx.length === 0) throw new Error("no_mx");
    } catch {
      await db.from("leads").update({ status: "invalid" }).eq("id", lead.id);
      await db.from("send_queue").update({ status: "cancelled", last_error: "mx_fail", lease_until: null, updated_at: new Date().toISOString() }).eq("id", job.id);
      return "skipped";
    }

    const tok = await getAccessToken(db, job.user_id);
    if (!tok) throw new Error("gmail_token_mint_failed");
    const leadLang = detectLeadLanguage(lead, ctx.profile);

    const arabic = leadLang === "ar";

    const meta = (job.draft_meta ?? {}) as Record<string, any>;
    // An approved job reuses the exact text the owner saw: same subject, same
    // body, same footer, same offer link. Nothing is regenerated, so approval
    // cannot silently produce a different email from the one that was read.
    const stored =
      job.review_state === "approved" && job.draft_subject && job.draft_body
        ? {
            subject: job.draft_subject,
            body: job.draft_body,
            openerKey: (meta.opener_key ?? null) as string | null,
            variant: (meta.variant ?? job.variant) as string | null,
          }
        : null;

    let gen: GeneratedEmail;
    let variant: string | null = job.variant;
    let attribution: Record<string, string> = (meta.attribution ?? {}) as Record<string, string>;
    let openerSource = String(meta.opener_source ?? "hash");
    let destLink2 = profileCtaLink(ctx.profile);
    let bodyText: string;
    let toneText = "";
    let voiceText = "";

    if (stored) {
      gen = {
        subject: stored.subject,
        body: "",
        openerKey: stored.openerKey,
        facts: [],
        claims: [],
        blocked: [],
        template: Boolean(meta.template),
      };
      variant = stored.variant;
      bodyText = stored.body;
    } else {

    // Campaign niche, target audience and tone. The same row Preview reads, so
    // the copy inferred here matches what the owner was shown.
    const { data: campTone } = await db
      .from("campaigns")
      .select("name, target_icp, tone")
      .eq("id", job.campaign_id)
      .maybeSingle();
    const niche = inferNicheForLead({
      lead: lead as Record<string, unknown>,
      campaign: campTone as Record<string, unknown> | null,
      profile: ctx.profile,
    });
    const biCtx = buildBIContext(
      coldEmailProfile(ctx.profile, niche),
      { forColdEmail: true },
    );
    toneText = toneInstruction(String(campTone?.tone ?? ""));
    // Settings voice is used for every profile, including OutshipAi's own;
    // buildColdEmailPrompt scrubs stale discovery claims from it.
    voiceText = sanitizeForPrompt(String(ctx.profile.email_voice ?? ""), 600);
    const offerText = profileEmailOffer(ctx.profile, arabic);
    const profilePoints = profileEmailPoints(ctx.profile, arabic);
    const senderName = profileEmailSenderName(ctx.profile);

    // Stage 6: campaign-tracked next-step advice (36h fresh, kill-switch gated).
    // Advisory-only: null => prompts byte-identical to today. Applied => the
    // email.sent audit carries the campaign_learning strategy_ref + model_version.
    const seqHint = await sequenceHintFor(db, job.campaign_id);
    const seqSuffix = seqHint ? sequenceHintSuffix(seqHint.hint) : "";

    // Opener learning: when this campaign has proven an angle beats its own
    // average, that angle replaces the hash pick. Null (the normal state until
    // enough sends exist) leaves the prompt byte-identical to before.
    const openerHint = await getOpenerHint(db, job.campaign_id);
    openerSource = openerHint?.key ? "campaign_learning" : "hash";

    // Subject learning: the fold only names a winner past 25 sends per variant
    // and 3 points of lift, so acting on it is acting on evidence. Null keeps
    // the existing per-send variant assignment (or default subject).
    const subjectHint = await getSubjectHint(db, job.campaign_id);

    // Exactly one attribution source may claim the send. A learned opener
    // outranks the follow-up sequence hint because they describe different
    // decisions, and the audit trail must point at the one that was applied.
    attribution = openerHint
      ? { model_version: `campaign_learning/v${openerHint.version}`, strategy_ref: strategyRef(job.campaign_id, openerHint.version) }
      : subjectHint
        ? { model_version: `campaign_learning/v${subjectHint.version}`, strategy_ref: strategyRef(job.campaign_id, subjectHint.version) }
        : seqHint
          ? { model_version: "campaign_learning/v1", strategy_ref: strategyRef(job.campaign_id, seqHint.version) }
          : {};

    // The learned subject variant overrides the per-job assignment entirely.
    variant = subjectHint ? subjectHint.variant : job.variant;

    // Stage 7: AI-cost gate. mode !== 'ai' => the whole send degenerates to the
    // deterministic template (no LLM, no ledger, no debit). mode === 'ai' => the
    // gate reserves the durable counter; the meter settles actual-after.
    const aiGate = await openAiCall(supabase, {
      userId: job.user_id, campaignId: job.campaign_id, leadId: lead.id,
      kind: "gen_email", plan: effectivePlan(ctx.profile), fn: "send-worker", groqChat,
    }, 700);
    if (variant === "B") {
      const subs = aiGate.mode === "ai"
        ? await getAltSubjects(
            job.campaign_id,
            offerText,
            biCtx,
            aiGate,
            niche?.subjectIdeas ?? [],
          )
        : [];
      if (subs.length === 0) variant = null;
    }

    const destLink = profileCtaLink(ctx.profile);
    gen = aiGate.mode === "ai"
      ? await generateEmail(
          senderName,
          lead,
          offerText,
          destLink,
          biCtx,
          arabic,
          "",
          seqSuffix,
          aiGate,
          openerHint?.key ?? null,
          toneText,
          voiceText,
          profilePoints,
          niche,
        )
      : {
          ...fallbackEmail({
            senderName,
            lead,
            offer: offerText,
            points: profilePoints,
            arabic,
            niche,
          }),
          facts: [],
          claims: [],
          blocked: [{ sentence: "", reason: "AI budget is paused, so the fixed template was used" }],
          template: true,
        };
    if (variant === "B") {
      const subs = aiGate.mode === "ai" ? (abCache.get(job.campaign_id)?.subs ?? []) : [];
      if (subs.length > 0) gen.subject = subs[Math.floor(Math.random() * subs.length)];
    }
    let check = localSpamScore(gen.subject, gen.body, { arabic, points: profilePoints });
    const openerBad = openerIsBad(gen.body);
    if (aiGate.mode === "ai" && ((check.score < 60 && check.hint) || openerBad)) {
      const hints = [
        check.score < 60 ? check.hint : "",
        openerBad
          ? "Your draft opened with a sentence about us, the email itself, or a question. Rewrite so the first sentence states the one truthful niche pain, then plainly what we do from the offer and the owner's points (including any reply handling, free start or pricing those points give you), then stop. No questions, no \"quick one\", no \"I'll keep this brief\", and never restate their name, industry or city."
          : "",
      ].filter(Boolean).join(" ");
      try {
        const retry = await generateEmail(
          senderName,
          lead,
          offerText,
          destLink,
          biCtx,
          arabic,
          hints,
          seqSuffix,
          aiGate,
          openerHint?.key ?? null,
          toneText,
          voiceText,
          profilePoints,
          niche,
        );
        const retryCheck = localSpamScore(retry.subject, retry.body, { arabic, points: profilePoints });
        const retryBad = openerIsBad(retry.body);
        // A retry that fixes the opener is worth keeping even if the spam score
        // is unchanged; a retry that fixes neither is discarded.
        if ((openerBad && !retryBad) || retryCheck.score > check.score) {
          gen = retry;
          check = retryCheck;
        }
      } catch { /* keep original */ }
    }

    destLink2 = profileCtaLink(ctx.profile);
    const signature = profileEmailSignature(ctx.profile, arabic);
    bodyText = finalizeColdEmailBody({
      body: separateGreetingLine(gen.body, arabic),
      signature,
      arabic,
      senderAddress: Deno.env.get("SENDER_ADDRESS") ?? "",
      ctaLink: destLink2,
    });

    // Review mode: hold the finished draft instead of sending it. The text is
    // stored exactly as it would leave, so approving sends this email and not a
    // new one. Nothing is counted as sent and the daily slot is released by the
    // caller, so a held draft never spends volume.
    //
    // An approved job is never held again: the owner already read this exact
    // text, and re-holding it would make approval do nothing during the first
    // five sends.
    const reviewMode = String(ctx.profile.review_mode ?? "first_5");
    if (shouldHoldJob(reviewMode, ctx.lifetimeSends, job.review_state, Boolean(stored))) {
      await db.from("send_queue").update({
        status: "awaiting_review",
        review_state: "awaiting",
        draft_subject: gen.subject,
        draft_body: bodyText,
        draft_meta: {
          variant,
          opener_key: gen.openerKey,
          opener_source: openerSource,
          attribution,
          facts: gen.facts,
          claims: gen.claims,
          blocked: gen.blocked,
          template: gen.template,
          held_at: new Date().toISOString(),
        },
        lease_until: null,
        next_retry_at: null,
        updated_at: new Date().toISOString(),
      }).eq("id", job.id);
      await insertAudit(db, {
        user_id: job.user_id,
        campaign_id: job.campaign_id,
        lead_id: job.lead_id,
        event: "email.held_for_review",
        payload: {
          job_id: job.id,
          subject: gen.subject.slice(0, 80),
          lifetime_sends: ctx.lifetimeSends,
          review_mode: reviewMode,
          template: gen.template,
        },
      });
      return "held";
    }
    }

    // Generate tracking ID BEFORE send so we can reference it in the pixel.
    const trackingId = crypto.randomUUID();
    const pixel = `<img src="https://zvohdvopmvzsujktrdmu.supabase.co/functions/v1/track-open?id=${trackingId}" width="1" height="1" alt="" style="display:none;border:0" />`;
    const unsubToken = await signToken(lead.id);
    const unsubUrl = `${SITE}/unsubscribe?l=${lead.id}&c=${job.campaign_id}&t=${unsubToken}`;

    // Wrap outbound links in the HTML body with click-tracking redirects
    const trackingBase = `https://zvohdvopmvzsujktrdmu.supabase.co/functions/v1/track-click?id=${trackingId}&url=`;

    // TWO-PHASE INSERT: pending row acts as distributed lock against lease-expiry races.
    // Phase 1: Insert PENDING row (unique constraint prevents concurrent worker from sending).
    const { error: pendingErr } = await db
      .from("emails_sent")
      .insert({
        id: trackingId,
        user_id: job.user_id,
        lead_id: lead.id,
        campaign_id: job.campaign_id,
        subject: gen.subject,
        body: "(pending)",
        variant,
        sequence: 1,
        follow_up_sent: false,
        opener_key: gen.openerKey,
      });
    if (pendingErr) {
      // Unique constraint violation → another worker already has this job.
      // Mark our queue job as sent (idempotent — the other worker is handling it).
      if (String(pendingErr.message ?? "").includes("duplicate key")) {
        await db.from("send_queue").update({ status: "sent", lease_until: null, updated_at: new Date().toISOString() }).eq("id", job.id);
        return "sent";
      }
      throw new Error(`pending_insert_failed:${pendingErr.message?.slice(0, 120)}`);
    }

    // Phase 2: Send via Gmail.
    let ids: { id: string | null; threadId: string | null };
    try {
      const htmlBody = buildHtmlBody(bodyText, pixel, arabic);
      const trackedHtml = destLink2 ? await wrapUrlsForTracking(htmlBody, trackingBase, async (u) => signToken(`${trackingId}|${u}`)) : htmlBody;
      ids = await sendGmailRaw(
        tok.accessToken,
        buildRawEmail(lead.email, gen.subject, bodyText, trackedHtml, String(ctx.profile.gmail_email ?? ""), unsubUrl, arabic)
      );
    } catch (sendErr) {
      // Send failed — DELETE pending row so retry can try again cleanly.
      await db.from("emails_sent").delete().eq("id", trackingId);
      throw sendErr;
    }

    // Phase 3: Confirm — update pending row with Gmail IDs + real body.
    await db.from("emails_sent").update({
      body: bodyText,
      gmail_message_id: ids.id,
      gmail_thread_id: ids.threadId,
    }).eq("id", trackingId);
    await db.from("send_queue").update({ status: "sent", lease_until: null, updated_at: new Date().toISOString() }).eq("id", job.id);
    await db.from("leads").update({
      status: "emailed",
      lifecycle: "CONTACTED",
      normalized_email: String(lead.email).toLowerCase(),
    }).eq("id", lead.id);

    // Initialize follow-up tracking on the lead (sets followup_step, followup_status, next_followup_at)
    // Skip if follow-ups are disabled for this campaign
    const { data: campCheck } = await db.from("campaigns").select("followups_enabled").eq("id", job.campaign_id).maybeSingle();
    if (campCheck?.followups_enabled !== false) {
      const { error: fuInitErr } = await db.rpc("init_lead_followup", {
        p_lead_id: lead.id,
        p_campaign_id: job.campaign_id,
        p_initial_send_at: new Date().toISOString(),
      });
      if (fuInitErr) {
        console.error("[send-worker] Failed to init follow-up tracking:", fuInitErr.message);
      }
    }

    ctx.sentToday++;
    // Keep the review-period count in step inside this run. Without this, an
    // account that crosses its fifth send mid-run would have its next new draft
    // held even though the review period is over.
    ctx.lifetimeSends++;
    await insertAudit(db, { user_id: job.user_id, campaign_id: job.campaign_id, lead_id: lead.id, event: "email.sent", payload: { email_id: trackingId, gmail_message_id: ids.id, thread_id: ids.threadId, variant, subject: gen.subject.slice(0, 80), opener_key: gen.openerKey, opener_source: openerSource, reviewed: Boolean(stored), followup_initialized: campCheck?.followups_enabled !== false, tone: toneText || null, facts_used: gen.facts.length, claims: gen.claims.length, blocked: gen.blocked.length, template: gen.template, blocked_reasons: gen.blocked.slice(0, 5).map((b) => b.reason) }, ...attribution });
    return "sent";
  }

  // ------------------------------------------------------------------
  // FOLLOW-UP ENGINE v2: lead-centric, AI-generated, DB-driven.
  // Queries leads.next_followup_at instead of emails_sent sentinels.
  // Every follow-up is re-checked, never blind.
  // ------------------------------------------------------------------

  async function generateFollowUp(
    senderName: string,
    leadName: string,
    leadCompany: string,
    leadJobTitle: string,
    userOffer: string,
    previousEmails: string[],
    currentStep: number,
    totalSteps: number,
    _bookingLink = "",
    biContext = "",
    arabic = false,
    openerDirective = "",
    leadFacts = "",
    sequenceSuffix = "",
    gate?: AiCallHandle,
    voice = "",
    niche: NicheGuidance | null = null,
    points: string[] = [],
    leadEmail = "",
  ): Promise<{ subject: string; body: string }> {
    const offerText = coldEmailOffer(userOffer);
    if (gate && gate.mode !== "ai") {
      return templateFollowUp(senderName, leadName, leadCompany, offerText, currentStep, totalSteps, arabic, niche, points, leadEmail);
    }
    const history = previousEmails.map((e, i) => `Email ${i + 1}:\n${e}`).join("\n\n");
    const arc = shortFollowUpArc(currentStep, totalSteps);
    const cleanVoice = scrubVoiceClaims(voice);
    const cleanPoints = coldEmailPoints(points.join("\n"));
    const pointsBlock = cleanPoints.length
      ? `\nTHE OWNER'S POINTS (the only facts you may state about us beyond the offer; use at most two in the owner's meaning; exact numbers only; never add a number, client or claim not written here):\n- ${cleanPoints.join("\n- ")}\n`
      : "";
    const greeting = recipientGreeting(prettifyName(sanitizeForPrompt(leadName, 80)), sanitizeForPrompt(leadCompany, 120), arabic, leadEmail);
    const promptContent = `${biContext}${leadFacts}${nicheFollowUpBlock(niche)}${FOLLOWUP_COPY_CONTEXT}

Write follow-up email #${currentStep} of ${totalSteps} to ${recipientPhrase(prettifyName(sanitizeForPrompt(leadName, 80)), sanitizeForPrompt(leadCompany, 120), sanitizeForPrompt(leadJobTitle, 80), leadEmail)}.
Our offer: ${sanitizeForPrompt(offerText, 320)}
Sender: ${sanitizeForPrompt(senderName, 60)} (the sending layer adds the signature; do NOT write a sign-off).
${pointsBlock}${cleanVoice ? `\nTHE SENDER'S OWN VOICE — match its rhythm, sentence length and word choice. Never copy a sentence from it:\n"""\n${cleanVoice}\n"""\n` : ""}

Previous emails sent to this lead (for context — do NOT repeat their openers, phrasing, asks or claims):
${history || "(no previous emails available)"}

${arc}

${sequenceSuffix}

${openerDirective ? `\n${openerDirective}\n` : ""}

Rules:
- Body: 25-55 words, 1-2 plain sentences in the same short shape as the first email. No question opener. No links.
- Greet the recipient on its own line as "${greeting}" (the sending layer replaces it with the real greeting; never greet a job title or industry phrase).
- Acknowledge the earlier note in your own words: no "just following up", no "bumping this", no apology.
- Restate what we do once from the offer, plus any free-start or pricing fact ONLY when the owner's points provide it — with those same exact numbers. Never invent a price, a free offer or a claim.
- Never restate their own name, industry or city. Never invent facts, results, clients, meetings, data or prices.
- Follow the ARC PHASE above exactly.
- Do NOT write a sign-off, signature, opt-out line, PS disclosure, URL or booking link. The sending layer adds the CTA line with the link, signature, disclosure and opt-out.
- Return ONLY a JSON object: {"subject":"...","body":"line1\\nline2"}
The body must use \\n between paragraphs.${arabic ? "\n\nLANGUAGE REQUIREMENT — WRITE IN ARABIC: Modern Standard Arabic with a professional Gulf business tone. The subject must be 2-6 Arabic words, plain, no hype, no \"free\" except an owner's free-start point, no \"AI\", no \"quick question\", no company or person name. Keep company names in Latin script where natural." : ""}`;
    const text = gate
      ? (await gate.run(promptContent, { maxTokens: 500, temperature: 0.85 })) ?? ""
      : await groqChat([{ role: "user", content: promptContent }], { maxTokens: 500, temperature: 0.85 });
    if (gate && !text.trim()) {
      return templateFollowUp(senderName, leadName, leadCompany, offerText, currentStep, totalSteps, arabic, niche, cleanPoints, leadEmail); // conserve on empty AI
    }

    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        const parsed = JSON.parse(text.slice(start, end + 1));
        if (parsed.body) {
          let subj = sanitizeSubject(
            String(parsed.subject ?? ""),
            offerText,
            leadCompany,
            arabic,
            niche?.subjectIdeas ?? [],
            [leadName, leadCompany],
          );
          if (arabic && !containsArabic(subj)) {
            subj = sanitizeSubject("", offerText, leadCompany, true, niche?.subjectIdeas ?? [], [leadName, leadCompany]);
          }
          return { subject: subj, body: String(parsed.body).replace(/\\n/g, "\n") };
        }
      } catch { /* fall through */ }
    }
    const lines = text.split("\n").filter(Boolean);
    let fallbackSubj = sanitizeSubject(
      lines[0] ?? "",
      offerText,
      leadCompany,
      arabic,
      niche?.subjectIdeas ?? [],
      [leadName, leadCompany],
    );
    if (arabic && !containsArabic(fallbackSubj)) {
      fallbackSubj = sanitizeSubject("", offerText, leadCompany, true, niche?.subjectIdeas ?? [], [leadName, leadCompany]);
    }
    return { subject: fallbackSubj, body: lines.slice(1).join("\n") || text };
  }

  async function processDueFollowUps(
    db: ReturnType<typeof createClient<any>>,
    dry = false,
    onlyIds: string[] | null = null,
  ): Promise<{ followupsSent: number; followupsCancelled: number; dryDecisions?: Array<Record<string, unknown>> }> {
    let followupsSent = 0, followupsCancelled = 0;
    const dryDecisions: Array<Record<string, unknown>> = [];
    const now = new Date().toISOString();

    // Reclaim stranded 'sending' leads (worker crashed mid-flight after the CAS claim).
    // A healthy send completes in seconds, so anything stuck >30 min is abandoned.
    // (Dry-run performs no writes.)
    if (!dry) {
      try { await db.from("leads").update({ followup_status: "active" })
        .eq("followup_status", "sending")
        .lt("next_followup_at", new Date(Date.now() - 30 * 60_000).toISOString())
        .select("id"); } catch (_e) { /* best effort */ }
    }

    // Query leads directly — much simpler and more efficient than scanning emails_sent sentinels
    let q = db
      .from("leads")
      .select("*, campaign:campaigns(id, name, target_icp, status, followups_enabled, user_id)")
      .eq("followup_status", "active")
      .not("next_followup_at", "is", null)
      .lte("next_followup_at", now);
    if (onlyIds && onlyIds.length) q = q.in("id", onlyIds);
    const { data: dueLeads } = await q.limit(30);
    if (!dueLeads || dueLeads.length === 0) {
      return dry ? { followupsSent, followupsCancelled, dryDecisions } : { followupsSent, followupsCancelled };
    }

    // Batch-fetch profiles
    const userIds = [...new Set(dueLeads.map((l) => l.campaign?.user_id).filter(Boolean))];
    const { data: profiles } = userIds.length
      ? await db.from("profiles").select("*").in("id", userIds)
      : { data: [] };
    const profileMap = Object.fromEntries((profiles ?? []).map((p) => [p.id, p]));
    // One read for the whole batch: admin/owner accounts skip the plan cap and
    // the warm ramp in the follow-up path too, or follow-ups would stall at the
    // ramp number while first-touch sends kept going.
    const capExempt = await fetchCapExempt(db, userIds);

    // Rules travel with the profile so follow-ups obey the same quiet hours,
    // never-email list and custom cap as first-touch sends.
    const { data: ruleRows } = userIds.length
      ? await db.from("user_rules").select("user_id, daily_cap, quiet_start, quiet_end, timezone, never_emails").in("user_id", userIds)
      : { data: [] };
    const rulesMap = new Map<string, UserRules>(
      (ruleRows ?? []).map((r: any) => [r.user_id, {
        daily_cap: r.daily_cap ?? null,
        quiet_start: r.quiet_start ?? null,
        quiet_end: r.quiet_end ?? null,
        timezone: r.timezone || "UTC",
        never_emails: Array.isArray(r.never_emails) ? r.never_emails : [],
      }]),
    );

    // Batch-fetch follow-up sequences
    const campIds = [...new Set(dueLeads.map((l) => l.campaign?.id).filter(Boolean))];
    const { data: seqRows } = campIds.length
      ? await db.from("follow_up_sequences").select("campaign_id, step_number, delay_days").in("campaign_id", campIds).eq("active", true)
      : { data: [] };
    const seqByCampaign = new Map<string, Array<{ step: number; delayDays: number }>>();
    for (const r of seqRows ?? []) {
      const arr = seqByCampaign.get(r.campaign_id) ?? [];
      arr.push({ step: r.step_number, delayDays: r.delay_days });
      seqByCampaign.set(r.campaign_id, arr);
    }

    // Re-touch loop: after the last scheduled step, a campaign may ask for one
    // email every N days. Read separately and tolerate its absence — a missing
    // column must mean "no loop", never a broken follow-up pass. (Same
    // fail-safe shape as sender-health: no ledger, no effect.)
    const loopByCampaign = new Map<string, number>();
    const toneByCampaign = new Map<string, string>();
    if (campIds.length) {
      const { data: loopRows, error: loopErr } = await db
        .from("campaigns").select("id, followup_loop_days, tone").in("id", campIds);
      if (!loopErr) {
        for (const r of loopRows ?? []) {
          const days = Number(r.followup_loop_days);
          if (Number.isFinite(days) && days > 0) loopByCampaign.set(r.id, days);
          if (r.tone) toneByCampaign.set(r.id, String(r.tone));
        }
      }
    }

    for (const lead of dueLeads) {
      // Runtime ceiling (PASS 2 parity): stop once the shared invocation budget is
      // spent. Unprocessed leads stay 'active' with a past next_followup_at and
      // roll to the next worker run.
      if (Date.now() - startedAt >= RUNTIME_MS) break;
      try {
        const campaign = Array.isArray(lead.campaign) ? lead.campaign[0] : lead.campaign;
        if (!campaign) { followupsCancelled++; continue; }
        const profile = profileMap[campaign.user_id];
        if (!profile || !lead.email) { followupsCancelled++; continue; }
        const rules = rulesMap.get(campaign.user_id) ?? DEFAULT_RULES;

        // Quiet hours hold the follow-up; they never cancel it.
        if (inQuietHours(rules, new Date())) {
          if (dry) {
            dryDecisions.push({ lead_id: lead.id, email: lead.email, decision: "deferred_quiet_hours", step: (lead.followup_step ?? 0) + 1 });
          } else {
            await db.from("leads")
              .update({ next_followup_at: new Date(Date.now() + 3600_000).toISOString() })
              .eq("id", lead.id);
          }
          continue;
        }

        // Same business-hours rule as the first touch, for the same reason: a
        // follow-up at 3 AM is worse than one tomorrow. Defer, never cancel.
        const fuWin = businessWindow(lead, new Date(), rules.timezone || "UTC");
        if (!fuWin.open) {
          if (dry) {
            dryDecisions.push({ lead_id: lead.id, email: lead.email, decision: "deferred_business_hours", step: (lead.followup_step ?? 0) + 1 });
          } else {
            await db.from("leads")
              .update({ next_followup_at: fuWin.nextOpenAt.toISOString() })
              .eq("id", lead.id);
          }
          continue;
        }

        // ── SAFETY RE-CHECK: every blocking condition ──
        const reasons: string[] = [];
        if (lead.unsubscribed || ["unsubscribed", "bounced", "suppressed"].includes(lead.status)) reasons.push("lead_state");
        if (["UNSUBSCRIBED", "BOUNCED", "SUPPRESSED"].includes(lead.lifecycle ?? "")) reasons.push("lifecycle");
        if ((lead.conv_mode ?? "AI_AUTOPILOT") === "HUMAN") reasons.push("human_takeover");
        if (isNeverEmail(lead.email, rules.never_emails)) reasons.push("never_email");
        if (lead.email_is_role === true || isRoleAddress(lead.email)) reasons.push("role_inbox");
        if (campaign.status !== "active") reasons.push("campaign_inactive");
        if (!campaign.followups_enabled) reasons.push("followups_disabled");

        // Check DB suppressions
        const { data: sup } = await db.from("suppressions").select("id")
          .eq("user_id", campaign.user_id).ilike("email", lead.email).limit(1).maybeSingle();
        if (sup) reasons.push("suppression_list");

        // Check if lead has replied since scheduling (belt-and-suspenders with trigger)
        const { data: repliedCheck } = await db.from("emails_sent").select("id")
          .eq("lead_id", lead.id).eq("campaign_id", campaign.id).eq("replied", true).limit(1).maybeSingle();
        if (repliedCheck) reasons.push("already_replied");

        if (reasons.length > 0) {
          if (dry) {
            dryDecisions.push({ lead_id: lead.id, email: lead.email, decision: "cancel", step: (lead.followup_step ?? 0) + 1, reason: reasons.join(",") });
          } else {
            await db.rpc("cancel_lead_followup", { p_lead_id: lead.id, p_reason: "cancelled" });
            await insertAudit(db, { user_id: campaign.user_id, campaign_id: campaign.id, lead_id: lead.id, event: "followup.cancelled", payload: { reasons, step: lead.followup_step } });
          }
          followupsCancelled++;
          continue;
        }

        // ── DETERMINE NEXT STEP ──
        const currentStep = lead.followup_step ?? 0;
        const nextStep = currentStep + 1;
        if (nextStep > 14) {
          if (dry) dryDecisions.push({ lead_id: lead.id, email: lead.email, decision: "cancel", reason: "completed" });
          else await db.rpc("cancel_lead_followup", { p_lead_id: lead.id, p_reason: "completed" });
          continue;
        }

        // Learned cutoff: the fold has proven every reply arrived at or before
        // step N, and every step past N has had real volume with zero replies.
        // Stop there instead of burning sends on a tail that cannot plausibly
        // answer. Absent evidence this is null and behaviour is unchanged.
        const cutoff = await seqCutoffFor(db, campaign.id);
        if (cutoff && nextStep > cutoff) {
          if (dry) dryDecisions.push({ lead_id: lead.id, email: lead.email, decision: "cancel", reason: "learned_tail", step: nextStep });
          else await db.rpc("cancel_lead_followup", { p_lead_id: lead.id, p_reason: "learned_tail" });
          await insertAudit(db, { user_id: campaign.user_id, campaign_id: campaign.id, lead_id: lead.id, event: "followup.cancelled", payload: { reasons: ["learned_tail"], step: nextStep, cutoff } });
          followupsCancelled++;
          continue;
        }

        // Check sequence definition exists. Past the last scheduled step a
        // campaign with a loop re-touches the lead on a fresh thread (new
        // subject, new angle) instead of finishing — that is the 6-month
        // touch, not another "following up" in a dead thread.
        const campSeq = seqByCampaign.get(campaign.id) ?? [];
        const lastStep = campSeq.reduce((m, s) => Math.max(m, s.step), 0);
        const nextSeqDef = campSeq.find((s) => s.step === nextStep);
        const loopDays = loopByCampaign.get(campaign.id) ?? 0;
        const isRetouch = !nextSeqDef && loopDays > 0 && nextStep > lastStep;
        if (!nextSeqDef && !isRetouch) {
          if (dry) dryDecisions.push({ lead_id: lead.id, email: lead.email, decision: "cancel", reason: "completed_no_sequence" });
          else await db.rpc("cancel_lead_followup", { p_lead_id: lead.id, p_reason: "completed" });
          continue;
        }

        // ── IDEMPOTENCY: skip if next step already recorded ──
        const { data: existingStep } = await db.from("emails_sent")
          .select("id").eq("campaign_id", campaign.id).eq("lead_id", lead.id).eq("sequence", nextStep).limit(1).maybeSingle();
        if (existingStep) {
          // Already sent — advance the lead to the next step
          if (dry) dryDecisions.push({ lead_id: lead.id, email: lead.email, decision: "already_sent", step: nextStep });
          else await db.rpc("advance_lead_followup", { p_lead_id: lead.id, p_campaign_id: campaign.id, p_current_step: nextStep });
          continue;
        }

        // ── ATOMIC CLAIM: CAS update followup_status from 'active' to 'sending' ──
        // This prevents concurrent workers from double-sending. (Dry-run treats
        // the lead as claimed without mutating it.)
        const { data: claimed } = dry
          ? { data: { id: String(lead.id) } }
          : await db.from("leads")
            .update({ followup_status: "sending" }, { count: "exact" })
            .eq("id", lead.id)
            .eq("followup_status", "active")
            .select("id")
            .maybeSingle();
        if (!claimed) continue;

        // ── DAILY CAP CHECK ──
        const limits = PLAN_LIMITS[effectivePlan(profile)] ?? PLAN_LIMITS.starter;
        const baseCap = profile.gmail_account_type === "workspace" ? 2000 : 500;
        const healthCap = capExempt.has(campaign.user_id)
          ? baseCap
          : await resolveDailyCap(db, profile, limits.dailyEmails, baseCap);
        const cap = rules.daily_cap ? Math.min(healthCap, rules.daily_cap) : healthCap;
        const reserved = dry ? true : (await db.rpc("reserve_send_slot", { p_user: campaign.user_id, p_cap: cap })).data;
        if (!reserved) {
          // Defer 1 hour — restore to 'active' so next worker picks it up
          if (dry) dryDecisions.push({ lead_id: lead.id, email: lead.email, decision: "deferred_1h", step: nextStep });
          else {
            const nextHour = new Date(Date.now() + 3600_000).toISOString();
            await db.from("leads").update({ followup_status: "active", next_followup_at: nextHour }).eq("id", lead.id);
          }
          continue;
        }

        // ── GMAIL TOKEN ── (skipped in dry-run: token presence is a read)
        const tok = dry
          ? ({ accessToken: "" } as Awaited<ReturnType<typeof getAccessToken>>)
          : await getAccessToken(db, campaign.user_id).catch(() => null);
        if (!tok) {
          if (dry) dryDecisions.push({ lead_id: lead.id, email: lead.email, decision: "cancel", reason: "gmail_disconnected" });
          else {
            await db.rpc("release_send_slot", { p_user: campaign.user_id });
            await db.rpc("cancel_lead_followup", { p_lead_id: lead.id, p_reason: "cancelled" });
          }
          followupsCancelled++;
          continue;
        }

        // ── GATHER CONTEXT FOR AI ──
        // The same lead niche inference Preview uses, so follow-ups and
        // re-touches stay in the lead's world instead of the saved audience.
        const leadLang = detectLeadLanguage(lead, profile);
        const arabic = leadLang === "ar";
        const fuNiche = inferNicheForLead({
          lead: lead as Record<string, unknown>,
          campaign: campaign as Record<string, unknown>,
          profile,
        });
        const biCtx = buildBIContext(
          coldEmailProfile(profile, fuNiche),
          { forColdEmail: true },
        );
        const fuOffer = profileEmailOffer(profile, arabic);
        const fuPoints = profileEmailPoints(profile, arabic);
        const fuSender = profileEmailSenderName(profile);
        const fuVoice = scrubVoiceClaims(sanitizeForPrompt(String(profile.email_voice ?? ""), 600));
        const totalTouches = (seqByCampaign.get(campaign.id)?.length ?? 0) + 1;

        // Fetch previous emails for this lead+campaign (for AI context)
        const { data: prevEmails } = await db.from("emails_sent")
          .select("subject, body, sequence, sent_at, gmail_thread_id, gmail_message_id")
          .eq("campaign_id", campaign.id).eq("lead_id", lead.id)
          .order("sequence", { ascending: true })
          .limit(10);
        // Latest thread first: after a loop re-touch the active conversation is
        // the newest thread, not the original first-touch thread. Gmail's API
        // threads by `threadId`; RFC In-Reply-To/References would need the
        // original RFC Message-ID, which is not the Gmail hex id.
        const threadId =
          [...(prevEmails ?? [])].reverse().map((e) => e.gmail_thread_id).find((v) => typeof v === "string" && v) ?? null;
        const previousBodies = (prevEmails ?? [])
          .filter((e) => e.body && !e.body.startsWith("(scheduled") && !e.body.startsWith("(pending"))
          .map((e) => `Subject: ${e.subject}\n${e.body}`);
        // How long ago the last touch landed, for the re-touch prompt. A
        // re-touch that says "last week" after six months is a lie the model
        // would otherwise invent.
        const lastSentAt = (prevEmails ?? [])
          .map((e) => (e.sent_at ? new Date(e.sent_at).getTime() : 0))
          .reduce((m, t) => Math.max(m, t), 0);
        const monthsSinceLast = lastSentAt
          ? Math.max(1, Math.round((Date.now() - lastSentAt) / 2629800000))
          : Math.round(loopDays / 30);

        // ── AI GENERATE FOLLOW-UP ──
        const destLink = profileCtaLink(profile);
        const fuOpenerAngle = pickOpener(`${String(lead.name ?? "there")}-${String(lead.company ?? "")}-step${nextStep}`, {
          hasLeadFacts: Boolean(lead.category && lead.city),
        });
        const fuOpener = openerDirectiveFor(fuOpenerAngle);
        const fuSeqHint = await sequenceHintFor(db, campaign.id);
        const fuSeqSuffix = fuSeqHint ? sequenceHintSuffix(fuSeqHint.hint) : "";
        const fuGate = dry
          ? null
          : await openAiCall(db, {
              userId: campaign.user_id, campaignId: campaign.id, leadId: lead.id,
              kind: "gen_followup", plan: effectivePlan(profile), fn: "send-worker", groqChat,
            }, 500);
        // A re-touch is a new thread, so it is written by the first-email
        // writer (fresh subject, fresh angle, owner's points) rather than by
        // the follow-up writer, whose job is to continue a thread.
        const writeTouch = () => isRetouch
          ? generateEmail(
              fuSender,
              lead as Record<string, any>,
              fuOffer,
              destLink,
              biCtx,
              arabic,
              `This business was contacted about ${monthsSinceLast} months ago and never replied. Do not mention or continue the earlier thread, never write "following up", and do not reuse its angle or subject. Write it as a first email: a new reason to talk.`,
              "",
              fuGate ?? undefined,
              fuOpenerAngle.key,
              toneInstruction(toneByCampaign.get(campaign.id) ?? ""),
              fuVoice,
              fuPoints,
              fuNiche,
            )
          : generateFollowUp(
              fuSender,
              lead.name ?? "",
              lead.company ?? "your company",
              lead.job_title ?? "professional",
              fuOffer,
              previousBodies,
              nextStep,
              totalTouches,
              destLink,
              biCtx,
              arabic,
              fuOpener,
              buildLeadFacts(lead),
              fuSeqSuffix,
              fuGate ?? undefined,
              fuVoice,
              fuNiche,
              fuPoints,
              String(lead.email ?? ""),
            );

        const gen: { subject: string; body: string } = dry
          ? { subject: `${isRetouch ? "" : "Re: "}outreach followup`, body: "(dry-run placeholder)" }
          : (fuGate!.mode === "ai"
              ? await writeTouch()
              : isRetouch
                ? fallbackEmail({
                    senderName: fuSender,
                    lead: lead as Record<string, unknown>,
                    offer: fuOffer,
                    points: fuPoints,
                    arabic,
                    niche: fuNiche,
                  })
                : templateFollowUp(
                    fuSender,
                    lead.name ?? "",
                    lead.company ?? "your company",
                    fuOffer,
                    nextStep,
                    totalTouches,
                    arabic,
                    fuNiche,
                    fuPoints,
                    String(lead.email ?? ""),
                  ));

        // Spam check
        let check = localSpamScore(gen.subject, gen.body, { followUp: !isRetouch, arabic, points: fuPoints });
        if (!dry && check.score < 60 && check.hint && fuGate!.mode === "ai") {
          try {
            const retry = await writeTouch();
            if (localSpamScore(retry.subject, retry.body, { followUp: !isRetouch, arabic, points: fuPoints }).score > check.score) {
              Object.assign(gen, retry);
            }
          } catch { /* keep original */ }
        }

        // Plain-text finalization shared with Preview: CTA line with the one
        // link, signature, AI disclosure, optional postal address, then the
        // plain-text opt-out LAST. No emoji footer and no visible unsubscribe
        // URL (the List-Unsubscribe headers remain on the wire). Follow-ups do
        // not run guardDraft, so enforce the canonical greeting here too: the
        // model was told the sending layer replaces it.
        const followGreeting = recipientGreeting(
          String(lead.name ?? "").trim().toLowerCase() === "there" ? "" : lead.name,
          lead.company ?? "",
          arabic,
          lead.email,
        );
        const signature = profileEmailSignature(profile, arabic);
        const bodyText = finalizeColdEmailBody({
          body: ensureGreetingLine(separateGreetingLine(gen.body, arabic), followGreeting),
          signature,
          arabic,
          senderAddress: Deno.env.get("SENDER_ADDRESS") ?? "",
          followUp: !isRetouch,
          ctaLink: destLink,
        });
        const offerForSubject = fuOffer;
        const originalSubject = (prevEmails ?? []).find((e) => e.sequence === 1)?.subject;
        const realCompany = String(lead.company ?? "").trim();
        // Follow-ups stay in the existing thread: keep the original natural
        // subject and only add "Re:".
        const followBase = normalizeColdSubject(
          originalSubject || gen.subject,
          {
            arabic,
            nicheIdeas: fuNiche?.subjectIdeas ?? [],
            seed: `${realCompany || ""}|${offerForSubject || ""}`,
            avoid: [String(lead.name ?? "")].filter(Boolean),
          },
        );
        // A re-touch must not inherit "Re:" — that would thread it onto the
        // email the recipient already ignored. It gets a fresh valid subject.
        const subject = isRetouch
          ? sanitizeSubject(
              gen.subject,
              offerForSubject,
              realCompany,
              arabic,
              fuNiche?.subjectIdeas ?? [],
              [String(lead.name ?? "")].filter(Boolean),
            )
          : (/^re:/i.test(followBase.trim()) ? followBase : `Re: ${followBase}`);
        const unsubToken = await signToken(lead.id);
        const unsubUrl = `${SITE}/unsubscribe?l=${lead.id}&c=${campaign.id}&t=${unsubToken}`;

        // Tracking pixel + click tracking
        const trackingId = crypto.randomUUID();
        const pixel = `<img src="https://zvohdvopmvzsujktrdmu.supabase.co/functions/v1/track-open?id=${trackingId}" width="1" height="1" alt="" style="display:none;border:0" />`;
        const trackingBase = `https://zvohdvopmvzsujktrdmu.supabase.co/functions/v1/track-click?id=${trackingId}&url=`;

        const htmlBody = buildHtmlBody(bodyText, pixel, arabic);
        const trackedHtml = destLink ? await wrapUrlsForTracking(htmlBody, trackingBase, async (u) => signToken(`${trackingId}|${u}`)) : htmlBody;

        // ── PRE-SEND EMITTED-STATE RE-CHECK ──
        // Closes the mid-flight reply window: a reply or unsubscribe that lands
        // between the safety re-check above and the wire send (content generation
        // takes seconds) must abort here, never ship. With the reply-cancel trigger
        // now firing on the 'sending' claim state too, a scanned reply flips
        // followup_status to 'cancelled' — read back here as the claim no longer
        // holding.
        const { data: freshState } = await db.from("leads")
          .select("unsubscribed, status, lifecycle, conv_mode, followup_status")
          .eq("id", lead.id)
          .maybeSingle();
        const claimHolds = dry ? true : freshState?.followup_status === "sending";
        const { data: freshReplied } = await db.from("emails_sent")
          .select("id").eq("lead_id", lead.id).eq("campaign_id", campaign.id).eq("replied", true).limit(1).maybeSingle();
        const { data: freshSuppressed } = await db.from("suppressions")
          .select("id").eq("user_id", campaign.user_id).ilike("email", lead.email).limit(1).maybeSingle();
        const blocked = !freshState
          || !claimHolds
          || freshReplied
          || freshSuppressed
          || freshState.unsubscribed
          || ["unsubscribed", "bounced", "suppressed"].includes(freshState.status)
          || ["UNSUBSCRIBED", "BOUNCED", "SUPPRESSED"].includes(freshState.lifecycle ?? "")
          || (freshState.conv_mode ?? "AI_AUTOPILOT") === "HUMAN";
        if (blocked) {
          if (dry) {
            dryDecisions.push({ lead_id: lead.id, email: lead.email, decision: "cancel", step: nextStep, reason: "pre_send_recheck" });
          } else {
            try { await db.rpc("release_send_slot", { p_user: campaign.user_id }); } catch (_e) { /* best effort */ }
            try { await db.rpc("cancel_lead_followup", { p_lead_id: lead.id, p_reason: "cancelled" }); } catch (_e) { /* best effort */ }
            try { await insertAudit(db, { user_id: campaign.user_id, campaign_id: campaign.id, lead_id: lead.id, event: "followup.cancelled", payload: { reasons: ["pre_send_recheck"], step: nextStep } }); } catch (_e) { /* best effort */ }
          }
          followupsCancelled++;
          continue;
        }

        if (dry) {
          dryDecisions.push({ lead_id: lead.id, email: lead.email, decision: "would_send", step: nextStep });
          // fall through — the loop-end pacing delay still applies (PASS 2 parity)
        } else {
        // ── SEND ──
        const ids = await sendGmailRaw(
          tok.accessToken,
          buildRawEmail(lead.email, subject, bodyText, trackedHtml, String(profile.gmail_email ?? ""), unsubUrl, arabic),
          isRetouch ? null : threadId,
        );

        // ── RECORD SENT ──
        await db.from("emails_sent").insert({
          user_id: campaign.user_id, lead_id: lead.id, campaign_id: campaign.id,
          subject, body: bodyText, sequence: nextStep, follow_up_sent: true,
          gmail_message_id: ids.id, gmail_thread_id: ids.threadId,
          opener_key: fuOpenerAngle.key,
        });

        // ── ADVANCE LEAD TO NEXT STEP ──
        await db.rpc("advance_lead_followup", { p_lead_id: lead.id, p_campaign_id: campaign.id, p_current_step: nextStep });

        // ── AUDIT ──
        const nextSeqDelay = campSeq.find((s) => s.step === nextStep + 1)?.delayDays ?? null;
        await insertAudit(db, {
          user_id: campaign.user_id, campaign_id: campaign.id, lead_id: lead.id,
          event: "followup.sent",
          payload: {
            step: nextStep,
            total_steps: totalTouches,
            email_id: trackingId,
            gmail_message_id: ids.id,
            next_delay_days: nextSeqDelay,
          },
          ...(fuSeqHint ? { model_version: "campaign_learning/v1", strategy_ref: strategyRef(campaign.id, fuSeqHint.version) } : {}),
        });

        followupsSent++;
        }
      } catch (e) {
        // Release slot and restore lead to active on failure (dry-run: no writes)
        if (!dry) {
          try {
            await db.rpc("release_send_slot", { p_user: lead.campaign?.user_id });
          } catch { /* best effort */ }
          try {
            await db.from("leads").update({ followup_status: "active" }).eq("id", lead.id);
          } catch { /* best effort */ }
          try {
            await insertAudit(db, {
              user_id: lead.campaign?.user_id, campaign_id: lead.campaign?.id, lead_id: lead.id,
              event: "followup.failed",
              payload: { error: e instanceof Error ? e.message : String(e), step: (lead.followup_step ?? 0) + 1 },
            });
          } catch { /* best effort */ }
        }
      }
      // Pacing (PASS 2 parity): idle DELAY_MS between processed leads so follow-up
      // bursts never hammer the mailbox. Early-exit `continue` paths skip this,
      // mirroring how PASS 2 only paces jobs that reached their send pipeline.
      await new Promise((r) => setTimeout(r, DELAY_MS));
    }
    return dry ? { followupsSent, followupsCancelled, dryDecisions } : { followupsSent, followupsCancelled };
  }
});
