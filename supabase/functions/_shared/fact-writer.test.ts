// The email writer's two failure modes, locked down.
//
// On 2026-12-06 the first three US leads each received a one-line email. The
// writer had produced a real draft, then `guardDraft` deleted the pitch and the
// ask because they cite no fact about the prospect — they are about us. What
// survived was a single sentence stating the company's own city back at it.
// The fourth email on the account opened mid-sentence because the whole draft
// was rejected and the fixed template pasted the offer in bare.
//
// Run: deno run supabase/functions/_shared/fact-writer.test.ts
import { type Fact, enforceClaims, restatesProspect } from "./fact-layer.ts";
import {
  ensureGreetingLine,
  factsFromLead,
  guardDraft,
  recipientGreeting,
  replaceGreetingLine,
} from "./fact-writer.ts";
import { buildBIContext, sellingPoints } from "./business-context.ts";
import { buildColdEmailPrompt, scrubVoiceClaims, toneInstruction } from "./cold-email-prompt.ts";
import { fallbackEmail, sanitizeSubject } from "./fallback-email.ts";
import { coldEmailProfile, inferNiche, nichePlaybooks } from "./niche.ts";
import {
  COLD_SUBJECT_MAX_CHARS,
  coldCtaLine,
  coldEmailOffer,
  coldEmailPoints,
  DEFAULT_OFFER,
  finalizeColdEmailBody,
  firstTouchSubject,
  isColdSubject,
  isOutshipAiProfile,
  normalizeColdSubject,
  normalizeCtaLink,
  OPT_OUT_AR,
  OPT_OUT_EN,
  OUTSHIPAI_OFFER,
  OUTSHIPAI_OFFER_AR,
  OUTSHIPAI_POINTS,
  OUTSHIPAI_POINTS_AR,
  OUTSHIPAI_WEBSITE,
  profileCtaLink,
  profileEmailOffer,
  profileEmailPoints,
  profileEmailSenderName,
  profileEmailSignature,
  resolveColdEmailSignature,
  resolveFirstTouchSubject,
  scrubStaleClaims,
  selectCtaLink,
  separateGreetingLine,
  shortFollowUpArc,
} from "./cold-email-style.ts";
import { isOptOutMessage, isPlainOptOutReply } from "./opt-out.ts";

let passed = 0;
const failures: string[] = [];
function eq(actual: unknown, expected: unknown, label: string) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed++;
    console.log(`  ok   ${label}`);
  } else {
    failures.push(`${label}\n       expected ${e}\n       actual   ${a}`);
    console.log(`  FAIL ${label} — expected ${e}, got ${a}`);
  }
}
function ok(cond: boolean, label: string) {
  eq(Boolean(cond), true, label);
}

const facts: Fact[] = factsFromLead({
  name: "Door No. 3",
  company: "Door No. 3",
  city: "Austin",
  category: "Design studio",
});
const anchors = ["Door No. 3", "Austin", "Design studio"];

function writerJson(draft: string, claimSentences: string[]): string {
  return JSON.stringify({
    draft,
    claims: claimSentences.map((sentence) => ({ sentence, fact_ids: ["f1"] })),
  });
}

console.log("guardDraft — the live one-liner");

const fullDraft = [
  "Hi Door No. 3 team,",
  "",
  "Door No. 3 is a design studio in Austin.",
  "We help agencies like yours win more retainer clients with cold email.",
  "Worth a quick look?",
  "",
  "Best regards,",
  "OutshipAi",
].join("\n");

const strict = guardDraft(writerJson(fullDraft, ["Door No. 3 is a design studio in Austin."]), facts);
eq(strict.empty, true, "strict mode no longer ships the pitch-less one-liner");
ok(
  strict.blocked.some((b) => /at least 2/.test(b.reason)),
  "strict mode reports why it refused",
);

const lenient = guardDraft(writerJson(fullDraft, ["Door No. 3 is a design studio in Austin."]), facts, {
  lenient: true,
  anchors,
  greeting: recipientGreeting("Door No. 3", "Door No. 3"),
});
eq(lenient.empty, false, "lenient mode keeps the pitch and the ask");
ok(lenient.content.includes("win more retainer clients"), "the pitch survives");
ok(lenient.content.includes("Worth a quick look?"), "the next-step question survives");
ok(lenient.content.startsWith("Hi Door No. 3 team,"), "the model's own greeting is kept");
eq(lenient.content.includes("Hi Door No. 3 team,\n\nHi Door No. 3 team,"), false, "greeting is not duplicated");

console.log("guardDraft — fragment, wrong city, missing greeting");

const fragment = guardDraft(
  writerJson("Door No. 3 is a design studio in Austin.\n\nBest regards,\nOutshipAi", [
    "Door No. 3 is a design studio in Austin.",
  ]),
  facts,
  { lenient: true, anchors },
);
eq(fragment.empty, true, "one factual line is not an email");
eq(fragment.content, "", "a fragment produces no content");

const wrongCity = guardDraft(
  writerJson(
    [
      "Hi Door No. 3 team,",
      "",
      "Door No. 3 is a design studio in Dallas.",
      "We help agencies like yours win more retainer clients with cold email.",
      "Worth a quick look?",
    ].join("\n"),
    ["Door No. 3 is a design studio in Dallas."],
  ),
  facts,
  { lenient: true, anchors },
);
eq(wrongCity.empty, true, "a city no fact supports is removed, and the rest is a fragment");
ok(
  wrongCity.blocked.some((b) => /Dallas/.test(b.reason)),
  "the unsupported place is reported",
);

const gluedGreeting = guardDraft(
  writerJson(
    [
      "Hi Door No. 3, Door No. 3 is a design studio in Austin.",
      "We help agencies like yours win more retainer clients with cold email.",
      "Worth a quick look?",
      "Best regards,",
      "OutshipAi",
    ].join("\n"),
    ["Door No. 3 is a design studio in Austin."],
  ),
  facts,
  { lenient: true, anchors },
);
eq(gluedGreeting.empty, false, "a greeting glued to the first sentence does not swallow it");
ok(gluedGreeting.content.startsWith("Hi Door No. 3,\n"), "the glued greeting is split onto its own line");
ok(gluedGreeting.content.includes("Door No. 3 is a design studio in Austin."), "the factual half survives");

const noGreeting = guardDraft(
  writerJson(
    [
      "Door No. 3 is a design studio in Austin.",
      "We help agencies like yours win more retainer clients with cold email.",
      "Worth a quick look?",
      "Best regards,",
      "OutshipAi",
    ].join("\n"),
    ["Door No. 3 is a design studio in Austin."],
  ),
  facts,
  { lenient: true, anchors, greeting: "Hi Door No. 3 team," },
);
eq(noGreeting.empty, false, "a draft without a greeting is still usable");
ok(noGreeting.content.startsWith("Hi Door No. 3 team,"), "the greeting is added deterministically");

const unsigned = guardDraft(
  writerJson(
    [
      "Door No. 3 is a design studio in Austin.",
      "We help agencies like yours win more retainer clients with cold email.",
      "Worth a quick look?",
    ].join("\n"),
    ["Door No. 3 is a design studio in Austin."],
  ),
  facts,
  { lenient: true, anchors, greeting: "Hi Door No. 3 team," },
);
ok(!unsigned.content.includes("Best regards"), "guardDraft no longer owns the sign-off");
ok(
  finalizeColdEmailBody({
    body: unsigned.content,
    signature: resolveColdEmailSignature(null, "OutshipAi"),
  }).includes("Best regards,\nOutshipAi"),
  "finalize adds the missing sign-off deterministically",
);

const bare = guardDraft(
  writerJson(
    [
      "Hi,",
      "Door No. 3 is a design studio in Austin.",
      "We help agencies like yours win more retainer clients with cold email.",
      "Worth a quick look?",
      "Best regards,",
      "OutshipAi",
    ].join("\n"),
    ["Door No. 3 is a design studio in Austin."],
  ),
  facts,
  { lenient: true, anchors, greeting: "Hi Door No. 3 team," },
);
eq(bare.empty, false, "a nameless greeting does not sink the draft");
ok(bare.content.startsWith("Hi Door No. 3 team,"), "a nameless greeting is replaced with a named one");
eq(bare.content.match(/^Hi,/m)?.length ?? 0, 0, "the bare greeting is gone");
const doubleSigned = finalizeColdEmailBody({
  body: guardDraft(
    writerJson(
      [
        "Hi Door No. 3 team,",
        "Door No. 3 is a design studio in Austin.",
        "We help agencies like yours win more retainer clients with cold email.",
        "Worth a quick look?",
        "Best regards,",
        "OutshipAi",
      ].join("\n"),
      ["Door No. 3 is a design studio in Austin."],
    ),
    facts,
    { lenient: true, anchors, greeting: "Hi Door No. 3 team," },
  ).content,
  signature: resolveColdEmailSignature(null, "OutshipAi"),
});
eq(
  doubleSigned.match(/Best regards/g)?.length ?? 0,
  1,
  "finalize strips the model's sign-off and adds exactly one",
);

console.log("recipientGreeting");

eq(recipientGreeting("Door No. 3", "Door No. 3"), "Hi Door No. 3 team,", "a business is greeted as a team");
eq(recipientGreeting("mohammed", ""), "Hi Mohammed,", "a person is greeted by first name, capitalised");
eq(recipientGreeting("", ""), "Hi there,", "no name at all still gets a greeting");
eq(recipientGreeting("", "Acme Search", false, "jon@acmesearch.com"), "Hi Jon,", "jon@... becomes Hi Jon,");
eq(recipientGreeting("", "Acme Search", false, "info@acmesearch.com"), "Hi Acme Search team,", "a role inbox never invents a name");
eq(recipientGreeting("Acme Search", "Acme Search", false, "sarah.chen@acmesearch.com"), "Hi Sarah,", "company stored as name still greets the person in the address");
eq(
  recipientGreeting("", "Ally Healthcare Staffing", true),
  "السلام عليكم فريق Ally Healthcare Staffing،",
  "an Arabic business greeting keeps the company in Latin script",
);
eq(recipientGreeting("أحمد", "شركة النور", true), "السلام عليكم أحمد،", "an Arabic person is greeted by first name");

console.log("fallbackEmail — the template that ships when the writer fails");

const cleanOffer = "cold email written and sent from your own Gmail, with automatic follow-ups";
const cleanPoints = [...OUTSHIPAI_POINTS];
const template = fallbackEmail({
  senderName: "OutshipAi",
  lead: { name: "Door No. 3", company: "Door No. 3" },
  offer: cleanOffer,
});
ok(template.body.startsWith("Hi Door No. 3 team,"), "the template opens with a real greeting");
ok(
  template.body.includes(`What we do: ${cleanOffer}.`),
  "the offer is introduced as a sentence, not pasted bare",
);
ok(template.body.split("\n\n")[2]?.startsWith("What we do:"), "the offer paragraph starts with a lead-in");
ok(!template.body.includes("Best regards"), "the fallback leaves the signature to finalize");
ok(!/sample|flat monthly|sample sequence/i.test(template.body), "no legacy free-sample copy survives in the fallback");
ok(!/\$\d/.test(template.body), "no pricing number appears when the owner has no points");
ok(!/https?:\/\/|unsubscribe/i.test(template.body), "no URL or unsubscribe line in the body");

const templateWithPoints = fallbackEmail({
  senderName: "OutshipAi",
  lead: { name: "", company: "Door No. 3", email: "jon@doorno3.com" },
  offer: cleanOffer,
  points: cleanPoints,
});
ok(templateWithPoints.body.startsWith("Hi Jon,"), "the fallback greeting uses a person-shaped lead email");
ok(templateWithPoints.body.includes("Start with 100 emails free — no card needed."), "the fallback carries the owner's free-start fact");
ok(templateWithPoints.body.includes("$37, $79 or $149."), "the fallback carries the owner's exact monthly prices");

const finalized = finalizeColdEmailBody({
  body: separateGreetingLine(template.body, false),
  signature: resolveColdEmailSignature(null, "OutshipAi"),
  senderAddress: "1 Main St, Austin, TX",
  ctaLink: OUTSHIPAI_WEBSITE,
});
ok(finalized.includes("Best regards,\nOutshipAi"), "finalize adds the plain sign-off");
ok((finalized.match(/Best regards/g) ?? []).length === 1, "the signature appears once");
ok(finalized.endsWith(OPT_OUT_EN), "the plain-text opt-out is the last line");
ok(finalized.includes("PS: I use OutshipAi"), "the plain disclosure is present");
ok(finalized.includes("\n1 Main St, Austin, TX\n"), "the postal address sits above the opt-out");
ok(finalized.includes(`Want to take a look? ${OUTSHIPAI_WEBSITE}`), "finalize appends the one CTA link");
ok(!/unsubscribe/i.test(finalized), "no visible unsubscribe URL is injected");

const staleTemplate = fallbackEmail({
  senderName: "OutshipAi",
  lead: { name: "Door No. 3", company: "Door No. 3" },
  offer: "an AI sales agent that finds leads, writes the email and books meetings",
});
ok(!/finds leads/i.test(staleTemplate.body), "a stale discovery offer is scrubbed from the template");
ok(
  staleTemplate.body.includes("What we do: cold email written and sent from your own Gmail"),
  "a scrubbed offer falls back to the honest default",
);

const arabicTemplate = fallbackEmail({
  senderName: "OutshipAi",
  lead: { name: "شركة النور", company: "شركة النور" },
  offer: "كتابة وإرسال رسائل البريد البارد من بريدك في Gmail مع متابعات قصيرة",
  points: [...OUTSHIPAI_POINTS_AR],
  arabic: true,
});
ok(arabicTemplate.body.includes("ما نقوم به:"), "the Arabic template keeps its lead-in");
ok(!arabicTemplate.body.includes('"عينة"'), "the Arabic template no longer asks for a free sample");
ok(arabicTemplate.body.includes("ابدأ بـ 100"), "the Arabic template carries the Arabic free-start point");
ok(arabicTemplate.subject !== template.subject, "an Arabic email gets an Arabic subject");
ok(isColdSubject(arabicTemplate.subject, true), "the Arabic fallback subject follows the 2-6 word rule");
ok(
  finalizeColdEmailBody({
    body: arabicTemplate.body,
    signature: resolveColdEmailSignature(null, "OutshipAi", true),
    arabic: true,
  }).endsWith(OPT_OUT_AR),
  "the Arabic opt-out is the last line",
);

console.log("");
console.log("replaceGreetingLine — the greeting is the first line the recipient reads");

eq(
  replaceGreetingLine("Hi TriTek Staffing,\n\nInc. team,\n\nQuick note about hiring.", "Hi TriTek Staffing team,"),
  "Hi TriTek Staffing team,\n\nQuick note about hiring.",
  "a greeting cut at a company suffix is replaced whole, not patched",
);
eq(
  replaceGreetingLine("Dear Acme Search,\nBody starts here.", "Hi Acme Search team,"),
  "Hi Acme Search team,\n\nBody starts here.",
  "the model's greeting is replaced with the canonical one, on its own line",
);
eq(
  replaceGreetingLine("Hello there — quick question.\n\nBody.", "Hi Acme Search team,"),
  "Hello there — quick question.\n\nBody.",
  "a first line that is a sentence is never rewritten",
);
eq(
  replaceGreetingLine("Hi Acme Search team,\n\nBody.", "Hi Acme Search team,"),
  "Hi Acme Search team,\n\nBody.",
  "an already-correct greeting is left alone",
);

console.log("");
console.log("ensureGreetingLine — follow-ups also get the canonical greeting");

eq(
  ensureGreetingLine("Hi There,\n\nShort note on my earlier email.", "Hi Ally Healthcare Staffing team,"),
  "Hi Ally Healthcare Staffing team,\n\nShort note on my earlier email.",
  "a model-written follow-up greeting is replaced with the canonical one",
);
eq(
  ensureGreetingLine("Short note without a greeting.", "Hi Ally Healthcare Staffing team,"),
  "Hi Ally Healthcare Staffing team,\n\nShort note without a greeting.",
  "a follow-up with no greeting gets the canonical one prepended",
);
eq(
  ensureGreetingLine("مرحباً،\n\nملاحظة قصيرة.", "السلام عليكم فريق النور،"),
  "السلام عليكم فريق النور،\n\nملاحظة قصيرة.",
  "an Arabic follow-up greeting is replaced with the canonical one",
);

console.log("");
console.log("coldEmailProfile — stale saved business context is scrubbed");

const coldProf = coldEmailProfile({
  company: "Acme Consulting",
  business_description:
    "Acme Consulting writes and sends cold email from your Gmail and follows up. You bring the list; it does the writing.",
  problem_solved:
    "Cold outreach dies on the writing and follow-up. Acme follows up on days 3, 10, 21 and 45, and surfaces replies.",
  website_url: "https://acme-consulting.example",
  offer: "an AI that finds leads and writes email",
  selling_points: "Sent from your own Gmail\nUnsubscribe link in every email",
  target_customer: "agencies",
  autopilot_niche: "agencies",
}, null);
eq(
  coldProf.business_description,
  "Acme Consulting writes and sends cold email from your Gmail and follows up.",
  "the false 'you bring the list' sentence is removed from the description",
);
eq(
  coldProf.problem_solved,
  "Cold outreach dies on the writing and follow-up.",
  "the old schedule sentence is removed from the problem statement",
);
eq(coldProf.website_url, null, "the saved website URL never enters a cold-email prompt");
eq(coldProf.target_customer, null, "the saved ideal customer is omitted");
eq(
  coldProf.offer,
  DEFAULT_OFFER,
  "a stale offer falls back to the honest default",
);
eq(coldProf.selling_points, "Sent from your own Gmail", "stale selling points are dropped");
eq(coldProf.autopilot_niche, null, "the saved niche is omitted when not its source");

const outshipProf = coldEmailProfile({
  name: "OutshipAi",
  company: "OutshipAi",
  business_description: "OutshipAi writes cold emails from your Gmail. It finds leads on Google Maps.",
  problem_solved: "Replies get missed. It follows up on days 3, 10, 21 and 45.",
  website_url: "https://out-ship.com",
  offer: "OutshipAi writes personal cold emails and sends them from your own Gmail with automatic follow-ups, and answers replies",
  email_voice: "Short and direct. It finds new customers.",
  signature: "Best regards,\nOutshipAi",
  selling_points: "Start with 100 emails free — no card needed\nMonthly plans: $37, $79 or $149",
}, null);
eq(
  outshipProf.business_description,
  "OutshipAi writes cold emails from your Gmail.",
  "an OutshipAi profile reads its saved Settings description (stale discovery sentence scrubbed)",
);
eq(
  outshipProf.problem_solved,
  "Replies get missed.",
  "an OutshipAi profile reads its saved Settings problem statement (old schedule scrubbed)",
);
eq(
  outshipProf.offer,
  "OutshipAi writes personal cold emails and sends them from your own Gmail with automatic follow-ups, and answers replies",
  "an OutshipAi profile uses the offer saved in Settings",
);
eq(
  outshipProf.selling_points,
  "Start with 100 emails free — no card needed\nMonthly plans: $37, $79 or $149",
  "an OutshipAi profile uses the selling points saved in Settings",
);
eq(outshipProf.website_url, null, "the CTA URL stays out of the prompt");
const outshipStale = coldEmailProfile({
  company: "OutshipAi",
  offer: "an AI that finds leads",
  selling_points: "",
}, null);
eq(outshipStale.offer, OUTSHIPAI_OFFER, "a stale OutshipAi Settings offer falls back to the canonical offer");
eq(outshipStale.selling_points, OUTSHIPAI_POINTS.join("\n"), "blank OutshipAi Settings points fall back to the canonical free-start and monthly points");
eq(
  isOutshipAiProfile({ website_url: "https://out-ship.com" }),
  true,
  "website identifies an OutshipAi-owned profile",
);
eq(
  isOutshipAiProfile({ gmail_email: "outshipai@gmail.com" }),
  true,
  "the OutshipAi Gmail identifies an owned profile",
);
eq(
  isOutshipAiProfile({ name: "Acme Consulting", website_url: "https://acme.example" }),
  false,
  "another tenant is never treated as OutshipAi",
);

console.log("");
console.log("selling points — the owner's pitch, not the model's");

eq(
  sellingPoints("One per line\n\n- second point\n• third point\n"),
  ["One per line", "second point", "third point"],
  "bullets, blank lines and bullets-in-text are all normalised",
);
eq(sellingPoints(null), [], "an empty field is an empty list");
eq(
  sellingPoints("1\n2\n3\n4\n5\n6"),
  ["1", "2", "3", "4", "5"],
  "at most five points are read",
);

const pointsText = "Follow-ups go out on day 3, day 7 and day 14, then stop.";
const oldSchedulePoint = "Four follow-ups: day 3, day 10, day 21 and day 45, then stop.";
const cleanPoint = "Sent from your own Gmail, so replies land in your inbox";
ok(
  buildBIContext({ selling_points: pointsText }, { forColdEmail: true }).includes("Selling points"),
  "the points reach the prompt as a labelled block",
);
ok(
  !buildBIContext({ selling_points: "" }, { forColdEmail: true }).includes("Selling points"),
  "no points means no block, not an empty heading",
);

console.log("");
console.log("owner numbers — declared is allowed, invented is still blocked");

const pointFacts: Fact[] = factsFromLead({
  name: "Acme Search",
  company: "Acme Search",
  city: "Austin",
  category: "Staffing agency",
});
function draftJson(body: string) {
  return JSON.stringify({ subject: "A note", draft: body, claims: [] });
}
const withDays = draftJson(
  "Hi Acme Search team,\n\nHiring work never gets smaller.\n\nWe send and chase, on days 3, 7 and 14.\n\nWorth a look?\n\nBest regards,\nSam",
);
const declared = guardDraft(withDays, pointFacts, {
  lenient: true,
  anchors: ["Acme Search", "Austin"],
  greeting: "Hi Acme Search team,",
  points: [pointsText],
});
ok(
  declared.content.includes("days 3, 7 and 14"),
  "a number the owner wrote in a point survives",
);

const undeclared = guardDraft(withDays, pointFacts, {
  lenient: true,
  anchors: ["Acme Search", "Austin"],
  greeting: "Hi Acme Search team,",
});
ok(
  !undeclared.content.includes("days 3, 7 and 14"),
  "the same number without an owner point is blocked",
);

const invented = draftJson(
  "Hi Acme Search team,\n\nHiring work never gets smaller.\n\nWe book 12 meetings a month for every client.\n\nWe send and chase, on days 3, 7 and 14.\n\nWorth a look?\n\nBest regards,\nSam",
);
const inventedOut = guardDraft(invented, pointFacts, {
  lenient: true,
  anchors: ["Acme Search", "Austin"],
  greeting: "Hi Acme Search team,",
  points: [pointsText],
});
ok(
  !inventedOut.content.includes("12 meetings"),
  "a number the owner never wrote is still blocked",
);
ok(
  inventedOut.content.includes("Hiring work never gets smaller."),
  "and the rest of the email survives the block",
);

const prospectNumber = draftJson(
  "Hi Acme Search team,\n\nAcme Search opened 4 new desks this year.\n\nWe send and chase, on days 3, 7 and 14.\n\nWorth a look?\n\nBest regards,\nSam",
);
const prospectOut = guardDraft(prospectNumber, pointFacts, {
  lenient: true,
  anchors: ["Acme Search", "Austin"],
  greeting: "Hi Acme Search team,",
  points: [pointsText],
});
ok(
  !prospectOut.content.includes("4 new desks"),
  "an owner number attached to the prospect is still blocked",
);

console.log("");
console.log("positioning — discovery language is out of the prompt");

const prompt = buildColdEmailPrompt({
  facts: pointFacts,
  senderName: "Sam",
  leadName: "",
  leadCompany: "Acme Search",
  offer: "cold email written and followed up for you",
  sellingPoints: [cleanPoint, oldSchedulePoint],
});
ok(
  prompt.includes("NEVER say or imply that we find businesses"),
  "the prompt forbids discovery claims",
);
ok(
  !prompt.includes("THE FIRST SENTENCE IS ABOUT THE RECIPIENT"),
  "the rule that produced 'X is based in Chicago' openers is gone",
);
ok(
  prompt.includes("First sentence: THE PAIN"),
  "the opener is now the prospect's pain, not their address",
);
ok(
  prompt.includes(cleanPoint),
  "the owner's points reach the writer prompt",
);
ok(
  !prompt.includes("day 3, day 10, day 21 and day 45"),
  "the old day 3/10/21/45 schedule is scrubbed from owner points",
);
ok(
  prompt.includes("Write a natural, specific subject of 2-6 plain words") &&
    !prompt.includes("cold outbound"),
  "the prompt asks for a natural 2-6 word subject, not a cold outbound suffix",
);
ok(
  prompt.includes("Do NOT add any URL, booking link") && prompt.includes("Want to take a look?"),
  "the prompt leaves the CTA link to the sending layer",
);
ok(!prompt.includes('Reply "sample"'), "the prompt no longer asks for a free-sample reply");
ok(!prompt.includes("flat monthly price"), "the prompt no longer invents a flat monthly price on reply");
ok(
  prompt.includes("ONLY when the owner's points provide it"),
  "free start/pricing is used only from the owner's points",
);
ok(
  prompt.includes("carry every one of those exact numbers") &&
    prompt.includes("Do not omit the monthly prices"),
  "the prompt requires every free-start/pricing number from the owner's points",
);
ok(
  prompt.includes("Needs Human Attention") && prompt.includes("answer replies"),
  "the prompt keeps reply-handling and Needs Human Attention facts from the offer",
);
ok(
  prompt.includes("Never offer lists of contacts, leads, candidates, clinics or buyers"),
  "the prompt explicitly forbids promising lists",
);

const outshipPrompt = buildColdEmailPrompt({
  facts: pointFacts,
  senderName: "OutshipAi",
  leadName: "",
  leadCompany: "Acme Search",
  leadEmail: "jon@acmesearch.com",
  offer: OUTSHIPAI_OFFER,
  sellingPoints: OUTSHIPAI_POINTS,
});
ok(
  outshipPrompt.includes("Hi Jon,"),
  "the prompt greets a person-shaped lead email by first name",
);
ok(
  outshipPrompt.includes(OUTSHIPAI_OFFER),
  "the canonical offer (including reply handling and Needs Human Attention) reaches the prompt",
);
ok(
  outshipPrompt.includes("Start with 100 emails free — no card needed") &&
    outshipPrompt.includes("$37, $79 or $149"),
  "the owner's free-start and monthly price points reach the prompt",
);
ok(
  !outshipPrompt.includes("day 3, day 7 and day 14") && !outshipPrompt.includes("one-time"),
  "stale schedule and one-time pricing wording are absent from the canonical pitch",
);

console.log("");
console.log("niche adaptation — the writer speaks the lead's line of work");

const healthcareNiche = inferNiche({
  company: "Ally Healthcare Staffing",
  website: "https://allyhealthcarestaffing.com",
});
const nichePrompt = buildColdEmailPrompt({
  facts: pointFacts,
  senderName: "Sam",
  leadName: "",
  leadCompany: "Ally Healthcare Staffing",
  offer: "cold email written and followed up for you",
  sellingPoints: [pointsText],
  tone: toneInstruction("direct"),
  niche: healthcareNiche,
  voice: "I keep it short. I'm good at finding the businesses. No fluff.",
});
ok(
  nichePrompt.includes("THIS LEAD'S NICHE"),
  "the lead's niche block reaches the writer prompt",
);
ok(
  nichePrompt.includes("healthcare staffing and recruiting agency"),
  "the prompt names the lead's niche",
);
ok(
  nichePrompt.includes("Credentialing"),
  "the prompt carries truthful pain angles for the niche",
);
ok(
  nichePrompt.includes("TONE: Direct and brisk"),
  "toneInstruction feeds the shared prompt",
);
ok(
  !nichePrompt.includes("finding the businesses"),
  "the stale discovery claim is scrubbed from the voice sample",
);
ok(
  nichePrompt.includes("I keep it short. No fluff."),
  "the rest of the sender's voice survives the scrub",
);
eq(
  scrubVoiceClaims("Short sentences. We find leads on Google Maps. Plain words."),
  "Short sentences. Plain words.",
  "scrubVoiceClaims drops only the discovery sentence",
);

const nicheFallback = fallbackEmail({
  senderName: "OutshipAi",
  lead: { company: "Ally Healthcare Staffing" },
  offer: "cold email written and followed up for you",
  points: cleanPoints,
  niche: healthcareNiche,
});
ok(
  nicheFallback.body.startsWith("Hi Ally Healthcare Staffing team,"),
  "the niche-aware fallback keeps the real greeting",
);
ok(
  nicheFallback.body.includes("Credentialing"),
  "the fallback opens with the niche's first pain angle",
);
ok(
  !/desk/i.test(nicheFallback.body),
  "the healthcare fallback no longer uses the desk wording",
);
ok(
  nicheFallback.body.includes("What we do: cold email written and followed up for you."),
  "the fallback keeps its plain offer line",
);
ok(
  !nicheFallback.body.includes("Best regards"),
  "the fallback leaves the sign-off to finalize",
);
ok(!/sample/i.test(nicheFallback.body), "the niche fallback no longer offers a free sample");
ok(
  nicheFallback.body.includes("Start with 100 emails free — no card needed.") &&
    nicheFallback.body.includes("Monthly plans: $37, $79 or $149."),
  "the niche fallback states the owner's free-start and monthly prices exactly",
);
const nicheFallbackFinal = finalizeColdEmailBody({
  body: separateGreetingLine(nicheFallback.body, false),
  signature: resolveColdEmailSignature(null, "OutshipAi"),
  ctaLink: OUTSHIPAI_WEBSITE,
});
ok(nicheFallbackFinal.includes("Best regards,\nOutshipAi"), "finalize adds the sign-off to the niche fallback");
ok(nicheFallbackFinal.endsWith(OPT_OUT_EN), "the niche fallback ends with the plain opt-out");
ok(
  nicheFallbackFinal.includes(`Want to take a look? ${OUTSHIPAI_WEBSITE}`),
  "the niche fallback gets the single CTA link",
);
ok(isColdSubject(nicheFallback.subject), "the niche fallback subject follows the 2-6 word rule");

const nicheDraft = JSON.stringify({
  subject: "Follow-ups for busy recruiters",
  draft:
    "Hi Ally Healthcare Staffing team,\n\nCredentialing and compliance slow every placement, and only the ones that keep moving get filled.\nOur AI writes and sends personalized cold emails from your Gmail and handles follow-ups on day 3, 7 and 14.\nWant me to send over how it works?\n\nBest regards,\nOutshipAi",
  claims: [],
});
const nicheFacts: Fact[] = factsFromLead(
  { name: "Ally Healthcare Staffing", company: "Ally Healthcare Staffing", city: "Macon" },
  { extra: [{ kind: "offer", value: "cold email written and sent from your Gmail", source: "you" }] },
);
const nicheOut = guardDraft(nicheDraft, nicheFacts, {
  lenient: true,
  anchors: ["Ally Healthcare Staffing", "Macon"],
  greeting: "Hi Ally Healthcare Staffing team,",
  signOff: "Best regards,\nOutshipAi",
  points: [pointsText],
});
ok(
  nicheOut.content.includes("Credentialing and compliance slow every placement"),
  "a truthful niche pain sentence survives enforcement without a lead fact",
);
ok(
  !nicheOut.empty,
  "the niche-aware draft is sendable",
);

console.log("");
console.log("restatesProspect — the filler that got 0 replies in 54 sends");

const liveAnchors = ["Ridgeline Search Partners", "Denver", "Staffing agency"];
ok(restatesProspect("Ridgeline Search Partners in Denver is the staffing firm I'm reaching to.", liveAnchors), "the exact live filler sentence is caught");
ok(restatesProspect("Ridgeline Search Partners is a staffing agency in Denver.", liveAnchors), "name + industry + city is caught");
ok(restatesProspect("Ridgeline Search Partners is based in Denver.", liveAnchors), "based-in is caught");
ok(restatesProspect("I'm reaching out because your team is growing.", liveAnchors), "an I'm-reaching-out opener is caught");
ok(!restatesProspect("Cold email is the grind that never eases for a staffing agency.", liveAnchors), "the pain sentence survives");
ok(!restatesProspect("Your team has placed 40 engineers in Denver this year.", liveAnchors), "a sentence with a real number survives");
ok(!restatesProspect("Denver agencies run lean teams and still cover every role.", liveAnchors), "a category observation with no name survives");
ok(!restatesProspect("Ridgeline publishes salary bands on every listing.", liveAnchors), "a specific detail about the business survives");

// The exact JSON the deployed writer returned in production on 2026-12-16,
// including its claims, so this test proves behaviour on real output.
const liveDraft = JSON.stringify({
  subject: "Boost Ridgelines outreach",
  draft: "Hi Ridgeline Search Partners team,\n\nCold email is the grind that never eases for a staffing agency.\nRidgeline Search Partners in Denver is the staffing firm I'm reaching to.\nOur AI writes and sends personalized cold emails from your Gmail and handles follow-ups on day 3, 7 and 14.\nLet me know if you'd like a quick demo.\n\nBest regards,\nOutshipAi",
  claims: [
    { sentence: "Cold email is the grind that never eases for a staffing agency.", fact_ids: ["f1"] },
    { sentence: "Ridgeline Search Partners in Denver is the staffing firm I'm reaching to.", fact_ids: ["f3", "f2"] },
    { sentence: "Our AI writes and sends personalized cold emails from your Gmail and handles follow-ups on day 3, 7 and 14.", fact_ids: ["f5"] },
  ],
});
const liveFacts: Fact[] = factsFromLead(
  { name: "Ridgeline Search Partners", company: "Ridgeline Search Partners", city: "Denver", category: "Staffing agency" },
  { extra: [{ kind: "offer", value: "cold email written and sent from your Gmail", source: "you" }] },
);
const livePoints = ["Sent from your own Gmail, so replies land in your inbox", "Follow-ups on day 3, 7 and 14, then a re-touch every six months"];
const liveOut = guardDraft(liveDraft, liveFacts, {
  lenient: true,
  anchors: liveAnchors,
  greeting: "Hi Ridgeline Search Partners team,",
  signOff: "Best regards,\nOutshipAi",
  points: livePoints,
});
ok(!liveOut.content.includes("I'm reaching to"), "the live filler line is removed from the send");
ok(liveOut.content.includes("Cold email is the grind"), "the pain sentence is still there");
ok(liveOut.content.includes("day 3, 7 and 14"), "the owner's schedule survives");
ok(liveOut.content.includes("Hi Ridgeline Search Partners team,"), "the greeting is still there");
ok(!liveOut.empty, "the email is still sendable after the block");

console.log("");
console.log("sanitizeSubject — natural subjects, old suffixes and hype rejected");

ok(
  !sanitizeSubject("Boost Ridgelines outreach", "cold email", "Ridgeline Search Partners").toLowerCase().includes("ridgelines"),
  "the glued possessive never ships",
);
const namedSubject = sanitizeSubject("An idea for Ridgeline Search Partners", "cold email", "Ridgeline Search Partners", false, ["clinic hiring outreach"]);
eq(namedSubject, "clinic hiring outreach", "a banned/company-named model subject falls back to the niche idea");
ok(isColdSubject(namedSubject), "the fallback subject is valid");
const naturalSubject = sanitizeSubject("Nurse hiring follow ups", "cold email", "Ally Healthcare Staffing", false, ["clinic hiring outreach"], ["Ally Healthcare Staffing", "Sarah"]);
eq(naturalSubject, "Nurse hiring follow ups", "a valid natural model subject is kept");
const blankCompanyNamed = sanitizeSubject("An idea for Ridgeline Search Partners", "cold email", "your company", false, ["clinic hiring outreach"]);
ok(isColdSubject(blankCompanyNamed) && !/ridgeline/i.test(blankCompanyNamed), "a placeholder company never becomes a subject");
const quickSubject = sanitizeSubject("Quick question about Ridgeline's outreach", "cold email", "Ridgeline Search Partners", false, ["clinic hiring outreach"]);
ok(isColdSubject(quickSubject) && !/quick question/i.test(quickSubject), "a quick-question subject is replaced");
ok(
  !/\bfree\b|\bai\b/i.test(sanitizeSubject("Free AI leads for you", "cold email", "Ridgeline Search Partners")),
  "hype/free/AI wording never survives in a subject",
);

console.log("");
console.log("cold-email-style — the owner's plain rules, shared by Preview and Send");

ok(isColdSubject("staffing desk followups"), "2-6 plain words are accepted");
ok(isColdSubject("clinics hiring nurses"), "a subject describing the topic inside is accepted");
ok(isColdSubject("5 hiring clinics"), "a number in the subject is allowed");
ok(isColdSubject("Outreach follow ups"), "normal mixed-case subjects are accepted");
ok(!isColdSubject("OUTREACH FOLLOW UPS"), "all-caps shouting is rejected");
ok(!isColdSubject("outreach"), "one word is too short");
ok(isColdSubject("staffing follow up emails for clinics"), "six words is within range");
ok(!isColdSubject("staffing follow up emails for busy clinics"), "seven words is too long");
ok(!isColdSubject("free leads"), "free is banned in subjects");
ok(!isColdSubject("quick question"), "quick question is banned in subjects");
ok(!isColdSubject("AI outreach"), "AI is banned in subjects");
eq(normalizeColdSubject("Re: staffing desk followups"), "staffing desk followups", "a thread prefix is stripped from the subject");
ok(!isColdSubject("staffing, desk followups"), "punctuation is banned in subjects");
eq(normalizeColdSubject("Staffing Desk Followups"), "Staffing Desk Followups", "normal capitalisation is kept");
eq(
  normalizeColdSubject("Ridgelines outreach", { avoid: ["Ridgeline Search Partners"], nicheIdeas: ["clinic hiring outreach"] }),
  "clinic hiring outreach",
  "a subject that echoes the company name is rejected for the niche idea",
);
ok(isColdSubject("متابعة التواصل", true), "a 2-6 word Arabic subject is accepted");
ok(!isColdSubject("سؤال سريع", true), "Arabic quick-question is banned");
ok(!isColdSubject("مجاناً لك", true), "Arabic free is banned");
ok(!isColdSubject("staffing desk followups", true), "an English subject is not valid in Arabic mode");

eq(
  scrubStaleClaims("Cold email written and sent from your own Gmail, with follow-ups on day 3, day 10, day 21 and day 45"),
  "Cold email written and sent from your own Gmail",
  "old schedule clause is removed without leaving a dangling word",
);
eq(
  scrubStaleClaims("We find businesses on Google Maps and write cold email. Replies land in your Gmail."),
  "Replies land in your Gmail.",
  "discovery sentence is scrubbed and the true sentence stays",
);
eq(
  scrubStaleClaims("Cold email written and sent from your own Gmail, with short follow-ups"),
  "Cold email written and sent from your own Gmail, with short follow-ups",
  "a clean offer is untouched",
);
eq(
  coldEmailOffer("an AI sales agent that finds leads, writes the email and books meetings"),
  DEFAULT_OFFER,
  "an offer that is entirely stale falls back to the honest default",
);
eq(
  coldEmailPoints("Sent from your own Gmail\nUnsubscribe link in every email\nFollow-ups: day 3, 10, 21 and 45"),
  ["Sent from your own Gmail"],
  "stale points are dropped, clean points kept",
);

eq(
  separateGreetingLine("Hi Ally Healthcare Staffing team, Credentialing slows placements.", false),
  "Hi Ally Healthcare Staffing team,\n\nCredentialing slows placements.",
  "a glued English greeting is put on its own line",
);
eq(
  separateGreetingLine("مرحباً فريق النور، التحقق من البيانات يبطئ التوظيف.", true),
  "مرحباً فريق النور،\n\nالتحقق من البيانات يبطئ التوظيف.",
  "a glued Arabic greeting is put on its own line",
);
eq(resolveColdEmailSignature(null, "OutshipAi", false), "Best regards,\nOutshipAi", "default English sign-off");
eq(resolveColdEmailSignature(null, "OutshipAi", true), "مع التحية،\nOutshipAi", "default Arabic sign-off");
eq(resolveColdEmailSignature("Sam\nFounder", "OutshipAi", false), "Sam\nFounder", "a tenant profile signature is kept verbatim");

const outshipProfile = {
  name: "Rahul",
  company: "OutshipAi",
  website_url: "https://out-ship.com",
  booking_link: "https://cal.com/outshipai/15min",
  offer: "OutshipAi writes cold emails from your Gmail, follows up, and answers replies",
  selling_points: "Start with 100 emails free — no card needed\nMonthly plans: $37, $79 or $149",
  signature: "Best regards,\nOutshipAi",
  gmail_email: "outshipai@gmail.com",
};
eq(
  profileEmailOffer(outshipProfile),
  "OutshipAi writes cold emails from your Gmail, follows up, and answers replies",
  "an OutshipAi profile uses the offer saved in Settings",
);
eq(
  profileEmailOffer({ ...outshipProfile, offer: "an AI agent that finds leads" }),
  OUTSHIPAI_OFFER,
  "a stale OutshipAi offer falls back to the canonical offer",
);
eq(profileEmailOffer({ ...outshipProfile, offer: "" }, true), OUTSHIPAI_OFFER_AR, "a blank OutshipAi offer falls back to the canonical Arabic offer");
eq(
  profileEmailPoints(outshipProfile),
  ["Start with 100 emails free — no card needed", "Monthly plans: $37, $79 or $149"],
  "an OutshipAi profile uses the selling points saved in Settings",
);
eq(profileEmailPoints({ ...outshipProfile, selling_points: "" }), OUTSHIPAI_POINTS, "blank OutshipAi points fall back to the canonical free-start/monthly points");
eq(profileEmailPoints({ ...outshipProfile, selling_points: "" }, true), OUTSHIPAI_POINTS_AR, "blank OutshipAi points fall back to the canonical Arabic points");
eq(profileEmailSenderName(outshipProfile), "OutshipAi", "an OutshipAi profile signs as the brand");
eq(profileEmailSignature(outshipProfile), "Best regards,\nOutshipAi", "an OutshipAi profile uses a saved brand-only signature");
eq(profileEmailSignature({ ...outshipProfile, signature: "Rahul\nFounder" }), "Best regards,\nOutshipAi", "an OutshipAi profile ignores a saved founder signature");
eq(profileEmailSignature({ ...outshipProfile, signature: "" }, true), "مع التحية،\nOutshipAi", "a blank OutshipAi signature uses the Arabic brand sign-off");
eq(profileCtaLink(outshipProfile), "https://cal.com/outshipai/15min", "an OutshipAi profile uses its saved booking link");
eq(profileCtaLink({ ...outshipProfile, booking_link: "", website_url: "https://out-ship.com" }), "https://out-ship.com", "an OutshipAi profile uses its saved website link");
eq(profileCtaLink({ ...outshipProfile, booking_link: "", website_url: "" }), OUTSHIPAI_WEBSITE, "a blank OutshipAi CTA falls back to the OutshipAi website");
const tenantProfile = {
  name: "Acme",
  company: "Acme",
  website_url: "https://acme.example",
  booking_link: "https://cal.com/acme/15",
  offer: "We write cold email",
  selling_points: "Sent from your Gmail\nFirst reply handled by you",
  signature: "Sam\nFounder",
};
eq(profileEmailOffer(tenantProfile), "We write cold email", "another tenant keeps its own offer");
eq(profileEmailPoints(tenantProfile), ["Sent from your Gmail", "First reply handled by you"], "another tenant keeps its own points");
eq(profileEmailSenderName(tenantProfile), "Acme", "another tenant keeps its sender name");
eq(profileEmailSignature(tenantProfile), "Sam\nFounder", "another tenant keeps its own signature");
eq(profileCtaLink(tenantProfile), "https://cal.com/acme/15", "another tenant keeps booking-link-first CTA");

const finalizedDupes = finalizeColdEmailBody({
  body: `Hi Ally Healthcare Staffing team,\n\nCredentialing slows placements.\n\nBest regards,\nSam\n\n${OPT_OUT_EN}\n${OPT_OUT_EN}`,
  signature: "Best regards,\nOutshipAi",
  senderAddress: "1 Main St",
});
ok(finalizedDupes.includes("Credentialing slows placements."), "body survives finalize");
ok((finalizedDupes.match(/Best regards/g) ?? []).length === 1, "old model sign-off is replaced by the canonical one");
ok((finalizedDupes.match(/Reply "no"/g) ?? []).length === 1, "opt-out appears exactly once");
ok(finalizedDupes.endsWith(OPT_OUT_EN), "opt-out is the final line");
ok(!finalizedDupes.includes("Best regards,\nSam"), "the model's old signature is stripped");
const followUpFinal = finalizeColdEmailBody({
  body: "Hi Ally Healthcare Staffing team,\n\nShort note on my earlier email.",
  signature: "Best regards,\nOutshipAi",
  followUp: true,
  ctaLink: OUTSHIPAI_WEBSITE,
});
ok(followUpFinal.includes(`\n\nWant to take a look? ${OUTSHIPAI_WEBSITE}\n\nBest regards,\nOutshipAi`), "follow-ups get the same CTA line and signature");
ok(!followUpFinal.includes("\n--\n"), "follow-ups no longer hide the footer behind a -- separator");
ok(followUpFinal.endsWith(OPT_OUT_EN), "follow-ups end with the opt-out");
ok(shortFollowUpArc(2, 4).startsWith("ARC — FIRST FOLLOW-UP"), "step 2 is the first follow-up arc");
ok(shortFollowUpArc(4, 4).startsWith("ARC — FINAL NOTE"), "the last step is the final-note arc");

const badIdeas = nichePlaybooks().flatMap((n) =>
  n.subjectIdeas.filter((s) => !isColdSubject(s)).map((s) => `${n.key}: ${s}`)
);
eq(badIdeas, [], "every niche subject idea follows the 2-6 word natural rule");

console.log("");
console.log("first-touch subject — natural 2-6 words, no company suffix or Re:");

eq(
  resolveFirstTouchSubject({
    company: "Ally Healthcare Staffing",
    aiSubject: "nurse hiring follow ups",
    offer: cleanOffer,
    nicheIdeas: ["clinic hiring outreach"],
    seed: "natural",
  }),
  "nurse hiring follow ups",
  "a valid natural model subject is kept",
);
eq(
  resolveFirstTouchSubject({
    company: "Ally Healthcare Staffing",
    aiSubject: "Re: nurse hiring follow ups",
    offer: cleanOffer,
    nicheIdeas: ["clinic hiring outreach"],
    seed: "re",
  }),
  "nurse hiring follow ups",
  "a first-touch Re: prefix is stripped",
);
const rejectedSubject = resolveFirstTouchSubject({
  company: "Ridgeline Search Partners",
  aiSubject: "Boost Ridgelines outreach",
  offer: cleanOffer,
  nicheIdeas: ["clinic hiring outreach"],
  seed: "reject",
});
eq(rejectedSubject, "clinic hiring outreach", "a hype/company-named subject falls back to the niche idea");
const noCompanySubject = resolveFirstTouchSubject({
  company: "",
  aiSubject: "Acme Corp cold outbound",
  offer: "cold email",
  nicheIdeas: ["clinic hiring outreach"],
  seed: "no-company",
});
ok(noCompanySubject !== "Acme Corp cold outbound" && isColdSubject(noCompanySubject), "a model-invented cold-outbound subject is rejected");
const suffixSubject = resolveFirstTouchSubject({
  company: "Ally Healthcare Staffing",
  aiSubject: "Ally Healthcare Staffing cold outbound",
  offer: cleanOffer,
  nicheIdeas: ["clinic hiring outreach"],
  seed: "named",
});
ok(!/Ally|cold outbound/i.test(suffixSubject) && isColdSubject(suffixSubject), "the old company cold-outbound suffix is not used");
const fallbackNoCompany = fallbackEmail({
  senderName: "OutshipAi",
  lead: { name: "Ally Healthcare Staffing" },
  offer: cleanOffer,
});
ok(fallbackNoCompany.subject !== "Ally Healthcare Staffing cold outbound" && isColdSubject(fallbackNoCompany.subject), "blank company falls back to a natural subject, not the person's name");
ok(isColdSubject(template.subject) && !/Door No\. 3|cold outbound/i.test(template.subject), "the fallback email uses a natural subject without the company name");
const arabicNamed = sanitizeSubject("", cleanOffer, "Ally Healthcare Staffing", true, ["متابعة التواصل"], []);
eq(arabicNamed, "متابعة التواصل", "Arabic subject falls back to a natural Arabic niche subject");
const arabicNatural = firstTouchSubject("Ally Healthcare Staffing", { arabic: true, offer: cleanOffer, nicheIdeas: ["متابعة التواصل"], seed: "ar" });
eq(arabicNatural, "متابعة التواصل", "Arabic first-touch subject ignores the company name");

console.log("");
console.log("CTA link — booking preferred for tenants, website fixed for OutshipAi, deterministic line");

eq(normalizeCtaLink("https://cal.com/alex/15min"), "https://cal.com/alex/15min", "a public https link is accepted");
eq(normalizeCtaLink("cal.com/alex/15min"), "https://cal.com/alex/15min", "a missing scheme gets https");
eq(normalizeCtaLink("http://example.com/book"), "http://example.com/book", "http links are accepted");
eq(normalizeCtaLink("javascript:alert(1)"), "", "javascript URLs are rejected");
eq(normalizeCtaLink("https://user:pass@cal.com/x"), "", "credentials in a URL are rejected");
eq(normalizeCtaLink("https://localhost/book"), "", "a host without a dot is rejected");
eq(normalizeCtaLink("not a link"), "", "spaces are rejected");
eq(normalizeCtaLink(""), "", "blank link is empty");
eq(selectCtaLink({ booking_link: "https://cal.com/me/15", website_url: "https://acme.com" }), "https://cal.com/me/15", "booking link wins over website");
eq(selectCtaLink({ booking_link: "javascript:bad", website_url: "https://acme.com" }), "https://acme.com", "an invalid booking link falls back to the website");
eq(selectCtaLink({ booking_link: "", website_url: "" }), "", "no valid link is empty");
eq(coldCtaLine("https://cal.com/me/15"), "Want to take a look? https://cal.com/me/15", "English CTA question plus link");
eq(coldCtaLine("", false), "Want to take a look?", "English CTA without a link is still a plain question");
eq(coldCtaLine("https://cal.com/me/15", true), "هل ترغب في إلقاء نظرة؟ https://cal.com/me/15", "Arabic CTA question plus link");

const baseBody = "Hi Door No. 3 team,\n\nA truthful niche pain.\n\nWhat we do: cold email written and sent from your own Gmail with automatic follow-ups.\n\nStart with 100 emails free — no card needed. Monthly plans: $37, $79 or $149.";
const withCta = finalizeColdEmailBody({
  body: baseBody,
  signature: "Best regards,\nOutshipAi",
  ctaLink: "https://cal.com/me/15",
});
ok(withCta.includes("Monthly plans: $37, $79 or $149.\n\nWant to take a look? https://cal.com/me/15\n\nBest regards,\nOutshipAi"), "CTA line with the booking link is appended before the signature");
ok(withCta.endsWith(OPT_OUT_EN), "the opt-out stays last after the CTA");
const noLinkCta = finalizeColdEmailBody({ body: baseBody, signature: "Best regards,\nOutshipAi" });
ok(noLinkCta.includes("$149.\n\nWant to take a look?\n\nBest regards"), "no link still appends the plain CTA question");
const replacedCta = finalizeColdEmailBody({
  body: `${baseBody}\n\nWant to take a look? https://evil.example\n\nCan I send more?`,
  signature: "Best regards,\nOutshipAi",
  ctaLink: "https://cal.com/me/15",
});
ok(!replacedCta.includes("evil.example") && !replacedCta.includes("Can I send more?"), "model-written link and trailing question are removed");
ok((replacedCta.match(/Want to take a look\?/g) ?? []).length === 1, "exactly one deterministic CTA question");
ok(replacedCta.includes("Want to take a look? https://cal.com/me/15"), "the deterministic link is the only link");
const inlineUrl = finalizeColdEmailBody({
  body: "Hi Door No. 3 team,\n\nPain with https://evil.example in it.\n\nWhat we do.\n\nPrice on reply.",
  signature: "Best regards,\nOutshipAi",
  ctaLink: "https://acme.com",
});
ok(!inlineUrl.includes("evil.example") && inlineUrl.includes("What we do."), "a model line containing a URL is dropped");
const followUpWithCta = finalizeColdEmailBody({
  body: "Hi Door No. 3 team,\n\nShort note on my earlier email.",
  signature: "Best regards,\nOutshipAi",
  followUp: true,
  ctaLink: "https://cal.com/me/15",
});
ok(followUpWithCta.includes("Want to take a look? https://cal.com/me/15"), "follow-ups carry the same CTA link as the first touch");
ok(!followUpWithCta.includes("\n--\n"), "follow-ups no longer add a hidden -- footer");
const arabicCtaFinal = finalizeColdEmailBody({
  body: "السلام عليكم فريق Ally Healthcare Staffing،\n\nجملة ألم صادقة.\n\nما نقوم به: كتابة وإرسال رسائل البريد البارد من بريدك في Gmail مع متابعات تلقائية.",
  signature: "مع التحية،\nOutshipAi",
  arabic: true,
  ctaLink: "https://cal.com/me/15",
});
ok(arabicCtaFinal.includes("هل ترغب في إلقاء نظرة؟ https://cal.com/me/15"), "Arabic CTA line is appended");
ok(arabicCtaFinal.endsWith(OPT_OUT_AR), "Arabic opt-out remains last");

console.log("");
console.log("opt-out — a plain 'no' stops everything, in English and Arabic");

ok(isPlainOptOutReply("no"), "a plain 'no' is an opt-out");
ok(isPlainOptOutReply("No thanks"), "'no thanks' is an opt-out");
ok(isPlainOptOutReply("Not interested, thanks."), "'not interested' is an opt-out");
ok(isPlainOptOutReply("unsubscribe"), "'unsubscribe' is an opt-out");
ok(isPlainOptOutReply("please remove me"), "'please remove me' is an opt-out");
ok(isPlainOptOutReply("لا"), "Arabic 'لا' is an opt-out");
ok(isPlainOptOutReply("غير مهتم"), "Arabic 'not interested' is an opt-out");
ok(isOptOutMessage("أوقفوا الرسائل"), "Arabic 'stop the messages' is an opt-out");
ok(isOptOutMessage("No"), "the full opt-out check catches 'No'");
ok(isOptOutMessage("Stop emailing me"), "the full opt-out check catches existing vocabulary");
ok(!isPlainOptOutReply("No, I'm interested — send the details"), "a continued-interest reply is never suppressed");
ok(!isPlainOptOutReply("Not interested in X? Actually tell me more about pricing."), "a longer reply is left to the classifier");
ok(!isPlainOptOutReply("Reply \"no\" if you'd rather not hear from me."), "our own opt-out footer is not a lead opt-out");
ok(!isOptOutMessage("> On Mon, Sam wrote:\n> Reply \"no\" if you'd rather not hear from me."), "quoted history alone cannot trigger suppression");
ok(!isOptOutMessage(""), "empty text is not an opt-out");

console.log("");
console.log("OutshipAi pitch — owner facts survive enforcement, invented promises do not");

const pitchFacts: Fact[] = factsFromLead({
  company: "Ally Healthcare Staffing",
  city: "Macon",
  category: "Healthcare staffing agency",
  email: "info@allyhealthcare.example",
});
const pitchBody = `Hi Ally Healthcare Staffing team,\n\nCredentialing slows placements.\n\n${OUTSHIPAI_OFFER}.\n\nStart with 100 emails free — no card needed. Monthly plans: $37, $79 or $149.`;
const pitchOut = guardDraft(
  JSON.stringify({ subject: "healthcare staffing followups", draft: pitchBody, claims: [] }),
  pitchFacts,
  {
    lenient: true,
    anchors: ["Ally Healthcare Staffing", "Macon"],
    greeting: "Hi Ally Healthcare Staffing team,",
    points: OUTSHIPAI_POINTS,
  },
);
ok(pitchOut.content.includes("Needs Human Attention"), "the reply-agent / Needs Human Attention pitch survives enforcement");
ok(pitchOut.content.includes("Start with 100 emails free — no card needed."), "the owner's free-start fact survives enforcement");
ok(pitchOut.content.includes("$37, $79 or $149"), "the owner's monthly prices survive enforcement");
const inventedPromise = enforceClaims(
  "We book 25 meetings every month for every client.",
  [],
  [],
  { lenient: true, extraText: OUTSHIPAI_POINTS.join("\n") },
);
ok(inventedPromise.blocked.length === 1, "a number the owner never wrote is still blocked");

console.log("");
if (failures.length) {
  console.log(`${failures.length} FAILED, ${passed} passed`);
  for (const f of failures) console.log(` - ${f}`);
  Deno.exit(1);
}
console.log(`all ${passed} assertions passed`);
