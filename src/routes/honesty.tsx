import { createFileRoute, Link } from "@tanstack/react-router";
import { EnOnlyNotice } from "@/components/EnOnlyNotice";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { HeartHandshake, CheckCircle2, AlertTriangle, CreditCard } from "lucide-react";

export const Route = createFileRoute("/honesty")({
  head: () => ({
    meta: [
      { title: "Honesty Charter — What We Do & Don't Do | OutshipAi" },
      {
        name: "description",
        content:
          "Exactly what OutshipAi does today, exactly what it does not do yet, and the twelve rules we hold ourselves to. No exaggeration, no fake numbers.",
      },
    ],
  }),
  component: HonestyPage,
});

/**
 * Every line here was checked against the shipped product before this page
 * was written. If a feature is removed, the line comes off this list — the
 * list is a promise, not marketing.
 */
const CAN = [
  "Write a personalised first email for each contact with AI, from your offer and your ideal-customer description. Every checkable claim about the business must trace to a stored fact and a source.",
  "Send from your own connected Gmail or Google Workspace address, so replies come straight to you.",
  "Deliver into each contact's local morning, with a gradual send ramp that slows down automatically if bounce or complaint signals appear.",
  "Follow up on day 3, 7 and 14, then start a fresh thread every six months, until someone replies or unsubscribes.",
  "Detect replies and draft an answer for you to review. With Autopilot replies switched on for a campaign, the AI can answer simple replies from the offer details you gave it; anything that needs a human is handed to you.",
  "Find business leads from public directories (OpenStreetMap and Google Maps) or import your own contacts. The finder returns businesses, not named people, and only reads what a listing publishes.",
  "Import and export CSV, and paste up to 500 contacts at once.",
  "Test two subject lines against each other on a campaign (A/B).",
  "Write in Arabic as well as English.",
  "Enforce exact limits in the database, not just the interface: free is 15 emails/day and 100 in total with 25 leads and 1 campaign; paid plans are 50 / 200 / 500 emails per day, 250 / 1,000 / 5,000 leads, and 1 / 5 / unlimited campaigns. Your agent hard-stops at the cap — there is no overage charge, because there is no overage.",
  "Accept payment by card or with a PayPal account through PayPal's checkout, as a monthly subscription you can cancel anytime from Billing.",
];

const CANNOT = [
  "We cannot guarantee your email lands in the inbox. Spam filtering belongs to the recipient's provider, not to us. We can keep your sending volume safe and screen for spam-triggering language; nobody can promise placement.",
  "Most directory listings do not publish an email address. Our system re-visits saved businesses in the background to pick one up when it appears, but many businesses only offer a contact form. Importing your own contacts is still the fastest route.",
  "The finder returns businesses, not named people. Directories tell us the company, its website and its phone number — never the owner's name or private address. When a site does publish a person's address (for example sarah.chen@acme.com) we keep the name and use it in the greeting. When a site publishes only a shared inbox (info@, hello@, contact@, sales@), we do not invent a person, and sending to those addresses is switched off because the greeting would expose it as bulk mail. Finding a named decision-maker needs a people-data provider, which we do not resell or bundle. That is the honest limit of lead discovery today.",
  "AI-written drafts are strong but not perfect. Read every draft and every AI-drafted reply before it goes out.",
  "Open tracking uses a standard invisible pixel, so opens are approximate and contacts using strict privacy tools or text-only inboxes may not be counted. Replies and bounces are tracked accurately; reply sentiment is AI-classified and can occasionally be wrong. Automated AI replies sent while Autopilot replies is on carry an opt-out line but do not yet include the postal-address footer that first emails and follow-ups carry.",
  "Some parts of the app interior are still English-only. The marketing site and customer emails are fully bilingual.",
  "Scheduled sending delivers into each contact's local morning, worked out from the country stored on the lead. A country with several time zones gets one window, chosen so nobody is emailed before 8am, and a lead with no country is sent 8–11am UTC. We cannot control the exact minute.",
  "Support is handled by a person, usually within 24 hours. We are a small team, so a reply can occasionally take a little longer.",
  "We do not offer a done-for-you or agency service. Everything on this site is self-serve software you run yourself.",
  "Card checkout is provided by PayPal and depends on their own risk checks. Buyers in some countries, or with cards PayPal declines, may be asked to log in to a PayPal account or may be unable to pay by card. PayPal decides this per buyer — we cannot override it.",
  "This is a young product. Some rough edges exist. We fix reported issues fast.",
];

const CHARTER = [
  {
    rule: "We disclose our flaws before you pay",
    detail:
      "The list above is our complete current list of limitations. Read it before you buy — we would rather lose a sale than mislead a customer.",
  },
  {
    rule: "We hide nothing",
    detail:
      "Our live statistics come straight from production data — real sends, real replies, updated continuously. If the numbers look small, it is because we are young and honest, not because we rounded up.",
    link: { to: "/stats", label: "See the real numbers" },
  },
  {
    rule: "We never exaggerate",
    detail:
      "Every feature claim on this site maps to something you can test today. If we remove a feature, the claim comes off the site the same day. We do not promise outcomes we do not control — that is why we do not claim to beat spam filters.",
  },
  {
    rule: "We take no false oaths",
    detail:
      "No fabricated testimonials. No fake user counters. No invented press logos. No countdown timers pretending things expire. What you see is everything there is.",
  },
  {
    rule: "We separate software from promises",
    detail:
      "Some things are commitments from real people, not code: a person answers support, usually within 24 hours, and the 14-day money-back guarantee is honored without forms. We mark them as commitments because you cannot test them from a features list.",
  },
  {
    rule: "We honor our commitments",
    detail:
      "Paid features work as described. If we ever fail this standard, tell us and we will make it right — including refunds.",
    link: { to: "/terms", label: "Read our Terms" },
  },
  {
    rule: "We fix what we get wrong",
    detail:
      "If you find something broken or misdescribed — a feature that does not work as described, or a limitation we failed to list — tell us at any time. There is no time limit on reporting. We confirm it, fix it as soon as we can, and say publicly that we got it wrong. The 14-day money-back guarantee is separate and unaffected.",
    link: { to: "/refunds", label: "Refund policy" },
  },
  {
    rule: "We give exact measures",
    detail:
      "Every plan states its exact daily email cap; the free plan also states its 100-email lifetime cap. Your agent hard-stops at the limit — you will never be silently throttled or surprised with overage charges.",
  },
  {
    rule: "Our pricing is fully upfront",
    detail:
      "The price on the card is the entire monthly price we charge. No add-on fees, no hidden charges, no bait-and-switch, and you can cancel anytime.",
    link: { to: "/billing", label: "See plans" },
  },
  {
    rule: "We do not manipulate markets",
    detail:
      "No artificial scarcity ('only 3 spots left!'), no fake discounts from inflated 'original' prices, no dark patterns at checkout.",
  },
  {
    rule: "Your right of return is guaranteed",
    detail:
      "14-day money-back guarantee on your first payment — even without a hidden defect. Email us within 14 days of payment for a full refund; no forms, no reason needed, as long as your account is in good standing.",
    link: { to: "/refunds", label: "Refund policy" },
  },
  {
    rule: "Your data is a sacred trust",
    detail:
      "We never sell, rent, or share your data. Your Gmail token is encrypted at rest and restricted to the server. Export your data as JSON or delete your account in Settings, anytime.",
    link: { to: "/security", label: "How we protect data" },
  },
];

function HonestyPage() {
  return (
    <div className="min-h-screen bg-background">
      <EnOnlyNotice />
      <SiteHeader />

      <section className="mx-auto max-w-3xl px-4 pb-10 pt-8 text-center">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-primary shadow-glow">
          <HeartHandshake className="h-8 w-8 text-primary-foreground" />
        </div>
        <h1 className="font-display text-4xl font-black tracking-tight sm:text-5xl">
          Our Honesty Charter
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-muted-foreground">
          What we do, what we do not do yet, and the twelve rules we hold ourselves to — written
          down so you can hold us to them.
        </p>
      </section>

      <section className="mx-auto max-w-3xl space-y-6 px-4 pb-16">
        {/* What we do today */}
        <div className="rounded-2xl border border-success/30 bg-success/5 p-7">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-6 w-6 text-success" />
            <h2 className="text-2xl font-semibold">What OutshipAi does today</h2>
          </div>
          <p className="mt-2 text-base text-muted-foreground">
            Each line below is a shipped feature you can test minutes after signing up.
          </p>
          <ul className="mt-4 space-y-2.5">
            {CAN.map((c) => (
              <li key={c} className="flex gap-2.5 text-base leading-relaxed text-muted-foreground">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                <span>{c}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* What we cannot do */}
        <div className="rounded-2xl border border-warning/40 bg-warning/5 p-7">
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-6 w-6 text-warning" />
            <h2 className="text-2xl font-semibold">What OutshipAi cannot do yet</h2>
          </div>
          <p className="mt-2 text-base text-muted-foreground">
            Our complete list of limitations. If something here matters to you, do not buy yet.
          </p>
          <ul className="mt-4 space-y-2.5">
            {CANNOT.map((l) => (
              <li key={l} className="flex gap-2.5 text-base leading-relaxed text-muted-foreground">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
                <span>{l}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Payments */}
        <div className="rounded-2xl border border-border bg-card p-7 shadow-card">
          <div className="flex items-center gap-3">
            <CreditCard className="h-6 w-6 text-primary" />
            <h2 className="text-2xl font-semibold">How payment works</h2>
          </div>
          <ul className="mt-4 space-y-2.5 text-base leading-relaxed text-muted-foreground">
            <li className="flex gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
              <span>
                Payments are processed by <strong>PayPal</strong>. You can pay with a debit or
                credit card, or with a PayPal account — whichever you prefer.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
              <span>
                <strong>You do not need a PayPal account</strong> to pay by card. PayPal sometimes
                asks a buyer to sign in anyway, based on its own risk checks — that decision is
                theirs, not ours, and we cannot override it.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
              <span>
                We never see or store your card number. It is entered on PayPal's own page, and
                their PCI-DSS compliance covers it.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
              <span>
                Every plan is a <strong>monthly subscription billed in USD</strong> — Starter $37,
                Growth $79, Agency $149. Cancel anytime from Billing and your plan stays active until
                the end of the paid month.
              </span>
            </li>
          </ul>
        </div>

        {/* The rules */}
        <div className="pt-4 text-center">
          <h2 className="font-display text-2xl font-black tracking-tight">
            Twelve binding rules
          </h2>
          <p className="mt-2 text-base text-muted-foreground">
            Written down so you can hold us to them.
          </p>
        </div>

        {CHARTER.map((c, i) => (
          <div key={c.rule} className="rounded-2xl border border-border bg-card p-6 shadow-card">
            <div className="flex items-start gap-4">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-success/15">
                <CheckCircle2 className="h-4 w-4 text-success" />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-semibold">
                  {i + 1}. {c.rule}
                </h3>
                <p className="mt-1.5 text-base leading-relaxed text-muted-foreground">{c.detail}</p>
                {c.link && (
                  <Link
                    to={c.link.to}
                    className="mt-2 inline-block text-base font-medium text-primary underline underline-offset-4 hover:opacity-80"
                  >
                    {c.link.label} →
                  </Link>
                )}
              </div>
            </div>
          </div>
        ))}

        <p className="pt-2 text-center text-sm text-muted-foreground">
          This page is updated whenever a limitation is fixed or discovered. Last update: December
          2026.
        </p>

        <p className="pt-2 text-center text-sm text-muted-foreground">
          Found us falling short of any rule?{" "}
          <a
            href="mailto:outshipai@gmail.com?subject=Falling%20short%20of%20the%20Charter"
            className="underline hover:text-foreground"
          >
            contact our team
          </a>{" "}
          and we will make it right.
        </p>
      </section>

      <SiteFooter />
    </div>
  );
}
