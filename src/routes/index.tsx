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
          "OutshipAi writes a personal cold email from what each business publishes, sends it from your own Gmail at a safe volume, and follows up on day 3, 10, 21 and 45.",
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
                "OutshipAi is an AI cold-email writer and follow-up agent. It writes a personal first email from what each business publishes, sends from your own Gmail, and follows up on day 3, 10, 21 and 45.",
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
      <h4 className="mb-4 text-xs font-semibold uppercase tracking-[0.16em] text-foreground">{title}</h4>
      <ul className="space-y-2.5 text-sm text-muted-foreground">{Children.map(children, (c) => <li>{c}</li>)}</ul>
    </div>
  );
}

const faqs = [
  {
    q: "Is this cold email spam?",
    a: "No. Every email is written for that one person and sent from your own real inbox at safe, low volumes. Spam hurts senders, so volume is capped and every email carries a one-click unsubscribe. We cannot guarantee inbox placement — nobody can — but sending stays conservative.",
  },
  {
    q: "What happens when someone unsubscribes?",
    a: "Every email carries a one-click unsubscribe that is honored instantly. OutshipAi keeps those addresses permanently out of everything you send later.",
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
    text: "Emails go out from your inbox at a safe daily volume. Follow-ups go on day 3, 10, 21 and 45, then a fresh re-touch every six months. Replies land in your Gmail.",
  },
];

function Step({ n, icon: Icon, title, text, style }: { n: string; icon: typeof Inbox; title: string; text: string; style?: CSSProperties }) {
  return (
    <li data-reveal style={style} className="reveal relative overflow-hidden rounded-2xl border border-border/60 bg-card/60 p-8 transition-all duration-300 hover:-translate-y-1 hover:border-border hover:shadow-lift md:p-10">
      <span className="step-num" aria-hidden>{n}</span>
      <div className="relative">
        <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-full bg-foreground text-background shadow-sm">
          <Icon className="h-5 w-5" />
        </div>
        <h3 className="font-display text-xl font-semibold tracking-tight">{title}</h3>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{text}</p>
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
      <div className="mb-1.5 flex items-center justify-between text-sm">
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
      <div data-reveal className="reveal mb-10 text-center">
        <div className="mb-4 flex items-center justify-center gap-3">
          <span className="h-px w-8 bg-foreground/20" aria-hidden />
          <p className="kicker">Calculator</p>
          <span className="h-px w-8 bg-foreground/20" aria-hidden />
        </div>
        <h2 className="font-display text-2xl font-black tracking-tight md:text-3xl">What could this <span className="italic font-semibold">do for you?</span></h2>
        <p className="mx-auto mt-3 max-w-xl leading-relaxed text-muted-foreground">{t("roi_sub")}</p>
      </div>
      <div data-reveal className="reveal grid gap-8 rounded-2xl border border-border bg-card p-8 shadow-card md:grid-cols-2 md:p-10">
        <div className="space-y-6">
          <RoiSlider label={t("roi_leads")} value={leads} set={setLeads} min={10} max={200} suffix="" />
          <RoiSlider label={t("roi_reply")} value={replyPct} set={setReplyPct} min={1} max={15} suffix="%" />
          <RoiSlider label={t("roi_close")} value={closePct} set={setClosePct} min={5} max={60} suffix="%" />
          <RoiSlider label={t("roi_deal")} value={deal} set={setDeal} min={100} max={10000} suffix="$" />
        </div>
        <div className="flex flex-col justify-center rounded-2xl bg-gradient-primary p-8 text-center text-primary-foreground">
          <div className="text-sm font-medium opacity-80">{t("roi_result")}</div>
          <div className="mt-4 text-5xl font-extrabold tracking-tight">{monthlyMeetings}</div>
          <div className="text-sm opacity-90">{t("roi_meetings")}</div>
          <div className="mt-6 border-t border-white/20 pt-5">
            <div className="text-2xl font-bold">${revenue.toLocaleString()}</div>
            <div className="text-xs opacity-80">{t("roi_rev")}</div>
          </div>
        </div>
      </div>
      <p className="mt-6 text-center text-xs text-muted-foreground">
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
      <section className="relative w-full min-h-screen bg-[#F7F6F3] dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 pt-10 pb-14 px-6 md:px-12 overflow-hidden flex flex-col justify-between">
        <div className="mx-auto w-full max-w-7xl grid grid-cols-1 md:grid-cols-2 gap-12 items-center mb-16">
          <div className="flex flex-col items-start space-y-6 text-left max-w-xl z-10">
            <div className="inline-flex items-center gap-2 bg-white/70 border border-[#E0DED9] dark:bg-white/5 dark:border-neutral-700 dark:text-neutral-300 px-3.5 py-1.5 rounded-full text-xs text-neutral-500 font-normal">
              <span className="w-1.5 h-1.5 rounded-full bg-neutral-900 dark:bg-neutral-100" />
              Built for small teams that send their own email
            </div>
            <h1 className="font-serif text-4xl md:text-5xl lg:text-6xl font-extrabold tracking-tighter leading-[1.08] text-neutral-950 dark:text-neutral-50">
              Your cold email, <br /> written &amp; followed up.
            </h1>
            <p className="text-base md:text-lg text-neutral-500 dark:text-neutral-400 font-normal leading-relaxed max-w-[440px]">
              OutshipAi writes a personal first email from what each business publishes, sends it from your own Gmail, and follows up on day 3, 10, 21 and 45. You read the replies and close.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-1">
              <Link
                to="/auth"
                className="bg-neutral-950 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-950 text-white font-medium px-6 py-3.5 rounded-full transition duration-200 flex items-center gap-2 text-sm shadow-md shadow-neutral-950/10 cursor-pointer"
              >
                <span>Start free — no card needed</span>
                <span>→</span>
              </Link>
              <a href="#how" className="text-sm font-medium text-neutral-600 underline underline-offset-4 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white">
                See how it works
              </a>
            </div>
          </div>

          <div className="relative w-full h-[450px] md:h-[520px]">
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
                <div className="mock-row"><span>Follow-ups</span><span className="mock-track"><i className="mock-fill" style={{ width: "60%" }} /></span><b>3 · 10 · 21 · 45</b></div>
                <div className="mock-row"><span>Re-touch</span><span className="mock-track"><i className="mock-fill" style={{ width: "30%" }} /></span><b>6 months</b></div>
              </div>
            </div>
            <div className="mock-foot">
              <span className="mock-chip"><i aria-hidden />Built from page facts, not templates</span>
              <span className="mock-chip"><i aria-hidden />Scheduled follow-ups</span>
              <span className="mock-chip"><i aria-hidden />One-click unsubscribe</span>
            </div>
          </div>
        </div>

        <div className="mx-auto w-full max-w-5xl flex flex-wrap items-center justify-center gap-12 md:gap-20 pt-14 z-10">
          <div className="text-center">
            <div className="font-display text-3xl md:text-4xl font-extrabold tracking-tight text-neutral-950 dark:text-neutral-50">{stats?.emails_sent != null ? <CountUp value={stats.emails_sent} /> : "—"}</div>
            <div className="text-[13px] text-neutral-500 dark:text-neutral-400 mt-1">Cold emails sent (live)</div>
          </div>
          <div className="text-center">
            <div className="font-display text-3xl md:text-4xl font-extrabold tracking-tight text-neutral-950 dark:text-neutral-50">100</div>
            <div className="text-[13px] text-neutral-500 dark:text-neutral-400 mt-1">Free emails, no card</div>
          </div>
          <div className="text-center">
            <div className="font-display text-3xl md:text-4xl font-extrabold tracking-tight text-neutral-950 dark:text-neutral-50">One-time</div>
            <div className="text-[13px] text-neutral-500 dark:text-neutral-400 mt-1">No subscription, no auto-renewal</div>
          </div>
        </div>
      </section>

      {/* Trust strip */}
      <section className="border-y border-border/50 bg-card/30">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-10 gap-y-4 px-6 py-6 text-sm text-muted-foreground md:px-10">
          <span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-foreground" aria-hidden /> Sent from your own Gmail — as you</span>
          <span className="flex items-center gap-2"><Ban className="h-4 w-4 text-foreground" aria-hidden /> One-click unsubscribe, honored instantly</span>
          <span className="flex items-center gap-2"><Lock className="h-4 w-4 text-foreground" aria-hidden /> Your data stays private</span>
          <span className="flex items-center gap-2"><CreditCard className="h-4 w-4 text-foreground" aria-hidden /> Start free — no card needed</span>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-24 md:px-10">
        <div data-reveal className="reveal mb-16 text-center">
          <div className="mb-5 flex items-center justify-center gap-3">
            <span className="h-px w-8 bg-foreground/20" aria-hidden />
            <p className="kicker">{t("nav_features")}</p>
            <span className="h-px w-8 bg-foreground/20" aria-hidden />
          </div>
          <h2 className="font-display text-4xl font-black tracking-tight text-balance md:text-5xl">
            The writing and follow-up, <span className="italic font-semibold">handled</span>
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-muted-foreground">
            Three parts of outbound that usually eat your week — done in the background, from your own inbox.
          </p>
        </div>
        <div className="grid gap-5 md:grid-cols-3">
          {features.map((f, i) => (
            <div
              key={f.tKey}
              data-reveal
              style={{ transitionDelay: `${i * 80}ms` }}
              className="group relative overflow-hidden rounded-2xl border border-border/60 bg-card p-8 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-border hover:shadow-lift md:p-10 reveal"
            >
              <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-primary shadow-glow transition-transform duration-300 group-hover:scale-105">
                <f.icon className="h-6 w-6 text-primary-foreground" />
              </div>
              <h3 className="font-display text-xl font-semibold tracking-tight">{t(f.tKey)}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t(f.dKey)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="scroll-mt-20 border-t border-border/50 bg-gradient-hero">
        <div className="mx-auto max-w-6xl px-6 py-16 md:px-10">
          <div data-reveal className="reveal mb-12 text-center">
            <div className="mb-4 flex items-center justify-center gap-3">
              <span className="h-px w-8 bg-foreground/20" aria-hidden />
              <p className="kicker">How it works</p>
              <span className="h-px w-8 bg-foreground/20" aria-hidden />
            </div>
            <h2 className="font-display text-3xl font-black tracking-tight text-balance md:text-4xl">
              Set up once, <span className="italic font-semibold">in three steps</span>
            </h2>
            <p className="mx-auto mt-3 max-w-xl leading-relaxed text-muted-foreground">
              No templates to edit and no list to buy. You describe your offer; the rest is prepared before you review it.
            </p>
          </div>
          <ol className="grid gap-5 md:grid-cols-3">
            {steps.map((s, i) => <Step key={s.n} n={s.n} icon={s.icon} title={s.title} text={s.text} style={{ transitionDelay: `${i * 80}ms` }} />)}
          </ol>
        </div>
      </section>

      {/* See it in action */}
      <section id="example" className="border-t border-border/50">
        <div className="mx-auto max-w-6xl px-6 py-24 md:px-10">
          <div data-reveal className="reveal mb-14 text-center">
            <div className="mb-5 flex items-center justify-center gap-3">
              <span className="h-px w-8 bg-foreground/20" aria-hidden />
              <p className="kicker">See it in action</p>
              <span className="h-px w-8 bg-foreground/20" aria-hidden />
            </div>
            <h2 className="font-display text-4xl font-black tracking-tight text-balance md:text-5xl">
              Written for one person, <span className="italic font-semibold">not blasted to thousands</span>
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-muted-foreground">
              Each email is researched and written for that specific prospect. When they reply, it lands in your real inbox.
            </p>
          </div>
          <div className="grid items-start gap-6 md:grid-cols-2">
            <div data-reveal className="reveal overflow-hidden rounded-2xl border border-border bg-card shadow-card">
              <div className="flex items-center justify-between border-b border-border/60 px-6 py-4">
                <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">The email we send</span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-foreground px-2.5 py-1 text-[11px] font-semibold text-background"><Sparkles className="h-3 w-3" aria-hidden />Personalized</span>
              </div>
              <div className="px-6 py-5">
                <div className="space-y-1 border-b border-border/50 pb-4 text-sm">
                  <div className="text-muted-foreground">To: <span className="text-foreground">sarah@brightloop.co</span></div>
                  <div className="font-semibold">Quick idea for BrightLoop&#39;s onboarding</div>
                </div>
                <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted-foreground">
                  <p>Hi Sarah — I saw BrightLoop just opened self-serve signups. At that stage the first-week drop-off is usually the thing quietly capping growth.</p>
                  <p>We help teams at your stage turn more of those signups into active accounts without adding headcount. Worth a quick look?</p>
                  <p className="text-foreground">— [Your name], sent from your own inbox</p>
                </div>
                <div className="mt-4 border-t border-border/50 pt-3 text-xs text-muted-foreground">
                  Written from BrightLoop's own site · one-click unsubscribe included
                </div>
              </div>
            </div>
            <div data-reveal className="reveal overflow-hidden rounded-2xl border border-border bg-card shadow-card">
              <div className="flex items-center justify-between border-b border-border/60 px-6 py-4">
                <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">The reply you get</span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-success/15 px-2.5 py-1 text-[11px] font-semibold text-success"><Reply className="h-3 w-3" aria-hidden />Interested</span>
              </div>
              <div className="px-6 py-5">
                <div className="space-y-1 border-b border-border/50 pb-4 text-sm">
                  <div className="text-muted-foreground">From: <span className="text-foreground">sarah@brightloop.co</span></div>
                  <div className="font-semibold">Re: Quick idea for BrightLoop&#39;s onboarding</div>
                </div>
                <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted-foreground">
                  <p>Hi [Your name] — this is actually spot on. We&#39;re reworking onboarding next month. Can you send over some times for a quick call?</p>
                </div>
                <div className="mt-4 rounded-xl bg-muted/60 p-4">
                  <div className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">What happens next</div>
                  <p className="mt-2 text-sm text-foreground">The reply is marked Interested in your Gmail. A draft answer is ready for you to review — or with Autopilot replies on, the agent can answer simple questions from your own offer details.</p>
                </div>
              </div>
            </div>
          </div>
          <p className="mt-6 text-center text-xs text-muted-foreground">Sample shown for illustration.</p>
        </div>
      </section>

      {/* Stats */}
      <div data-reveal className="reveal stats-strip">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-x-6 gap-y-10 px-6 py-14 text-center md:grid-cols-4 md:px-10">
          <div>
            <div className="font-display text-4xl font-bold text-brand">Day 3 to 45</div>
            <div className="mt-1 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Follow-up schedule</div>
          </div>
          <div>
            <div className="font-display text-4xl font-bold text-brand">6 months</div>
            <div className="mt-1 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Re-touch after that</div>
          </div>
          <div>
            <div className="font-display text-4xl font-bold text-brand">100</div>
            <div className="mt-1 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Free emails, 15 a day</div>
          </div>
          <div>
            <div className="font-display text-4xl font-bold text-brand">One-time</div>
            <div className="mt-1 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">No subscription</div>
          </div>
        </div>
      </div>

      {/* Pricing */}
      <section id="pricing" className="scroll-mt-20 border-t border-border/50 bg-card/30">
        <div className="mx-auto max-w-6xl px-6 py-24 md:px-10">
          <div data-reveal className="reveal mb-16 text-center">
            <div className="mb-5 flex items-center justify-center gap-3">
              <span className="h-px w-8 bg-foreground/20" aria-hidden />
              <p className="kicker">{t("nav_pricing")}</p>
              <span className="h-px w-8 bg-foreground/20" aria-hidden />
            </div>
            <h2 className="font-display text-4xl font-black tracking-tight text-balance md:text-5xl">{t("sec_pricing_title")}</h2>
            <p className="mx-auto mt-4 max-w-xl leading-relaxed text-muted-foreground">
            {t("sec_pricing_sub")}
            </p>
          </div>
          <p className="mb-10 text-center text-lg font-semibold text-primary">{t("pricing_anchor")}</p>
          <div className="grid gap-6 md:grid-cols-3">
            {plans.map((p, i) => (
              <div
                key={p.nameKey}
                data-reveal
                style={{ transitionDelay: `${i * 80}ms` }}
                className="reveal relative rounded-2xl border border-border bg-card p-8 shadow-card md:p-10"
              >
                <h3 className="text-lg font-semibold">{t(p.nameKey)}</h3>
                <div className="mt-4 flex items-baseline gap-1">
                  <span className="text-5xl font-bold tracking-tight">${p.price}</span>
                  <span className="text-muted-foreground">{t("per_month")}</span>
                </div>
                <p className="mt-2 text-sm font-medium text-primary">{t(p.capKey)}</p>
                <ul className="mt-6 divide-y divide-border/40 text-sm">
                  {(p.perkKeys).map((perkKey) => (
                    <li key={perkKey} className="flex items-start gap-2 py-3 first:pt-0 last:pb-0">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
                      <span>{t(perkKey)}</span>
                    </li>
                  ))}
                </ul>
                <Button asChild className="mt-8 w-full" variant="outline">
                  <Link to="/auth">{t("start_free")}</Link>
                </Button>
              </div>
            ))}
          </div>
          <div className="mx-auto mt-12 flex max-w-3xl flex-wrap items-center justify-center gap-x-8 gap-y-3 rounded-2xl border border-border bg-card/60 px-6 py-5 text-sm text-muted-foreground">
            <span className="flex items-center gap-2">{t("badge_guarantee")}</span>
            <span className="flex items-center gap-2">{t("badge_cancel")}</span>
            <span className="flex items-center gap-2">{t("badge_support")}</span>
          </div>
          <p className="mt-4 text-center text-xs text-muted-foreground">
            {t("pricing_ramp")}
          </p>
          <p className="mt-3 text-center text-xs text-muted-foreground">
            Create your free account first. Paid plans are one-time charges, available in Billing whenever you need more volume.
          </p>
          <p className="mt-8 text-center text-sm text-muted-foreground">
            {t("free_pre")}<strong className="text-foreground">{t("free_num")}</strong>{t("free_post")}
          </p>
          <p className="mt-4 text-center text-sm">
            <Link to="/security" className="text-primary underline underline-offset-4 hover:opacity-80">
              {t("security_link")}
            </Link>
          </p>
        </div>
      </section>

      <section className="border-t border-border/50">
        <div className="mx-auto max-w-4xl px-6 py-16 md:px-10">
          <RoiCalculator />
        </div>
      </section>

      <section className="border-t border-border/50">
        <div className="mx-auto max-w-3xl px-6 py-16 text-center md:px-10">
          <p className="font-display text-2xl font-medium italic leading-relaxed tracking-tight text-balance md:text-3xl">
            &ldquo;{t("founder_quote")}&rdquo;
          </p>
          <div className="mt-8 flex items-center justify-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-primary font-bold text-primary-foreground">O</div>
            <div className="text-left">
              <div className="text-sm font-semibold">{t("founder_role")}</div>
              <div className="text-xs text-muted-foreground">{t("founder_note")}</div>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="scroll-mt-20 border-t border-border/50 bg-card/30">
        <div className="mx-auto max-w-3xl px-6 py-16 md:px-10">
          <div data-reveal className="reveal mb-12 text-center">
            <div className="mb-4 flex items-center justify-center gap-3">
              <span className="h-px w-8 bg-foreground/20" aria-hidden />
              <p className="kicker">FAQ</p>
              <span className="h-px w-8 bg-foreground/20" aria-hidden />
            </div>
            <h2 className="font-display text-3xl font-black tracking-tight md:text-4xl">Questions, <span className="italic font-semibold">answered</span></h2>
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
      <section className="px-6 pb-24 pt-4">
        <div data-reveal className="reveal cta-band">
          <h2 className="font-display text-3xl font-black tracking-tight md:text-4xl">Ready to stop writing cold emails by hand?</h2>
          <p className="mx-auto mt-3 max-w-xl text-sm text-white/70 md:text-base">
            OutshipAi writes the first email from the business's own page and follows up on a fixed schedule from your Gmail, so you only step in when someone replies.
          </p>
          <div className="mt-8 flex justify-center">
            <Button asChild size="lg" className="h-12 bg-white px-8 text-black hover:bg-white/90 hover:shadow-lg">
              <Link to="/auth">
                Start free today <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <footer className="border-t border-border/50 bg-card/30">
        <div className="mx-auto max-w-6xl px-6 py-14 md:px-10">
          <div className="grid gap-10 md:grid-cols-[1.5fr_1fr_1fr_1fr]">
            <div>
              <Logo />
              <p className="mt-4 max-w-xs text-sm leading-relaxed text-muted-foreground">
                An AI cold-email writer and follow-up agent. It writes from what each business publishes, sends from your own Gmail on a fixed schedule, and surfaces the replies that matter.
              </p>
            </div>
            <FooterCol title="Product">
              <a href="#features" className="nav-link hover:text-foreground">{t("nav_features")}</a>
              <a href="#pricing" className="nav-link hover:text-foreground">{t("nav_pricing")}</a>
              <a href="#how" className="nav-link hover:text-foreground">How it works</a>
              <a href="#faq" className="nav-link hover:text-foreground">FAQ</a>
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
          <div className="mt-12 flex flex-col items-center justify-between gap-3 border-t border-border/50 pt-6 text-xs text-muted-foreground md:flex-row">
            <span>© 2026 OutshipAi. All rights reserved.</span>
            <span className="flex items-center gap-2"><Link to="/status" className="nav-link hover:text-foreground">System status</Link> · <Link to="/auth" className="nav-link hover:text-foreground">{t("nav_login")}</Link></span>
          </div>
        </div>
      </footer>

      {idle && (
        <Suspense fallback={null}>
          <SupportChat />
        </Suspense>
      )}
    </div>
  );
}