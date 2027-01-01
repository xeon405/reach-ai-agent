// ============================================================
// INBOX AGENT — inbound intelligence ONLY. Never sends cold email.
// Inbox scan → strip quoted → dedupe → classify (structured JSON)
// → POLICY ENGINE decides → controlled actions.
// Also hosts: 05:00 UTC autopilot top-up. (Daily digest lives in its own scheduled fn.)
// Auth: CRON_SECRET header or service-role bearer only.
// ============================================================
import { APP_BASE_URL } from "../_shared/app-base-url.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { COUNTRY_ISO, nicheFor, searchDirectory } from "../_shared/osm.ts";
import { groqChat, groqKeys, sanitizeForPrompt } from "../_shared/groq.ts";
import { buildBIContext } from "../_shared/business-context.ts";
import { getAccessToken, sendGmailRaw, buildRawEmail } from "../_shared/gmail.ts";
import {
  classificationSystemPrompt,
  parseClassification,
  decide,
  nextLifecycle,
  type Classification,
} from "../_shared/policy.ts";
import { insertAudit } from "../_shared/audit.ts";
import { effectivePlan } from "../_shared/effective-plan.ts";
import { signToken } from "../_shared/crypto.ts";
import { REPLY_CONTINUITY_RULES, stripFabricatedPhones, containsArabic } from "../_shared/ai-lib.ts";
import { resolveAgentConfig, replyPolicySuffix, type AgentConfig } from "../_shared/agent-config.ts";
import { openAiCall, type AiCallHandle, type GateContext } from "../_shared/ai-cost-gate.ts";
import {
  summarizeThreadMemory,
  memoryContextFor,
  formatFactsForPrompt,
  type MemoryMessage,
} from "../_shared/thread-memory.ts";
import {
  getReplyStyleHint,
  getReplyStyleWinner,
  replyStyleSuffix,
  strategyRef,
  type CampaignHint,
} from "../_shared/intelligence-reads.ts";
import { pickReplyStyle, replyStyleByKey, type ReplyStyle } from "../_shared/reply-styles.ts";
import { isPlainOptOutReply } from "../_shared/opt-out.ts";
import {
  autoresponderClassification,
  classificationColumns,
  detectAutoresponder,
  isDuplicateKeyError,
  normalizeClassification,
  pickAttributionRow,
} from "../_shared/reply-attribution.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const SITE = APP_BASE_URL;

// Replies mirror the language of the lead's message. Cold emails and
// follow-ups pick Arabic from the lead's country/name; here the incoming text
// is the signal. The unsubscribe footer and deterministic opt-out check also
// follow the language so an Arabic "stop" is never missed.
const ARABIC_REPLY_RULE =
  '\nLANGUAGE REQUIREMENT — WRITE IN ARABIC: Write the reply in fluent Modern Standard Arabic with a professional Gulf business tone, matching the lead\'s message. Keep company names in Latin script where natural. Sign off in Arabic as "مع التحية،" instead of "Best regards".';
const ARABIC_UNSUB_FOOTER = "للإلغاء أرسل كلمة UNSUBSCRIBE أو استخدم رابط الإلغاء.";
const ARABIC_OPTOUT_RE =
  /إلغاء\s*الاشتراك|الغاء\s*الاشتراك|إلغاء\s*اشتراك|الغاء\s*اشتراك|إلغاء\s*الرسائل|الغاء\s*الرسائل|لا\s*ترسل|لا\s*ترسلوا|توقف(?:وا)?\s*عن|أوقف(?:وا)?\s*(?:ال)?رسائل|اوقف(?:وا)?\s*(?:ال)?رسائل|كفى|كفاك|احذفني|إحذفني|إزالة\s*بريدي|ازالة\s*بريدي|لا\s*أريد\s*المزيد|لا\s*اريد\s*المزيد/;

function hasArabicText(...texts: Array<string | null | undefined>): boolean {
  return texts.some((t) => containsArabic(t));
}

function looksLikeArabicOptOut(...texts: Array<string | null | undefined>): boolean {
  return texts.some((t) => !!t && ARABIC_OPTOUT_RE.test(t));
}

const MAX_TURN_BUDGET_CEILING = 10; // hard SQL scan bound; the real budget is config-driven (agent_config)

// Per-invocation config cache. Judgment knobs are read once per (user, campaign).
const cfgCache = new Map<string, AgentConfig>();
async function configFor(
  db: ReturnType<typeof createClient<any>>,
  userId: string,
  campaignId: string | null,
): Promise<AgentConfig> {
  const k = `${userId}|${campaignId ?? ""}`;
  if (!cfgCache.has(k)) cfgCache.set(k, await resolveAgentConfig(db, { userId, campaignId }));
  return cfgCache.get(k)!;
}

// Traceability: the effective config under which a decision was made travels with
// the audit payload so a tuned decision can be reconstructed later (formal
// decision_id/model_version columns arrive with the Stage 3 audit_events migration).
function cfgAudit(cfg: AgentConfig) {
  return {
    confidence_floor: cfg.confidence_floor,
    turn_budget: cfg.turn_budget,
    reply_policy: cfg.reply_policy,
    max_ai_replies_per_lead_24h: cfg.max_ai_replies_per_lead_24h,
  };
}

// Per-invocation reply-style-hint cache (mirrors cfgCache: read once per
// decision, never across invocations). Null campaign or any failure => null =>
// the drafting prompts stay byte-identical to today.
const styleCache = new Map<string, CampaignHint | null>();
async function styleHintFor(
  db: ReturnType<typeof createClient<any>>,
  userId: string,
  campaignId: string | null,
): Promise<CampaignHint | null> {
  if (!campaignId) return null;
  const k = `${userId}|${campaignId}`;
  if (!styleCache.has(k)) styleCache.set(k, await getReplyStyleHint(db, campaignId));
  return styleCache.get(k)!;
}

// Per-invocation cache of the LEARNED reply shape per campaign (the winner the
// fold proved). Null => no proven winner => fall back to the per-lead hash.
const styleWinnerCache = new Map<string, string | null>();
async function replyStyleFor(
  db: ReturnType<typeof createClient<any>>,
  campaignId: string | null | undefined,
  leadId: string,
): Promise<ReplyStyle> {
  if (campaignId) {
    if (!styleWinnerCache.has(campaignId)) {
      try {
        const w = await getReplyStyleWinner(db, campaignId);
        styleWinnerCache.set(campaignId, w?.key ?? null);
      } catch {
        styleWinnerCache.set(campaignId, null);
      }
    }
    const learned = replyStyleByKey(styleWinnerCache.get(campaignId) ?? null);
    if (learned) return learned;
  }
  return pickReplyStyle(leadId);
}

// Per-invocation cache of each lead's own outbound Gmail ids (ai.reply_sent +
// followup.sent). The takeover guard must never treat OUR sends as an owner
// reply — Gmail stamps our drafts with to:<lead> in Sent, so a date-only match
// silently parks every thread we respond to (probe audits #408/#413). Cache
// (incl. empty) never crosses invocations. Read failure => empty set => the
// internalDate gate below still has to clear before a takeover fires.
const ownSentIdsCache = new Map<string, { ids: Set<string>; unavailable: boolean }>();
async function ownOutboundMessageIds(
  db: ReturnType<typeof createClient<any>>,
  userId: string,
  leadId: string,
): Promise<{ ids: Set<string>; unavailable: boolean }> {
  const k = `${userId}|${leadId}`;
  if (!ownSentIdsCache.has(k)) {
    const ids = new Set<string>();
    let unavailable = false;
    try {
      const { data } = await db
        .from("audit_events")
        .select("payload")
        .eq("user_id", userId)
        .eq("lead_id", leadId)
        .in("event", ["ai.reply_sent", "followup.sent"])
        .gte("created_at", new Date(Date.now() - 48 * 3600 * 1000).toISOString())
        .order("created_at", { ascending: false })
        .limit(20);
      for (const a of data ?? []) {
        const gid = String((a as { payload: { gmail_message_id?: unknown } }).payload?.gmail_message_id ?? "");
        if (gid) ids.add(gid);
      }
    } catch { unavailable = true; }
    ownSentIdsCache.set(k, { ids, unavailable });
  }
  return ownSentIdsCache.get(k)!;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function extractGmailBody(payload: unknown, depth = 0): string {
  if (!payload || depth > 6) return "";
  const p = payload as { mimeType?: string; body?: { data?: string }; parts?: unknown[] };
  if (p.body?.data) {
    try {
      const b64 = p.body.data.replace(/-/g, "+").replace(/_/g, "/");
      let text = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
      if ((p.mimeType ?? "").includes("html")) {
        text = text.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
      }
      if (text.trim()) return text.trim();
    } catch (_e) { /* skip malformed */ }
  }
  for (const part of p.parts ?? []) {
    const inner = extractGmailBody(part, depth + 1);
    if (inner) return inner;
  }
  return "";
}

function stripQuoted(text: string): string {
  const markers = [
    /\n?On .{4,80} (wrote|said):[\s\S]*$/i,
    /\n?-+\s?(Forwarded|Original)\s?-*[\s\S]*$/i,
    /\n?From:\s[^\n]{3,120}\n(Sent|Date|To|Subject):[\s\S]*$/i,
  ];
  let out = text;
  for (const m of markers) out = out.replace(m, "");
  out = out.split("\n").filter((l) => !/^\s*>/.test(l)).join("\n");
  return out.trim();
}

/** Crawls the owner's ENTIRE website (homepage + every internal page) and
 *  reduces it to a compact structured text knowledge base so the AI can answer
 *  prospect questions about the business, products, pricing, FAQ, etc.
 *  Results are cached per origin (TTL 12h). Fails soft → "" → prompts fall back. */
const siteKnowledgeCache = new Map<string, { at: number; kb: string }>();
const SITE_CACHE_TTL = 12 * 3600 * 1000;
const MAX_PAGES = 20;
const MAX_PAGE_CHARS = 4000;
const MAX_TOTAL_CHARS = 30000;

function cleanPageText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<header[\s\S]*?<\/header>/gi, " ")
    .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
    .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function extractInternalLinks(html: string, origin: string): string[] {
  const links = new Set<string>();
  const re = /href\s*=\s*["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && links.size < 300) {
    const href = String(m[1]).split("#")[0].split("?")[0];
    if (!href || /^(mailto:|tel:|javascript:|data:)/i.test(href)) continue;
    try {
      const u = new URL(href, origin);
      if (u.origin !== origin || links.has(u.pathname)) continue;
      if (/^\/assets\//i.test(u.pathname)) continue;                       // bundled assets
      if (/\.(js|css|svg|png|jpg|jpeg|gif|webp|avif|ico|woff2?|ttf|otf|map|pdf|json|txt|xml)$/i.test(u.pathname)) continue; // static files
      links.add(u.pathname);
    } catch { /* skip malformed */ }
  }
  return [...links];
}

/** Harvests readable human copy from client-rendered (SPA) JS bundles:
 *  extracts natural-language string literals and filters out minified markup,
 *  identifiers, code glue and style noise. */
const MAX_JS_CHUNKS = 12;

function extractJsCopy(js: string): string[] {
  const out: string[] = [];
  for (const m of js.matchAll(/["`]([^"`]{12,220})["`]/g)) {
    const raw = m[1];
    const s = raw.replace(/\$\{[\s\S]*?\}/g, " ").replace(/\\n/g, " ").replace(/\s+/g, " ").trim();
    if (s.length < 14 || s.length > 210) continue;
    if (!/[a-zA-Z]{3,}/.test(s)) continue;                                   // needs real words
    if (/^[a-zA-Z0-9_\-./\\:#%+()=,$]*$/.test(s) && !/\s/.test(s)) continue; // ids/paths/keys
    if (!/\s/.test(s) && /[:{};,=<>]/.test(s)) continue;                     // minified glue
    if (/<(div|p|span|a|h[1-6])(\s|>)/i.test(s)) continue;                   // stray HTML
    if (/-webkit-|!important|background(Color)?|className|fontSize|--tw-/i.test(s)) continue; // CSS-in-JS
    if (/^\s*(import|export|const |let |function|return|throw|class |jsx|href)/i.test(s)) continue;
    out.push(s);
  }
  return [...new Set(out)];
}

async function fetchSiteKnowledge(url: string): Promise<string> {
  if (!url || !/^https?:\/\//i.test(url)) return "";
  let origin = url;
  try { origin = new URL(url).origin; } catch { return ""; }
  const cached = siteKnowledgeCache.get(origin);
  if (cached && Date.now() - cached.at < SITE_CACHE_TTL) return cached.kb;

  try {
    const fetchPage = async (u: string, ms = 6000): Promise<string> => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), ms);
      try {
        const r = await fetch(u, { signal: ctrl.signal, headers: { "User-Agent": "Mozilla/5.0 (compatible; OutshipAi/1.0)" }, redirect: "follow" });
        return r.ok ? (await r.text()).slice(0, 400_000) : "";
      } catch { return ""; } finally { clearTimeout(timer); }
    };

    const pages = new Map<string, string>();
    const homeHtml = await fetchPage(url);
    if (!homeHtml) return "";
    pages.set("/", homeHtml);

    // Discover URLs three ways: sitemap.xml → SSR anchors → common paths.
    const candidates = new Set<string>();
    try {
      const sitemap = await fetchPage(`${origin}/sitemap.xml`, 5000);
      const locs = (sitemap.match(/<loc>\s*([^<]+?)\s*<\/loc>/gi) ?? [])
        .map((l) => l.replace(/<\/?loc>/gi, "").trim())
        .filter((l) => l.startsWith(origin));
      for (const l of locs) {
        try { candidates.add(new URL(l).pathname); } catch { /* skip */ }
      }
    } catch { /* no sitemap */ }
    for (const p of extractInternalLinks(homeHtml, origin)) candidates.add(p);
    const COMMON_PATHS = ["/pricing", "/price", "/features", "/about", "/faq", "/contact", "/services", "/products", "/plans"];
    for (const p of COMMON_PATHS) candidates.add(p);

    // Breadth-first over internal pages, bounded by MAX_PAGES.
    for (const path of candidates) {
      if (pages.size >= MAX_PAGES) break;
      if (pages.has(path)) continue;
      const html = await fetchPage(origin + path, 5000);
      if (html) pages.set(path, html);
    }

    const sections: string[] = [];
    let total = 0;
    for (const [path, pageHtml] of pages) {
      const title = sanitizeForPrompt((pageHtml.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? "").trim() || path, 120);
      const h1 = sanitizeForPrompt((pageHtml.match(/<h1[^>]*>([^<]*)<\/h1>/i)?.[1] ?? "").trim(), 120);
      const txt = cleanPageText(pageHtml).slice(0, MAX_PAGE_CHARS);
      if (!txt) continue;
      const pageUrl = path === "/" ? url : `${origin}${path}`;
      sections.push(`== ${title}${h1 && h1.toLowerCase() !== title.toLowerCase() ? ` — ${h1}` : ""} (${pageUrl}) ==\n${txt}`);
      total += txt.length;
      if (total >= MAX_TOTAL_CHARS) break;
    }

    // SPA fallback: client-rendered sites ship their real copy inside JS
    // bundles, so harvest readable strings from the entry chunks (plus one
    // level of dynamic imports) and append them to the knowledge base.
    let jsHarvest = "";
    try {
      const jsUrls = new Map<string, string>();
      for (const m of homeHtml.matchAll(/(?:src|href)="([^"]+\.js)"/gi)) {
        const href = m[1];
        try {
          const u = new URL(href, origin);
          if (u.origin === origin) jsUrls.set(u.pathname, u.href);
        } catch { /* skip */ }
      }
      for (const entry of jsUrls.entries()) {
        if (jsUrls.size >= MAX_JS_CHUNKS) break;
        const js = await fetchPage(entry[1], 6000);
        if (!js) continue;
        for (const imp of js.matchAll(/import\(\s*["']([^"']+\.js)["']\s*\)/gi)) {
          const p = imp[1].replace(/^\.\//, "/");
          if (!p.startsWith("/") || jsUrls.has(p)) continue;
          if (jsUrls.size >= MAX_JS_CHUNKS) break;
          jsUrls.set(p, `${origin}${p}`);
        }
      }
      const strings = new Set<string>();
      for (const [, url] of jsUrls) {
        const js = await fetchPage(url, 6000);
        if (!js) continue;
        for (const s of extractJsCopy(js)) strings.add(s);
        if (strings.size >= 400) break;
      }
      if (strings.size) {
        const ranked = [...strings].sort((a, b) => b.length - a.length).slice(0, 180);
        jsHarvest = ranked.join(". ");
      }
    } catch { /* SPA harvest is best-effort */ }
    if (jsHarvest) {
      sections.push(`== Site copy (client-rendered content) ==\n${jsHarvest.slice(0, 12000)}`);
    }

    const kb = sections.join("\n\n");
    if (kb.length > MAX_TOTAL_CHARS) { /* trimmed already via per-page budget + total cap */ }
    siteKnowledgeCache.set(origin, { at: Date.now(), kb });
    return kb;
  } catch {
    return "";
  }
}

/** Reconstructs the recent Gmail thread transcript (our messages + lead's
 *  messages) so reply generation has real conversation memory. Excludes the
 *  newest message (the one we're answering, which is passed separately). */
async function fetchThreadHistory(
  tok: { accessToken: string },
  threadId: string | null | undefined,
  leadEmail: string,
  senderEmail: string,
  maxMsgs = 5,
): Promise<string> {
  if (!threadId) return "";
  try {
    const res = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=full`,
      { headers: { Authorization: `Bearer ${tok.accessToken}` } },
    );
    if (!res.ok) return "";
    const data = await res.json();
    const msgs = (data.messages ?? []) as Array<{ payload?: unknown }>;
    if (msgs.length < 2) return "";
    const priors = msgs.slice(0, -1).slice(-maxMsgs);
    const senderNorm = String(senderEmail || "").toLowerCase();
    const lines: string[] = [];
    for (const m of priors) {
      const from = (m.payload as { headers?: Array<{ name: string; value: string }> })?.headers
        ?.find((h) => h.name === "From")?.value ?? "";
      const fromEmail = (from.match(/<([^>]+)>/) ?? [ "", from ])[1].toLowerCase();
      const body = stripQuoted(extractGmailBody((m.payload as { payload?: unknown }) ?? m.payload)).slice(0, 700);
      if (!body) continue;
      const who = fromEmail.includes(senderNorm) ? "You" : "Lead";
      lines.push(`${who}: ${body}`);
    }
    return lines.join("\n");
  } catch {
    return "";
  }
}

async function fetchTokenMap(db: ReturnType<typeof createClient<any>>, ids: string[]): Promise<Record<string, string>> {
  if (ids.length === 0) return {};
  const { data } = await db.from("gmail_tokens").select("profile_id, refresh_token").in("profile_id", ids);
  return Object.fromEntries((data ?? []).map((r) => [r.profile_id, r.refresh_token]));
}

/** Full Gmail thread -> MemoryMessage[] for the memory builder. Only facts are
 *  persisted upstream; the transcript itself never leaves Gmail. */
async function gmailThreadMessages(
  threadId: string,
  accessToken: string,
  senderEmail: string,
): Promise<MemoryMessage[]> {
  try {
    const res = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=full`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!res.ok) return [];
    const data = await res.json();
    const out: MemoryMessage[] = [];
    for (const m of (data.messages ?? []) as Array<{ id?: string; internalDate?: string; payload?: unknown }>) {
      const body = stripQuoted(extractGmailBody((m.payload as { payload?: unknown }) ?? m.payload)).slice(0, 700);
      if (!body) continue;
      const from = (m.payload as { headers?: Array<{ name: string; value: string }> })?.headers
        ?.find((h) => h.name === "From")?.value ?? "";
      const fromEmail = (from.match(/<([^>]+)>/) ?? ["", from])[1].toLowerCase();
      out.push({
        id: m.id ?? "",
        internalDateMs: Number(m.internalDate ?? 0),
        fromEmail,
        senderEmail: String(senderEmail || "").toLowerCase(),
        body,
      });
    }
    return out;
  } catch {
    return [];
  }
}

// Stage 7 gate helper: opens the AI-cost gate for a call site. Returns null when
// the gate refuses (mode !== 'ai') — the call site then skips the LLM entirely
// (deterministic path: no LLM, no ledger, no debit). Content keeps the same
// message shape so prompt text (and behavior) is identical under 'ai'.
async function gatedChat(
  db: { from: (t: string) => any; rpc: (f: string, a: any) => any },
  ctx: GateContext,
  messages: Array<{ role: string; content: string }>,
  opts: { maxTokens?: number; temperature?: number } = {},
): Promise<string | null> {
  const gate = await openAiCall(db, { ...ctx, groqChat });
  if (gate.mode !== "ai") return null;
  const promptText = messages.map((m) => (m.role === "system" ? "SYSTEM:\n" : "") + m.content).join("\n---\n");
  const out = await gate.run(promptText, opts);
  if (!out) return out;
  // Hard backstop: the model may only ever repeat contact details it was
  // actually given (settings / knowledge base / the lead's own words). Anything
  // it invents — e.g. a made-up phone number — is stripped before it is used.
  const { text } = stripFabricatedPhones(out, promptText);
  return text;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method === "GET" && new URL(req.url).searchParams.has("health")) {
    return json({ ok: true, service: "inbox-agent" });
  }

  const secret = Deno.env.get("CRON_SECRET");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const auth = req.headers.get("authorization") ?? "";
  const isCron = !!secret && req.headers.get("x-cron-secret") === secret;
  const isService = !!serviceKey && auth === `Bearer ${serviceKey}`;
  if (!isCron && !isService) return json({ error: "Unauthorized" }, 401);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey!);

  // Run-marker: unconditional proof this invocation EXECUTED (health-check's
  // cron probe judges freshness on this, never on dispatch 'succeeded' alone).
  try {
    await insertAudit(supabase as any, {
      user_id: null,
      event: "inbox.run",
      payload: { at: new Date().toISOString() },
    });
  } catch { /* marker is best-effort; the inbox scan is authoritative */ }

  let repliesFound = 0;
  let autoresponders = 0;
  let unsubscribes = 0;
  let bookings = 0;
  let aiRepliesSent = 0;
  let handoffs = 0;
  let groqFail = "";

  try {
    // =====================================================================
    // PHASE 1 · FIRST-REPLY DETECTION + CLASSIFICATION + POLICY
    // =====================================================================
    try {
      const { data: openEmails } = await supabase
        .from("emails_sent")
        .select("id, lead_id, user_id, campaign_id, sent_at, replied, ai_turns, lead:leads(id, email, unsubscribed, status, conv_mode, lifecycle, name, company, job_title, country)")
        .eq("replied", false)
        .order("sent_at", { ascending: false })
        .limit(60);

      const scanUserIds = [...new Set((openEmails ?? []).map((e) => e.user_id))];
      const { data: scanProfiles } = scanUserIds.length
        ? await supabase.from("profiles").select("*").in("id", scanUserIds)
        : { data: [] };
      const profileMap = Object.fromEntries((scanProfiles ?? []).map((p) => [p.id, p]));
      const scanTokens = await fetchTokenMap(supabase, scanUserIds);

      // ---- 💥 Bounce sweep (DSN detection) ------------------------------
      for (const uid of scanUserIds) {
        const rt = scanTokens[uid];
        if (!rt) continue;
        try {
          const tok = await getAccessToken(supabase, uid);
          if (!tok) continue;
          const bRes = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent("{from:mailer-daemon from:postmaster} newer_than:7d")}&maxResults=10`,
            { headers: { Authorization: `Bearer ${tok.accessToken}` } }
          );
          if (!bRes.ok) continue;
          const bData = await bRes.json();
          for (const msg of bData.messages ?? []) {
            const mRes = await fetch(
              `https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}?format=metadata&metadataHeaders=To&metadataHeaders=Delivered-To`,
              { headers: { Authorization: `Bearer ${tok.accessToken}` } }
            );
            if (!mRes.ok) continue;
            const mData = await mRes.json();
            const toHeader = (mData?.payload?.headers ?? [])
              .filter((h: { name: string }) => /to/i.test(h.name))
              .map((h: { value: string }) => h.value)
              .join(" ");
            const failedAddr = toHeader.match(/[\w.+-]+@[\w.-]+/)?.[0]?.toLowerCase();
            if (!failedAddr) continue;
            const { data: badLead } = await supabase.from("leads").select("*")
              .eq("user_id", uid).ilike("email", failedAddr).maybeSingle();
            if (badLead && badLead.lifecycle !== "BOUNCED") {
              await supabase.from("leads").update({
                status: "bounced", unsubscribed: true, lifecycle: "BOUNCED",
              }).eq("id", badLead.id);
              await supabase.from("suppressions").upsert({
                user_id: uid, lead_id: badLead.id, email: failedAddr.toLowerCase(),
                reason: "bounced", source: "dsn_sweep",
              }, { onConflict: "user_id,email" });
              await supabase.from("send_queue").update({ status: "cancelled", last_error: "bounced", updated_at: new Date().toISOString() })
                .eq("lead_id", badLead.id).in("status", ["pending", "claimed"]);
              await supabase.from("owner_alerts").insert({ user_id: uid, lead_id: badLead.id, kind: "bounce", title: `💥 Bounce: ${badLead.email}`, body: "Address is dead — suppressed permanently.", priority: "normal" });
              await insertAudit(supabase, { user_id: uid, lead_id: badLead.id, event: "email.bounced", payload: { email: failedAddr } });
            }
          }
        } catch (bErr) {
          console.error("[inbox] bounce sweep failed:", bErr instanceof Error ? bErr.message : bErr);
        }
      }

      // ---- First-reply processing ---------------------------------------
      const scannedLeads = new Set<string>();
      for (const email of openEmails ?? []) {
        try {
          const profile = profileMap[email.user_id];
          const lead = Array.isArray(email.lead) ? email.lead[0] : email.lead;
          const rt = scanTokens[email.user_id];
          const leadKey = email.lead_id ?? lead?.id ?? "";
          if (leadKey && scannedLeads.has(leadKey)) continue;
          if (leadKey) scannedLeads.add(leadKey);
          if (!profile || !rt || !lead?.email || lead.unsubscribed || ["UNSUBSCRIBED", "BOUNCED", "SUPPRESSED"].includes(lead.status ?? "")) continue;
          if ((lead.lifecycle ?? "") && ["UNSUBSCRIBED", "BOUNCED", "SUPPRESSED", "HUMAN_TAKEOVER"].includes(lead.lifecycle)) continue;
          // First reply already handled on the canonical row; later turns
          // belong to the conversation-mode phase.
          if (lead.status === "replied" || ["REPLIED", "INTERESTED", "BOOKING", "CUSTOMER"].includes(lead.lifecycle ?? "")) continue;

          const tok = await getAccessToken(supabase, email.user_id);
          if (!tok) continue;
          const cfg = await configFor(supabase, email.user_id, email.campaign_id);
          const styleHint = await styleHintFor(supabase, email.user_id, email.campaign_id);
          const replyStyle = await replyStyleFor(supabase, email.campaign_id, lead.id);
          const afterEpoch = Math.floor(new Date(email.sent_at).getTime() / 1000);
          const q = `from:${lead.email} in:anywhere -category:promotions after:${afterEpoch}`;
          const searchRes = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(q)}&maxResults=1`,
            { headers: { Authorization: `Bearer ${tok.accessToken}` } }
          );
          if (!searchRes.ok) continue;
          const hits = ((await searchRes.json()).messages ?? []) as Array<{ id: string; threadId?: string }>;
          if (hits.length === 0) continue;
          const gmailMessageId = hits[0].id;

          // Global dedupe: one Gmail message_id = one classification/reply event.
          // Never mark, alert or audit a message that was already processed.
          const { data: alreadyClassified } = await supabase
            .from("ai_classifications")
            .select("id")
            .eq("user_id", email.user_id)
            .eq("message_id", gmailMessageId)
            .maybeSingle();
          if (alreadyClassified) continue;

          // Pull the full message first: attribution needs internalDate and
          // OOO detection needs headers + subject + body before any write.
          let replySubject = "";
          let fullReplyText = "";
          let snippet = "";
          let threadId: string | null = null;
          let msgHeaders: Array<{ name?: string; value?: string }> = [];
          let msgDateMs = Date.now();
          try {
            const fullRes = await fetch(
              `https://gmail.googleapis.com/gmail/v1/users/me/messages/${gmailMessageId}?format=full`,
              { headers: { Authorization: `Bearer ${tok.accessToken}` } }
            );
            if (!fullRes.ok) continue;
            const fullData = await fullRes.json();
            threadId = (fullData as { threadId?: string } | null)?.threadId ?? null;
            msgHeaders = (fullData?.payload?.headers ?? []) as Array<{ name?: string; value?: string }>;
            replySubject = msgHeaders.find((h) => String(h.name ?? "").toLowerCase() === "subject")?.value ?? "";
            snippet = (fullData as { snippet?: string } | null)?.snippet ?? "";
            fullReplyText = stripQuoted(extractGmailBody(fullData?.payload)).slice(0, 900);
            const parsedDate = Number((fullData as { internalDate?: string } | null)?.internalDate ?? 0);
            if (Number.isFinite(parsedDate) && parsedDate > 0) msgDateMs = parsedDate;
          } catch (_e) { continue; }

          // The language of their message drives the reply language (Arabic
          // script, not country) — cold email uses country, replies mirror the
          // person actually writing to us.
          const replyArabic = hasArabicText(fullReplyText, snippet, replySubject);

          const deterministicOptOut =
            isPlainOptOutReply(fullReplyText || snippet) ||
            looksLikeArabicOptOut(replySubject, fullReplyText, snippet);
          const isAutoresponder =
            !deterministicOptOut &&
            detectAutoresponder({ headers: msgHeaders, subject: replySubject, body: fullReplyText || snippet });

          // ---- STRUCTURED AI CLASSIFICATION (advice only) ---------------
          let cls: Classification;
          if (isAutoresponder) {
            // Deterministic out-of-office detection: no model call, never a
            // human reply/handoff.
            cls = autoresponderClassification();
          } else {
            cls = parseClassification("", `${replySubject}\n${snippet || fullReplyText}`);
            if (groqKeys().length > 0 && (replySubject || fullReplyText || snippet)) {
              try {
                const threadWindow = await fetchThreadHistory(tok, threadId, lead.email, profile.gmail_email || profile.email, 3);
                const threadCtx = threadWindow
                  ? `\n\nEarlier in this thread (read this before classifying — a short reply like "yes" or "no" usually answers a question asked earlier):\n${sanitizeForPrompt(threadWindow, 1300)}`
                  : "";
                const memCtx = await memoryContextFor(supabase, lead.id);
                const memCtxBlock = memCtx ? `\n\nKnown facts about this lead (from memory):\n${memCtx}` : "";
                const raw = await gatedChat(supabase, {
                  userId: email.user_id, campaignId: email.campaign_id, leadId: lead.id,
                  kind: "classify", plan: profile ? effectivePlan(profile) : null, fn: "inbox-agent",
                }, [
                  { role: "system", content: classificationSystemPrompt() },
                  { role: "user", content: `Subject: ${sanitizeForPrompt(replySubject, 150)}\nMessage: ${sanitizeForPrompt(fullReplyText || snippet, 800)}${threadCtx}${memCtxBlock}` },
                ], { maxTokens: 320, temperature: 0 });
                if (raw) cls = parseClassification(raw, `${replySubject}\n${fullReplyText || snippet}`);
              } catch (ce) {
                groqFail = String(ce).slice(0, 160);
              }
            }
            // Arabic opt-out and a plain "no" are deterministic stops, not
            // dependent on model mood. The plain "no" matches only a short
            // explicit reply (never "No, I'm interested").
            if (deterministicOptOut) cls.unsubscribe = true;
            cls = normalizeClassification(cls, false);
            // CONFIDENCE FLOOR: an unreadable reply is NOT automatically a human
            // problem. The AI is competent enough to answer routine, warm, angry,
            // pricing, security/privacy and legal-information messages on its own;
            // low confidence only matters when the reply is SAFE to answer but we
            // are unsure. Only escalate when the model itself flagged a real
            // commitment (refund/contract/human-request) — never on ambiguity
            // alone, otherwise hot leads with short replies go silent for hours.
            if (cls.intent !== "autoresponder" && (!cls.confidence || cls.confidence < cfg.confidence_floor)) {
              if (!cls.requires_human) {
                // Unsure, but not a real risk: stay on autopilot. Soften a harsh
                // verdict so the reply writer keeps the tone warm and non-committal
                // and asks a gentle question instead of asserting facts.
                if (cls.sentiment === "NOT_INTERESTED") {
                  cls.sentiment = "MAYBE";
                  cls.interested = true;
                }
              }
            }
          }

          // Insert the classification FIRST (global unique index on
          // user_id+message_id). Duplicate or failed insert => no writes.
          const { error: clsErr } = await supabase.from("ai_classifications").insert({
            user_id: email.user_id, lead_id: lead.id, message_id: gmailMessageId,
            ...classificationColumns(cls),
            raw: { subject: replySubject.slice(0, 150), source: "first_reply" },
          });
          if (clsErr) {
            if (!isDuplicateKeyError(clsErr)) {
              console.error("[inbox] first-reply classification failed:", clsErr.message);
              groqFail = groqFail || String(clsErr.message ?? "").slice(0, 160);
            }
            continue;
          }

          // Canonical outbound row: latest emails_sent row sent at/before the
          // reply (small clock-skew tolerance), fallback to the scanned row.
          const { data: leadOutboundRows } = await supabase
            .from("emails_sent")
            .select("id, sent_at")
            .eq("lead_id", lead.id)
            .order("sent_at", { ascending: false });
          const target = pickAttributionRow(
            (leadOutboundRows ?? []) as Array<{ id: string; sent_at: string }>,
            msgDateMs,
            { id: email.id, sent_at: email.sent_at },
          ) ?? { id: email.id, sent_at: email.sent_at };
          const msgIso = new Date(msgDateMs).toISOString();

          // Out-of-office / vacation: NOT a human reply. Never mark the row
          // replied, never advance lifecycle, never cancel follow-ups, never
          // hand off. At most one informational alert, gated on insert success.
          if (cls.intent === "autoresponder" && !cls.unsubscribe) {
            autoresponders++;
            await supabase.from("emails_sent").update({ last_lead_msg_at: msgIso }).eq("id", target.id);
            await insertAudit(supabase, {
              user_id: email.user_id, campaign_id: email.campaign_id, lead_id: lead.id,
              event: "ai.classified",
              payload: { intent: cls.intent, sentiment: cls.sentiment, confidence: cls.confidence, source: "first_reply_autoresponder", gmail_message_id: gmailMessageId, cfg: cfgAudit(cfg) },
            });
            if (profile.notify_replies !== false) {
              await supabase.from("owner_alerts").insert({
                user_id: email.user_id, lead_id: lead.id, kind: "review",
                title: `🤖 Autoresponder detected: ${lead.name ?? lead.email}`,
                body: (replySubject || fullReplyText || snippet).slice(0, 200),
                priority: "normal",
              });
            }
            continue;
          }

          // ---- HUMAN REPLY: canonical row + lead + audits -----------------
          repliesFound++;
          await supabase.from("emails_sent").update({
            replied: true,
            last_lead_msg_at: msgIso,
            reply_sentiment: cls.sentiment,
          }).eq("id", target.id);
          const newLifecycle = nextLifecycle(lead.lifecycle ?? "CONTACTED", "email.replied");
          await supabase.from("leads").update({ status: "replied", lifecycle: newLifecycle }).eq("id", lead.id);
          await insertAudit(supabase, { user_id: email.user_id, campaign_id: email.campaign_id, lead_id: lead.id, event: "email.replied", payload: { email_row: target.id, gmail_message_id: gmailMessageId } });
          await insertAudit(supabase, { user_id: email.user_id, campaign_id: email.campaign_id, lead_id: lead.id, event: "ai.classified", payload: { intent: cls.intent, sentiment: cls.sentiment, confidence: cls.confidence, source: "first_reply", gmail_message_id: gmailMessageId, cfg: cfgAudit(cfg) } });

          // ---- DURABLE MEMORY: summarize this reply into thread_memory ----
          // Runs before the policy engine so downstream prompt reads of memory
          // (and any later scan) see the fresh facts. Conserve = no-op.
          if (threadId && groqKeys().length > 0) {
            await summarizeThreadMemory(
              supabase,
              { userId: email.user_id, campaignId: email.campaign_id, leadId: lead.id, plan: profile ? effectivePlan(profile) : null },
              (tid, tk) => gmailThreadMessages(tid, tk, profile.gmail_email || profile.email),
              { token: tok.accessToken, threadId, senderEmail: profile.gmail_email || profile.email, groqChat },
            ).catch(() => null);
          }

          // ---- POLICY ENGINE DECIDES ------------------------------------
          const { data: camp } = await supabase.from("campaigns").select("autopilot,status").eq("id", email.campaign_id).maybeSingle();
          const decision = decide(cls, {
            conv_mode: lead.conv_mode ?? "AI_AUTOPILOT",
            campaign_autopilot: !!camp?.autopilot && camp?.status === "active",
            ai_turns: 0,
            max_turns: cfg.turn_budget,
            lead_status: lead.status ?? "",
            unsubscribed: !!lead.unsubscribed,
          });

          // ---- EXECUTE DECISION ------------------------------------------
          let tag = "😴 Maybe later";
          let draft = "";

          if (decision.action === "SUPPRESS") {
            unsubscribes++;
            await suppressLead(supabase, email.user_id, email.campaign_id, lead, "unsubscribe_requested");
            await supabase.from("owner_alerts").insert({ user_id: email.user_id, lead_id: lead.id, kind: "opt_out", title: `🚫 Opt-out: ${lead.name ?? lead.email}`, body: "Suppressed permanently across all campaigns.", priority: "high" });
            continue;
          }

          if (decision.action === "NOTIFY_OWNER_BOOKING") {
            bookings++;
            await supabase.from("leads").update({ lifecycle: nextLifecycle(newLifecycle, "booking.detected") }).eq("id", lead.id);
            await supabase.from("email_threads").upsert({
              user_id: email.user_id, lead_id: lead.id, gmail_thread_id: null,
              last_message_id: gmailMessageId, high_priority: true, updated_at: new Date().toISOString(),
            }, { onConflict: "user_id,lead_id" });
            await supabase.from("owner_alerts").insert({ user_id: email.user_id, lead_id: lead.id, kind: "booking", title: `🔥 HOT: ${lead.name ?? lead.email} wants to book!`, body: `They said: "${(fullReplyText || snippet).slice(0, 150)}"\n${profile.website_url ? "AI answered with your site link — thread stays on autopilot." : "AI stepped back — reply from your Gmail to close."}`, priority: "high" });
            await insertAudit(supabase, { user_id: email.user_id, campaign_id: email.campaign_id, lead_id: lead.id, event: "booking.detected", payload: {} });

            if (!profile.website_url) {
              // No self-serve destination — park the thread; the human must close.
              await supabase.from("emails_sent").update({ ai_paused: true }).eq("id", target.id);
              await supabase.from("leads").update({ conv_mode: "AI_OVERRIDDEN" }).eq("id", lead.id);
            } else {
              // Self-serve funnel: AI answers and points to the owner's site; thread stays alive.
              try {
                const siteKnowledge = await fetchSiteKnowledge(profile.website_url);
                const histB = await fetchThreadHistory(tok, hits[0].threadId ?? null, lead.email, profile.gmail_email || profile.email);
                const bDraft = await gatedChat(supabase, {
                  userId: email.user_id, campaignId: email.campaign_id, leadId: lead.id,
                  kind: "reply_draft", plan: profile ? effectivePlan(profile) : null, fn: "inbox-agent",
                }, [{
                  role: "user",
                  content: `${buildBIContext(profile, { sharePhone: true })}A lead just replied asking how to get started / book a meeting.
Lead: ${sanitizeForPrompt(lead.name ?? lead.email, 80)}
Their exact words: "${sanitizeForPrompt(fullReplyText || snippet, 600)}"
Conversation so far (do not repeat any link, offer, or CTA already there):
"${sanitizeForPrompt(histB, 1800)}"
What we offer: ${sanitizeForPrompt(profile.offer ?? "our services")}${siteKnowledge ? `
COMPANY KNOWLEDGE BASE (from your website — use this to answer questions factually; never invent anything not written here or above): "${sanitizeForPrompt(siteKnowledge, 1400)}"` : ""}
Your site — direct them there to get started: ${sanitizeForPrompt(profile.website_url, 200)}

Write a short warm reply (2-3 sentences) on behalf of ${sanitizeForPrompt(profile.name ?? "the sender", 60)} that answers them and clearly points them to the site link above as the next step. If the site link / CTA already appears in the conversation above, do NOT paste it again — refer to it as already shared. If they asked about PRICE/PRICING/COST: answer using the company knowledge base; if pricing is not in the knowledge base, say so honestly and point them to the site above to see pricing — never invent an amount, and never defer to a human. Sign off as "Best regards". Return only the reply text.${REPLY_CONTINUITY_RULES}${replyArabic ? ARABIC_REPLY_RULE : ""}`,
                }], { maxTokens: 400, temperature: 0.8 });
                if (bDraft?.trim()) {
                  const ids = await sendGmailRaw(tok.accessToken, buildRawEmail(
                    lead.email,
                    replySubject.startsWith("Re:") ? replySubject : `Re: ${replySubject}`,
                    `${bDraft.trim()}\n\n--\n${replyArabic ? ARABIC_UNSUB_FOOTER : "Reply with UNSUBSCRIBE to stop further emails."}`,
                    profile.gmail_email || profile.email,
                    `${SITE}/unsubscribe?l=${lead.id}&t=${await signToken(lead.id)}`
                  )).catch(() => null);
                  if (ids) {
                    aiRepliesSent++;
                    const newTurns = (email.ai_turns ?? 0) + 1;
                    await supabase.from("emails_sent").update({
                      autoreplied: true, ai_draft: bDraft.trim(),
                      gmail_thread_id: ids.threadId,
                      last_ai_msg_at: new Date().toISOString(),
                      last_lead_msg_at: new Date().toISOString(),
                      ai_turns: newTurns,
                      ...(newTurns >= cfg.turn_budget ? { ai_paused: true } : {}),
                    }).eq("id", target.id);
                    if (newTurns >= cfg.turn_budget) {
                      await supabase.from("leads").update({ conv_mode: "PAUSED" }).eq("id", lead.id);
                      await supabase.from("owner_alerts").insert({ user_id: email.user_id, lead_id: lead.id, kind: "handoff", title: "AI turn budget reached", body: `${cfg.turn_budget} AI turns used — thread paused for human review.`, priority: "high" });
                    }
                    await insertAudit(supabase, { user_id: email.user_id, campaign_id: email.campaign_id, lead_id: lead.id, event: "ai.reply_sent", payload: { kind: "booking_self_serve", turn: newTurns } });
                  }
                }
              } catch (_be) { /* alert already sent — owner can still close manually */ }
            }
            continue;
          }

          // Generate a draft for warm replies (AUTO_REPLY or ALERT_OWNER)
          if (cls.interested || cls.sentiment !== "NOT_INTERESTED") {
            tag = cls.sentiment === "INTERESTED" ? "INTERESTED" : cls.sentiment === "MAYBE" ? "Maybe later" : "Not interested";
            const siteKnowledge = profile.website_url ? await fetchSiteKnowledge(profile.website_url) : "";
            const hasSite = Boolean(profile.website_url);
            const intentGuide = cls.intent === "objection"
              ? `They raised an OBJECTION, pushed back, or sound annoyed. FIRST genuinely acknowledge their point, then answer their real concern with 1-2 concrete facts. Do NOT push, re-pitch a call/booking, or repeat anything already said. If they seem done, close warmly.`
              : cls.intent === "unclear"
              ? `Their message was UNCLEAR or too short to read intent from — but they are still talking to us, and silence loses the deal. If it reads positive or appreciative, THANK them warmly for the kind words, reflect back what they said, and invite the next step with ONE easy, low-pressure question. If it reads negative, respond calmly and invite them to tell you more. Never say you did not understand, never ask them to repeat themselves, and never sound like a robot.`
              : hasSite
              ? `Answer their question clearly and helpfully using the company knowledge base. Do NOT push a call or booking — pure substance.`
              : `Answer their question from the business context above (what the owner told us). Never invent facts you weren't given. Do NOT push a booking link.`;
            try {
              const threadHistory = await fetchThreadHistory(tok, hits[0].threadId ?? null, lead.email, profile.gmail_email || profile.email);
              const rawDraft = await gatedChat(supabase, {
                userId: email.user_id, campaignId: email.campaign_id, leadId: lead.id,
                kind: "reply_draft", plan: profile ? effectivePlan(profile) : null, fn: "inbox-agent",
              }, [{
                role: "user",
                content: `${buildBIContext(profile, { sharePhone: true })}A reply arrived to a cold email you sent.
Lead: ${sanitizeForPrompt(lead.name ?? lead.email, 80)} (${sanitizeForPrompt(lead.job_title, 80) || "professional"}) at ${sanitizeForPrompt(lead.company, 120)}${lead.country ? `, ${sanitizeForPrompt(lead.country, 40)}` : ""}
Their exact words: "${sanitizeForPrompt(fullReplyText || snippet, 900)}"
Your original email (read it — do not repeat its offer, link, or CTA):
"${sanitizeForPrompt(threadHistory.split("\n")[0] ?? "", 800)}"
You originally offered: ${sanitizeForPrompt(profile.offer ?? "our services")}${siteKnowledge ? `
COMPANY KNOWLEDGE BASE (from your website — use this to answer questions factually; never invent anything not written here or above):
"${sanitizeForPrompt(siteKnowledge, 1800)}"` : ""}${profile.booking_link ? `
Your booking link was already included in your first email to them — do NOT paste it again. If pointing them to it, say "the link I sent earlier".` : ""}

Write a 3-4 sentence human reply on behalf of ${sanitizeForPrompt(profile.name ?? "the sender", 60)}. Warm, confident, zero fluff.${replyPolicySuffix(cfg.reply_policy)}${replyStyleSuffix(styleHint?.hint ?? "")} ${replyStyle.directive} ${intentGuide}
Rules: respond to something SPECIFIC they actually said (quote or reference it). If they asked a question, ANSWER it directly using the company knowledge base above when possible — when they ask what we do or how it works, briefly state 1-2 concrete capabilities from the knowledge base in your own words before pointing them onward; never invent pricing or facts. If they ask about PRICE/PRICING/COST: answer with the amount when the knowledge base contains one; if none${hasSite ? ", say the price is on the site / happy to confirm" : ", say you're happy to confirm it with them directly"} — never invent an amount and never leave the question unanswered or defer to a human. If the answer lives on your website${profile.website_url ? ` (${sanitizeForPrompt(profile.website_url, 120)})` : ""}, point them there — but only once, and never repeat a link you already put in your original email above. ${hasSite ? "Do NOT ask them to book a call or meeting — answer fully and stop; if you ask anything, make it a genuine information question, not about booking." : "Politely leave the door open — you may invite one quick call to discuss further only if it's genuinely useful, and never mention booking links."} Never use placeholders like [name]. Sign off as "Best regards". Return only the reply text.${REPLY_CONTINUITY_RULES}${replyArabic ? ARABIC_REPLY_RULE : ""}`,
}], { maxTokens: 600, temperature: 0.9 });
              draft = rawDraft ?? "";
              await supabase.from("emails_sent").update({ ai_draft: draft }).eq("id", target.id);
              await insertAudit(supabase, { user_id: email.user_id, campaign_id: email.campaign_id, lead_id: lead.id, event: "ai.reply_generated", payload: { kind: "first_reply_draft" } });
            } catch (de) {
              groqFail = groqFail || String(de).slice(0, 160);
            }
          }

          if (decision.action === "AUTO_REPLY" && draft) {
            const ids = await sendGmailRaw(tok.accessToken, buildRawEmail(
              lead.email,
              replySubject.startsWith("Re:") ? replySubject : `Re: ${replySubject}`,
              `${draft}\n\n--\n${replyArabic ? ARABIC_UNSUB_FOOTER : "Reply with UNSUBSCRIBE to stop further emails."}`,
              profile.gmail_email || profile.email,
                    `${SITE}/unsubscribe?l=${lead.id}&t=${await signToken(lead.id)}`
                  )).catch(() => null);
            if (ids) {
              aiRepliesSent++;
              await supabase.from("emails_sent").update({ autoreplied: true, ai_draft: draft, gmail_thread_id: ids.threadId, reply_style: replyStyle.key }).eq("id", target.id);
              await supabase.from("leads").update({ lifecycle: nextLifecycle(newLifecycle, "classified.interested") }).eq("id", lead.id);
              await insertAudit(supabase, { user_id: email.user_id, campaign_id: email.campaign_id, lead_id: lead.id, event: "ai.reply_sent", payload: { gmail_message_id: ids.id, ...(styleHint ? { style_hint: styleHint.hint.slice(0, 180) } : {}) }, ...(styleHint ? { decision_id: crypto.randomUUID(), model_version: `campaign_learning/v${styleHint.version}`, strategy_ref: strategyRef(email.campaign_id, styleHint.version) } : {}) });
            }
          }

          // In-app alert for every detected first reply (slim + link)
          if (profile.notify_replies !== false) {
            await supabase.from("owner_alerts").insert({ user_id: email.user_id, lead_id: lead.id, kind: "first_reply", title: `${tag} — ${lead.name ?? lead.email}`, body: `${(fullReplyText || snippet).slice(0, 280)}${cls.reason ? `\n\nBecause: ${cls.reason}` : ""}`, priority: cls.interested ? "high" : "normal" });
          }
        } catch (rowErr) {
          console.error("[inbox] first-reply row failed:", rowErr instanceof Error ? rowErr.message : rowErr);
        }
      }
    } catch (scanErr) {
      console.error("[inbox] reply scan error:", scanErr instanceof Error ? scanErr.message : scanErr);
    }

    // =====================================================================
    // AUTOPILOT TOP-UP @ 05:00 UTC
    // =====================================================================
    if (new Date().getUTCHours() === 5) {
      try {
        const { data: pilots } = await supabase
          .from("profiles")
          .select("id, autopilot_country, autopilot_niche, gmail_email")
          .eq("autopilot", true);
        for (const pilot of pilots ?? []) {
          try {
            const tokens = await fetchTokenMap(supabase, [pilot.id]);
            if (!tokens[pilot.id]) continue;
            let { data: camp } = await supabase.from("campaigns").select("id")
              .eq("user_id", pilot.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
            if (!camp) {
              const { data: created } = await supabase.from("campaigns")
                .insert({ user_id: pilot.id, name: "Autopilot campaign", status: "active" }).select("id").single();
              camp = created;
            }
            if (!camp) continue;
            const { count: freshCount } = await supabase.from("leads").select("id", { count: "exact", head: true })
              .eq("campaign_id", camp.id).eq("status", "new");
            if ((freshCount ?? 0) < 15 && pilot.autopilot_country && pilot.autopilot_niche) {
              const iso = COUNTRY_ISO[String(pilot.autopilot_country).toLowerCase().trim()] ??
                String(pilot.autopilot_country || "").toUpperCase().slice(0, 2);
              if (iso && iso.length === 2) {
                const niche = nicheFor(String(pilot.autopilot_niche));
                const found = await searchDirectory(niche, iso, 25 - Math.min(15, freshCount ?? 0));
                const existing = new Set(
                  (await supabase.from("leads").select("email").eq("user_id", pilot.id)).data?.map((l: { email: string }) => String(l.email || "").toLowerCase()) ?? []
                );
                const rows = found
                  .filter((l: { email?: string }) => l.email && !existing.has(String(l.email).toLowerCase()))
                  .map((l: { name?: string; email?: string; company?: string; job_title?: string; city?: string; category?: string; place_id?: string; source?: string }) => ({
                    user_id: pilot.id, campaign_id: camp!.id, name: l.name ?? null,
                    email: String(l.email).trim(),
                    normalized_email: String(l.email).trim().toLowerCase(),
                    company: l.company ?? null, job_title: l.job_title ?? null,
                    country: pilot.autopilot_country, status: "new",
                    category: l.category ?? null, place_id: l.place_id ?? null, lead_source: l.source ?? "openstreetmap",
                  }));
                if (rows.length > 0) {
                  const { error: insertError } = await supabase.from("leads").insert(rows);
                  if (!insertError) {
                    await insertAudit(supabase, { user_id: pilot.id, campaign_id: camp.id, event: "lead.imported", payload: { count: rows.length, source: "autopilot" } });
                  }
                }
              }
            }
            await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-campaign`, {
              method: "POST",
              headers: {
                "x-cron-secret": Deno.env.get("CRON_SECRET") ?? "",
                apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
                Authorization: `Bearer ${Deno.env.get("SUPABASE_ANON_KEY") ?? ""}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ campaign_id: camp.id, user_id: pilot.id }),
            });
          } catch (pilotErr) {
            console.error("[inbox] pilot failed:", pilotErr instanceof Error ? pilotErr.message : pilotErr);
          }
        }
      } catch (apErr) {
        console.error("[inbox] autopilot pass failed:", apErr instanceof Error ? apErr.message : apErr);
      }
    }

    // =====================================================================
    // CONVERSATION MODE — multi-turn threads under policy control
    // =====================================================================
    try {
      // One row per lead: only the latest outbound row is the canonical thread
      // state. Older rows must never trigger duplicate alerts, drafts or sends.
      const { data: threadRows } = await supabase
        .from("emails_sent")
        .select("id, lead_id, user_id, campaign_id, subject, sent_at, ai_draft, ai_turns, last_lead_msg_at, last_ai_msg_at, ai_paused, replied, reply_sentiment, lead:leads(id, email, name, company, job_title, country, unsubscribed, status, conv_mode, lifecycle)")
        .not("lead_id", "is", null)
        .order("sent_at", { ascending: false })
        .limit(120);
      const seenThreadLeads = new Set<string>();
      const threads = (threadRows ?? []).filter((t) => {
        const lid = String(t.lead_id ?? (Array.isArray(t.lead) ? t.lead[0]?.id : (t.lead as { id?: string } | null)?.id) ?? "");
        if (!lid || seenThreadLeads.has(lid)) return false;
        seenThreadLeads.add(lid);
        return true;
      });

      const convUserIds = [...new Set(threads.map((t) => t.user_id))];
      const { data: convProfiles } = convUserIds.length
        ? await supabase.from("profiles").select("*").in("id", convUserIds)
        : { data: [] };
      const convProfileMap = Object.fromEntries((convProfiles ?? []).map((p) => [p.id, p]));
      const convCampIds = [...new Set((threads ?? []).map((t) => t.campaign_id).filter(Boolean))];
      const { data: convCamps } = convCampIds.length
        ? await supabase.from("campaigns").select("id, autopilot, status").in("id", convCampIds)
        : { data: [] };
      const convCampMap = Object.fromEntries((convCamps ?? []).map((c: { id: string; autopilot: boolean; status: string }) => [c.id, c]));
      const convTokenMap = await fetchTokenMap(supabase, convUserIds);
      const handledMsgs = new Set<string>();

      for (const t of threads ?? []) {
        try {
          const lead = Array.isArray(t.lead) ? t.lead[0] : t.lead;
          const profile = convProfileMap[t.user_id];
          const rt = convTokenMap[t.user_id];
          if (!lead?.email || lead.unsubscribed || !profile || !rt) continue;
          if (["UNSUBSCRIBED", "BOUNCED", "SUPPRESSED", "HUMAN_TAKEOVER"].includes(lead.lifecycle ?? "") || lead.status === "unsubscribed") continue;
          // Latest row for the lead is paused or already at the hard scan
          // ceiling → leave this conversation untouched.
          if (t.ai_paused || (t.ai_turns ?? 0) >= MAX_TURN_BUDGET_CEILING) continue;

          const cfg = await configFor(supabase, t.user_id, t.campaign_id ?? null);
          // Turn budget already spent → this thread is deliberately left untouched
          // (matches pre-0b behavior where over-budget threads were never scanned).
          if ((t.ai_turns ?? 0) >= cfg.turn_budget) continue;
          const styleHint = await styleHintFor(supabase, t.user_id, t.campaign_id ?? null);
          const replyStyle = await replyStyleFor(supabase, t.campaign_id ?? null, lead.id);

          const tok = await getAccessToken(supabase, t.user_id);
          if (!tok) continue;
          const sRes = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(`from:${lead.email} in:anywhere`)}&maxResults=3`,
            { headers: { Authorization: `Bearer ${tok.accessToken}` } }
          );
          if (!sRes.ok) continue;
          const hits = ((await sRes.json()).messages ?? []) as Array<{ id: string; threadId?: string }>;
          if (hits.length === 0) continue;

          // Global message-id dedupe: a message already classified (or an
          // earlier turn's canonical event) is never repriced, re-alerted or
          // re-audited.
          const { data: alreadyTurnCls } = await supabase
            .from("ai_classifications")
            .select("id")
            .eq("user_id", t.user_id)
            .eq("message_id", hits[0].id)
            .maybeSingle();
          if (alreadyTurnCls) continue;

          // Owner manually answered after our last AI turn? Human takes over for good.
          // A takeover may only be triggered by a sent message that is TRULY the
          // owner's: our own AI reply/follow-up shares the same to:<lead> in Sent,
          // so a date-only match silently parks every thread we reply to (probe
          // audits #408/#413). We therefore confirm the newest hit (a) is not one
          // of our own outbound ids AND (b) was stamped strictly after our last AI
          // send — a human cannot reply within 1s of our own draft landing.
          if (t.last_ai_msg_at) {
            const lastAiMs = new Date(t.last_ai_msg_at).getTime();
            const oRes = await fetch(
              `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(`to:${lead.email} is:sent after:${Math.floor(lastAiMs / 1000) + 1}`)}&maxResults=1`,
              { headers: { Authorization: `Bearer ${tok.accessToken}` } }
            );
            if (oRes.ok) {
              const candidate = ((await oRes.json()).messages ?? [])[0] as { id?: string } | undefined;
              if (candidate?.id) {
                const { ids: ownIds, unavailable: ownIdsUnavailable } = await ownOutboundMessageIds(supabase, t.user_id, lead.id);
                if (!ownIds.has(candidate.id)) {
                  try {
                    const gRes = await fetch(
                      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${candidate.id}?format=metadata`,
                      { headers: { Authorization: `Bearer ${tok.accessToken}` } }
                    );
                    if (gRes.ok) {
                      const meta = (await gRes.json()) as { internalDate?: string };
                      const sentAtMs = Number(meta.internalDate ?? 0);
                      if (sentAtMs > lastAiMs) {
                        await supabase.from("emails_sent").update({ ai_paused: true }).eq("id", t.id);
                        await supabase.from("leads").update({ conv_mode: "HUMAN", lifecycle: nextLifecycle(lead.lifecycle ?? "", "human.takeover") }).eq("id", lead.id);
                        await supabase.from("owner_alerts").insert({ user_id: t.user_id, lead_id: lead.id, kind: "takeover", title: `🤝 You took over: ${lead.name ?? lead.email}`, body: "AI stood down — the thread is yours.", priority: "normal" });
                        await insertAudit(supabase, { user_id: t.user_id, campaign_id: t.campaign_id, lead_id: lead.id, event: "human.takeover", payload: { trigger: "owner_replied_manually", gmail_message_id: candidate.id, ...(ownIdsUnavailable ? { own_ids_unavailable: true } : {}) } });
                        continue;
                      }
                    }
                  } catch { /* metadata read failed => skip takeover this scan */ }
                }
              }
            }
          }

          const mRes = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${hits[0].id}?format=full`,
            { headers: { Authorization: `Bearer ${tok.accessToken}` } }
          );
          if (!mRes.ok) continue;
          const msg = await mRes.json();
          const msgDateMs = Number(msg.internalDate ?? Date.now());
          if (msgDateMs <= new Date(t.last_lead_msg_at ?? t.sent_at).getTime()) continue;
          if (handledMsgs.has(`${lead.email}:${hits[0].id}`)) continue;
          handledMsgs.add(`${lead.email}:${hits[0].id}`);

          const msgIso = new Date(msgDateMs).toISOString();
          const theirWords = stripQuoted(extractGmailBody(msg.payload)).slice(0, 900);
          if (!theirWords.trim()) {
            await supabase.from("emails_sent").update({ last_lead_msg_at: msgIso }).eq("id", t.id);
            continue;
          }
          const msgHeaders = (msg.payload?.headers ?? []) as Array<{ name?: string; value?: string }>;
          const subj = msgHeaders.find((h) => String(h.name ?? "").toLowerCase() === "subject")?.value ?? "";
          const replyArabic = hasArabicText(theirWords, subj);
          const deterministicOptOut =
            isPlainOptOutReply(theirWords) ||
            looksLikeArabicOptOut(subj, theirWords);
          const isAutoresponder =
            !deterministicOptOut &&
            detectAutoresponder({ headers: msgHeaders, subject: subj, body: theirWords });

          // ---- LOOP GUARD 2: rolling AI-reply budget per lead (24h) ----
          const { count: aiLast24 } = await supabase.from("audit_events").select("id", { count: "exact", head: true })
            .eq("user_id", t.user_id).eq("lead_id", lead.id).eq("event", "ai.reply_sent")
            .gte("created_at", new Date(Date.now() - 86400000).toISOString());
          if ((aiLast24 ?? 0) >= cfg.max_ai_replies_per_lead_24h) {
            await supabase.from("emails_sent").update({ ai_paused: true, last_lead_msg_at: new Date(msgDateMs).toISOString() }).eq("id", t.id);
            await supabase.from("leads").update({ conv_mode: "PAUSED" }).eq("id", lead.id);
            await supabase.from("owner_alerts").insert({ user_id: t.user_id, lead_id: lead.id, kind: "review", title: `🔁 Reply loop stopped: ${lead.name ?? lead.email}`, body: `AI already replied ${aiLast24}× in 24h — thread paused for review.`, priority: "high" });
            await insertAudit(supabase, { user_id: t.user_id, campaign_id: t.campaign_id, lead_id: lead.id, event: "loop.stopped", payload: { kind: "reply_budget", count: aiLast24 } });
            continue;
          }

          // ---- LOOP GUARD 3: echo/quoted-text failure — they mirrored our last AI send back
          const normEcho = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 100);
          if (t.ai_draft && normEcho(theirWords).startsWith(normEcho(String(t.ai_draft)).slice(0, 60))) {
            await supabase.from("emails_sent").update({ last_lead_msg_at: new Date(msgDateMs).toISOString() }).eq("id", t.id);
            continue;
          }

          // ---- DURABLE MEMORY (Stage 8): summarize the new window ----
          // Auto-replies are not conversation turns: never spend a model call
          // or store them as thread memory.
          if (!isAutoresponder && (hits[0].threadId ?? msg.threadId) && groqKeys().length > 0) {
            await summarizeThreadMemory(
              supabase,
              { userId: t.user_id, campaignId: t.campaign_id, leadId: lead.id, plan: profile ? effectivePlan(profile) : null },
              (tid, tk) => gmailThreadMessages(tid, tk, profile.gmail_email || profile.email),
              { token: tok.accessToken, threadId: hits[0].threadId ?? msg.threadId ?? null, senderEmail: profile.gmail_email || profile.email, groqChat },
            ).catch(() => null);
          }

          // Structured classification of THIS turn
          let cls: Classification;
          if (isAutoresponder) {
            // Deterministic out-of-office detection: never spend an AI turn.
            cls = autoresponderClassification();
          } else {
            cls = parseClassification("", `${subj}\n${theirWords}`);
            if (groqKeys().length > 0) {
              try {
                const threadWindow = await fetchThreadHistory(tok, hits[0].threadId ?? msg.threadId ?? null, lead.email, profile.gmail_email || profile.email, 3);
                const threadCtx = threadWindow
                  ? `\n\nEarlier in this thread (read this before classifying — a short reply like "yes" or "no" usually answers a question asked earlier):\n${sanitizeForPrompt(threadWindow, 1300)}`
                  : "";
                const memCtx = await memoryContextFor(supabase, lead.id);
                const memCtxBlock = memCtx ? `\n\nKnown facts about this lead (from memory):\n${memCtx}` : "";
                const raw = await gatedChat(supabase, {
                  userId: t.user_id, campaignId: t.campaign_id, leadId: lead.id,
                  kind: "classify", plan: profile ? effectivePlan(profile) : null, fn: "inbox-agent",
                }, [
                  { role: "system", content: classificationSystemPrompt() },
                  { role: "user", content: `Subject: ${sanitizeForPrompt(subj, 150)}\nMessage: ${sanitizeForPrompt(theirWords, 800)}${threadCtx}${memCtxBlock}` },
                ], { maxTokens: 320, temperature: 0 });
                if (raw) cls = parseClassification(raw, `${subj}\n${theirWords}`);
              } catch (ce) { groqFail = groqFail || String(ce).slice(0, 160); }
            }
            // Arabic opt-out and a plain "no" are deterministic stops, not
            // dependent on model mood.
            if (deterministicOptOut) cls.unsubscribe = true;
            cls = normalizeClassification(cls, false);
            // CONFIDENCE FLOOR: same rule as the first-reply path — an ambiguous
            // or low-confidence reply is still the AI's job unless the model itself
            // flagged a genuine commitment. Ambiguity must never park a live thread.
            if (cls.intent !== "autoresponder" && (!cls.confidence || cls.confidence < cfg.confidence_floor)) {
              if (!cls.requires_human) {
                if (cls.sentiment === "NOT_INTERESTED") {
                  cls.sentiment = "MAYBE";
                  cls.interested = true;
                }
              }
            }
          }

          // Insert the classification FIRST. Duplicate or failed insert means no
          // state writes (no pointer advance, alert, audit or AI turn).
          const { error: clsErr } = await supabase.from("ai_classifications").insert({
            user_id: t.user_id, lead_id: lead.id, message_id: hits[0].id,
            ...classificationColumns(cls),
            raw: { subject: subj.slice(0, 150), snip: theirWords.slice(0, 150) },
          });
          if (clsErr) {
            if (!isDuplicateKeyError(clsErr)) {
              console.error("[inbox] conversation classification failed:", clsErr.message);
              groqFail = groqFail || String(clsErr.message ?? "").slice(0, 160);
            }
            continue;
          }

          // Automatic out-of-office reply inside an ongoing thread: non-human.
          // Never mark replied, advance lifecycle, burn a turn or hand off.
          // Pointer + one informational alert + one audit, gated on insert.
          if (cls.intent === "autoresponder" && !cls.unsubscribe) {
            autoresponders++;
            await supabase.from("emails_sent").update({ last_lead_msg_at: msgIso }).eq("id", t.id);
            await insertAudit(supabase, { user_id: t.user_id, campaign_id: t.campaign_id, lead_id: lead.id, event: "ai.classified", payload: { intent: cls.intent, sentiment: cls.sentiment, confidence: cls.confidence, source: "conversation_autoresponder", cfg: cfgAudit(cfg) } });
            if (profile.notify_replies !== false) {
              await supabase.from("owner_alerts").insert({
                user_id: t.user_id, lead_id: lead.id, kind: "review",
                title: `🤖 Autoresponder detected: ${lead.name ?? lead.email}`,
                body: (subj || theirWords).slice(0, 200), priority: "normal",
              });
            }
            continue;
          }
          await insertAudit(supabase, { user_id: t.user_id, campaign_id: t.campaign_id, lead_id: lead.id, event: "ai.classified", payload: { intent: cls.intent, sentiment: cls.sentiment, source: "conversation_turn", cfg: cfgAudit(cfg) } });

          const campInfo = convCampMap[t.campaign_id];
          const decision = decide(cls, {
            conv_mode: lead.conv_mode ?? "AI_AUTOPILOT",
            campaign_autopilot: !!campInfo?.autopilot && campInfo?.status === "active",
            ai_turns: t.ai_turns ?? 0,
            max_turns: cfg.turn_budget,
            lead_status: lead.status ?? "",
            unsubscribed: !!lead.unsubscribed,
          });

          switch (decision.action) {
            case "SUPPRESS": {
              unsubscribes++;
              await suppressLead(supabase, t.user_id, t.campaign_id, lead, "unsubscribe_requested");
              break;
            }
            case "NOTIFY_OWNER_BOOKING": {
              bookings++;
              await supabase.from("leads").update({ lifecycle: nextLifecycle(lead.lifecycle ?? "REPLIED", "booking.detected") }).eq("id", lead.id);
              await supabase.from("email_threads").upsert({
                user_id: t.user_id, lead_id: lead.id, gmail_thread_id: hits[0].threadId ?? null,
                last_message_id: hits[0].id, high_priority: true, updated_at: new Date().toISOString(),
              }, { onConflict: "user_id,lead_id" });
              await supabase.from("owner_alerts").insert({ user_id: t.user_id, lead_id: lead.id, kind: "booking", title: `🔥 HOT: ${lead.name ?? lead.email} wants to book!`, body: `They said: "${theirWords.slice(0, 150)}"${profile.website_url ? "\nAI answered with your site link — thread stays on autopilot." : ""}`, priority: "high" });
              await insertAudit(supabase, { user_id: t.user_id, campaign_id: t.campaign_id, lead_id: lead.id, event: "booking.detected", payload: {} });

              if (!profile.website_url) {
                // No self-serve destination — park the thread; the human must close.
                await supabase.from("emails_sent").update({ ai_paused: true, last_lead_msg_at: new Date(msgDateMs).toISOString() }).eq("id", t.id);
                await supabase.from("leads").update({ conv_mode: "AI_OVERRIDDEN" }).eq("id", lead.id);
              } else {
                // Self-serve funnel: AI answers and points to the owner's site; thread stays alive.
                try {
const siteKnowledge = await fetchSiteKnowledge(profile.website_url);
                  const convHistoryB = await fetchThreadHistory(tok, hits[0].threadId ?? null, lead.email, profile.gmail_email || profile.email);
                   const bReply = await gatedChat(supabase, {
                    userId: t.user_id, campaignId: t.campaign_id, leadId: lead.id,
                    kind: "reply_draft", plan: profile ? effectivePlan(profile) : null, fn: "inbox-agent",
                  }, [{
                    role: "user",
                    content: `${buildBIContext(profile, { sharePhone: true })}A lead just replied asking how to get started / book a meeting.
Lead: ${sanitizeForPrompt(lead.name ?? lead.email, 80)}
Their newest message: "${sanitizeForPrompt(theirWords, 600)}"
Conversation so far (do not repeat any link, offer or CTA already there):
"${sanitizeForPrompt(convHistoryB, 1800)}"
What we offer: ${sanitizeForPrompt(profile.offer ?? "our services")}${siteKnowledge ? `
COMPANY KNOWLEDGE BASE (factual only — never invent anything beyond it): "${sanitizeForPrompt(siteKnowledge, 1400)}"` : ""}
Your site — direct them there to get started: ${sanitizeForPrompt(profile.website_url, 200)}

Write a short warm reply (2-3 sentences) on behalf of ${sanitizeForPrompt(profile.name ?? "the sender", 60)} that answers them and clearly points them to the site link above as the next step. If the site link or booking link already appears in the conversation above, do NOT paste it again — refer to it as already shared. If they asked about PRICE/PRICING/COST: answer using the company knowledge base; if pricing is not in the knowledge base, say so honestly and point them to the site above to see pricing — never invent an amount, and never defer to a human. Sign off as "Best regards". Return only the reply text.${REPLY_CONTINUITY_RULES}${replyArabic ? ARABIC_REPLY_RULE : ""}`,
                  }], { maxTokens: 400, temperature: 0.8 });
                  if (bReply?.trim()) {
                    const newTurnsB = (t.ai_turns ?? 0) + 1;
                    // Enforce turn limit — don't send if budget exhausted
                    if (newTurnsB > cfg.turn_budget) {
                      await supabase.from("emails_sent").update({ ai_paused: true, last_lead_msg_at: new Date(msgDateMs).toISOString() }).eq("id", t.id);
                      await supabase.from("leads").update({ conv_mode: "PAUSED" }).eq("id", lead.id);
                      await supabase.from("owner_alerts").insert({ user_id: t.user_id, lead_id: lead.id, kind: "handoff", title: `🤝 Handoff: ${lead.name ?? lead.email}`, body: `${cfg.turn_budget} AI turns used.`, priority: "high" });
                    } else {
                      const ids = await sendGmailRaw(tok.accessToken, buildRawEmail(
                        lead.email,
                        subj.startsWith("Re:") ? subj : `Re: ${subj}`,
                        `${bReply.trim()}\n\n--\n${replyArabic ? ARABIC_UNSUB_FOOTER : "Reply UNSUBSCRIBE anytime to opt out."}`,
                        profile.gmail_email || profile.email,
                        `${SITE}/unsubscribe?l=${lead.id}&t=${await signToken(lead.id)}`
                      )).catch(() => null);
                      if (ids) {
                        aiRepliesSent++;
                        await supabase.from("emails_sent").update({ autoreplied: true, ai_draft: bReply.trim(), gmail_thread_id: ids.threadId, ai_turns: newTurnsB, last_ai_msg_at: new Date().toISOString() }).eq("id", t.id);
                        await insertAudit(supabase, { user_id: t.user_id, campaign_id: t.campaign_id, lead_id: lead.id, event: "ai.reply_sent", payload: { kind: "booking_self_serve", turn: newTurnsB } });
                        if (newTurnsB >= cfg.turn_budget) {
                          await supabase.from("emails_sent").update({ ai_paused: true }).eq("id", t.id);
                          await supabase.from("leads").update({ conv_mode: "PAUSED" }).eq("id", lead.id);
                          await supabase.from("owner_alerts").insert({ user_id: t.user_id, lead_id: lead.id, kind: "handoff", title: `🤝 Handoff: ${lead.name ?? lead.email}`, body: `${cfg.turn_budget} AI turns used.`, priority: "high" });
                        }
                      }
                    }
                  }
                } catch (_be2) { /* alert already sent — owner can still close manually */ }
                await supabase.from("emails_sent").update({ last_lead_msg_at: new Date(msgDateMs).toISOString() }).eq("id", t.id);
              }
              break;
            }
            case "HANDOFF_TO_HUMAN": {
              handoffs++;
              const newTurns = (t.ai_turns ?? 0);
              const phone = String(profile.phone ?? "").trim();
              if (cls.requires_human && phone) {
                // Escalation with the owner's direct number: reply NOW so the
                // lead isn't left hanging, then stop. No owner alert here — the
                // lead now calls/messages the number directly (avoids alert spam).
                let esc: string | null = "";
                try {
                  const convHist = await fetchThreadHistory(tok, hits[0].threadId ?? null, lead.email, profile.gmail_email || profile.email);
                  esc = (await gatedChat(supabase, {
                    userId: t.user_id, campaignId: t.campaign_id, leadId: lead.id,
                    kind: "escalate", plan: profile ? effectivePlan(profile) : null, fn: "inbox-agent",
                  }, [{
                    role: "user",
                    content: `${buildBIContext(profile, { sharePhone: true })}A lead in an ongoing email conversation has asked something that needs the owner (${sanitizeForPrompt(profile.name ?? "the owner", 40)}) to answer personally — it should not be answered by automation.
Lead: ${sanitizeForPrompt(lead.name ?? lead.email, 80)} (${sanitizeForPrompt(lead.job_title, 80) || "professional"}) at ${sanitizeForPrompt(lead.company, 120)}.
Their newest message: "${sanitizeForPrompt(theirWords, 700)}"
Conversation so far (do not repeat anything already shared):
"${sanitizeForPrompt(convHist, 2000)}"
The owner's direct phone number (share it exactly once, as a real number): ${sanitizeForPrompt(phone, 40)}
Write a short (2-3 sentence) reply: (1) thank them / acknowledge their point, (2) honestly say you'll get them the exact details personally, (3) give the phone number once and suggest they call or send a quick text. Never mention an AI assistant, never invent facts, never repeat links. Sign off as "Best regards". Return only the reply text.${REPLY_CONTINUITY_RULES}${replyArabic ? ARABIC_REPLY_RULE : ""}`,
                  }], { maxTokens: 400, temperature: 0.7 }));
                } catch (ee) {
                  groqFail = groqFail || String(ee).slice(0, 160);
                }
                if (esc?.trim()) {
                  const ids = await sendGmailRaw(tok.accessToken, buildRawEmail(
                    lead.email,
                    subj.startsWith("Re:") ? subj : `Re: ${subj}`,
                    `${esc.trim()}\n\n--\n${replyArabic ? ARABIC_UNSUB_FOOTER : "Reply UNSUBSCRIBE anytime to opt out."}`,
                    profile.gmail_email || profile.email,
                    `${SITE}/unsubscribe?l=${lead.id}&t=${await signToken(lead.id)}`
                  )).catch(() => null);
                  if (ids) {
                    aiRepliesSent++;
                    await supabase.from("emails_sent").update({
                      ai_paused: true, autoreplied: true, ai_draft: esc.trim(),
                      ai_turns: newTurns + 1, last_ai_msg_at: new Date().toISOString(),
                      last_lead_msg_at: new Date(msgDateMs).toISOString(), gmail_thread_id: ids.threadId,
                    }).eq("id", t.id);
                    await supabase.from("leads").update({ conv_mode: "PAUSED" }).eq("id", lead.id);
                    await insertAudit(supabase, { user_id: t.user_id, campaign_id: t.campaign_id, lead_id: lead.id, event: "ai.reply_sent", payload: { kind: "phone_handoff", turn: newTurns + 1 } });
                    await insertAudit(supabase, { user_id: t.user_id, campaign_id: t.campaign_id, lead_id: lead.id, event: "agent.handoff", payload: { reason: "requires_human", escalated_with_phone: true, cfg: cfgAudit(cfg) } });
                    break;
                  }
                }
                // Generation or send failed — park quietly; the owner dashboard still shows the thread.
                await supabase.from("emails_sent").update({ ai_paused: true, last_lead_msg_at: new Date(msgDateMs).toISOString() }).eq("id", t.id);
                await supabase.from("leads").update({ conv_mode: "PAUSED" }).eq("id", lead.id);
                await insertAudit(supabase, { user_id: t.user_id, campaign_id: t.campaign_id, lead_id: lead.id, event: "agent.handoff", payload: { reason: "requires_human", escalated_with_phone: false, cfg: cfgAudit(cfg) } });
                break;
              }
              await supabase.from("emails_sent").update({ ai_paused: true, last_lead_msg_at: new Date(msgDateMs).toISOString() }).eq("id", t.id);
              await supabase.from("leads").update({ conv_mode: "PAUSED" }).eq("id", lead.id);
              await supabase.from("owner_alerts").insert({ user_id: t.user_id, lead_id: lead.id, kind: "handoff", title: `🤝 Handoff: ${lead.name ?? lead.email}`, body: decision.action === "HANDOFF_TO_HUMAN" && cls.requires_human ? "They need a human answer." : "Turn budget used.", priority: "high" });
              await insertAudit(supabase, { user_id: t.user_id, campaign_id: t.campaign_id, lead_id: lead.id, event: "agent.handoff", payload: { reason: cls.requires_human ? "requires_human" : "turn_budget", cfg: cfgAudit(cfg) } });
              break;
            }
            case "AUTO_REPLY": {
              let aiReply: string | null = null;
              try {
                const siteKnowledge = profile.website_url ? await fetchSiteKnowledge(profile.website_url) : "";
                const convIntentGuide = cls.intent === "objection"
                  ? "They raised an OBJECTION, pushed back, or sound annoyed by something earlier in the thread. FIRST genuinely acknowledge their point, then answer their real concern with 1-2 concrete facts from the knowledge base. Do NOT pitch, re-offer a call/booking, or repeat anything already said. If they seem done, close warmly and invite them to reach out anytime."
                  : cls.intent === "unclear"
                  ? "Their message was UNCLEAR or too short to read intent from — but they are still engaged, and silence loses the deal. If it reads positive or appreciative, THANK them warmly, reflect back what they said, and invite the next step with ONE easy question. If it reads negative, respond calmly and invite them to tell you more. Never say you did not understand or ask them to repeat themselves."
                  : t.ai_turns > 0 ? "You have already exchanged messages — keep full continuity with the transcript below; do not reintroduce yourself, restate the offer, or repeat any link/CTA already shared." : "";
                const threadHistory = await fetchThreadHistory(tok, hits[0].threadId ?? null, lead.email, profile.gmail_email || profile.email);
                aiReply = await gatedChat(supabase, {
                  userId: t.user_id, campaignId: t.campaign_id, leadId: lead.id,
                  kind: "reply_draft", plan: profile ? effectivePlan(profile) : null, fn: "inbox-agent",
                }, [{
                  role: "user",
                  content: `${buildBIContext(profile, { sharePhone: true })}Ongoing email conversation with a lead.
Lead: ${sanitizeForPrompt(lead.name ?? lead.email, 80)} (${sanitizeForPrompt(lead.job_title, 80) || "professional"}) at ${sanitizeForPrompt(lead.company, 120)}${lead.country ? `, ${sanitizeForPrompt(lead.country, 40)}` : ""}.
Their newest message: "${sanitizeForPrompt(theirWords, 900)}"
Thread topic: ${sanitizeForPrompt(t.subject ?? "our services", 100)}
Conversation so far (your messages + theirs — DO NOT repeat any offer, booking link, website link or CTA that appears here):
"${sanitizeForPrompt(threadHistory, 2500)}"
You originally offered: ${sanitizeForPrompt(profile.offer ?? "our services")}${siteKnowledge ? `
COMPANY KNOWLEDGE BASE (from your website — answer questions factually from this; never invent anything not written here or above):
"${sanitizeForPrompt(siteKnowledge, 1600)}"` : ""}${profile.booking_link ? `
Booking-link policy: your link was already shared earlier in this thread. Do NOT paste it again unless they explicitly ask for it or say they can't find it — refer to it as "the link I sent earlier".` : ""}
${convIntentGuide}

Write a short (2-4 sentence) human reply on behalf of ${sanitizeForPrompt(profile.name ?? "the sender", 60)}. Match their energy and length.${replyPolicySuffix(cfg.reply_policy)}${replyStyleSuffix(styleHint?.hint ?? "")} ${replyStyle.directive} Answer whatever they asked directly and factually using the knowledge base when available — when they ask what we do or how it works, briefly state 1-2 concrete capabilities from the knowledge base in your own words before pointing them onward; never invent pricing or facts; if something isn't covered there${profile.website_url ? `, point them to ${sanitizeForPrompt(profile.website_url, 120)}` : ", keep it honest and brief — never guess"}. If they asked about PRICE/PRICING/COST, answer with the amount when it appears in the knowledge base above; if no amount appears, ${profile.website_url ? "say the price is on the site" : "explain you'd rather get them the exact details on a quick call"} — never invent an amount. Do NOT push a call or booking${profile.website_url ? " — answer fully from the knowledge base and stop" : " unless they explicitly ask to talk"}. Ask at most one question. Sign off as "Best regards". Return only the reply text.${REPLY_CONTINUITY_RULES}${replyArabic ? ARABIC_REPLY_RULE : ""}`,
                }], { maxTokens: 500, temperature: 0.9 });
              } catch (ge) {
                groqFail = groqFail || String(ge).slice(0, 160);
              }
              if (aiReply?.trim()) {
                const ids = await sendGmailRaw(tok.accessToken, buildRawEmail(
                  lead.email,
                  subj.startsWith("Re:") ? subj : `Re: ${subj}`,
                  `${aiReply.trim()}\n\n--\n${replyArabic ? ARABIC_UNSUB_FOOTER : "Reply UNSUBSCRIBE anytime to opt out."}`,
                  profile.gmail_email || profile.email,
                    `${SITE}/unsubscribe?l=${lead.id}&t=${await signToken(lead.id)}`
                  )).catch(() => null);
                  if (ids) {
                  aiRepliesSent++;
                  const newTurns = (t.ai_turns ?? 0) + 1;
                  await supabase.from("emails_sent").update({
                    ai_turns: newTurns,
                    last_ai_msg_at: new Date().toISOString(),
                    last_lead_msg_at: new Date(msgDateMs).toISOString(),
                    autoreplied: true,
                    ai_draft: aiReply.trim(),
                    gmail_thread_id: ids.threadId,
                    reply_style: replyStyle.key,
                  }).eq("id", t.id);
                  await supabase.from("email_threads").upsert({
                    user_id: t.user_id, lead_id: lead.id, gmail_thread_id: ids.threadId ?? null,
                    last_message_id: hits[0].id, turn_count: newTurns, high_priority: false, updated_at: new Date().toISOString(),
                  }, { onConflict: "user_id,lead_id" });
                  await insertAudit(supabase, { user_id: t.user_id, campaign_id: t.campaign_id, lead_id: lead.id, event: "ai.reply_sent", payload: { gmail_message_id: ids.id, turn: newTurns, ...(styleHint ? { style_hint: styleHint.hint.slice(0, 180) } : {}) }, ...(styleHint ? { decision_id: crypto.randomUUID(), model_version: `campaign_learning/v${styleHint.version}`, strategy_ref: strategyRef(String(t.campaign_id), styleHint.version) } : {}) });
                  if (newTurns >= cfg.turn_budget) {
                    await supabase.from("emails_sent").update({ ai_paused: true }).eq("id", t.id);
                    await supabase.from("leads").update({ conv_mode: "PAUSED" }).eq("id", lead.id);
                    await supabase.from("owner_alerts").insert({ user_id: t.user_id, lead_id: lead.id, kind: "handoff", title: `🤝 Handoff: ${lead.name ?? lead.email}`, body: `${cfg.turn_budget} AI turns used.`, priority: "high" });
                  }
                }
              } else {
                await supabase.from("emails_sent").update({ last_lead_msg_at: new Date(msgDateMs).toISOString() }).eq("id", t.id);
              }
              break;
            }
            default: {
              await supabase.from("emails_sent").update({ last_lead_msg_at: new Date(msgDateMs).toISOString() }).eq("id", t.id);
            }
          }

        } catch (convErr) {
          console.error("[inbox] conversation turn failed:", convErr instanceof Error ? convErr.message : convErr);
        }
      }
    } catch (cmErr) {
      console.error("[inbox] conversation mode failed:", cmErr instanceof Error ? cmErr.message : cmErr);
    }

    return json({ ok: true, repliesFound, autoresponders, unsubscribes, bookings, aiRepliesSent, handoffs, groqFail: groqFail || undefined });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }

  async function suppressLead(
    db: ReturnType<typeof createClient<any>>,
    userId: string,
    campaignId: string | null,
    lead: Record<string, any>,
    reason: string
  ): Promise<void> {
    await db.from("leads").update({ unsubscribed: true, status: "unsubscribed", lifecycle: "UNSUBSCRIBED", conv_mode: "PAUSED" }).eq("id", lead.id);
    await db.from("suppressions").upsert({
      user_id: userId, lead_id: lead.id, email: String(lead.email).toLowerCase(),
      reason: "unsubscribed", source: "reply_scan",
    }, { onConflict: "user_id,email" });
    await db.from("send_queue").update({ status: "cancelled", last_error: "unsubscribed", updated_at: new Date().toISOString() })
      .eq("lead_id", lead.id).in("status", ["pending", "claimed"]);
    await insertAudit(db, { user_id: userId, campaign_id: campaignId, lead_id: lead.id, event: "lead.suppressed", payload: { reason } });
  }

});
