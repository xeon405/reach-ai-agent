// Policy engine + classification parser: automatic out-of-office replies must
// never advance/alert/auto-reply, while an explicit opt-out always wins.
//
// Run: node scripts/.stage8/policy-ooo.test.mjs
import {
  decide,
  parseClassification,
} from "../../supabase/functions/_shared/policy.ts";

let passed = 0;
const failures = [];
function check(ok, label, detail) {
  if (ok) { passed++; console.log(`  ok   ${label}${detail ? " — " + detail : ""}`); }
  else { failures.push(label); console.log(`  FAIL ${label}${detail ? " — " + detail : ""}`); }
}

const baseCtx = {
  conv_mode: "AI_AUTOPILOT",
  campaign_autopilot: true,
  ai_turns: 0,
  max_turns: 5,
  lead_status: "active",
  unsubscribed: false,
};

const ooo = {
  intent: "autoresponder",
  confidence: 0.97,
  interested: false,
  booking_intent: false,
  unsubscribe: false,
  sentiment: "MAYBE",
  requires_human: false,
  reason: "automatic out-of-office reply",
  suggested_action: "do_nothing",
};

// ── decide() ──────────────────────────────────────────────────────────────
{
  const d = decide(ooo, baseCtx);
  check(d.action === "DO_NOTHING" && d.reason === "autoresponder", "OOO decision is DO_NOTHING", JSON.stringify(d));

  const dBooking = decide({ ...ooo, booking_intent: true, interested: true, sentiment: "INTERESTED" }, baseCtx);
  check(dBooking.action === "DO_NOTHING", "OOO intent beats interested/booking flags", JSON.stringify(dBooking));

  const dHuman = decide({ ...ooo, requires_human: true }, baseCtx);
  check(dHuman.action === "DO_NOTHING", "OOO intent never hands off to human", JSON.stringify(dHuman));

  const dOptOut = decide({ ...ooo, unsubscribe: true }, baseCtx);
  check(dOptOut.action === "SUPPRESS", "explicit opt-out wins over OOO", JSON.stringify(dOptOut));

  const normal = decide({
    ...ooo,
    intent: "question",
    interested: true,
    sentiment: "INTERESTED",
    suggested_action: "auto_reply",
    reason: "asks price",
  }, baseCtx);
  check(normal.action === "AUTO_REPLY", "normal interested reply still auto-replies in autopilot", JSON.stringify(normal));
}

// ── parseClassification: fallback path (no JSON) ──────────────────────────
{
  const snippet = "I am currently out of the office on annual leave. I will respond on my return.";
  const parsed = parseClassification("not json", snippet);
  check(parsed.intent === "autoresponder", "fallback detects out-of-office as autoresponder", parsed.intent);
  check(parsed.interested === false && parsed.booking_intent === false && parsed.unsubscribe === false,
    "fallback OOO is never interested/booking/unsubscribed");
  check(parsed.sentiment === "MAYBE", "fallback OOO sentiment is neutral MAYBE", parsed.sentiment);
  check(parsed.requires_human === false, "fallback OOO never requires human");
  check(parsed.suggested_action === "do_nothing", "fallback OOO suggests do_nothing");
  check(parsed.reason === "automatic out-of-office reply", "fallback OOO reason matches");

  const arabic = parseClassification("not json", "أنا خارج المكتب حتى يوم الاثنين");
  check(arabic.intent === "autoresponder" && arabic.confidence >= 0.95, "fallback detects Arabic out-of-office");
}

// ── parseClassification: parsed JSON reconciliation ───────────────────────
{
  const raw = JSON.stringify({
    intent: "autoresponder",
    confidence: 0.91,
    interested: true,
    booking_intent: true,
    unsubscribe: false,
    sentiment: "NOT_INTERESTED",
    requires_human: true,
    reason: "automatic out-of-office reply",
    suggested_action: "handoff",
  });
  const parsed = parseClassification(raw, "I am out of the office until Monday");
  check(parsed.intent === "autoresponder", "model OOO keeps autoresponder intent");
  check(parsed.interested === false && parsed.booking_intent === false,
    "model OOO interested/booking flags are neutralized");
  check(parsed.sentiment === "MAYBE", "model OOO NOT_INTERESTED becomes neutral MAYBE", parsed.sentiment);
  check(parsed.requires_human === false, "model OOO never requires human");
  check(parsed.suggested_action === "do_nothing", "model OOO action is do_nothing");
  check(parsed.confidence >= 0.95, "model OOO confidence floored at 0.95", String(parsed.confidence));

  const rawOptOut = JSON.stringify({
    intent: "autoresponder",
    confidence: 0.9,
    interested: false,
    booking_intent: false,
    unsubscribe: true,
    sentiment: "NOT_INTERESTED",
    requires_human: false,
    reason: "auto reply",
    suggested_action: "do_nothing",
  });
  const optOut = parseClassification(rawOptOut, "remove me from your list");
  check(optOut.unsubscribe === true && optOut.intent === "other" && optOut.requires_human === false,
    "OOO classified with explicit opt-out becomes unsubscribe", JSON.stringify(optOut));

  const rawOptOut2 = JSON.stringify({
    intent: "autoresponder",
    confidence: 0.9,
    interested: false,
    booking_intent: false,
    unsubscribe: false,
    sentiment: "NOT_INTERESTED",
    requires_human: false,
    reason: "auto reply",
    suggested_action: "do_nothing",
  });
  const optOut2 = parseClassification(rawOptOut2, "Please unsubscribe me");
  check(optOut2.unsubscribe === true && optOut2.intent === "other",
    "OOO snippet containing opt-out words becomes unsubscribe", JSON.stringify(optOut2));

  const fallbackOptOut = parseClassification("not json", "I am out of the office. Please unsubscribe me");
  check(fallbackOptOut.unsubscribe === true && fallbackOptOut.intent !== "autoresponder",
    "fallback snippet with OOO + opt-out keeps opt-out", JSON.stringify(fallbackOptOut));
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("FAILURES:\n  - " + failures.join("\n  - "));
  process.exit(1);
}
