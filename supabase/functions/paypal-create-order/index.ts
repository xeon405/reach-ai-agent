// ============================================================
// PAYPAL CREATE-ORDER — start a monthly subscription.
//
// The browser sends a PLAN ID, never an amount. We look the plan
// up in the shared catalog and create a PayPal Billing Subscription
// against the matching monthly Billing Plan, so a tampered client
// cannot choose what it pays. The subscription id is written to
// `payments` (status=created) with the user id resolved from the
// caller's session JWT — never from the request body.
//
// Auth: the caller's Supabase session JWT. The uid comes from
// getUser(), not from anything the client sent.
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { paypalBillingPlanId, paypalPlan } from "../_shared/paypal-plans.ts";
import { paypalConfigured, paypalEnv, paypalRequest, requestId } from "../_shared/paypal-api.ts";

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

interface PayPalSubscriptionResponse {
  id?: string;
  status?: string;
  links?: Array<{ rel?: string; href?: string; method?: string }>;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  if (!paypalConfigured()) return json({ error: "PayPal not configured" }, 500);

  // Go-live gate. Until checkout has been proven end to end in this
  // environment, we refuse to mint a subscription. Taking money we cannot yet
  // deliver is worse than a dead button: fail-closed, not fail-open.
  if (Deno.env.get("PAYPAL_CHECKOUT_ENABLED") !== "true") {
    return json({ error: "Payments are being switched on. Please try again shortly." }, 503);
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace("Bearer ", "");
  if (!token) return json({ error: "Not authenticated" }, 401);

  // Resolve the caller server-side; the body's user_id is never trusted.
  const admin = createClient(supabaseUrl, serviceKey);
  const { data: authData, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !authData.user) return json({ error: "Not authenticated" }, 401);
  const userId = authData.user.id;
  const userEmail = authData.user.email ?? null;

  const body = await req.json().catch(() => null);
  const plan = paypalPlan(body?.plan);
  if (!plan) return json({ error: "Unknown plan" }, 400);

  // One live monthly subscription per account. Starting a second one would
  // bill twice, so the server refuses until the current one is canceled.
  const { data: prof } = await admin
    .from("profiles")
    .select("paypal_subscription_id")
    .eq("id", userId)
    .maybeSingle();
  if (prof?.paypal_subscription_id) {
    return json({
      error: "You already have an active monthly subscription. Cancel it from Billing before starting another.",
    }, 409);
  }

  // Where PayPal sends the buyer back after approval. Only our own origins
  // are honored; anything else falls back to production (no open redirect).
  const allowedOrigins = new Set(["https://out-ship.com", "https://www.out-ship.com"]);
  const requestOrigin = req.headers.get("origin") ?? "";
  const site =
    allowedOrigins.has(requestOrigin) || /^http:\/\/localhost(:\d+)?$/.test(requestOrigin)
      ? requestOrigin
      : "https://out-ship.com";

  // Idempotency: a replayed create with the same key must not mint a
  // second subscription. The client sends a key derived from
  // (user, plan, minute bucket); we also fall back to the same shape.
  const idempotencyKey = typeof body?.idempotency_key === "string"
    ? body.idempotency_key.slice(0, 64)
    : `${userId}:${plan.id}:sub:${Math.floor(Date.now() / 60000)}`;

  const { data: existing } = await admin
    .from("payments")
    .select("id, provider_order_id, amount_cents, currency, plan, status, notes")
    .eq("user_id", userId)
    .eq("provider", "paypal")
    .eq("idempotency_key", idempotencyKey)
    .eq("status", "created")
    .maybeSingle();
  if (existing?.provider_order_id) {
    const savedUrl = existing.notes && typeof existing.notes.approve_url === "string"
      ? existing.notes.approve_url
      : null;
    return json({
      subscription_id: existing.provider_order_id,
      order_id: existing.provider_order_id,
      approve_url: savedUrl,
      amount_cents: existing.amount_cents,
      currency: existing.currency,
      plan: existing.plan,
      reused: true,
    });
  }

  let subscription: PayPalSubscriptionResponse;
  try {
    const res = await paypalRequest("/v1/billing/subscriptions", {
      method: "POST",
      headers: { "PayPal-Request-Id": requestId("sub", idempotencyKey) },
      body: JSON.stringify({
        plan_id: paypalBillingPlanId(plan),
        custom_id: userId,
        ...(userEmail ? { subscriber: { email_address: userEmail } } : {}),
        application_context: {
          brand_name: "OutshipAi",
          locale: "en-US",
          shipping_preference: "NO_SHIPPING",
          user_action: "SUBSCRIBE_NOW",
          return_url: `${site}/billing?paypal=return`,
          cancel_url: `${site}/billing?paypal=cancel`,
        },
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      console.error("[paypal-create-order] paypal error:", res.status, text.slice(0, 300));
      return json({ error: "Could not start checkout" }, 502);
    }
    subscription = await res.json();
  } catch (e) {
    console.error("[paypal-create-order] fetch failed:", e instanceof Error ? e.message : e);
    return json({ error: "Could not reach PayPal" }, 502);
  }

  if (!subscription?.id) {
    console.error("[paypal-create-order] missing subscription id in response");
    return json({ error: "Could not start checkout" }, 502);
  }
  const approveUrl = subscription.links?.find((l) => l.rel === "approve")?.href ?? null;
  if (!approveUrl) {
    console.error("[paypal-create-order] missing approve link for subscription", subscription.id);
    return json({ error: "Could not start checkout" }, 502);
  }

  const { error: insErr } = await admin.from("payments").insert({
    user_id: userId,
    provider: "paypal",
    provider_order_id: subscription.id,
    plan: plan.id,
    amount_cents: plan.amountCents,
    currency: plan.currency,
    status: "created",
    source: "subscription",
    idempotency_key: idempotencyKey,
    notes: {
      email: userEmail,
      paypal_env: paypalEnv(),
      subscription_id: subscription.id,
      approve_url: approveUrl,
    },
  });
  if (insErr && !String(insErr.message ?? "").includes("duplicate key")) {
    console.error("[paypal-create-order] payments insert failed:", insErr.message);
  }

  return json({
    subscription_id: subscription.id,
    order_id: subscription.id,
    approve_url: approveUrl,
    plan: plan.id,
    amount_cents: plan.amountCents,
    currency: plan.currency,
    billing_interval: "month",
    // Client ids are public by design; the browser SDK needs one. We return
    // the server's value so the deployed page cannot silently use a stale
    // build-time id after a sandbox -> live switch.
    client_id: Deno.env.get("PAYPAL_CLIENT_ID") ?? "",
    env: paypalEnv(),
  });
});
