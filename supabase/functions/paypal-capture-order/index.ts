// ============================================================
// PAYPAL CAPTURE-ORDER — confirm a monthly subscription after approval.
//
// The browser returns from PayPal with a subscription id. We look up our own
// `payments` row (scoped to the caller) to learn the plan and price, verify
// the subscription with PayPal, check the plan/amount, and grant the first
// paid month if the webhook has not settled it already.
//
// Idempotent: a double click, a retried request, or a webhook that already
// settled the row all return success without granting a second period. The
// period end is PayPal's own next_billing_time, so the webhook and this
// function always compute the same date.
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { insertAudit } from "../_shared/audit.ts";
import {
  centsFromValue,
  monthlyPeriodEnd,
  paypalBillingPlanId,
  paypalPlan,
} from "../_shared/paypal-plans.ts";
import { paypalConfigured, paypalRequest } from "../_shared/paypal-api.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

interface PayPalSubscription {
  id?: string;
  status?: string;
  plan_id?: string;
  custom_id?: string;
  billing_info?: {
    next_billing_time?: string;
    last_payment?: {
      amount?: { value?: string; currency_code?: string; total?: string; currency?: string };
      time?: string;
    };
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  if (!paypalConfigured()) return json({ error: "PayPal not configured" }, 500);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
  if (!token) return json({ error: "Not authenticated" }, 401);

  const admin = createClient(supabaseUrl, serviceKey);
  const { data: authData, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !authData.user) return json({ error: "Not authenticated" }, 401);
  const userId = authData.user.id;

  const body = await req.json().catch(() => null);
  const subscriptionId = typeof body?.subscription_id === "string"
    ? body.subscription_id.trim()
    : typeof body?.order_id === "string"
    ? body.order_id.trim()
    : "";
  if (!subscriptionId) return json({ error: "Missing subscription id" }, 400);

  // The subscription must belong to the caller.
  const { data: payment } = await admin
    .from("payments")
    .select("*")
    .eq("provider", "paypal")
    .eq("provider_order_id", subscriptionId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!payment) return json({ error: "Subscription not found" }, 404);

  const plan = paypalPlan(payment.plan);
  if (!plan) {
    console.error("[paypal-capture-order] stored row has unknown plan", subscriptionId, payment.plan);
    return json({ error: "Subscription has an unknown plan" }, 409);
  }

  if (payment.status === "refunded") {
    return json({ error: "This payment was refunded" }, 409);
  }
  if (payment.status === "failed") {
    return json({ error: "This payment attempt failed. Please start a new checkout." }, 409);
  }
  if (payment.status === "paid") {
    const { data: prof } = await admin
      .from("profiles")
      .select("plan, plan_expires_at")
      .eq("id", userId)
      .maybeSingle();
    return json({
      ok: true,
      plan: plan.id,
      plan_expires_at: prof?.plan_expires_at ?? null,
      duplicate: true,
    });
  }

  let sub: PayPalSubscription;
  try {
    const res = await paypalRequest(
      `/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`,
      { method: "GET" },
    );
    if (!res.ok) {
      const text = await res.text();
      console.error("[paypal-capture-order] subscription lookup failed:", res.status, text.slice(0, 300));
      return json({ error: "Could not confirm the subscription with PayPal" }, 502);
    }
    sub = await res.json();
  } catch (e) {
    console.error("[paypal-capture-order] fetch failed:", e instanceof Error ? e.message : e);
    return json({ error: "Could not reach PayPal" }, 502);
  }

  // Trust anchor check: our stored plan must match the PayPal billing plan.
  const expectedPlanId = paypalBillingPlanId(plan);
  if (sub.plan_id && sub.plan_id !== expectedPlanId) {
    console.error("[paypal-capture-order] plan mismatch", subscriptionId, sub.plan_id, expectedPlanId);
    return json({ error: "Subscription plan mismatch — please contact support." }, 409);
  }
  if (sub.custom_id && sub.custom_id !== userId) {
    console.error("[paypal-capture-order] custom_id mismatch", subscriptionId);
    return json({ error: "Subscription ownership check failed." }, 409);
  }

  const status = String(sub.status ?? "").toUpperCase();
  if (status !== "ACTIVE") {
    if (status === "APPROVAL_PENDING" || status === "APPROVED") {
      return json({
        error: "Payment is still pending. Please refresh in a moment.",
        pending: true,
      }, 409);
    }
    return json({ error: "The subscription is not active. Please start checkout again." }, 409);
  }

  // Amount guard: when PayPal exposes the last payment, it must equal the
  // plan price we stored. The plan_id check above already pins the price.
  const lastAmount = sub.billing_info?.last_payment?.amount;
  if (lastAmount) {
    const rawValue = lastAmount.value ?? lastAmount.total;
    const rawCurrency = lastAmount.currency_code ?? lastAmount.currency;
    const capturedCents = centsFromValue(rawValue);
    if (
      capturedCents !== null &&
      (capturedCents !== Number(payment.amount_cents) || (rawCurrency && rawCurrency !== payment.currency))
    ) {
      console.error(
        "[paypal-capture-order] amount mismatch",
        subscriptionId,
        rawValue,
        rawCurrency,
        payment.amount_cents,
        payment.currency,
      );
      return json({ error: "Payment amount mismatch — please contact support." }, 409);
    }
  } else {
    console.warn("[paypal-capture-order] subscription active without last_payment detail", subscriptionId);
  }

  const periodEnd = monthlyPeriodEnd(sub.billing_info?.next_billing_time, new Date());
  const paidAt = new Date().toISOString();

  const { data: settled, error: payErr } = await admin
    .from("payments")
    .update({
      status: "paid",
      method: "paypal",
      paid_at: paidAt,
      failure_reason: null,
    })
    .eq("id", payment.id)
    .eq("status", "created")
    .select("id");

  if (payErr) {
    console.error("[paypal-capture-order] payments update failed:", payErr.message);
    return json({ error: "Payment confirmed but not recorded — contact support." }, 500);
  }
  if (!settled || settled.length === 0) {
    // The webhook (or a parallel click) settled it first.
    return json({ ok: true, plan: plan.id, plan_expires_at: periodEnd, duplicate: true });
  }

  const { error: profErr } = await admin.from("profiles").update({
    plan: plan.id,
    plan_expires_at: periodEnd,
    paypal_subscription_id: subscriptionId,
  }).eq("id", userId);
  if (profErr) {
    console.error("[paypal-capture-order] profile grant failed:", profErr.message);
    return json({ error: "Payment confirmed but plan not updated — contact support." }, 500);
  }

  await admin.from("billing_events").insert({
    user_id: userId,
    payment_id: payment.id,
    event: "payment.captured",
    plan: plan.id,
    amount_cents: payment.amount_cents,
    currency: payment.currency,
    payload: {
      provider: "paypal",
      paypal_subscription_id: subscriptionId,
      paypal_plan_id: sub.plan_id ?? null,
      next_billing_time: sub.billing_info?.next_billing_time ?? null,
      confirmed_via: "return",
    },
  });
  await insertAudit(admin as any, {
    user_id: userId,
    event: "billing.plan_granted",
    payload: {
      plan: plan.id,
      provider: "paypal",
      subscription_id: subscriptionId,
      period_end: periodEnd,
    },
  });

  return json({
    ok: true,
    plan: plan.id,
    plan_expires_at: periodEnd,
    subscription_id: subscriptionId,
  });
});
