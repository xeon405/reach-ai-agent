// Reply metrics + reply attribution: one human reply counts once per lead,
// automatic out-of-office replies never count, and the trend buckets replies
// on the day the reply arrived.
//
// Run: node scripts/.stage8/reply-metrics.test.mjs
import {
  countBotAutoReplies,
  countBotAutoReplyLeads,
  countContactedLeads,
  countInterestedLeads,
  countRepliedLeads,
  leadInterestedRate,
  leadReplyRate,
  replyTimeline,
} from "../../src/lib/reply-metrics.ts";
import {
  buildReplyTrend,
  trendTotals,
} from "../../src/lib/trend.ts";
import {
  countContactedLeads as sharedContacted,
  countInterestedLeads as sharedInterested,
  countRepliedLeads as sharedReplied,
  fetchReplyRows,
  leadInterestedRate as sharedInterestedRate,
  leadReplyRate as sharedReplyRate,
} from "../../supabase/functions/_shared/reply-metrics.ts";

let passed = 0;
const failures = [];
function check(ok, label, detail) {
  if (ok) { passed++; console.log(`  ok   ${label}${detail ? " — " + detail : ""}`); }
  else { failures.push(label); console.log(`  FAIL ${label}${detail ? " — " + detail : ""}`); }
}

// Claire-style bug: one lead with four sequence sends, three rows marked
// replied (auto-reply multiplied), one sentiment interested at most once.
{
  const rows = [
    { id: "s1", lead_id: "claire", sent_at: "2026-12-11T09:00:00Z", replied: false, reply_sentiment: null },
    { id: "s2", lead_id: "claire", sent_at: "2026-12-14T09:00:00Z", replied: true, reply_sentiment: "NOT_INTERESTED" },
    { id: "s3", lead_id: "claire", sent_at: "2026-12-21T09:00:00Z", replied: true, reply_sentiment: "NOT_INTERESTED" },
    { id: "s4", lead_id: "claire", sent_at: "2026-12-25T09:00:00Z", replied: true, reply_sentiment: "NOT_INTERESTED", last_lead_msg_at: "2026-12-25T09:05:14Z" },
    { id: "s5", lead_id: "other", sent_at: "2026-12-20T09:00:00Z", replied: true, reply_sentiment: "INTERESTED", last_lead_msg_at: "2026-12-22T12:00:00Z" },
    { id: "s6", lead_id: "third", sent_at: "2026-12-23T09:00:00Z", replied: false, reply_sentiment: null },
  ];
  check(countRepliedLeads(rows) === 2, "replied counts distinct leads, not rows", String(countRepliedLeads(rows)));
  check(countInterestedLeads(rows) === 1, "interested counts distinct leads", String(countInterestedLeads(rows)));
  check(countContactedLeads(rows) === 3, "contacted counts distinct leads emailed", String(countContactedLeads(rows)));
  check(Math.abs(leadReplyRate(rows) - 2 / 3) < 1e-9, "reply rate is replied leads ÷ contacted leads", String(leadReplyRate(rows)));
  check(Math.abs(leadInterestedRate(rows) - 1 / 3) < 1e-9, "interested rate is interested leads ÷ contacted leads", String(leadInterestedRate(rows)));

  const timeline = replyTimeline(rows);
  check(timeline.length === 2, "reply timeline has one event per replied lead", String(timeline.length));
  const claire = timeline.find((t) => t.key === "lead:claire");
  check(claire?.replyAt === "2026-12-25T09:05:14.000Z", "timeline uses the latest reply time for the lead", claire?.replyAt);
  const other = timeline.find((t) => t.key === "lead:other");
  check(other?.interested === true, "timeline preserves interested sentiment per lead");
}

// One auto-reply that was already recorded as reply_sentiment NOT_INTERESTED
// with replied=false (post-fix OOO) must not be counted at all.
{
  const rows = [
    { id: "o1", lead_id: "claire", sent_at: "2026-12-25T09:05:05Z", replied: false, reply_sentiment: "NOT_INTERESTED" },
  ];
  check(countRepliedLeads(rows) === 0, "OOO row with replied=false is not a reply", String(countRepliedLeads(rows)));
  check(countInterestedLeads(rows) === 0, "OOO row is not interested", String(countInterestedLeads(rows)));
  check(replyTimeline(rows).length === 0, "OOO row never appears in reply timeline");
}

// Bot replies (automatic out-of-office autoresponders) are counted separately
// from real human replies so the UI can show the count and call it a bot reply.
{
  const cls = [
    { id: 1, lead_id: "claire", message_id: "auto-1", intent: "autoresponder" },
    { id: 2, lead_id: "claire", message_id: "auto-1", intent: "autoresponder" }, // duplicate message ignored
    { id: 3, lead_id: "claire", message_id: "auto-2", intent: "autoresponder" },
    { id: 4, lead_id: "other", message_id: "human-1", intent: "interested" },
    { id: 5, lead_id: "third", message_id: null, intent: "autoresponder" },
  ];
  check(countBotAutoReplies(cls) === 3, "bot replies count distinct auto-reply messages", String(countBotAutoReplies(cls)));
  check(countBotAutoReplyLeads(cls) === 2, "bot reply leads count distinct leads with a bot reply", String(countBotAutoReplyLeads(cls)));
  check(countBotAutoReplies([{ id: 9, lead_id: "x", message_id: "m", intent: "question" }]) === 0,
    "human reply classifications do not count as bot replies");
}

// Legacy unlinked rows fall back to row id so they still count once each.
{
  const rows = [
    { id: "r1", lead_id: null, sent_at: "2026-12-01T09:00:00Z", replied: true, reply_sentiment: "INTERESTED" },
    { id: "r2", lead_id: null, sent_at: "2026-12-01T09:00:00Z", replied: true, reply_sentiment: "INTERESTED" },
  ];
  check(countRepliedLeads(rows) === 2, "unlinked rows count by row id");
  check(countContactedLeads(rows) === 2, "unlinked contacted rows count by row id");
}

// Trend buckets by reply time + distinct lead, not send time.
{
  const day = (n) => new Date(2026, 11, 20 + n, 10, 0, 0).toISOString();
  const now = new Date(2026, 11, 25, 15, 0, 0);
  const from = new Date(2026, 11, 20, 0, 0, 0);
  const emails = [
    // Sent Dec 20, reply arrived Dec 23 (should land in Dec 23 bucket).
    { id: "a1", lead_id: "lead-a", sent_at: day(0), replied: true, reply_sentiment: "INTERESTED", last_lead_msg_at: day(3) },
    // Same lead sent again Dec 21, replied row again same reply-time: must not
    // double count the reply.
    { id: "a2", lead_id: "lead-a", sent_at: day(1), replied: true, reply_sentiment: "INTERESTED", last_lead_msg_at: day(3) },
    // Second lead sent Dec 20 no reply.
    { id: "b1", lead_id: "lead-b", sent_at: day(0), replied: false, reply_sentiment: null },
  ];
  const points = buildReplyTrend(emails, { fromIso: from.toISOString(), nowIso: now.toISOString() });
  const totals = trendTotals(points);
  check(totals.sends === 3, "sends still count every outbound row", String(totals.sends));
  check(totals.replies === 1, "one lead's repeated replied rows count one reply", String(totals.replies));
  check(totals.interested === 1, "one interested lead counts once", String(totals.interested));
  const dec23 = points.find((p) => p.label === new Date(2026, 11, 23).toLocaleDateString(undefined, { month: "short", day: "numeric" }));
  check((dec23?.replies ?? 0) === 1, "the reply is plotted on the day it arrived", JSON.stringify(dec23));
  const dec20 = points.find((p) => p.label === new Date(2026, 11, 20).toLocaleDateString(undefined, { month: "short", day: "numeric" }));
  check((dec20?.replies ?? 0) === 0, "the send day does not get the reply", JSON.stringify(dec20));
  check((dec20?.sends ?? 0) === 2, "the send day still gets its sends", JSON.stringify(dec20));
}

// Shared edge-function metrics must agree with the frontend definition and
// page past PostgREST's default 1000-row response cap.
{
  const rows = [
    { id: "s1", user_id: "u", lead_id: "claire", campaign_id: "uk", sent_at: "2026-12-11T09:00:00Z", replied: false, reply_sentiment: null },
    { id: "s2", user_id: "u", lead_id: "claire", campaign_id: "uk", sent_at: "2026-12-14T09:00:00Z", replied: true, reply_sentiment: "NOT_INTERESTED" },
    { id: "s3", user_id: "u", lead_id: "claire", campaign_id: "uk", sent_at: "2026-12-21T09:00:00Z", replied: true, reply_sentiment: "NOT_INTERESTED" },
    { id: "s4", user_id: "u", lead_id: "claire", campaign_id: "uk", sent_at: "2026-12-25T09:00:00Z", replied: true, reply_sentiment: "NOT_INTERESTED" },
    { id: "s5", user_id: "u", lead_id: "other", campaign_id: "us", sent_at: "2026-12-20T09:00:00Z", replied: true, reply_sentiment: "INTERESTED" },
  ];
  check(sharedContacted(rows) === 2, "shared contacted counts distinct leads", String(sharedContacted(rows)));
  check(sharedReplied(rows) === 2, "shared replied counts distinct leads (Claire once)", String(sharedReplied(rows)));
  check(sharedInterested(rows) === 1, "shared interested counts distinct interested leads", String(sharedInterested(rows)));
  check(Math.abs(sharedReplyRate(rows) - 1) < 1e-9, "shared reply rate is replied leads ÷ contacted leads");
  check(Math.abs(sharedInterestedRate(rows) - 0.5) < 1e-9, "shared interested rate is interested leads ÷ contacted leads");

  const rangeCalls = [];
  const fakeDb = {
    from: () => {
      const filters = {};
      const api = {
        select: () => api,
        eq: (col, val) => { filters[col] = val; return api; },
        gte: (col, val) => { filters[col] = val; return api; },
        order: () => api,
        range: async (from, to) => {
          rangeCalls.push([from, to]);
          const matched = rows.filter((r) =>
            Object.entries(filters).every(([k, v]) => r[k] === v)
          );
          return { data: matched.slice(from, to + 1), error: null };
        },
      };
      return api;
    },
  };
  const all = await fetchReplyRows(fakeDb, { userId: "u", pageSize: 2 });
  check(all.length === 5, "fetchReplyRows pages through every row", String(all.length));
  check(rangeCalls.length === 3, "fetchReplyRows pages 5 rows at page size 2 in 3 requests", JSON.stringify(rangeCalls));
  const repliedOnly = await fetchReplyRows(fakeDb, { userId: "u", pageSize: 2, repliedOnly: true });
  check(repliedOnly.length === 4, "fetchReplyRows repliedOnly still pages all matched rows", String(repliedOnly.length));
  const campRows = await fetchReplyRows(fakeDb, { userId: "u", campaignId: "uk", pageSize: 2 });
  check(campRows.length === 4 && campRows.every((r) => r.campaign_id === "uk"),
    "fetchReplyRows campaign filter applies to every page", String(campRows.length));
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("FAILURES:\n  - " + failures.join("\n  - "));
  process.exit(1);
}
