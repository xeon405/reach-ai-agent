// ============================================================
// SETUP PAYPAL MONTHLY SUBSCRIPTIONS (idempotent)
//
// Creates the live/sandbox PayPal Product and the three monthly Billing Plans
// ($37 Starter, $79 Growth, $149 Agency) used by paypal-create-order, then
// prints their ids. Pass --update-webhook to also extend the existing PayPal
// webhook subscription with the subscription + sale event types the webhook
// handler needs.
//
// Run: node scripts/.ops/setup-paypal-subscriptions.mjs [--update-webhook]
//
// Reads credentials from repo-root .env (never printed):
//   PAYPAL_ENV, PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_WEBHOOK_ID
// ============================================================
import fs from "node:fs";

const env = fs.readFileSync(".env", "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"));
const get = (key) => {
  const line = env.find((l) => l.trim().startsWith(key + "="));
  return line ? line.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "") : "";
};
const clientId = get("PAYPAL_CLIENT_ID");
const clientSecret = get("PAYPAL_CLIENT_SECRET");
const envName = get("PAYPAL_ENV") === "live" ? "live" : "sandbox";
if (!clientId || !clientSecret) {
  console.error("PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET missing from .env");
  process.exit(1);
}
const base = envName === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";

const tokenRes = await fetch(`${base}/v1/oauth2/token`, {
  method: "POST",
  headers: {
    Authorization: "Basic " + Buffer.from(`${clientId}:${clientSecret}`).toString("base64"),
    "Content-Type": "application/x-www-form-urlencoded",
  },
  body: "grant_type=client_credentials",
});
if (!tokenRes.ok) {
  console.error("PayPal auth failed:", tokenRes.status, (await tokenRes.text()).slice(0, 200));
  process.exit(1);
}
const { access_token: token } = await tokenRes.json();
const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

async function api(path, init = {}) {
  const res = await fetch(base + path, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
  return { res, body, text };
}

// 1. Product (reuse existing by name so reruns never duplicate)
const PRODUCT_NAME = "OutshipAi Monthly Plans";
let product = null;
{
  const { res, body } = await api("/v1/catalogs/products?page_size=20&page=1");
  if (res.ok) product = (body?.products ?? []).find((p) => p.name === PRODUCT_NAME) ?? null;
}
if (!product) {
  const { res, body, text } = await api("/v1/catalogs/products", {
    method: "POST",
    headers: { "PayPal-Request-Id": "outshipai-product-monthly-v1" },
    body: JSON.stringify({
      name: PRODUCT_NAME,
      description: "OutshipAi monthly cold-email outreach plans",
      type: "SERVICE",
      category: "SOFTWARE",
    }),
  });
  if (!res.ok) {
    console.error("Product create failed:", res.status, text.slice(0, 400));
    process.exit(1);
  }
  product = body;
}
console.log(`PRODUCT_ID=${product.id}`);

// 2. Three monthly plans (reuse by product + name + amount if present)
const PLANS = [
  { key: "starter", name: "OutshipAi Starter — Monthly", price: "37.00" },
  { key: "growth", name: "OutshipAi Growth — Monthly", price: "79.00" },
  { key: "agency", name: "OutshipAi Agency — Monthly", price: "149.00" },
];
const existingPlans = [];
{
  let page = 1;
  for (;;) {
    const { res, body } = await api(`/v1/billing/plans?product_id=${encodeURIComponent(product.id)}&page_size=20&page=${page}`);
    if (!res.ok) break;
    existingPlans.push(...(body?.plans ?? []));
    if (!body?.links?.some((l) => l.rel === "next")) break;
    page++;
  }
}
const ids = {};
for (const p of PLANS) {
  const existing = existingPlans.find((e) =>
    e.name === p.name && e.status === "ACTIVE" &&
    e.billing_cycles?.[0]?.pricing_scheme?.fixed_price?.value === p.price
  );
  if (existing) {
    ids[p.key] = existing.id;
    console.log(`${p.key.toUpperCase()}_PLAN_ID=${existing.id} (reused)`);
    continue;
  }
  const { res, body, text } = await api("/v1/billing/plans", {
    method: "POST",
    headers: { "PayPal-Request-Id": `outshipai-plan-${p.key}-monthly-v1` },
    body: JSON.stringify({
      product_id: product.id,
      name: p.name,
      description: `OutshipAi ${p.key} plan, billed monthly in USD`,
      status: "ACTIVE",
      billing_cycles: [{
        frequency: { interval_unit: "MONTH", interval_count: 1 },
        tenure_type: "REGULAR",
        sequence: 1,
        total_cycles: 0,
        pricing_scheme: { fixed_price: { value: p.price, currency_code: "USD" } },
      }],
      payment_preferences: {
        auto_bill_outstanding: true,
        setup_fee_failure_action: "CONTINUE",
        payment_failure_threshold: 1,
      },
    }),
  });
  if (!res.ok) {
    console.error(`Plan ${p.key} create failed:`, res.status, text.slice(0, 400));
    process.exit(1);
  }
  ids[p.key] = body.id;
  console.log(`${p.key.toUpperCase()}_PLAN_ID=${body.id} (created)`);
}

// 3. Optionally extend the webhook's subscribed event types.
if (process.argv.includes("--update-webhook")) {
  const webhookUrl = "https://zvohdvopmvzsujktrdmu.supabase.co/functions/v1/paypal-webhook";
  const { res, body } = await api("/v1/notifications/webhooks");
  if (!res.ok) {
    console.error("Could not list webhooks:", res.status);
    process.exit(1);
  }
  const targetId = get("PAYPAL_WEBHOOK_ID");
  const hook = (body?.webhooks ?? []).find((w) => w.id === targetId) ?? (body?.webhooks ?? []).find((w) => w.url === webhookUrl);
  if (!hook) {
    console.error("No matching PayPal webhook found. Set PAYPAL_WEBHOOK_ID in .env.");
    process.exit(1);
  }
  const EVENT_TYPES = [
    "PAYMENT.CAPTURE.COMPLETED",
    "PAYMENT.CAPTURE.DENIED",
    "PAYMENT.CAPTURE.REFUNDED",
    "PAYMENT.CAPTURE.REVERSED",
    "PAYMENT.SALE.COMPLETED",
    "PAYMENT.SALE.DENIED",
    "PAYMENT.SALE.REFUNDED",
    "PAYMENT.SALE.REVERSED",
    "BILLING.SUBSCRIPTION.ACTIVATED",
    "BILLING.SUBSCRIPTION.CANCELLED",
    "BILLING.SUBSCRIPTION.EXPIRED",
    "BILLING.SUBSCRIPTION.SUSPENDED",
    "BILLING.SUBSCRIPTION.PAYMENT.FAILED",
  ];
  const patchRes = await fetch(`${base}/v1/notifications/webhooks/${encodeURIComponent(hook.id)}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify([
      { op: "replace", path: "/event_types", value: EVENT_TYPES.map((name) => ({ name })) },
    ]),
  });
  const patchText = await patchRes.text();
  if (!patchRes.ok) {
    console.error("Webhook update failed:", patchRes.status, patchText.slice(0, 400));
    process.exit(1);
  }
  console.log(`WEBHOOK_UPDATED=${hook.id} (${EVENT_TYPES.length} event types)`);
}
