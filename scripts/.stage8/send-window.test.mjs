// Unit proof for campaign delivery modes:
//   smart   = hold until recipient local 08:00-10:59
//   instant = bypass ONLY the recipient-hours window
// Run: node scripts/.stage8/send-window.test.mjs
import {
  businessWindow,
  enqueueWindowHold,
  isInstantDelivery,
} from "../../supabase/functions/_shared/send-window.ts";

let passed = 0;
const failures = [];
function check(ok, label, detail) {
  if (ok) { passed++; console.log(`  ok   ${label}${detail ? " — " + detail : ""}`); }
  else { failures.push(label); console.log(`  FAIL ${label}${detail ? " — " + detail : ""}`); }
}

// 2026-12-30 17:19 UTC = 22:49 IST (India) — the live "Test" campaign launch.
// At 17:19 UTC it is 09:19 in US Pacific (open) but 22:49 in India (closed).
const closedIndia = new Date("2026-12-30T17:19:10.000Z");
const indiaLead = { email: "skmohd84390@gmail.com", country: "India", address: null };

{
  check(isInstantDelivery("instant"), "instant is instant");
  check(isInstantDelivery(" Instant "), "instant is case/space-insensitive");
  check(!isInstantDelivery("smart"), "smart is not instant");
  check(!isInstantDelivery(null), "null stays smart");
  check(!isInstantDelivery(undefined), "undefined stays smart");
  check(!isInstantDelivery(""), "empty stays smart");
  check(!isInstantDelivery("INSTANTLY"), "unknown value stays smart");
}

{
  const smartWin = businessWindow(indiaLead, closedIndia, "Asia/Calcutta");
  check(!smartWin.open && smartWin.localHour > 22, "smart is closed at 22:49 IST", `localHour=${smartWin.localHour}`);
  const hold = enqueueWindowHold(indiaLead, "smart", closedIndia, "Asia/Calcutta");
  check(hold instanceof Date, "smart returns a hold date");
  const holdMs = hold?.getTime() ?? 0;
  check(
    holdMs >= Date.parse("2026-12-31T02:30:00.000Z") && holdMs <= Date.parse("2026-12-31T02:31:00.000Z"),
    "smart holds until 08:00 IST next morning",
    hold?.toISOString(),
  );
  const holdInstant = enqueueWindowHold(indiaLead, "instant", closedIndia, "Asia/Calcutta");
  check(holdInstant === null, "instant never holds for recipient local morning");
}

{
  // US Pacific: 17:19 UTC = 09:19 local, inside the 08:00-10:59 window.
  const usLead = { email: "prospect@example.com", country: "USA", address: "Austin, TX" };
  const openNow = new Date("2026-12-30T17:19:10.000Z");
  check(enqueueWindowHold(usLead, "smart", openNow, "UTC") === null, "smart queues immediately during local morning");
  check(enqueueWindowHold(usLead, "instant", openNow, "UTC") === null, "instant queues immediately during local morning");
}

{
  // 01:00 UTC = 17:00 Pacific (closed) — instant must not pretend tomorrow.
  const evening = new Date("2026-12-31T01:00:00.000Z");
  const usLead = { email: "prospect@example.com", country: "USA", address: "Austin, TX" };
  check(businessWindow(usLead, evening, "UTC").open === false, "smart is closed at 17:00 Pacific");
  check(enqueueWindowHold(usLead, "smart", evening, "UTC") instanceof Date, "smart holds at 17:00 Pacific");
  check(enqueueWindowHold(usLead, "instant", evening, "UTC") === null, "instant sends at 17:00 Pacific");
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("FAILURES:");
  for (const f of failures) console.log("  - " + f);
  process.exit(1);
}
console.log("NO FAILURES");
