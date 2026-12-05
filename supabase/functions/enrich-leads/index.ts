// enrich-leads — fill in a lead's published email, and the person behind it,
// from the business's own website.
//
// On-demand rather than cron: the CSV importer calls this with the ids it just
// inserted, and the Contacts page calls it for leads that are still missing an
// address. It uses the same polite crawler as live search, so a CSV of company
// websites becomes usable without a second tool.
//
// Rules that keep this honest:
//   * only the caller's own leads are ever read or written;
//   * an existing address is never overwritten — the user's data wins;
//   * a shared inbox is stored but flagged (`email_is_role`), because the
//     sender skips those and the UI must be able to say so;
//   * a name is only written when the page made the link unambiguous;
//   * a site that yielded nothing is not crawled again for 30 days. Without
//     that, every click would re-hammer the same contact-form-only sites.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  enrichWebsiteEmails,
  pickBestEmail,
  type EnrichedEmail,
} from "../_shared/website-email-enrichment.ts";
import { verifyEmail } from "../_shared/email-verifier.ts";
import { insertAudit } from "../_shared/audit.ts";

const MAX_LEADS = 20;
const CONCURRENCY = 4;
const TIME_BUDGET_MS = 100_000;
// A single account cannot use this as a free crawling service for the web.
const DAILY_CRAWL_LIMIT = 300;
const RECHECK_DAYS = 30;
// Crawling these finds nothing: the address would belong to the platform.
const SKIP_HOSTS = new Set([
  "facebook.com", "fb.com", "instagram.com", "linkedin.com", "twitter.com",
  "x.com", "youtube.com", "tiktok.com", "pinterest.com", "yelp.com",
  "google.com", "goo.gl", "bit.ly", "linktr.ee", "wa.me", "whatsapp.com",
]);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function getAuthedUserId(req: Request): Promise<string> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) throw new Error("Not authenticated");
  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  const { data, error } = await admin.auth.getUser(authHeader.replace("Bearer ", ""));
  if (error || !data.user) throw new Error("Invalid or expired session");
  return data.user.id;
}

/** `acme.com/about` -> `https://acme.com`. Returns null for anything unusable. */
function normalizeWebsite(raw: string | null): string | null {
  const value = String(raw ?? "").trim();
  if (!value || value.length > 300) return null;
  // An address in the website column must not be read as a URL with userinfo.
  if (/[\s@]/.test(value)) return null;
  let withScheme = value;
  if (!/^https?:\/\//i.test(withScheme)) withScheme = `https://${withScheme.replace(/^\/+/, "")}`;
  try {
    const url = new URL(withScheme);
    if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(url.hostname)) return null;
    if (SKIP_HOSTS.has(url.hostname.replace(/^www\./, "").toLowerCase())) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function hostOf(origin: string): string {
  return new URL(origin).hostname.replace(/^www\./, "").toLowerCase();
}

/** Small worker pool: N leads at a time, never more. */
async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

type LeadRow = {
  id: string;
  name: string | null;
  company: string | null;
  website: string | null;
  email: string | null;
};

type Outcome = {
  id: string;
  email: string | null;
  name: string | null;
  status: "filled" | "named" | "no_email" | "role_inbox" | "duplicate" | "skipped" | "failed";
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const started = Date.now();
  try {
    const body = await req.json().catch(() => ({}));
    const db = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );

    // Same ops escape hatch as find-leads: a trusted cron/ops call can name the
    // user it acts for, so a background job need not mint a user session.
    const cronSecret = Deno.env.get("CRON_SECRET");
    let userId: string;
    if (cronSecret && req.headers.get("x-cron-secret") === cronSecret && typeof body?.user_id === "string") {
      const { data: validUser } = await db.from("profiles").select("id").eq("id", body.user_id).maybeSingle();
      if (!validUser) return json({ error: "unknown_user", message: "Invalid user_id" }, 400);
      userId = body.user_id;
    } else {
      userId = await getAuthedUserId(req);
    }

    const requestedIds: string[] = Array.isArray(body?.lead_ids)
      ? body.lead_ids.filter((id: unknown) => typeof id === "string").slice(0, MAX_LEADS)
      : [];
    const explicit = requestedIds.length > 0;

    const todayIso = new Date(new Date().setUTCHours(0, 0, 0, 0)).toISOString();
    const { count: usedToday } = await db
      .from("audit_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("event", "lead.enriched")
      .gte("created_at", todayIso);
    if ((usedToday ?? 0) >= DAILY_CRAWL_LIMIT) {
      return json({
        error: "daily_limit",
        message: `Website lookup is capped at ${DAILY_CRAWL_LIMIT} leads a day. It resets at midnight UTC.`,
      }, 429);
    }

    // Which leads were already attempted recently? The audit trail is the only
    // record we keep of a crawl that found nothing, so it doubles as the retry
    // gate — no extra column, no silent infinite loop.
    const recheckIso = new Date(Date.now() - RECHECK_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const { data: attempts } = await db
      .from("audit_events")
      .select("lead_id")
      .eq("user_id", userId)
      .eq("event", "lead.enriched")
      .gte("created_at", recheckIso)
      .limit(2000);
    const attempted = new Set<string>(
      (attempts ?? []).map((a: { lead_id: string | null }) => a.lead_id).filter(Boolean) as string[],
    );

    // The queue is "ids I just imported" or "every lead of mine still missing
    // an address". The cap is a time limit, not a plan limit.
    let query = db
      .from("leads")
      .select("id, name, company, website, email")
      .eq("user_id", userId);
    query = explicit
      ? query.in("id", requestedIds)
      : query.is("email", null).not("website", "is", null).neq("website", "")
        .order("created_at", { ascending: false })
        .limit(MAX_LEADS + attempted.size);

    const { data: rows, error: readErr } = await query;
    if (readErr) return json({ error: "read_failed", message: readErr.message }, 500);

    const leads = ((rows ?? []) as LeadRow[])
      .filter((l) => !l.email && normalizeWebsite(l.website))
      .filter((l) => explicit || !attempted.has(l.id))
      .slice(0, MAX_LEADS);

    if (leads.length === 0) {
      return json({ checked: 0, filled: 0, named: 0, role_inboxes: 0, remaining: 0, results: [] });
    }

    // One crawl per domain: a CSV from a directory often contains three leads
    // from the same agency, and crawling it three times is rude and slow.
    const crawlCache = new Map<string, Promise<EnrichedEmail[]>>();
    const crawlFor = (origin: string) => {
      const key = hostOf(origin);
      let pending = crawlCache.get(key);
      if (!pending) {
        pending = enrichWebsiteEmails(origin).then((r) => r.emails).catch(() => []);
        crawlCache.set(key, pending);
      }
      return pending;
    };

    const outcomes = await mapPool(leads, CONCURRENCY, async (lead): Promise<Outcome> => {
      if (Date.now() - started > TIME_BUDGET_MS) {
        return { id: lead.id, email: null, name: null, status: "skipped" };
      }
      const origin = normalizeWebsite(lead.website);
      if (!origin) return { id: lead.id, email: null, name: null, status: "skipped" };

      try {
        const emails = await crawlFor(origin);
        const best = pickBestEmail(emails);
        if (!best) {
          await recordAttempt(db, userId, lead.id, origin, { found: false, why: "no email published" });
          return { id: lead.id, email: null, name: null, status: "no_email" };
        }

        const verification = await verifyEmail(best.email, hostOf(origin));
        if (verification.status === "invalid") {
          await recordAttempt(db, userId, lead.id, origin, {
            found: false,
            why: verification.reason,
            rejected: best.email,
          });
          return { id: lead.id, email: null, name: null, status: "no_email" };
        }

        // The person, when the page named one. The business stays in `company`,
        // because `name` is what the greeting uses.
        const patch: Record<string, unknown> = {
          email: best.email,
          normalized_email: best.email.toLowerCase(),
          email_status: verification.status,
          email_confidence: verification.confidence,
          email_is_role: verification.is_role,
          email_is_disposable: verification.is_disposable,
          email_verification_reason: verification.reason,
          email_source: best.source_type === "mailto" ? "website-mailto" : "website-text",
          email_source_url: best.source_url,
        };
        if (best.person_name) {
          patch.name = best.person_name;
          patch.company = lead.company || lead.name;
        }

        const { error: updErr } = await db
          .from("leads")
          .update(patch)
          .eq("id", lead.id)
          .eq("user_id", userId);

        if (updErr) {
          // 23505 = another lead on this account already owns that address.
          if (updErr.code === "23505") {
            await recordAttempt(db, userId, lead.id, origin, { found: false, why: "duplicate address" });
            return { id: lead.id, email: null, name: null, status: "duplicate" };
          }
          console.error("[enrich-leads] update failed:", updErr.message);
          return { id: lead.id, email: null, name: null, status: "failed" };
        }

        await recordAttempt(db, userId, lead.id, origin, {
          found: true,
          email: best.email,
          named: !!best.person_name,
          role: verification.is_role,
          source: best.source_type,
        });

        return {
          id: lead.id,
          email: best.email,
          name: best.person_name,
          status: best.person_name ? "named" : verification.is_role ? "role_inbox" : "filled",
        };
      } catch (err) {
        console.error("[enrich-leads] lead failed:", err instanceof Error ? err.message : err);
        return { id: lead.id, email: null, name: null, status: "failed" };
      }
    });

    const filled = outcomes.filter((o) => o.status === "filled" || o.status === "named").length;
    const named = outcomes.filter((o) => o.status === "named").length;
    const role = outcomes.filter((o) => o.status === "role_inbox").length;

    // "Still missing" must shrink after a click, or the button looks broken.
    // Count the ones nobody has tried yet, not every email-less lead.
    const { data: missingRows } = await db
      .from("leads")
      .select("id")
      .eq("user_id", userId)
      .is("email", null)
      .not("website", "is", null)
      .neq("website", "")
      .limit(2000);
    const attemptedNow = new Set(outcomes.map((o) => o.id));
    const remaining = (missingRows ?? []).filter(
      (r: { id: string }) => !attempted.has(r.id) && !attemptedNow.has(r.id),
    ).length;

    return json({
      checked: leads.length,
      filled,
      named,
      role_inboxes: role,
      remaining,
      results: outcomes,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lookup failed";
    const status = message.includes("authenticated") || message.includes("session") ? 401 : 500;
    return json({ error: "enrich_failed", message }, status);
  }
});

/** One audit row per attempt: what we tried, and what came back. */
async function recordAttempt(
  db: Parameters<typeof insertAudit>[0],
  userId: string,
  leadId: string,
  website: string,
  result: Record<string, unknown>,
) {
  await insertAudit(db, {
    user_id: userId,
    lead_id: leadId,
    event: "lead.enriched",
    payload: { website, ...result },
  });
}
