import { createFileRoute, Link } from "@tanstack/react-router";
import { Children, lazy, Suspense, useEffect, useRef, useState, type ReactNode, type CSSProperties } from "react";
import { ArrowRight, Bot, Mail, Repeat, Check, Inbox, Search, Send, Target, Calendar, ShieldCheck, Ban, Lock, CreditCard, Sparkles, Reply } from "lucide-react";
import { Logo } from "@/components/Logo";
import { SiteHeader } from "@/components/site-header";
import { APP_BASE_URL } from "@/lib/app-config";

// Heavy, non-critical UI is lazy-loaded and mounted only once the page is idle,
// so the copy, CTAs and CSS become interactive immediately and the big chunks
// (three.js ~560 kB, the supabase client, the support chat) stay out of the initial load.
const HeroOrb = lazy(() => import("@/components/hero-orb").then((m) => ({ default: m.HeroOrb })));
const SupportChat = lazy(() =>
  import("@/components/support-chat").then((m) => ({ default: m.SupportChat })),
);

import { Button } from "@/components/ui/button";
import { useLang } from "@/lib/i18n";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "OutshipAi — AI Cold-Email Writer & Follow-Up Agent" },
      {
        name: "description",
        content:
          "OutshipAi writes a personal cold email from what each business publishes, sends it from your own Gmail at a safe volume, and follows up on day 3, 7 and 14.",
      },
      { property: "og:title", content: "OutshipAi — AI Cold-Email Writer & Follow-Up Agent" },
      {
        property: "og:description",
        content:
          "Personal first emails written from real details, sent from your own Gmail, with scheduled follow-ups. You keep the replies.",
      },
      { property: "og:image", content: "/og.png" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "OutshipAi — AI Cold-Email Writer & Follow-Up Agent" },
      {
        name: "twitter:description",
        content:
          "Personal first emails written from real details, sent from your own Gmail, with scheduled follow-ups. You keep the replies.",
      },
      { name: "twitter:image", content: "/og.png" },
    ],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Organization",
              name: "OutshipAi",
              url: APP_BASE_URL,
              email: "outshipai@gmail.com",
              description:
                "OutshipAi is an AI cold-email writer and follow-up agent. It writes a personal first email from what each business publishes, sends from your own Gmail, and follows up on day 3, 7 and 14.",
            },
            {
              "@type": "FAQPage",
              mainEntity: faqs.map((f) => ({
                "@type": "Question",
                name: f.q,
                acceptedAnswer: { "@type": "Answer", text: f.a },
              })),
            },
          ],
        }),
      },
    ],
  }),
  component: Landing,
});

const features = [
  {
    icon: Bot,
    tKey: "feat1_tt",
    dKey: "feat1_dd",
  },
  {
    icon: Mail,
    tKey: "feat2_tt",
    dKey: "feat2_dd",
  },
  {
    icon: Repeat,
    tKey: "feat3_tt",
    dKey: "feat3_dd",
  },
];

function FooterCol({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h4 className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-foreground">{title}</h4>
      <ul className="space-y-2.5 text-sm text-muted-foreground sm:text-base">{Children.map(children, (c) => <li>{c}</li>)}</ul>
    </div>
  );
}

const faqs = [
  {
    q: "Is this cold email spam?",
    a: "No. Every email is written for that one person and sent from your own real inbox at safe, low volumes. Spam hurts senders, so volume is capped and every email ends with a plain-text reply opt-out (reply \"no\") plus List-Unsubscribe headers for mailbox clients. We cannot guarantee inbox placement — nobody can — but sending stays conservative.",
  },
  {
    q: "What happens when someone unsubscribes?",
    a: "Every email ends with a plain-text opt-out line (reply \"no\") that is honored instantly, and OutshipAi keeps those addresses permanently out of everything you send later.",
  },
  {
    q: "Will this work with my existing inbox?",
    a: "Yes — you connect your own Gmail or Google Workspace account. Emails are sent from you, in your voice, and replies land directly in your real inbox.",
  },
  {
    q: "How fast will I see results?",
    a: "There's no honest fixed answer — it depends on your list and your offer. Follow-ups do a lot of the work, so don't judge results from the first email alone. Replies land in your own Gmail, and you can watch them arrive.",
  },
  {
    q: "Can it write in Arabic or other languages?",
    a: "Yes. First emails and follow-ups can be written in Arabic as well as English. Arabic-language leads get an Arabic draft.",
  },
  {
    q: "How much does it cost?",
    a: "Free gives you 100 emails in total — no card, no expiry, up to 15 a day. Paid plans are $37, $79, or $149 one-time depending on volume. One account connects one Gmail address. There is no auto-renewal and nothing to cancel; your plan stays active until you change it or a refund is processed.",
  },
  {
    q: "Why is the free plan 100 emails instead of unlimited?",
    a: "Because unlimited free sending is what spammers use, and their bad sending gets every other customer's mail filtered. 100 emails is a full campaign with follow-ups — enough to get real replies if the offer is right. When you need more, that's the point at which paying makes sense.",
  },
  {
    q: "Why do you ask for my business name and address?",
    a: "To keep one free trial per business: we compare the name and street address against existing accounts, and a later duplicate has to confirm it owns that business's domain. A country or city on its own cannot be checked, so it is not accepted. Your address is not printed in your emails — commercial emails carry a postal address in the footer.",
  },
  {
    q: "Does the daily email limit mean leads per day?",
    a: "No. The daily limit counts emails sent that day — first emails and follow-ups together. Leads you can store follow your plan: 25 on free, 250 on Starter, 1,000 on Growth, and 5,000 on Agency. With Autopilot on, it tops up your latest campaign with up to 25 fresh leads once a day when fewer than 15 new leads are waiting; you can also import your own leads up to your plan's limit. A new mailbox starts at 15 emails a day and rises by 5 a day up to the plan limit while bounce and unsubscribe rates stay low.",
  },
];

const steps = [
  {
    n: "01",
    icon: Inbox,
    title: "Connect your Gmail",
    text: "Link Gmail or Google Workspace in about three minutes. Add your offer and who you want to reach. No credit card.",
  },
  {
    n: "02",
    icon: Search,
    title: "It researches & writes",
    text: "Each first email is built from what that business actually publishes — its services, location and recent work — so it reads like a person wrote it.",
  },
  {
    n: "03",
    icon: Send,
    title: "It sends & follows up",
    text: "Emails go out from your inbox at a safe daily volume. Follow-ups go on day 3, 7 and 14, then a fresh re-touch every six months. Replies land in your Gmail.",
  },
];

function Step({ n, icon: Icon, title, text, style }: { n: string; icon: typeof Inbox; title: string; text: string; style?: CSSProperties }) {
  return (
    <li data-reveal style={style} className="reveal relative overflow-hidden rounded-2xl border border-border/60 bg-card/60 p-6 transition-all duration-300 hover:-translate-y-1 hover:border-border hover:shadow-lift sm:p-8 md:p-10">
      <span className="step-num" aria-hidden>{n}</span>
      <div className="relative">
        <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-full bg-foreground text-background shadow-sm sm:h-12 sm:w-12">
          <Icon className="h-5 w-5 sm:h-6 sm:w-6" />
        </div>
        <h3 className="font-display text-xl font-semibold tracking-tight sm:text-2xl">{title}</h3>
        <p className="mt-2.5 text-base leading-relaxed text-muted-foreground">{text}</p>
      </div>
    </li>
  );
}

function CountUp({ value }: { value: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(value);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && !started.current) {
            started.current = true;
            const duration = 1200;
            const t0 = performance.now();
            const tick = (now: number) => {
              const p = Math.min((now - t0) / duration, 1);
              const eased = 1 - Math.pow(1 - p, 3);
              setDisplay(Math.round(value * eased));
              if (p < 1) requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
            io.disconnect();
          }
        });
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [value]);

  return <div ref={ref}>{display.toLocaleString()}</div>;
}

const plans = [
  {
    nameKey: "plan_starter",
    price: 37,
    capKey: "cap_starter",
    perkKeys: ["perk_all_core", "perk_reply_ab", "perk_arabic", "perk_tz", "perk_spam", "perk_fu"],
  },
  {
    nameKey: "plan_growth",
    price: 79,
    capKey: "cap_growth",
    perkKeys: [
      "perk_every_starter",
      "perk_4x_send",
      "perk_4x_leads",
      "perk_5camp",
    ],
  },
  {
    nameKey: "plan_agency",
    price: 149,
    capKey: "cap_agency",
    perkKeys: [
      "perk_every_growth",
      "perk_2_5x_send",
      "perk_5x_leads",
      "perk_unlim",
    ],
  },
];

function RoiSlider({ label, value, set, min, max, suffix }: { label: string; value: number; set: (n: number) => void; min: number; max: number; suffix: string }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-base">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-semibold text-primary">{value}{suffix}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        aria-label={label}
        onChange={(e) => set(Number(e.target.value))}
        className="slider-mono w-full"
      />
    </div>
  );
}

function RoiCalculator() {
  const { t } = useLang();
  const [leads, setLeads] = useState(50);
  const [replyPct, setReplyPct] = useState(5);
  const [closePct, setClosePct] = useState(20);
  const [deal, setDeal] = useState(1000);
  const monthlyMeetings = Math.round(leads * 30 * (replyPct / 100) * (closePct / 100));
  const revenue = monthlyMeetings * deal;

  return (
    <>
      <div data-reveal className="reveal mb-7 text-center sm:mb-10">
        <div className="mb-4 flex items-center justify-center gap-3">
          <span className="h-px w-8 bg-foreground/20" aria-hidden />
          <p className="kicker">Calculator</p>
          <span className="h-px w-8 bg-foreground/20" aria-hidden />
        </div>
        <h2 className="font-display text-3xl font-black tracking-tight md:text-4xl">What could this <span className="italic font-semibold">do for you?</span></h2>
        <p className="mx-auto mt-3 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">{t("roi_sub")}</p>
      </div>
      <div data-reveal className="reveal grid gap-6 rounded-2xl border border-border bg-card p-5 shadow-card sm:gap-8 sm:p-8 md:grid-cols-2 md:p-10">
        <div className="space-y-5 sm:space-y-7">
          <RoiSlider label={t("roi_leads")} value={leads} set={setLeads} min={10} max={200} suffix="" />
          <RoiSlider label={t("roi_reply")} value={replyPct} set={setReplyPct} min={1} max={15} suffix="%" />
          <RoiSlider label={t("roi_close")} value={closePct} set={setClosePct} min={5} max={60} suffix="%" />
          <RoiSlider label={t("roi_deal")} value={deal} set={setDeal} min={100} max={10000} suffix="$" />
        </div>
        <div className="flex flex-col justify-center rounded-xl bg-gradient-primary p-6 text-center text-primary-foreground sm:rounded-2xl sm:p-8">
          <div className="text-base font-medium opacity-85">{t("roi_result")}</div>
          <div className="mt-3 text-5xl font-extrabold tracking-tight sm:mt-4 sm:text-6xl">{monthlyMeetings}</div>
          <div className="text-base opacity-90">{t("roi_meetings")}</div>
          <div className="mt-5 border-t border-white/20 pt-4 sm:mt-6 sm:pt-5">
            <div className="text-3xl font-bold">${revenue.toLocaleString()}</div>
            <div className="text-sm opacity-85">{t("roi_rev")}</div>
          </div>
        </div>
      </div>
      <p className="mt-5 text-center text-sm text-muted-foreground sm:mt-6">
        {t("roi_note")}
      </p>
    </>
  );
}

function Landing() {
  const { t } = useLang();
  const [stats, setStats] = useState<{ emails_sent: number; agents: number } | null>(null);
  const [idle, setIdle] = useState(false);

  // Flip to true once the browser is idle (or a short timeout as a fallback),
  // then load the heavy extras. Keeps the initial main-thread work small.
  useEffect(() => {
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (typeof w.requestIdleCallback === "function") {
      idleId = w.requestIdleCallback(() => setIdle(true), { timeout: 3000 });
    } else {
      timer = setTimeout(() => setIdle(true), 2000);
    }
    return () => {
      if (idleId !== undefined && typeof w.cancelIdleCallback === "function") {
        w.cancelIdleCallback(idleId);
      }
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!idle) return;
    let cancelled = false;
    void import("@/integrations/supabase/client").then(({ supabase }) => {
      supabase.rpc("public_stats").then(({ data }) => {
        if (!cancelled && data && data.length > 0) setStats(data[0]);
      });
    });
    return () => {
      cancelled = true;
    };
  }, [idle]);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (reduce || !("IntersectionObserver" in window)) {
      els.forEach((el) => el.classList.add("is-visible"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -48px 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader
        nav={[
          { label: t("nav_features"), href: "#features", spy: true },
          { label: t("nav_pricing"), href: "#pricing", spy: true },
          { label: "How it works", href: "#how", spy: true },
          { label: "FAQ", href: "#faq", spy: true },
          { label: t("nav_stats"), to: "/stats" },
        ]}
        secondaryCta={t("nav_login")}
        cta={t("start_free")}
        ctaVariant="primary"
        showLangToggle
      />

      {/* Hero */}
      <section className="hero-surface relative flex w-full flex-col justify-between overflow-hidden px-5 pb-10 pt-8 text-foreground sm:px-6 sm:pb-12 sm:pt-10 md:px-12 md:pb-14 md:pt-12">
        <div className="mx-auto mb-10 grid w-full max-w-7xl grid-cols-1 items-center gap-8 sm:mb-12 sm:gap-10 md:mb-16 md:grid-cols-2 md:gap-12">
          <div className="z-10 flex max-w-xl flex-col items-start space-y-5 text-left sm:space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-border/70 bg-card/70 px-4 py-1.5 text-xs font-semibold leading-snug text-muted-foreground shadow-sm backdrop-blur sm:text-sm">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-foreground" />
              Built for small teams that send their own email
            </div>
            <h1 className="font-display text-[2.5rem] font-bold leading-[1.04] tracking-tight text-foreground sm:text-5xl lg:text-6xl">
              Your cold email, <br /> written &amp; <span className="block">followed up.</span>
            </h1>
            <p className="max-w-[520px] text-base font-normal leading-relaxed text-muted-foreground sm:text-lg">
              OutshipAi writes a personal first email from what each business publishes, sends it from your own Gmail, and follows up on day 3, 7 and 14. You read the replies and close.
            </p>
            <div className="flex w-full flex-col gap-3 pt-1 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
              <Link
                to="/auth"
                className="inline-flex h-14 w-full items-center justify-center gap-2 rounded-full bg-foreground px-4 text-sm font-semibold text-background shadow-lg shadow-foreground/15 transition-all duration-200 hover:-translate-y-0.5 hover:opacity-90 sm:w-auto sm:px-7 sm:text-base"
              >
                <span>Start free — no card needed</span>
                <span aria-hidden>→</span>
              </Link>
              <a
                href="#how"
                className="inline-flex h-14 w-full items-center justify-center gap-1.5 rounded-full border border-border/70 bg-card/70 px-6 text-base font-semibold text-foreground backdrop-blur transition-colors hover:bg-card sm:w-auto"
              >
                See how it works <span aria-hidden>↓</span>
              </a>
            </div>
            <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
              <li className="flex items-center gap-1.5"><Check className="h-4 w-4 text-foreground" aria-hidden /> 100 emails free</li>
              <li className="flex items-center gap-1.5"><Check className="h-4 w-4 text-foreground" aria-hidden /> Set up in about 3 minutes</li>
              <li>
                <Link to="/demo" className="font-medium text-foreground underline underline-offset-4 hover:opacity-70">
                  Try the live demo →
                </Link>
              </li>
            </ul>
          </div>

          <div className="relative h-[250px] w-full sm:h-[340px] md:h-[520px]">
            {idle ? (
              <Suspense fallback={<div className="hero-orb hero-orb-loading" aria-hidden />}>
                <HeroOrb />
              </Suspense>
            ) : (
              <div className="hero-orb hero-orb-loading" aria-hidden />
            )}
            <div className="float-email float1"><Mail className="h-3.5 w-3.5 shrink-0 text-neutral-900 dark:text-neutral-100" aria-hidden /> First draft ready · from their site</div>
            <div className="float-email float2"><Target className="h-3.5 w-3.5 shrink-0 text-neutral-900 dark:text-neutral-100" aria-hidden /> Reply detected · Interested</div>
            <div className="float-email float3"><Calendar className="h-3.5 w-3.5 shrink-0 text-neutral-900 dark:text-neutral-100" aria-hidden /> Follow-up scheduled · Day 10</div>
          </div>
        </div>

        <div className="mx-auto w-full max-w-5xl relative z-10">
          <div className="hero-mock">
            <span className="mock-accent" aria-hidden />
            <div className="float-chip float-chip-a"><i aria-hidden />Written from their page</div>
            <div className="float-chip float-chip-b"><i aria-hidden />Sent from your Gmail</div>
            <div className="mock-head">
              <span className="mock-title">Your outbound, handled</span>
              <span className="mock-live"><span className="mock-live-dot" />Live</span>
            </div>
            <div className="mock-body">
              <div>
                <div className="mock-num">{stats?.emails_sent != null ? stats.emails_sent.toLocaleString() : "—"}</div>
                <div className="mock-num-lbl">emails sent by all accounts</div>
              </div>
              <div className="mock-bars">
                <div className="mock-row"><span>First email</span><span className="mock-track"><i className="mock-fill" style={{ width: "100%" }} /></span><b>Day 0</b></div>
                <div className="mock-row"><span>Follow-ups</span><span className="mock-track"><i className="mock-fill" style={{ width: "60%" }} /></span><b>3 · 7 · 14</b></div>
                <div className="mock-row"><span>Re-touch</span><span className="mock-track"><i className="mock-fill" style={{ width: "30%" }} /></span><b>6 months</b></div>
              </div>
            </div>
            <div className="mock-foot">
              <span className="mock-chip"><i aria-hidden />Built from page facts, not templates</span>
              <span className="mock-chip"><i aria-hidden />Scheduled follow-ups</span>
              <span className="mock-chip"><i aria-hidden />Plain reply opt-out</span>
            </div>
          </div>
        </div>

        <div className="mx-auto grid w-full max-w-5xl grid-cols-3 items-start gap-2 pt-8 text-center sm:gap-8 sm:pt-10 md:flex md:flex-wrap md:items-center md:justify-center md:gap-20 md:pt-14">
          <div>
            <div className="font-display whitespace-nowrap text-[clamp(1.25rem,5.6vw,1.6rem)] font-bold tracking-tight text-foreground sm:text-3xl md:text-4xl">{stats?.emails_sent != null ? <CountUp value={stats.emails_sent} /> : "—"}</div>
            <div className="mt-1.5 text-balance text-xs leading-snug text-muted-foreground sm:text-sm">Cold emails sent (live)</div>
          </div>
          <div>
            <div className="font-display whitespace-nowrap text-[clamp(1.25rem,5.6vw,1.6rem)] font-bold tracking-tight text-foreground sm:text-3xl md:text-4xl">100</div>
            <div className="mt-1.5 text-balance text-xs leading-snug text-muted-foreground sm:text-sm">Free emails, no card</div>
          </div>
          <div>
            <div className="font-display whitespace-nowrap text-[clamp(1.25rem,5.6vw,1.6rem)] font-bold tracking-tight text-foreground sm:text-3xl md:text-4xl">One-time</div>
            <div className="mt-1.5 text-balance text-xs leading-snug text-muted-foreground sm:text-sm">No subscription, no auto-renewal</div>
          </div>
        </div>
      </section>

      {/* Trust strip */}
      <section className="border-y border-border/50 bg-card/30">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-6 gap-y-3 px-5 py-6 text-sm text-muted-foreground sm:gap-x-10 sm:gap-y-4 sm:px-6 sm:py-7 sm:text-base">
          <span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 shrink-0 text-foreground" aria-hidden /> Sent from your own Gmail — as you</span>
          <span className="flex items-center gap-2"><Ban className="h-4 w-4 shrink-0 text-foreground" aria-hidden /> Plain reply opt-out, honored instantly</span>
          <span className="flex items-center gap-2"><Lock className="h-4 w-4 shrink-0 text-foreground" aria-hidden /> Your data stays private</span>
          <span className="flex items-center gap-2"><CreditCard className="h-4 w-4 shrink-0 text-foreground" aria-hidden /> Start free — no card needed</span>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-14 sm:px-6 sm:py-20 md:px-10 md:py-24">
        <div data-reveal className="reveal mb-9 text-center sm:mb-14 md:mb-16">
          <div className="mb-4 flex items-center justify-center gap-3">
            <span className="h-px w-8 bg-foreground/20" aria-hidden />
            <p className="kicker">{t("nav_features")}</p>
            <span className="h-px w-8 bg-foreground/20" aria-hidden />
          </div>
          <h2 className="font-display text-4xl font-black leading-[1.08] tracking-tight text-balance md:text-5xl">
            The writing and follow-up, <span className="italic font-semibold">handled</span>
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            Three parts of outbound that usually eat your week — done in the background, from your own inbox.
          </p>
        </div>
        <div className="grid gap-5 md:grid-cols-3">
          {features.map((f, i) => (
            <div
              key={f.tKey}
              data-reveal
              style={{ transitionDelay: `${i * 80}ms` }}
              className="group relative overflow-hidden rounded-2xl border border-border/60 bg-card p-6 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-border hover:shadow-lift sm:p-8 md:p-10 reveal"
            >
              <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-primary shadow-glow transition-transform duration-300 group-hover:scale-105">
                <f.icon className="h-6 w-6 text-primary-foreground" />
              </div>
              <h3 className="font-display text-xl font-semibold tracking-tight sm:text-2xl">{t(f.tKey)}</h3>
              <p className="mt-3 text-base leading-relaxed text-muted-foreground">{t(f.dKey)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="scroll-mt-20 border-t border-border/50 bg-gradient-hero">
        <div className="mx-auto max-w-6xl px-5 py-12 sm:px-6 sm:py-16 md:px-10 md:py-24">
          <div data-reveal className="reveal mb-8 text-center sm:mb-12">
            <div className="mb-4 flex items-center justify-center gap-3">
              <span className="h-px w-8 bg-foreground/20" aria-hidden />
              <p className="kicker">How it works</p>
              <span className="h-px w-8 bg-foreground/20" aria-hidden />
            </div>
            <h2 className="font-display text-3xl font-black leading-tight tracking-tight text-balance sm:text-4xl md:text-5xl">
              Set up once, <span className="italic font-semibold">in three steps</span>
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              No templates to edit and no list to buy. You describe your offer; the rest is prepared before you review it.
            </p>
          </div>
          <ol className="grid gap-5 md:grid-cols-3">
            {steps.map((s, i) => <Step key={s.n} n={s.n} icon={s.icon} title={s.title} text={s.text} style={{ transitionDelay: `${i * 80}ms` }} />)}
          </ol>
          <div data-reveal className="reveal mt-9 flex flex-col items-center gap-2.5 text-center sm:mt-11">
            <Button asChild size="lg" className="h-auto min-h-12 w-full whitespace-normal rounded-2xl px-5 py-3 text-center leading-snug sm:w-auto sm:rounded-full sm:px-8">
              <Link to="/auth">
                Start free — we’ll walk you through it
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </Button>
            <p className="text-sm text-muted-foreground">No credit card. Connect Gmail when you’re ready.</p>
          </div>
        </div>
      </section>

      {/* See it in action */}
      <section id="example" className="border-t border-border/50">
        <div className="mx-auto max-w-6xl px-5 py-12 sm:px-6 sm:py-16 md:px-10 md:py-24">
          <div data-reveal className="reveal mb-9 text-center sm:mb-14">
            <div className="mb-4 flex items-center justify-center gap-3">
              <span className="h-px w-8 bg-foreground/20" aria-hidden />
              <p className="kicker">See it in action</p>
              <span className="h-px w-8 bg-foreground/20" aria-hidden />
            </div>
            <h2 className="font-display text-4xl font-black leading-[1.08] tracking-tight text-balance md:text-5xl">
              Written for one person, <span className="italic font-semibold">not blasted to thousands</span>
            </h2>
            <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              Each email is researched and written for that specific prospect. When they reply, it lands in your real inbox.
            </p>
          </div>
          <div className="grid items-start gap-5 sm:gap-6 md:grid-cols-2">
            <div data-reveal className="reveal overflow-hidden rounded-2xl border border-border bg-card shadow-card">
              <div className="flex items-center justify-between gap-3 border-b border-border/60 px-5 py-4 sm:px-6">
                <span className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">The email we send</span>
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-foreground px-2.5 py-1 text-xs font-semibold text-background"><Sparkles className="h-3 w-3" aria-hidden />Personalized</span>
              </div>
              <div className="px-5 py-5 sm:px-6">
                <div className="space-y-1 border-b border-border/50 pb-4 text-sm">
                  <div className="text-muted-foreground">To: <span className="text-foreground">sarah@brightloop.co</span></div>
                  <div className="text-base font-semibold">first week onboarding</div>
                </div>
                <div className="mt-4 space-y-3 text-base leading-relaxed text-muted-foreground">
                  <p>Hi Sarah,</p>
                  <p>Self-serve trials go quiet in week one, while the follow-up never gets written.</p>
                  <p>We write and send the cold email from your own Gmail, then handle the follow-ups. Reply &#34;sample&#34; and I&#39;ll send a free sample sequence written for BrightLoop.</p>
                  <p className="text-foreground">Best regards,<br />[Your name]</p>
                </div>
                <div className="mt-4 border-t border-border/50 pt-3 text-sm text-muted-foreground">
                  Plain reply opt-out included
                </div>
              </div>
            </div>
            <div data-reveal className="reveal overflow-hidden rounded-2xl border border-border bg-card shadow-card">
              <div className="flex items-center justify-between gap-3 border-b border-border/60 px-5 py-4 sm:px-6">
                <span className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">The reply you get</span>
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-success/15 px-2.5 py-1 text-xs font-semibold text-success"><Reply className="h-3 w-3" aria-hidden />Interested</span>
              </div>
              <div className="px-5 py-5 sm:px-6">
                <div className="space-y-1 border-b border-border/50 pb-4 text-sm">
                  <div className="text-muted-foreground">From: <span className="text-foreground">sarah@brightloop.co</span></div>
                  <div className="text-base font-semibold">Re: first week onboarding</div>
                </div>
                <div className="mt-4 space-y-3 text-base leading-relaxed text-muted-foreground">
                  <p>Hi [Your name] — this is actually spot on. We&#39;re reworking onboarding next month. Can you send over some times for a quick call?</p>
                </div>
                <div className="mt-4 rounded-xl bg-muted/60 p-4">
                  <div className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">What happens next</div>
                  <p className="mt-2 text-base leading-relaxed text-foreground">The reply is marked Interested in your Gmail. A draft answer is ready for you to review — or with Autopilot replies on, the agent can answer simple questions from your own offer details.</p>
                </div>
              </div>
            </div>
          </div>
          <p className="mt-6 text-center text-sm text-muted-foreground">Sample shown for illustration.</p>
        </div>
      </section>

      {/* Stats */}
      <div data-reveal className="reveal stats-strip">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-x-4 gap-y-8 px-5 py-12 text-center sm:gap-x-6 sm:gap-y-10 sm:px-6 sm:py-14 md:grid-cols-4 md:px-10 md:py-16">
          <div>
            <div className="font-display whitespace-nowrap text-[clamp(1.65rem,7vw,2.25rem)] font-bold text-brand sm:text-4xl lg:text-5xl">Day 3 to 14</div>
            <div className="mx-auto mt-2 max-w-[12rem] text-balance text-xs font-semibold uppercase leading-snug tracking-[0.12em] text-muted-foreground sm:text-sm">Follow-up schedule</div>
          </div>
          <div>
            <div className="font-display whitespace-nowrap text-[clamp(1.65rem,7vw,2.25rem)] font-bold text-brand sm:text-4xl lg:text-5xl">6 months</div>
            <div className="mx-auto mt-2 max-w-[12rem] text-balance text-xs font-semibold uppercase leading-snug tracking-[0.12em] text-muted-foreground sm:text-sm">Re-touch after that</div>
          </div>
          <div>
            <div className="font-display whitespace-nowrap text-[clamp(1.65rem,7vw,2.25rem)] font-bold text-brand sm:text-4xl lg:text-5xl">100</div>
            <div className="mx-auto mt-2 max-w-[12rem] text-balance text-xs font-semibold uppercase leading-snug tracking-[0.12em] text-muted-foreground sm:text-sm">Free emails, 15 a day</div>
          </div>
          <div>
            <div className="font-display whitespace-nowrap text-[clamp(1.65rem,7vw,2.25rem)] font-bold text-brand sm:text-4xl lg:text-5xl">One-time</div>
            <div className="mx-auto mt-2 max-w-[12rem] text-balance text-xs font-semibold uppercase leading-snug tracking-[0.12em] text-muted-foreground sm:text-sm">No subscription</div>
          </div>
        </div>
      </div>

      {/* Pricing */}
      <section id="pricing" className="scroll-mt-20 border-t border-border/50 bg-card/30">
        <div className="mx-auto max-w-6xl px-5 py-12 sm:px-6 sm:py-16 md:px-10 md:py-24">
          <div data-reveal className="reveal mb-8 text-center sm:mb-14 md:mb-16">
            <div className="mb-4 flex items-center justify-center gap-3">
              <span className="h-px w-8 bg-foreground/20" aria-hidden />
              <p className="kicker">{t("nav_pricing")}</p>
              <span className="h-px w-8 bg-foreground/20" aria-hidden />
            </div>
            <h2 className="font-display text-4xl font-black leading-[1.08] tracking-tight text-balance md:text-5xl">{t("sec_pricing_title").replace("-", "\u2011")}</h2>
            <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            {t("sec_pricing_sub")}
            </p>
          </div>
          <p className="mb-7 text-center text-lg font-semibold text-primary sm:mb-9 sm:text-xl">{t("pricing_anchor")}</p>
          <div className="mb-9 grid gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm sm:mb-11 sm:grid-cols-3 sm:p-5">
            {["Create your free account", "Connect your Gmail", "Upgrade only if you need more volume"].map((label, i) => (
              <div key={label} className="flex items-center gap-3 text-sm font-medium sm:text-base">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">{i + 1}</span>
                <span>{label}</span>
              </div>
            ))}
          </div>
          <div className="grid gap-5 sm:gap-6 md:grid-cols-3">
            {plans.map((p, i) => (
              <div
                key={p.nameKey}
                data-reveal
                style={{ transitionDelay: `${i * 80}ms` }}
                className="reveal relative flex flex-col rounded-2xl border border-border bg-card p-6 shadow-card sm:p-8 md:p-10"
              >
                <h3 className="text-xl font-semibold sm:text-2xl">{t(p.nameKey)}</h3>
                <div className="mt-3 flex items-baseline gap-1.5 sm:mt-4">
                  <span className="text-[2.6rem] font-bold leading-none tracking-tight sm:text-5xl">${p.price}</span>
                  <span className="text-base text-muted-foreground">{t("per_month")}</span>
                </div>
                <p className="mt-3 text-base font-semibold text-primary">{t(p.capKey)}</p>
                <ul className="mt-5 flex-1 divide-y divide-border/40 text-sm sm:mt-6 sm:text-base">
                  {(p.perkKeys).map((perkKey) => (
                    <li key={perkKey} className="flex items-start gap-2.5 py-3 first:pt-0 last:pb-0">
                      <Check className="mt-0.5 h-5 w-5 shrink-0 text-foreground" />
                      <span>{t(perkKey)}</span>
                    </li>
                  ))}
                </ul>
                <Button asChild size="lg" className="mt-7 w-full">
                  <Link to="/auth">
                    {t("start_free")}
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                </Button>
              </div>
            ))}
          </div>
          <div className="mx-auto mt-8 flex max-w-3xl flex-wrap items-center justify-center gap-x-5 gap-y-3 rounded-2xl border border-border bg-card/60 px-4 py-5 text-sm text-foreground/80 sm:mt-12 sm:gap-x-8 sm:px-6 sm:text-base">
            <span className="flex items-center gap-2">{t("badge_guarantee")}</span>
            <span className="flex items-center gap-2">{t("badge_cancel")}</span>
            <span className="flex items-center gap-2">{t("badge_support")}</span>
          </div>
          <p className="mx-auto mt-5 max-w-2xl text-center text-sm text-muted-foreground">
            {t("pricing_ramp")}
          </p>
          <p className="mx-auto mt-3 max-w-2xl text-center text-sm text-muted-foreground">
            Create your free account first. Paid plans are one-time charges, available in Billing whenever you need more volume.
          </p>
          <p className="mx-auto mt-6 max-w-2xl text-center text-sm text-muted-foreground sm:mt-8 sm:text-base">
            {t("free_pre")}<strong className="text-foreground">{t("free_num")}</strong>{t("free_post")}
          </p>
          <p className="mt-3 text-center text-sm sm:mt-4 sm:text-base">
            <Link to="/security" className="text-primary underline underline-offset-4 hover:opacity-80">
              {t("security_link")}
            </Link>
          </p>
        </div>
      </section>

      <section className="border-t border-border/50">
        <div className="mx-auto max-w-4xl px-5 py-12 sm:px-6 sm:py-16 md:px-10">
          <RoiCalculator />
        </div>
      </section>

      <section className="border-t border-border/50">
        <div className="mx-auto max-w-3xl px-5 py-14 text-center sm:px-6 sm:py-16 md:px-10">
          <p className="font-display text-2xl font-medium italic leading-relaxed tracking-tight text-balance sm:text-3xl">
            &ldquo;{t("founder_quote")}&rdquo;
          </p>
          <div className="mt-7 flex items-center justify-center gap-3 sm:mt-8">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-primary text-base font-bold text-primary-foreground sm:h-12 sm:w-12">O</div>
            <div className="text-left">
              <div className="text-base font-semibold">{t("founder_role")}</div>
              <div className="text-sm text-muted-foreground">{t("founder_note")}</div>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="scroll-mt-20 border-t border-border/50 bg-card/30">
        <div className="mx-auto max-w-3xl px-5 py-14 sm:px-6 sm:py-20 md:px-10">
          <div data-reveal className="reveal mb-8 text-center sm:mb-12">
            <div className="mb-4 flex items-center justify-center gap-3">
              <span className="h-px w-8 bg-foreground/20" aria-hidden />
              <p className="kicker">FAQ</p>
              <span className="h-px w-8 bg-foreground/20" aria-hidden />
            </div>
            <h2 className="font-display text-3xl font-black leading-tight tracking-tight sm:text-4xl md:text-5xl">Questions, <span className="italic font-semibold">answered</span></h2>
          </div>
          <div data-reveal className="reveal space-y-3">
            {faqs.map((f) => (
              <details key={f.q} className="faq">
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="px-5 pb-16 pt-4 sm:px-6 sm:pb-24 sm:pt-6">
        <div data-reveal className="reveal cta-band">
          <h2 className="font-display text-3xl font-black leading-tight tracking-tight sm:text-4xl md:text-5xl">Ready to stop writing cold emails by hand?</h2>
          <p className="mx-auto mt-4 max-w-2xl text-base text-white/80 sm:text-lg">
            OutshipAi writes the first email from the business's own page and follows up on a fixed schedule from your Gmail, so you only step in when someone replies.
          </p>
          <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:mt-9">
            <Button asChild size="lg" className="h-14 w-full rounded-full bg-white px-9 text-base font-semibold text-black hover:bg-white/90 hover:shadow-lg sm:w-auto">
              <Link to="/auth">
                Start free today <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </Button>
            <p className="text-sm text-white/75">100 emails free · No credit card · One-time pricing when you need more</p>
          </div>
        </div>
      </section>

      <footer className="border-t border-border/60">
        <div className="mx-auto max-w-6xl px-5 py-12 sm:px-6 sm:py-14 md:px-10 md:py-20">
          <div className="grid gap-9 sm:gap-10 md:grid-cols-[1.5fr_1fr_1fr_1fr]">
            <div>
              <Logo />
              <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted-foreground sm:text-base">
                An AI cold-email writer and follow-up agent. It writes from what each business publishes, sends from your own Gmail on a fixed schedule, and surfaces the replies that matter.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-8 md:contents">
              <FooterCol title="Product">
                <a href="#features" className="nav-link hover:text-foreground">{t("nav_features")}</a>
                <a href="#pricing" className="nav-link hover:text-foreground">{t("nav_pricing")}</a>
                <a href="#how" className="nav-link hover:text-foreground">How it works</a>
                <a href="#faq" className="nav-link hover:text-foreground">FAQ</a>
                <Link to="/demo" className="nav-link hover:text-foreground">Live demo</Link>
              </FooterCol>
              <FooterCol title="Company">
                <Link to="/about" className="nav-link hover:text-foreground">About</Link>
                <Link to="/stats" className="nav-link hover:text-foreground">Live stats</Link>
                <Link to="/status" className="nav-link hover:text-foreground">{t("footer_status")}</Link>
                <Link to="/honesty" className="nav-link hover:text-foreground">Honesty</Link>
                <Link to="/developers" className="nav-link hover:text-foreground">Developers</Link>
              </FooterCol>
              <FooterCol title="Legal">
                <Link to="/security" className="nav-link hover:text-foreground">{t("footer_security")}</Link>
                <Link to="/terms" className="nav-link hover:text-foreground">{t("footer_terms")}</Link>
                <Link to="/privacy" className="nav-link hover:text-foreground">{t("footer_privacy")}</Link>
                <Link to="/refunds" className="nav-link hover:text-foreground">Refunds</Link>
              </FooterCol>
            </div>
          </div>
          <div className="mt-10 flex flex-col items-center justify-between gap-3 border-t border-border/50 pt-6 text-sm text-muted-foreground sm:mt-12 md:flex-row">
            <span>© 2026 OutshipAi. All rights reserved.</span>
            <span className="flex flex-wrap items-center justify-center gap-2">
              <Link to="/status" className="nav-link hover:text-foreground">System status</Link> ·
              <a href="mailto:outshipai@gmail.com" className="nav-link hover:text-foreground">outshipai@gmail.com</a> ·
              <Link to="/auth" className="nav-link hover:text-foreground">{t("nav_login")}</Link>
            </span>
          </div>
        </div>
      </footer>

      {/* On phones keep the hero CTAs unobstructed; the FAQ and footer list the support email. */}
      {idle && (
        <Suspense fallback={null}>
          <div className="hidden sm:block">
            <SupportChat />
          </div>
        </Suspense>
      )}
    </div>
  );
}