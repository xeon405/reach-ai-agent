import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { groqChat, groqKeys, sanitizeForPrompt } from "../_shared/groq.ts";
import { detectLeadLanguage, pickOpenerDirective } from "../_shared/ai-lib.ts";
import {
  factsFromLead,
  guardDraft,
  listingUrl,
  parseWriterJson,
  recipientGreeting,
} from "../_shared/fact-writer.ts";
import { fallbackEmail, sanitizeSubject } from "../_shared/fallback-email.ts";
import { buildColdEmailPrompt } from "../_shared/cold-email-prompt.ts";
import { buildBIContext, sellingPoints } from "../_shared/business-context.ts";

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
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );
  const { data, error } = await admin.auth.getUser(authHeader.replace("Bearer ", ""));
  if (error || !data.user) throw new Error("Invalid or expired session");
  return data.user.id;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );
    const userId = await getAuthedUserId(req);

    // M2: atomic daily AI quota (default cap 200/day, env-overridable)
    const cap = Number(Deno.env.get("AI_DAILY_CAP") ?? 200);
    const { data: allowed, error: quotaError } = await supabase.rpc("consume_ai_quota", {
      uid: userId,
      cap,
    });
    if (quotaError) throw new Error(quotaError.message);
    if (!allowed) {
      return json({ error: "Daily AI limit reached. Try again tomorrow or upgrade your plan." }, 429);
    }

    const { leadId, leadName, leadCompany, leadJobTitle, yourCompany, yourOffer } = await req.json();
    if (!leadName || !leadCompany) {
      throw new Error("leadName and leadCompany are required");
    }
    // A title is optional: only a real contact has one. A business lead is
    // addressed as "the team at X", not as a title or an industry phrase.
    const jobTitle = typeof leadJobTitle === "string" ? leadJobTitle.trim() : "";
    if (groqKeys().length === 0) throw new Error("No GROQ API keys configured");

    // Sender identity: real name/signature so the AI never signs "[Your Name]"
    const { data: prof } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .single();
    const senderName = sanitizeForPrompt(prof?.name ?? "", 60);
    const senderSig = sanitizeForPrompt(prof?.signature ?? "", 200);
    const bookingLink = sanitizeForPrompt(prof?.booking_link ?? "", 300);

    // Real, verified lead facts so the writer personalises from data instead of
    // inventing it. Scoped to the caller's own leads: leadId is client-supplied,
    // and this client is service-role, so without user_id another tenant's lead
    // would be readable. The id only ever enriches the prompt -- it can never
    // widen what the caller may see, because the name/company/title the email is
    // written from are still the ones the caller supplied.
    let leadRow: Record<string, unknown> = {};
    if (typeof leadId === "string" && leadId) {
      const { data: lead } = await supabase
        .from("leads")
        .select("category, city, address, country, rating, website, phone, email_status, email_is_role")
        .eq("id", leadId)
        .eq("user_id", userId)
        .maybeSingle();
      leadRow = (lead ?? {}) as Record<string, unknown>;
    }

    // Same rule as the worker that actually sends: Arabic name/company, an
    // Arabic-country lead, or an Arabic sender identity. Preview and Send must
    // agree, or a Riyadh lead previews in English and arrives in Arabic.
    const arabic = detectLeadLanguage(
      { name: leadName, company: leadCompany, country: leadRow.country },
      prof,
    ) === "ar";

    const leadCategory = typeof leadRow.category === "string" ? leadRow.category : null;
    const leadCity = typeof leadRow.city === "string" ? leadRow.city : null;

    // The only business input to the writer. Name, company and job title come
    // from the caller; the rest from the lead row. Page-level facts are added
    // later, once the lead has a fetched page.
    const facts = factsFromLead(leadRow, {
      listingUrl: listingUrl(leadName, leadRow.address ?? leadCity),
      extra: [
        { kind: "name", value: leadName, source: "you" },
        { kind: "company", value: leadCompany, source: "you" },
        ...(jobTitle ? [{ kind: "job_title" as const, value: jobTitle, source: "you" as const }] : []),
        { kind: "offer", value: yourOffer ?? "our service", source: "you" },
      ],
    });

    const openerDirective = pickOpenerDirective(`${sanitizeForPrompt(leadName, 80)}-${sanitizeForPrompt(leadCompany, 120)}`, {
      hasLeadFacts: Boolean(leadCategory && leadCity),
    });

    // The same business context the sender uses. Preview used to omit it, so
    // the draft shown was less personalised than the email that actually went
    // out — the one thing Preview must never do.
    const biCtx = buildBIContext(prof ?? {}, { forColdEmail: true });
    const points = sellingPoints(prof?.selling_points);

    // The same prompt the sender uses. Preview and Send must ask the model the
    // same question, or the draft shown is not the email that goes out.
    const writerPrompt = buildColdEmailPrompt({
      facts,
      senderName: senderName || `${sanitizeForPrompt(yourCompany ?? prof?.company ?? "the team", 120)} team`,
      leadName,
      leadCompany,
      leadJobTitle: jobTitle,
      offer: yourOffer ?? prof?.offer ?? "our service",
      biContext: biCtx,
      sellingPoints: points,
      voice: sanitizeForPrompt(prof?.email_voice ?? "", 600) || undefined,
      arabic,
      openerDirective,
    });

    const raw = await groqChat([{ role: "user", content: writerPrompt }], {
      maxTokens: 800,
      json: true,
      context: { fn: "generate-email", kind: "gen_email", user_id: userId },
    });

    // Parse, then enforce. A sentence that asserts something checkable about
    // this business must cite a fact; the pitch and the ask do not. A draft
    // that survives as a fragment is replaced with the same fixed template the
    // sender uses, so Preview shows what would actually go out.
    const outcome = guardDraft(raw, facts, {
      lenient: true,
      anchors: [leadName, leadCompany, leadCity ?? "", leadCategory ?? ""]
        .map((v) => String(v ?? "").trim())
        .filter((v) => v.length >= 4),
      greeting: recipientGreeting(leadName, leadCompany),
      signOff: arabic
        ? `مع التحية،\n${senderName || "OutshipAi"}`
        : `Best regards,\n${senderName || "OutshipAi"}`,
      points,
    });

    const fallback = outcome.empty
      ? fallbackEmail({
        senderName: senderName || `${sanitizeForPrompt(yourCompany ?? prof?.company ?? "the team", 120)} team`,
        lead: { name: leadName, company: leadCompany },
        offer: sanitizeForPrompt(yourOffer ?? "our service", 200),
        arabic,
      })
      : null;

    return json({
      content: fallback ? fallback.body : outcome.content,
      // The subject the sender would use, so Preview does not invent one.
      subject: fallback
        ? fallback.subject
        : sanitizeSubject(parseWriterJson(raw)?.subject ?? "", yourOffer ?? "our service", leadCompany, arabic),
      fallback_used: Boolean(fallback),
      arabic,
      claims: outcome.claims,
      facts: outcome.facts,
      blocked: outcome.blocked,
      empty: outcome.empty,
    });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});
