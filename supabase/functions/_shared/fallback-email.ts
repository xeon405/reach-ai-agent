// ============================================================
// FALLBACK EMAIL — the deterministic cold email used when the writer's
// output cannot be sent: no verified facts, no parseable draft, or a draft
// that survived enforcement as a fragment.
//
// It follows the same plain, honest structure as the writer prompt: short
// lowercase subject, greeting, one niche pain sentence, what we do plus the
// finished free sample, flat monthly price on reply with no number.
// The plain-text signature/disclosure/opt-out are appended by
// finalizeColdEmailBody, exactly as they are for an AI-written email.
//
// Pure TS. No network, no LLM, no ledger.
// ============================================================

import { sanitizeForPrompt } from "./groq.ts";
import { recipientGreeting } from "./fact-writer.ts";
import { type NicheGuidance } from "./niche.ts";
import {
  FREE_SAMPLE_AR,
  FREE_SAMPLE_EN,
  coldEmailOffer,
  normalizeColdSubject,
} from "./cold-email-style.ts";

/** Deterministic, plain 2-4 word lowercase subject from the niche angles (or a
 *  safe generic set). Never hypes, never includes "free"/"AI"/"quick question",
 *  and never names the company or person. */
export function pickFallbackSubject(
  offer: string,
  company: string,
  nicheIdeas: string[] = [],
  arabic = false,
): string {
  return normalizeColdSubject("", {
    arabic,
    nicheIdeas,
    seed: `${company || ""}|${offer || ""}`,
    avoid: [company],
  });
}

/** Arabic-curated fallback subject — always Arabic, 2-4 plain words. */
export function arabicFallbackSubject(company: string, nicheIdeas: string[] = []): string {
  return normalizeColdSubject("", {
    arabic: true,
    nicheIdeas,
    seed: company || "subject",
    avoid: [company],
  });
}

/** Makes any AI-produced subject fit the owner's rules: 2-4 plain lowercase
 *  words, no hype/free/AI/quick-question, no company name; falls back to a
 *  curated niche subject when it can't be salvaged. */
export function sanitizeSubject(
  subject: string,
  offer = "our services",
  company = "your company",
  arabic = false,
  nicheIdeas: string[] = [],
  avoidNames: string[] = [],
): string {
  return normalizeColdSubject(subject, {
    arabic,
    nicheIdeas,
    seed: `${company || ""}|${offer || ""}`,
    avoid: [company, ...avoidNames].filter(Boolean),
  });
}

const ARABIC_PAINS: Record<string, string> = {
  healthcare_staffing:
    "وكالات التوظيف الصغيرة في الرعاية الصحية تقضي يومها في مطاردة العيادات بدلاً من إتمام التعاقدات.",
  staffing_recruiting:
    "فرق التوظيف الصغيرة تقضي وقتها في البحث عن العملاء بدلاً من إغلاق الوظائف.",
  marketing_agency:
    "أصحاب وكالات التسويق يتركون تطوير أعمالهم الجديدة لآخر الليل لأن النهار مخصص للعملاء.",
  consulting:
    "المستشارون المستقلون يقضون ساعات في البحث عن العملاء بدلاً من خدمة من يدفعون لهم.",
  legal:
    "مكاتب المحاماة الصغيرة تعتمد على الإحالات وتفقد فرص العملاء الجدد بصمت.",
  accounting_finance:
    "مكاتب المحاسبة تنشغل بمواسم الإقرارات ولا يبقى لها وقت للتواصل مع العملاء المحتملين.",
  real_estate:
    "الوكلاء العقاريون يطاردون الاستفسارات المتكررة بدلاً من متابعة المشترين الجادين.",
  saas_tech:
    "فرق البرمجيات الصغيرة تجذب التجارب المجانية ثم تفقدها قبل أن تتحول إلى اشتراكات.",
  healthcare_provider:
    "عيادات الرعاية الصحية تفقد استفسارات المرضى في الفجوة بين أول رسالة وحجز الموعد.",
  construction_trades:
    "المقاولون يرسلون عروض الأسعار ثم ينسون متابعتها في زحام العمل اليومي.",
  ecommerce_retail:
    "المتاجر الصغيرة تعتمد على العملاء العائدين لكنها لا تجد وقتاً للتواصل معهم بانتظام.",
  education_training:
    "مراكز التدريب تستقبل استفسارات كثيرة ثم تتوقف متابعتها قبل التسجيل.",
  manufacturing_industrial:
    "المصانع الصغيرة تعتمد على العلاقات القديمة وتفقد طلبات عروض الأسعار الجديدة بصمت.",
  hospitality_events:
    "فرق الضيافة والفعاليات تنشغل بالحجوزات الحالية وتترك استفسارات المجموعات بلا متابعة.",
  general:
    "أصحاب الأعمال يبقون غارقين في عمل العملاء ولا يجدون وقتاً للتواصل المنتظم مع عملاء جدد.",
};

const ARABIC_DEFAULT_OFFER =
  "كتابة وإرسال رسائل البريد البارد من بريدك في Gmail مع متابعات قصيرة";

function arabicPain(niche: NicheGuidance | null | undefined): string {
  const key = niche?.key ?? "general";
  return ARABIC_PAINS[key] ?? ARABIC_PAINS.general;
}

/** The fixed template. `openerKey` is null on purpose: the template uses no
 *  attention angle, and claiming one would corrupt the opener statistics with
 *  rows no model ever saw. */
export function fallbackEmail(args: {
  senderName: string;
  lead: Record<string, unknown>;
  offer: string;
  arabic?: boolean;
  /** When known, opens with one honest pain angle for the lead's niche. */
  niche?: NicheGuidance | null;
}): { subject: string; body: string; openerKey: null } {
  const company = sanitizeForPrompt(args.lead.company ?? args.lead.category ?? "", 120);
  const greeting = recipientGreeting(args.lead.name, args.lead.company, Boolean(args.arabic));
  const offer = sanitizeForPrompt(coldEmailOffer(args.offer), 220).replace(/[.\s]+$/, "");
  const ideas = args.niche?.subjectIdeas ?? [];
  const subject = args.arabic
    ? arabicFallbackSubject(company, ideas)
    : pickFallbackSubject(offer, company, ideas);
  const pain = args.arabic
    ? arabicPain(args.niche)
    : sanitizeForPrompt(args.niche?.pains?.[0] ?? "", 240) ||
      "Most owners stay buried in client work and never get to steady outreach.";
  const arabicOffer = /[\u0600-\u06FF]/.test(offer) ? offer : ARABIC_DEFAULT_OFFER;

  const body = args.arabic
    ? `${greeting}

${pain}

ما نقوم به: ${arabicOffer}. رد بكلمة "عينة" وسأرسل لك ${FREE_SAMPLE_AR} — لترى جودة الكتابة قبل الدفع.

إن كان ذلك مفيداً، سأرسل لك السعر الشهري الثابت للقيام بذلك كل أسبوع؛ بلا عقد طويل وبلا أي إحراج.`
    : `${greeting}

${pain}

What we do: ${offer}. Reply "sample" and I'll send ${FREE_SAMPLE_EN} — so you can judge the writing before paying anything.

If it's useful, I'll send the flat monthly price to handle it every week; no long contract, and no hard feelings either way.`;

  return { subject, body, openerKey: null };
}
