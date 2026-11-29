// ============================================================
// PAYPAL CONFIG — tells the signed-in billing page which PayPal
// environment and public client id to load.
//
// The client id is public by design (the browser SDK needs it). The
// secret and webhook id never leave the server. Reading this at runtime
// avoids a build-time VITE_ variable, so switching sandbox -> live is a
// secret change, not a frontend rebuild.
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
  if (!token) return json({ error: "Not authenticated" }, 401);

  const admin = createClient(supabaseUrl, serviceKey);
  const { data: authData, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !authData.user) return json({ error: "Not authenticated" }, 401);

  const clientId = (Deno.env.get("PAYPAL_CLIENT_ID") ?? "").trim();
  const env =
    (Deno.env.get("PAYPAL_ENV") ?? "sandbox").trim().toLowerCase() === "live" ? "live" : "sandbox";
  const enabled = Deno.env.get("PAYPAL_CHECKOUT_ENABLED") === "true" && clientId.length > 0;

  return json({ enabled, client_id: clientId, env });
});
