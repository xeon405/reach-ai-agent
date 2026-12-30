// Meetings MVP helper proof: Upcoming/Past split, safe links, manual-booking row.
// Run: node scripts/.stage8/meetings-mvp.test.mjs
import {
  buildManualMeetingRow,
  defaultMeetingTimeLocal,
  formatMeetingTime,
  meetingLinkList,
  meetingTimestamp,
  safeExternalUrl,
  splitMeetings,
} from "../../src/lib/meetings.ts";

let passed = 0;
const failures = [];
function check(ok, label, detail) {
  if (ok) { passed++; console.log(`  ok   ${label}${detail ? " — " + detail : ""}`); }
  else { failures.push(label); console.log(`  FAIL ${label}${detail ? " — " + detail : ""}`); }
}

const now = Date.UTC(2026, 11, 30, 12, 0, 0);
const iso = (ms) => new Date(ms).toISOString();

// ---- Upcoming / Past split ----
{
  const rows = [
    { id: "future", status: "scheduled", start_time: iso(now + 3600_000), booked_at: iso(now - 1000) },
    { id: "past-scheduled", status: "scheduled", start_time: iso(now - 3600_000), booked_at: iso(now - 7200_000) },
    { id: "no-start", status: "scheduled", start_time: null, booked_at: iso(now - 5000) },
    { id: "cancelled-future", status: "cancelled", start_time: iso(now + 7200_000), booked_at: iso(now) },
    { id: "completed", status: "completed", start_time: iso(now + 5000), booked_at: iso(now) },
    { id: "later", status: "scheduled", start_time: iso(now + 7200_000), booked_at: iso(now) },
  ];
  const { upcoming, past } = splitMeetings(rows, now);
  check(upcoming.map((m) => m.id).join(",") === "future,later,no-start", "upcoming is sorted soonest-first and puts undated scheduled last", upcoming.map((m) => m.id).join(","));
  check(past.map((m) => m.id).join(",") === "cancelled-future,completed,past-scheduled", "past holds non-scheduled and past meetings newest-first", past.map((m) => m.id).join(","));
  check(meetingTimestamp({ id: "x", start_time: iso(now), booked_at: iso(now - 999) }) === now, "start_time beats booked_at");
  check(meetingTimestamp({ id: "x", start_time: null, booked_at: iso(now) }) === now, "booked_at fallback");
}

// ---- Links: http(s) only ----
{
  check(safeExternalUrl("https://meet.example.com/abc") === "https://meet.example.com/abc", "https allowed");
  check(safeExternalUrl(" javascript:alert(1)") === null, "javascript URL rejected");
  check(safeExternalUrl("data:text/html,hi") === null, "data URL rejected");
  check(safeExternalUrl("not a url") === null, "plain text rejected");
  const links = meetingLinkList({
    join_url: "https://zoom.us/j/1",
    reschedule_url: "https://calendly.com/r",
    cancel_url: "javascript:alert(1)",
    scheduling_url: "https://calendly.com/jane",
  });
  check(links.map((l) => `${l.label}:${l.url}`).join("|") === "Join meeting:https://zoom.us/j/1|Reschedule:https://calendly.com/r|Booking page:https://calendly.com/jane", "link list drops unsafe URLs", JSON.stringify(links));
  check(meetingLinkList(null).length === 0, "null metadata has no links");
}

// ---- Manual meeting row ----
{
  const built = buildManualMeetingRow({
    userId: "user-1",
    leadId: "lead-1",
    campaignId: "camp-1",
    inviteeEmail: "lead@example.com",
    startTimeIso: "2026-12-31T10:00:00.000Z",
    timezone: "Asia/Kolkata",
    joinUrl: "https://meet.example.com/room",
    note: "Asked for a demo",
    source: "booking_request",
    classificationId: 42,
    now: new Date(now),
  });
  check(built.ok, "valid manual meeting builds");
  if (built.ok) {
    const r = built.row;
    check(r.provider === "manual" && r.status === "scheduled", "row uses provider=manual and status=scheduled");
    check(r.start_time === "2026-12-31T10:00:00.000Z" && r.end_time === "2026-12-31T10:30:00.000Z", "end_time is start + 30 minutes");
    check(r.timezone === "Asia/Kolkata" && r.invitee_email === "lead@example.com", "timezone and invitee email saved");
    check(r.metadata.join_url === "https://meet.example.com/room" && r.metadata.source === "booking_request" && r.metadata.classification_id === 42, "metadata keeps join link, source and classification");
    check(r.booked_at === iso(now), "booked_at saved");
  }
  const noStart = buildManualMeetingRow({ userId: "u", leadId: "l" });
  check(noStart.ok && noStart.row.start_time === null && noStart.row.end_time === null, "start time optional");
  const badUrl = buildManualMeetingRow({ userId: "u", leadId: "l", joinUrl: "javascript:alert(1)" });
  check(!badUrl.ok && /http/.test(badUrl.error), "invalid join link rejected");
  const noLead = buildManualMeetingRow({ userId: "u", leadId: "  " });
  check(!noLead.ok, "missing lead rejected");
  const badTime = buildManualMeetingRow({ userId: "u", leadId: "l", startTimeIso: "not-a-date" });
  check(!badTime.ok, "invalid time rejected");
}

// ---- Display helpers ----
{
  const def = defaultMeetingTimeLocal(new Date(2026, 11, 30, 12, 25, 0));
  check(def === "2026-12-30T13:00", "default meeting time is the next full hour", def);
  check(formatMeetingTime(null) === "Time not set", "missing time label");
  check(formatMeetingTime("2026-12-31T10:00:00.000Z", "Not/AZone").length > 0, "invalid timezone falls back safely");
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("FAILURES:");
  for (const f of failures) console.log("  - " + f);
  process.exit(1);
}
console.log("NO FAILURES");
