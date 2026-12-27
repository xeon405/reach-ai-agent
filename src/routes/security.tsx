import { createFileRoute, Link } from "@tanstack/react-router";
import { EnOnlyNotice } from "@/components/EnOnlyNotice";
import { Button } from "@/components/ui/button";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { ShieldCheck, Lock, KeyRound, Trash2, Eye, FileJson } from "lucide-react";

export const Route = createFileRoute("/security")({
  head: () => ({
    meta: [
      { title: "Security & Privacy — Your Gmail, Your Control | OutshipAi" },
      {
        name: "description",
        content:
          "Your Gmail stays yours: official OAuth, token vault isolation, RLS-protected storage, and instant disconnect anytime. How OutshipAi protects your data.",
      },
    ],
  }),
  component: SecurityPage,
});

const SECTIONS = [
  {
    icon: KeyRound,
    title: "Your Gmail. Your control.",
    points: [
      "We never see or store your Google password — connection happens through Google's official OAuth flow.",
      "Google may show an \"unverified app\" warning during sign-in because OutshipAi has not completed Google's app-verification review yet. It is Google's label for an unverified app, not a warning that your account is at risk. Click Advanced → Go to OutshipAi (unsafe) to continue; the \"(unsafe)\" wording is Google's standard label for any unverified app.",
      "Google shows two Gmail permissions: send email on your behalf, and read your mailbox (Google requires read access to detect replies). We only look for replies to emails your campaigns sent. Basic Google profile and email are requested to show which address is connected.",
      "Disconnect anytime in Settings → Connected accounts. We delete the stored token and stop using your Gmail; you can also revoke access from your Google Account → Third-party access.",
      "You can also revoke from your Google Account → Third-party access, anytime.",
    ],
  },
  {
    icon: Lock,
    title: "Token vault isolation",
    points: [
      "Your Gmail refresh token is encrypted with AES-GCM before it is stored, and the encryption key lives only in server-side secrets.",
      "The token table is locked down with Row Level Security and restricted to the server (service role). Your browser session and other users cannot read it.",
      "Only server-side functions use the token: to send emails your campaigns queue, and to check for replies to those emails. Short-lived access tokens are minted on demand and never sent to your browser.",
      "We do not rotate the stored token on a schedule. Disconnecting Gmail deletes it immediately.",
    ],
  },
  {
    icon: Eye,
    title: "What we see — and what we don't",
    points: [
      "Stored: your account email, your settings, the contact lists you create, the subject and body of every email your agent sends, and reply sentiment labels.",
      "NOT stored: your Gmail password, emails from other senders in your inbox, your contacts outside our system, or your browsing history.",
      "We never sell, rent, or share your data with third parties. Period.",
    ],
  },
  {
    icon: FileJson,
    title: "Your data belongs to you",
    points: [
      "Export your profile, campaigns, leads, and email history as JSON in Settings → Your data → Export.",
      "Permanent deletion: Settings → Danger zone → Delete account removes your profile, campaigns, leads, email history, and Gmail token rows. Billing records required by law are kept.",
      "Anyone who unsubscribes is permanently blocked from everything you send, automatically. Every commercial email includes a plain-text reply opt-out and a postal address in the footer.",
    ],
  },
  {
    icon: ShieldCheck,
    title: "Built-in compliance",
    points: [
      "Every initial email and follow-up includes a plain-text reply opt-out (reply \"no\") that is honoured automatically, plus List-Unsubscribe headers for one-click clients.",
      "A postal address is included in the footer of every initial email and follow-up, as CAN-SPAM requires. It is the platform's sender address, not your street address.",
      "Daily sending caps and a gradual warm-up ramp protect your domain reputation and recipients' inboxes.",
      "A domain and MX pre-check filters obviously undeliverable addresses before sending. It catches domain-level problems, not every dead mailbox.",
    ],
  },
];

function SecurityPage() {
  return (
    <div className="min-h-screen bg-background">
        <EnOnlyNotice />
      <SiteHeader />

      <section className="mx-auto max-w-3xl px-4 pb-10 pt-8 text-center">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-primary shadow-glow">
          <ShieldCheck className="h-8 w-8 text-primary-foreground" />
        </div>
        <h1 className="font-display text-4xl font-black tracking-tight sm:text-5xl">Security at OutshipAi</h1>
        <p className="mx-auto mt-4 max-w-xl text-lg text-muted-foreground">
          Your Gmail stays yours. Here is exactly how your data is protected — in plain English, with no claims we cannot back up.
        </p>
      </section>

      <section className="mx-auto max-w-3xl space-y-5 px-4 pb-20">
        {SECTIONS.map((s) => (
          <div key={s.title} className="rounded-2xl border border-border bg-card p-6 shadow-card sm:p-7">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
                <s.icon className="h-5 w-5 text-primary" />
              </div>
              <h2 className="text-xl font-semibold">{s.title}</h2>
            </div>
            <ul className="mt-4 space-y-3">
              {s.points.map((p) => (
                <li key={p} className="flex gap-2.5 text-base leading-relaxed text-muted-foreground">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  {p}
                </li>
              ))}
            </ul>
          </div>
        ))}

        <div className="rounded-2xl border border-border bg-card p-7 text-center shadow-card">
          <Trash2 className="mx-auto h-7 w-7 text-muted-foreground" />
          <h2 className="mt-3 text-2xl font-semibold">Questions about your data?</h2>
          <p className="mx-auto mt-2 max-w-md text-base text-muted-foreground">
            Write to us — our team responds within 24 hours.
          </p>
          <Button asChild size="lg" className="mt-5 bg-gradient-primary shadow-glow">
            <a href="mailto:outshipai@gmail.com?subject=Security%20question">Contact us</a>
          </Button>
        </div>

        <p className="pt-2 text-center text-sm text-muted-foreground">
          Read also our{" "}
          <Link to="/privacy" className="underline hover:text-foreground">Privacy Policy</Link> and{" "}
          <Link to="/terms" className="underline hover:text-foreground">Terms of Service</Link>.
        </p>
      </section>
      <SiteFooter />
    </div>
  );
}
