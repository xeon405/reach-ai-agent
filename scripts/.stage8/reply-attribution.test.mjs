// Reply attribution + auto-reply detection + policy OOO handling.
//
// Run: node scripts/.stage8/reply-attribution.test.mjs
import {
  AUTORESPONDER_REASON,
  autoresponderClassification,
  classificationColumns,
  detectAutoresponder,
  isDuplicateKeyError,
  normalizeClassification,
  optOutClassification,
  pickAttributionRow,
} from "../../supabase/functions/_shared/reply-attribution.ts";

let passed = 0;
const failures = [];
function check(ok, label, detail) {
  if (ok) { passed++; console.log(`  ok   ${label}${detail ? " — " + detail : ""}`); }
  else { failures.push(label); console.log(`  FAIL ${label}${detail ? " — " + detail : ""}`); }
}

// ── detectAutoresponder ───────────────────────────────────────────────────
{
  check(detectAutoresponder({
    headers: [{ name: "Auto-Submitted", value: "auto-replied" }],
    subject: "Re: recruiter followups",
  }), "Auto-Submitted header detects an auto-reply");

  check(detectAutoresponder({
    headers: [{ name: "X-Autoreply", value: "yes" }],
    subject: "Re: hello",
  }), "X-Autoreply header detects an auto-reply");

  check(detectAutoresponder({
    headers: [{ name: "Auto-Submitted", value: "no" }],
    subject: "Automatic reply: recruiter followups",
  }), "Automatic reply subject detects an auto-reply even with Auto-Submitted: no");

  check(detectAutoresponder({
    subject: "Re: recruiter followups",
    body: "I am currently out of the office on annual leave.\r\nI will respond on my return.",
  }), "Claire's exact body detects an auto-reply");

  check(detectAutoresponder({
    subject: "Re: hello",
    body: "I'm out of the office until Monday.",
  }), "body away + until detects an auto-reply (no return phrase needed)");

  check(detectAutoresponder({
    subject: "Re: hello",
    body: "I am away from the office through Friday.",
  }), "away from office + through detects an auto-reply");

  check(detectAutoresponder({
    subject: "Re: hello",
    body: "This is an automatic reply. I will get back to you shortly.",
  }), "explicit automatic reply body detects an auto-reply");

  check(detectAutoresponder({
    subject: "رد تلقائي: متابعة",
    body: "",
  }), "Arabic automatic-reply subject detects an auto-reply");

  check(detectAutoresponder({
    subject: "Re: hello",
    body: "أنا خارج المكتب حتى يوم الاثنين.",
  }), "Arabic out-of-office body detects an auto-reply");

  check(detectAutoresponder({
    headers: [],
    subject: "Re: hello",
    body: "سأكون في إجازة حتى الخميس",
  }), "Arabic on-leave body detects an auto-reply");

  // Conservative human responses must not be swallowed as OOO.
  check(!detectAutoresponder({
    subject: "Re: recruiter followups",
    body: "Sorry I was out of the office last week — happy to chat about pricing.",
  }), "a human mentioning they were out of office is not an auto-reply");

  check(!detectAutoresponder({
    subject: "Re: recruiter followups",
    body: "I'm away from the office for a moment, but yes — send details.",
  }), "human away phrasing without auto/return/until is not an auto-reply");

  check(!detectAutoresponder({
    headers: [{ name: "Auto-Submitted", value: "no" }],
    subject: "Re: questions",
    body: "Thanks, can you call me tomorrow?",
  }), "normal human reply is not an auto-reply");
}

// ── pickAttributionRow ────────────────────────────────────────────────────
{
  const rows = [
    { id: "s1", sent_at: "2026-12-11T09:00:00Z" },
    { id: "s2", sent_at: "2026-12-14T09:00:00Z" },
    { id: "s3", sent_at: "2026-12-21T09:00:00Z" },
    { id: "s4", sent_at: "2026-12-25T09:05:05Z" },
  ];
  const replyMs = new Date("2026-12-25T09:05:14Z").getTime();
  check(pickAttributionRow(rows, replyMs)?.id === "s4", "canonical row is latest send at/before reply time");
  const earlier = new Date("2026-12-21T10:00:00Z").getTime();
  check(pickAttributionRow(rows, earlier)?.id === "s3", "earlier reply attributes to the then-latest send");

  // 5-minute skew tolerated: reply internalDate can be seconds/minutes behind
  // our sent_at due to clock differences.
  const withinSkew = new Date("2026-12-21T08:58:00Z").getTime(); // 2m before s3
  check(pickAttributionRow(rows, withinSkew)?.id === "s3", "reply slightly before sent_at attributes within skew window");
  const outsideSkew = new Date("2026-12-21T08:50:00Z").getTime(); // 10m before s3
  check(pickAttributionRow(rows, outsideSkew)?.id === "s2", "reply beyond skew window attributes to the prior send");

  check(pickAttributionRow(rows, replyMs, rows[0])?.id === "s4", "fallback only used when no rows match");
  check(pickAttributionRow([], replyMs, rows[1])?.id === "s2", "fallback returned when row list empty");
  check(pickAttributionRow(rows, NaN)?.id === "s4", "missing reply timestamp picks newest row");
}

// ── autoresponder classification + normalization ──────────────────────────
{
  const cls = autoresponderClassification();
  check(cls.intent === "autoresponder", "autoresponder intent");
  check(cls.confidence >= 0.95, "autoresponder confidence floor 0.95", String(cls.confidence));
  check(cls.interested === false && cls.booking_intent === false && cls.unsubscribe === false,
    "autoresponder is never interested/booking/unsubscribe");
  check(cls.requires_human === false, "autoresponder never requires human");
  check(cls.suggested_action === "do_nothing", "autoresponder suggests do_nothing");
  check(cls.sentiment === "MAYBE", "autoresponder sentiment is neutral MAYBE");
  check(cls.reason === AUTORESPONDER_REASON, "autoresponder reason is stable");

  const model = {
    intent: "autoresponder",
    confidence: 0.7,
    interested: true,
    booking_intent: true,
    unsubscribe: false,
    sentiment: "NOT_INTERESTED",
    requires_human: true,
    reason: "out of office",
    suggested_action: "handoff",
  };
  const normalized = normalizeClassification(model);
  check(normalized.intent === "autoresponder" && normalized.sentiment === "MAYBE" && normalized.requires_human === false,
    "model-labeled OOO is normalized neutral + non-human");
  check(normalized.confidence >= 0.95 && normalized.suggested_action === "do_nothing",
    "model-labeled OOO gets confidence floor and do_nothing");

  const optOutDuringDetect = normalizeClassification(
    { ...model, unsubscribe: true, sentiment: "NOT_INTERESTED", requires_human: true },
    true,
  );
  check(optOutDuringDetect.intent === "autoresponder" && optOutDuringDetect.unsubscribe === false,
    "deterministically detected OOO is never turned into opt-out/suppress");

  const modelOptOut = normalizeClassification({ ...model, unsubscribe: true }, false);
  check(modelOptOut.intent === "unsubscribe" && modelOptOut.unsubscribe === true && modelOptOut.suggested_action === "suppress",
    "model-detected OOO with explicit unsubscribe becomes an opt-out, not OOO");
  check(modelOptOut.interested === false && modelOptOut.booking_intent === false && modelOptOut.requires_human === false && modelOptOut.sentiment === "NOT_INTERESTED",
    "opt-out normalization is neutral and never interested");

  const humanCls = {
    intent: "question",
    confidence: 0.9,
    interested: true,
    booking_intent: false,
    unsubscribe: false,
    sentiment: "INTERESTED",
    requires_human: false,
    reason: "asks price",
    suggested_action: "auto_reply",
  };
  check(normalizeClassification(humanCls) === humanCls, "human reply classification untouched");

  const deterministicOptOut = normalizeClassification({ ...humanCls, unsubscribe: true }, false);
  check(deterministicOptOut.intent === "unsubscribe" && deterministicOptOut.suggested_action === "suppress" && deterministicOptOut.confidence >= 0.95,
    "human reply marked unsubscribe is normalized to a deterministic opt-out");

  const directOptOut = optOutClassification();
  check(directOptOut.intent === "unsubscribe" && directOptOut.unsubscribe === true && directOptOut.suggested_action === "suppress" && directOptOut.confidence >= 0.95,
    "optOutClassification helper is a stable suppress classification");

  const cols = classificationColumns(normalized);
  check(cols.intent === "autoresponder" && cols.sentiment === "MAYBE" && cols.requires_human === false,
    "classificationColumns persist the neutral OOO fields");

  check(isDuplicateKeyError({ code: "23505", message: "duplicate key value violates unique constraint" }),
    "unique violation detected by code 23505");
  check(isDuplicateKeyError("duplicate key value violates unique constraint"), "unique violation detected in string");
  check(!isDuplicateKeyError({ code: "23503", message: "foreign key violation" }), "other errors are not duplicates");
  check(!isDuplicateKeyError(null), "null is not a duplicate error");
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("FAILURES:\n  - " + failures.join("\n  - "));
  process.exit(1);
}
