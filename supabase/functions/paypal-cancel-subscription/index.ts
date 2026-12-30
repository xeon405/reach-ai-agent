// ============================================================
// PAYPAL CANCEL-SUBSCRIPTION — self-serve monthly cancellation.
//
// Cancels the caller's active PayPal subscription so it stops renewing, and
// clears the stored subscription id. The paid month is not cut short: the
// plan stays active until profiles.plan_expires_at, then effective_plan()
// drops the account to free automatically.
//
// Auth: the caller's Supabase session JWT. The subscription id comes from the
// caller's own profile row, never from the request body.
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { insertAudit } from "../_shared/audit.ts";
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!paypalConfigured()) return json({ error: "PayPal not configured" }, 500);

  const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
  if (!token) return json({ error: "Not authenticated" }, 401);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  const { data: authData, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !authData.user) return json({ error: "Not authenticated" }, 401);
  const userId = authData.user.id;

  const { data: profile } = await admin
    .from("profiles")
    .select("plan, plan_expires_at, paypal_subscription_id")
    .eq("id", userId)
    .maybeSingle();
  if (!profile?.paypal_subscription_id) {
    return json({ error: "There is no active monthly subscription to cancel." }, 409);
  }
  const subscriptionId = String(profile.paypal_subscription_id);

  let alreadyEnded = false;
  try {
    const current = await paypalRequest(
      `/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`,
      { method: "GET" },
    );
    if (current.ok) {
      const body = await current.json();
      const status = String(body?.status ?? "").toUpperCase();
      alreadyEnded = status === "CANCELLED" || status === "EXPIRED";
    }
  } catch (e) {
    console.error("[paypal-cancel-subscription] lookup failed:", e instanceof Error ? e.message : e);
  }

  if (!alreadyEnded) {
    try {
      const res = await paypalRequest(
        `/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
        {
          method: "POST",
          body: JSON.stringify({ reason: "Customer canceled from the Billing page" }),
        },
      );
      if (!res.ok && res.status !== 422) {
        const text = await res.text();
        console.error("[paypal-cancel-subscription] cancel failed:", res.status, text.slice(0, 300));
        return json({ error: "Could not cancel the subscription with PayPal. Please try again." }, 502);
      }
    } catch (e) {
      console.error("[paypal-cancel-subscription] fetch failed:", e instanceof Error ? e.message : e);
      return json({ error: "Could not reach PayPal" }, 502);
    }
  }

  // Keep the paid period; only stop future renewals. If a legacy row has no
  // expiry at all, do not leave it permanent after cancelling.
  const hasExpiry = Boolean(profile.plan_expires_at);
  const patch = hasExpiry
    ? { paypal_subscription_id: null }
    : { paypal_subscription_id: null, plan: "free", plan_expires_at: null };
  const { error: updErr } = await admin.from("profiles").update(patch).eq("id", userId);
  if (updErr) {
    console.error("[paypal-cancel-subscription] profile update failed:", updErr.message);
    return json({ error: "Subscription canceled but your account was not updated — contact support." }, 500);
  }

  await admin.from("billing_events").insert({
    user_id: userId,
    payment_id: null,
    event: "subscription.cancelled",
    plan: hasExpiry ? profile.plan : "free",
    amount_cents: null,
    currency: null,
    payload: {
      provider: "paypal",
      paypal_subscription_id: subscriptionId,
      canceled_by: "user",
      access_until: hasExpiry ? profile.plan_expires_at : null,
    },
  });
  await insertAudit(admin as any, {
    user_id: userId,
    event: "billing.subscription_cancelled",
    payload: {
      provider: "paypal",
      subscription_id: subscriptionId,
      canceled_by: "user",
      access_until: hasExpiry ? profile.plan_expires_at : null,
    },
  });

  return json({
    ok: true,
    plan: hasExpiry ? profile.plan : "free",
    plan_expires_at: hasExpiry ? profile.plan_expires_at : null,
    canceled: true,
  });
});
