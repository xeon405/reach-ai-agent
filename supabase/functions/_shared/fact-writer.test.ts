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
import { type Fact } from "./fact-layer.ts";
import { restatesProspect } from "./fact-layer.ts";
import {
  factsFromLead,
  guardDraft,
  recipientGreeting,
  replaceGreetingLine,
} from "./fact-writer.ts";
import { buildBIContext, sellingPoints } from "./business-context.ts";
import { buildColdEmailPrompt, scrubVoiceClaims, toneInstruction } from "./cold-email-prompt.ts";
import { fallbackEmail, sanitizeSubject } from "./fallback-email.ts";
import { inferNiche } from "./niche.ts";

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
  { lenient: true, anchors, greeting: "Hi Door No. 3 team,", signOff: "Best regards,\nOutshipAi" },
);
ok(unsigned.content.endsWith("Best regards,\nOutshipAi"), "a missing sign-off is added deterministically");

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
  { lenient: true, anchors, greeting: "Hi Door No. 3 team,", signOff: "Best regards,\nOutshipAi" },
);
eq(bare.empty, false, "a nameless greeting does not sink the draft");
ok(bare.content.startsWith("Hi Door No. 3 team,"), "a nameless greeting is replaced with a named one");
eq(bare.content.match(/^Hi,/m)?.length ?? 0, 0, "the bare greeting is gone");
eq(
  guardDraft(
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
    { lenient: true, anchors, greeting: "Hi Door No. 3 team,", signOff: "Best regards,\nOutshipAi" },
  ).content.match(/Best regards/g)?.length ?? 0,
  1,
  "an existing sign-off is not duplicated",
);

console.log("recipientGreeting");

eq(recipientGreeting("Door No. 3", "Door No. 3"), "Hi Door No. 3 team,", "a business is greeted as a team");
eq(recipientGreeting("mohammed", ""), "Hi Mohammed,", "a person is greeted by first name, capitalised");
eq(recipientGreeting("", ""), "Hi there,", "no name at all still gets a greeting");

console.log("fallbackEmail — the template that ships when the writer fails");

const template = fallbackEmail({
  senderName: "OutshipAi",
  lead: { name: "Door No. 3", company: "Door No. 3" },
  offer: "an AI sales agent that finds leads, writes the email and books meetings",
});
ok(template.body.startsWith("Hi Door No. 3 team,"), "the template opens with a real greeting");
ok(template.body.includes("What we do: an AI sales agent"), "the offer is introduced as a sentence, not pasted bare");
ok(!/^an /m.test(template.body.split("\n\n")[1] ?? ""), "no line starts mid-sentence with a lowercase noun phrase");
ok(template.body.includes("Best regards,\nOutshipAi"), "the template signs off");

const arabicTemplate = fallbackEmail({
  senderName: "OutshipAi",
  lead: { name: "شركة النور", company: "شركة النور" },
  offer: "مساعد مبيعات ذكي",
  arabic: true,
});
ok(arabicTemplate.body.includes("ما نقوم به:"), "the Arabic template keeps its lead-in");
ok(arabicTemplate.subject !== template.subject, "an Arabic email gets an Arabic subject");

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

const pointsText = "Four follow-ups: day 3, day 10, day 21 and day 45, then stop.";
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
  "Hi Acme Search team,\n\nHiring work never gets smaller.\n\nWe send and chase, on days 3, 10, 21 and 45.\n\nWorth a look?\n\nBest regards,\nSam",
);
const declared = guardDraft(withDays, pointFacts, {
  lenient: true,
  anchors: ["Acme Search", "Austin"],
  greeting: "Hi Acme Search team,",
  points: [pointsText],
});
ok(
  declared.content.includes("days 3, 10, 21 and 45"),
  "a number the owner wrote in a point survives",
);

const undeclared = guardDraft(withDays, pointFacts, {
  lenient: true,
  anchors: ["Acme Search", "Austin"],
  greeting: "Hi Acme Search team,",
});
ok(
  !undeclared.content.includes("days 3, 10, 21 and 45"),
  "the same number without an owner point is blocked",
);

const invented = draftJson(
  "Hi Acme Search team,\n\nHiring work never gets smaller.\n\nWe book 12 meetings a month for every client.\n\nWe send and chase, on days 3, 10, 21 and 45.\n\nWorth a look?\n\nBest regards,\nSam",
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
  "Hi Acme Search team,\n\nAcme Search opened 4 new desks this year.\n\nWe send and chase, on days 3, 10, 21 and 45.\n\nWorth a look?\n\nBest regards,\nSam",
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
  sellingPoints: [pointsText],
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
  prompt.includes("day 3, day 10, day 21 and day 45"),
  "the owner's points reach the writer prompt",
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
  nicheFallback.body.includes("What we do: cold email written and followed up for you."),
  "the fallback keeps its plain offer line",
);
ok(
  nicheFallback.body.includes("Best regards,\nOutshipAi"),
  "the fallback keeps its sign-off",
);

const nicheDraft = JSON.stringify({
  subject: "Follow-ups for busy recruiters",
  draft:
    "Hi Ally Healthcare Staffing team,\n\nCredentialing and compliance slow every placement, and the desk only wins the ones that keep moving.\nOur AI writes and sends personalized cold emails from your Gmail and handles follow-ups on day 3, 10, 21 and 45.\nWant me to send over how it works?\n\nBest regards,\nOutshipAi",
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
  draft: "Hi Ridgeline Search Partners team,\n\nCold email is the grind that never eases for a staffing agency.\nRidgeline Search Partners in Denver is the staffing firm I'm reaching to.\nOur AI writes and sends personalized cold emails from your Gmail and handles follow-ups on day 3, 10, 21 and 45.\nLet me know if you'd like a quick demo.\n\nBest regards,\nOutshipAi",
  claims: [
    { sentence: "Cold email is the grind that never eases for a staffing agency.", fact_ids: ["f1"] },
    { sentence: "Ridgeline Search Partners in Denver is the staffing firm I'm reaching to.", fact_ids: ["f3", "f2"] },
    { sentence: "Our AI writes and sends personalized cold emails from your Gmail and handles follow-ups on day 3, 10, 21 and 45.", fact_ids: ["f5"] },
  ],
});
const liveFacts: Fact[] = factsFromLead(
  { name: "Ridgeline Search Partners", company: "Ridgeline Search Partners", city: "Denver", category: "Staffing agency" },
  { extra: [{ kind: "offer", value: "cold email written and sent from your Gmail", source: "you" }] },
);
const livePoints = ["Sent from your own Gmail, so replies land in your inbox", "Follow-ups on day 3, 10, 21 and 45, then a re-touch every six months"];
const liveOut = guardDraft(liveDraft, liveFacts, {
  lenient: true,
  anchors: liveAnchors,
  greeting: "Hi Ridgeline Search Partners team,",
  signOff: "Best regards,\nOutshipAi",
  points: livePoints,
});
ok(!liveOut.content.includes("I'm reaching to"), "the live filler line is removed from the send");
ok(liveOut.content.includes("Cold email is the grind"), "the pain sentence is still there");
ok(liveOut.content.includes("day 3, 10, 21 and 45"), "the owner's schedule survives");
ok(liveOut.content.includes("Hi Ridgeline Search Partners team,"), "the greeting is still there");
ok(!liveOut.empty, "the email is still sendable after the block");

console.log("");
console.log("sanitizeSubject — a frozen 's' is a reject, not a guess");

ok(
  !sanitizeSubject("Boost Ridgelines outreach", "cold email", "Ridgeline Search Partners").toLowerCase().includes("ridgelines"),
  "the glued possessive never ships",
);
ok(
  sanitizeSubject("An idea for Ridgeline Search Partners", "cold email", "Ridgeline Search Partners").includes("Ridgeline"),
  "a clean subject naming the company is kept",
);
ok(
  sanitizeSubject("Quick question about Ridgeline's outreach", "cold email", "Ridgeline Search Partners").includes("Ridgeline"),
  "a correctly apostrophised possessive is kept",
);

console.log("");
if (failures.length) {
  console.log(`${failures.length} FAILED, ${passed} passed`);
  for (const f of failures) console.log(` - ${f}`);
  Deno.exit(1);
}
console.log(`all ${passed} assertions passed`);
