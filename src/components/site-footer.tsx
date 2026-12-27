import { Link } from "@tanstack/react-router";
import { Logo } from "./Logo";
import { NextStepButton, NextStepCard } from "./next-step";

/**
 * One footer for every public page that is not the landing page. The landing
 * page keeps its longer footer, but the links and the promises in both are the
 * same. Keeping this in one place is what stops "support@out-ship.com" and
 * "outshipai@gmail.com" from drifting apart again.
 */
export function SiteFooter() {
  return (
    <footer className="border-t border-border/60">
      <div className="mx-auto max-w-6xl px-5 py-10 sm:px-6 sm:py-12 md:px-10 md:py-16">
        <NextStepCard
          eyebrow="Start free"
          title="Not sure where to start? We'll walk you through it."
          description="Create a free account, tell us what you sell, and review your first AI-written email. 100 emails free, no credit card needed."
          action={<NextStepButton to="/auth">Start free</NextStepButton>}
          className="mb-10 sm:mb-12"
        />
        <div className="grid gap-9 sm:grid-cols-2 sm:gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <Logo />
            <p className="mt-3 max-w-sm text-base leading-relaxed text-muted-foreground">
              An AI cold-email writer and follow-up agent. It writes from what each business
              publishes and sends from your own Gmail.
            </p>
            <p className="mt-4 text-base text-muted-foreground">
              Need help?{" "}
              <a
                href="mailto:outshipai@gmail.com"
                className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
              >
                outshipai@gmail.com
              </a>
            </p>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-8 sm:contents">
            <div>
              <h3 className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-foreground">Product</h3>
              <ul className="space-y-2.5 text-base text-muted-foreground">
                <li><Link to="/" hash="features" className="inline-block py-0.5 hover:text-foreground">Features</Link></li>
                <li><Link to="/" hash="pricing" className="inline-block py-0.5 hover:text-foreground">Pricing</Link></li>
                <li><Link to="/" hash="how" className="inline-block py-0.5 hover:text-foreground">How it works</Link></li>
                <li><Link to="/demo" className="inline-block py-0.5 hover:text-foreground">Live demo</Link></li>
              </ul>
            </div>
            <div>
              <h3 className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-foreground">Company</h3>
              <ul className="space-y-2.5 text-base text-muted-foreground">
                <li><Link to="/about" className="inline-block py-0.5 hover:text-foreground">About</Link></li>
                <li><Link to="/honesty" className="inline-block py-0.5 hover:text-foreground">Honesty Charter</Link></li>
                <li><Link to="/stats" className="inline-block py-0.5 hover:text-foreground">Live stats</Link></li>
                <li><Link to="/status" className="inline-block py-0.5 hover:text-foreground">Status</Link></li>
                <li><Link to="/developers" className="inline-block py-0.5 hover:text-foreground">Developers</Link></li>
              </ul>
            </div>
            <div>
              <h3 className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-foreground">Legal</h3>
              <ul className="space-y-2.5 text-base text-muted-foreground">
                <li><Link to="/security" className="inline-block py-0.5 hover:text-foreground">Security</Link></li>
                <li><Link to="/terms" className="inline-block py-0.5 hover:text-foreground">Terms</Link></li>
                <li><Link to="/privacy" className="inline-block py-0.5 hover:text-foreground">Privacy</Link></li>
                <li><Link to="/refunds" className="inline-block py-0.5 hover:text-foreground">Refunds</Link></li>
              </ul>
            </div>
          </div>
        </div>
        <div className="mt-10 flex flex-col items-center justify-between gap-2 border-t border-border/50 pt-6 text-sm text-muted-foreground sm:mt-11 sm:flex-row">
          <span>© 2026 OutshipAi. All rights reserved.</span>
          <span>One-time payments · 14-day money-back guarantee</span>
        </div>
      </div>
    </footer>
  );
}
