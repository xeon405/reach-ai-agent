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
import {
  factsFromLead,
  guardDraft,
  recipientGreeting,
} from "./fact-writer.ts";
import { fallbackEmail } from "./fallback-email.ts";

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
if (failures.length) {
  console.log(`${failures.length} FAILED, ${passed} passed`);
  for (const f of failures) console.log(` - ${f}`);
  Deno.exit(1);
}
console.log(`all ${passed} assertions passed`);
