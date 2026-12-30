// PayPal monthly plan catalog + period helpers.
// Run: deno run supabase/functions/_shared/paypal-plans.test.ts
import {
  addUtcMonths,
  amountValue,
  centsFromValue,
  monthlyPeriodEnd,
  paypalBillingPlanId,
  paypalPlan,
} from "./paypal-plans.ts";

let passed = 0;
const failures: string[] = [];
function eq(actual: unknown, expected: unknown, label: string) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) {
    passed++;
    console.log(`  ok   ${label}`);
  } else {
    failures.push(`${label} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    console.log(`  FAIL ${label} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

eq(paypalPlan("starter")?.amountCents, 3700, "starter is $37");
eq(paypalPlan("growth")?.amountCents, 7900, "growth is $79");
eq(paypalPlan("agency")?.amountCents, 14900, "agency is $149");
eq(paypalPlan("nope"), null, "unknown plan is rejected");
eq(amountValue(3700), "37.00", "amount formatting");
eq(centsFromValue("79.00"), 7900, "amount parsing");

for (const id of ["starter", "growth", "agency"] as const) {
  const plan = paypalPlan(id)!;
  const billingId = paypalBillingPlanId(plan);
  if (/^P-[A-Z0-9]+$/.test(billingId)) {
    passed++;
    console.log(`  ok   ${id} has a billing plan id`);
  } else {
    failures.push(`${id} has invalid PayPal billing plan id ${billingId}`);
    console.log(`  FAIL ${id} invalid PayPal plan id ${billingId}`);
  }
}

eq(
  addUtcMonths(new Date("2026-01-31T10:00:00.000Z"), 1).toISOString(),
  "2026-02-28T10:00:00.000Z",
  "end-of-month clamps to February",
);
eq(
  addUtcMonths(new Date("2028-01-31T10:00:00.000Z"), 1).toISOString(),
  "2028-02-29T10:00:00.000Z",
  "leap-year end-of-month clamps to Feb 29",
);
eq(
  monthlyPeriodEnd("2027-01-15T08:00:00.000Z", new Date("2026-12-15T08:00:00.000Z")),
  "2027-01-15T08:00:00.000Z",
  "PayPal next_billing_time is authoritative",
);
eq(
  monthlyPeriodEnd(undefined, new Date("2026-12-15T08:00:00.000Z")),
  "2027-01-15T08:00:00.000Z",
  "missing next_billing_time falls back to one month",
);
eq(
  monthlyPeriodEnd("2020-01-01T00:00:00.000Z", new Date("2026-12-15T08:00:00.000Z")),
  "2027-01-15T08:00:00.000Z",
  "stale next_billing_time falls back to one month",
);

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("FAILURES:\n" + failures.map((f) => "  - " + f).join("\n"));
  process.exit(1);
}
console.log("NO FAILURES");
