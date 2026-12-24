// Live proof of the first-touch email path, without touching the owner's
// account, leads, or mailbox.
//
// It creates a disposable user + lead that mirror a real US healthcare
// staffing agency, calls the DEPLOYED generate-email function (the same
// prompt the sender now uses), checks the deterministic subject + CTA line,
// prints what came back, then deletes the user and the lead. Nothing is sent.
//
//   node scripts/.ops/proof-generate-email.mjs
import { getEnv } from "./_db.mjs";

const BASE = getEnv("SUPABASE_URL").replace(/\/$/, "");
const KEY = getEnv("SUPABASE_SERVICE_ROLE_KEY");
const stamp = Date.now();
const email = `proof+${stamp}@out-ship.com`;
const password = `Pf!${stamp}aZ9x`;
const OFFER = "cold email written and sent from your own Gmail, with short follow-ups";
const LEAD_COMPANY = "Ally Healthcare Staffing";
const BOOKING_LINK = "https://cal.com/outshipai/15min";
const EXPECTED_SUBJECT = `${LEAD_COMPANY} cold outbound`;
const EXPECTED_CTA = `Want to take a look? ${BOOKING_LINK}`;

const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };

async function call(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, { ...opts, headers: { ...H, ...(opts.headers ?? {}) } });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}: ${typeof body === "string" ? body.slice(0, 300) : JSON.stringify(body).slice(0, 300)}`);
  return body;
}

let userId = null;
let leadId = null;
try {
  const created = await call("/auth/v1/admin/users", {
    method: "POST",
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  userId = created.id;
  console.log(`disposable user: ${userId}`);

  const session = await call("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  const jwt = session.access_token;

  // The profile is created by a trigger on signup; fill it with a real sender
  // identity + CTA link so the draft is not written by a blank account.
  await call(`/rest/v1/profiles?id=eq.${userId}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      name: "OutshipAi",
      company: "OutshipAi",
      offer: OFFER,
      email_voice: "Short, plain, no hype. One specific thing about them, one sentence on what we do, one question.",
      website_url: "https://out-ship.com",
      booking_link: BOOKING_LINK,
    }),
  });

  const leads = await call("/rest/v1/leads", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      user_id: userId,
      name: LEAD_COMPANY,
      company: LEAD_COMPANY,
      email: "proof@example.com",
      city: "Austin",
      country: "USA",
      category: "Healthcare staffing agency",
      address: "600 Congress Ave, Austin, TX 78701",
      website: "https://allyhealthcarestaffing.com",
      status: "new",
    }),
  });
  leadId = leads[0].id;

  const out = await fetch(`${BASE}/functions/v1/generate-email`, {
    method: "POST",
    headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      leadId,
      leadName: "",
      leadCompany: LEAD_COMPANY,
      leadJobTitle: "",
      yourCompany: "OutshipAi",
      yourOffer: OFFER,
    }),
  });
  const data = await out.json();
  if (!out.ok || data.error) throw new Error(`generate-email -> HTTP ${out.status}: ${JSON.stringify(data).slice(0, 300)}`);

  const body = String(data.content ?? "");
  const checks = [
    ["subject is deterministic <Company> cold outbound", data.subject === EXPECTED_SUBJECT, `got ${JSON.stringify(data.subject)}`],
    ["CTA line has the booking link", body.includes(EXPECTED_CTA), "expected deterministic CTA line"],
    ["opt-out line is the plain-text reply opt-out", body.includes('Reply "no" if you\'d rather not hear from me.'), "missing plain-text opt-out"],
  ];

  console.log(`\nfallback_used: ${data.fallback_used}`);
  console.log(`subject: ${data.subject}`);
  console.log("\n--- body ---");
  console.log(data.content);
  console.log("--- end ---\n");
  for (const b of data.blocked ?? []) console.log(`removed: ${JSON.stringify(b.sentence)} — ${b.reason}`);
  if (!(data.blocked ?? []).length) console.log("removed: nothing");
  console.log(`\nfacts: ${(data.facts ?? []).length} · claims: ${(data.claims ?? []).length}`);
  for (const [label, ok, detail] of checks) {
    console.log(`proof ${ok ? "ok  " : "FAIL"} — ${label}${ok ? "" : ` (${detail})`}`);
  }
  if (checks.some(([, ok]) => !ok)) throw new Error("live proof expectations failed");
} finally {
  if (leadId) await call(`/rest/v1/leads?id=eq.${leadId}`, { method: "DELETE", headers: { Prefer: "return=minimal" } }).catch(() => {});
  if (userId) await call(`/auth/v1/admin/users/${userId}`, { method: "DELETE" }).catch(() => {});
  console.log("teardown: lead and user deleted");
}
