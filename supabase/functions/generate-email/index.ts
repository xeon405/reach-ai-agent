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
import { buildColdEmailPrompt, toneInstruction } from "../_shared/cold-email-prompt.ts";
import { buildBIContext } from "../_shared/business-context.ts";
import { coldEmailProfile, inferNicheForLead } from "../_shared/niche.ts";
import {
  coldEmailOffer,
  finalizeColdEmailBody,
  isOutshipAiProfile,
  profileCtaLink,
  profileEmailOffer,
  profileEmailPoints,
  profileEmailSenderName,
  profileEmailSignature,
  separateGreetingLine,
} from "../_shared/cold-email-style.ts";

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

    const body = await req.json();
    const { leadId, yourCompany, yourOffer } = body;
    const rawLeadName = typeof body.leadName === "string" ? body.leadName.trim() : "";
    // Older preview clients sent the placeholder "there" when a lead had no
    // contact name. Treat it as no name so the greeting is "Hi X team," and no
    // fact is created for a person called "There".
    const leadName = rawLeadName.toLowerCase() === "there" ? "" : rawLeadName;
    const leadCompany = typeof body.leadCompany === "string" ? body.leadCompany.trim() : "";
    if (!leadName && !leadCompany) {
      throw new Error("leadCompany is required");
    }
    // A blank company still needs a recipient phrase for the prompt/facts; the
    // person's name is the only other identifier we were given.
    const leadCompanyForPrompt = leadCompany || leadName;
    // A title is optional: only a real contact has one. A business lead is
    // addressed as "the team at X", not as a title or an industry phrase.
    const jobTitle = typeof body.leadJobTitle === "string" ? body.leadJobTitle.trim() : "";
    if (groqKeys().length === 0) throw new Error("No GROQ API keys configured");

    // Sender identity: real name/signature so the AI never signs "[Your Name]"
    const { data: prof } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .single();
    const senderName = sanitizeForPrompt(profileEmailSenderName(prof as Record<string, unknown> | null), 60);
    const ctaLink = profileCtaLink(prof as Record<string, unknown> | null);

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
        .select("category, city, address, country, rating, website, phone, email, email_status, email_is_role, campaign_id")
        .eq("id", leadId)
        .eq("user_id", userId)
        .maybeSingle();
      leadRow = (lead ?? {}) as Record<string, unknown>;
    }
    const leadEmail = typeof leadRow.email === "string"
      ? leadRow.email.trim()
      : (typeof body.leadEmail === "string" ? body.leadEmail.trim() : "");

    // Campaign niche, tone and target audience. Preview used to ignore the
    // campaign entirely, so the copy could not match the campaign the email
    // would actually be sent from.
    let campaign: Record<string, unknown> | null = null;
    if (typeof leadRow.campaign_id === "string" && leadRow.campaign_id) {
      const { data: camp } = await supabase
        .from("campaigns")
        .select("name, target_icp, tone")
        .eq("id", leadRow.campaign_id)
        .eq("user_id", userId)
        .maybeSingle();
      campaign = (camp ?? null) as Record<string, unknown> | null;
    }

    // Same rule as the worker that actually sends: Arabic name/company, an
    // Arabic-country lead, or an Arabic sender identity. Preview and Send must
    // agree, or a Riyadh lead previews in English and arrives in Arabic.
    const arabic = detectLeadLanguage(
      { name: leadName, company: leadCompanyForPrompt, country: leadRow.country },
      prof,
    ) === "ar";

    const leadCategory = typeof leadRow.category === "string" ? leadRow.category : null;
    const leadCity = typeof leadRow.city === "string" ? leadRow.city : null;

    // Same inference the sender uses: lead signals first, then the campaign's
    // name/target ICP, then the owner's chosen autopilot niche.
    const niche = inferNicheForLead({
      lead: leadRow,
      campaign,
      profile: prof as Record<string, unknown> | null,
      fallbackLead: {
        name: leadName,
        company: leadCompanyForPrompt,
        jobTitle,
      },
    });

    // Settings is the source of truth for the sender's business facts. The
    // saved offer wins when present; a preview-only offer is only a fallback
    // for a tenant whose Settings offer is still blank. OutshipAi-owned
    // profiles fall back to the canonical brand offer, never to stale input.
    const savedOffer = profileEmailOffer(prof as Record<string, unknown> | null, arabic);
    const offerText = typeof prof?.offer === "string" && prof.offer.trim()
      ? savedOffer
      : isOutshipAiProfile(prof as Record<string, unknown> | null)
        ? savedOffer
        : coldEmailOffer(yourOffer ?? savedOffer);
    const points = profileEmailPoints(prof as Record<string, unknown> | null, arabic);

    // The only business input to the writer. Name, company and job title come
    // from the caller; the rest from the lead row. Page-level facts are added
    // later, once the lead has a fetched page.
    const facts = factsFromLead(leadRow, {
      listingUrl: listingUrl(leadName || leadCompanyForPrompt, leadRow.address ?? leadCity),
      extra: [
        ...(leadName ? [{ kind: "name" as const, value: leadName, source: "you" as const }] : []),
        { kind: "company" as const, value: leadCompanyForPrompt, source: "you" as const },
        ...(jobTitle ? [{ kind: "job_title" as const, value: jobTitle, source: "you" as const }] : []),
        { kind: "offer" as const, value: offerText, source: "you" as const },
      ],
    });

    const openerDirective = pickOpenerDirective(`${sanitizeForPrompt(leadName, 80)}-${sanitizeForPrompt(leadCompanyForPrompt, 120)}`, {
      hasLeadFacts: Boolean(leadCategory && leadCity),
    });

    // The same business context the sender uses. Preview used to omit it, so
    // the draft shown was less personalised than the email that actually went
    // out — the one thing Preview must never do. The saved "ideal customer" and
    // any conflicting "chosen niche" are omitted: the lead's own niche wins.
    const biCtx = buildBIContext(
      coldEmailProfile(prof as Record<string, unknown> | null, niche),
      { forColdEmail: true },
    );
    // The same prompt the sender uses. Preview and Send must ask the model the
    // same question, or the draft shown is not the email that goes out.
    const writerPrompt = buildColdEmailPrompt({
      facts,
      senderName: senderName || `${sanitizeForPrompt(yourCompany ?? prof?.company ?? "the team", 120)} team`,
      leadName,
      leadCompany: leadCompanyForPrompt,
      leadJobTitle: jobTitle,
      leadEmail,
      offer: offerText,
      biContext: biCtx,
      tone: toneInstruction(String(campaign?.tone ?? "")),
      sellingPoints: points,
      // Settings voice is used for every profile, including OutshipAi's own;
      // buildColdEmailPrompt scrubs stale discovery claims from it.
      voice: sanitizeForPrompt(prof?.email_voice ?? "", 600) || undefined,
      niche,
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
      anchors: [leadName, leadCompanyForPrompt, leadCity ?? "", leadCategory ?? ""]
        .map((v) => String(v ?? "").trim())
        .filter((v) => v.length >= 4),
      greeting: recipientGreeting(leadName, leadCompanyForPrompt, arabic, leadEmail),
      points,
    });

    const fallback = outcome.empty
      ? fallbackEmail({
        senderName: senderName || `${sanitizeForPrompt(yourCompany ?? prof?.company ?? "the team", 120)} team`,
        lead: { name: leadName, company: leadCompanyForPrompt, email: leadEmail },
        offer: offerText,
        points,
        arabic,
        niche,
      })
      : null;

    // Finalize exactly like the sending layer: greeting on its own line, plain
    // signature + AI disclosure + optional address + plain-text opt-out last.
    // Preview must show the email that will actually leave.
    const rawBody = fallback ? fallback.body : outcome.content;
    const signature = profileEmailSignature(prof as Record<string, unknown> | null, arabic);
    const finalizedBody = finalizeColdEmailBody({
      body: separateGreetingLine(rawBody, arabic),
      signature,
      arabic,
      senderAddress: Deno.env.get("SENDER_ADDRESS") ?? "",
      ctaLink,
    });
    // A valid natural model subject wins; otherwise a clean niche subject.
    // A person's name is never used as the company.
    const subject = sanitizeSubject(
      fallback ? fallback.subject : (parseWriterJson(raw)?.subject ?? ""),
      offerText,
      leadCompany,
      arabic,
      niche.subjectIdeas,
      [leadName, leadCompany].filter(Boolean),
    );

    return json({
      content: finalizedBody,
      // The subject the sender would use, so Preview does not invent one.
      subject,
      fallback_used: Boolean(fallback),
      arabic,
      niche: niche.key,
      niche_label: niche.label,
      claims: outcome.claims,
      facts: outcome.facts,
      blocked: outcome.blocked,
      empty: outcome.empty,
    });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});
