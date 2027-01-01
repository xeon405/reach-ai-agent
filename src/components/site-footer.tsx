import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { Logo } from "./Logo";
import { Button } from "./ui/button";

/**
 * One footer for every public page that is not the landing page. The landing
 * page keeps its longer footer, but the links and the promises in both are the
 * same. Keeping this in one place is what stops "support@out-ship.com" and
 * "outshipai@gmail.com" from drifting apart again.
 */
export function SiteFooter() {
  return (
    <footer className="border-t border-border/60">
      <div className="mx-auto max-w-6xl px-5 py-10 sm:px-6 sm:py-12 md:px-10">
        <div className="mb-8 flex flex-col items-center justify-between gap-4 rounded-2xl border border-border/70 bg-card px-5 py-4 text-center shadow-sm sm:flex-row sm:px-6 sm:text-left">
          <div>
            <p className="text-base font-semibold leading-snug text-foreground">
              Start free — 100 emails, no card needed.
            </p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              We walk you through connecting Gmail, one step at a time.
            </p>
          </div>
          <Button asChild className="h-11 w-full shrink-0 rounded-full px-5 sm:w-auto">
            <Link to="/auth" search={{ mode: "signup" }}>
              Start free <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </Button>
        </div>

        <div className="grid gap-8 sm:grid-cols-2 sm:gap-9 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <Logo />
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground sm:text-base">
              An AI cold-email writer and follow-up agent. It writes from what each business
              publishes and sends from your own Gmail.
            </p>
            <p className="mt-3 text-sm text-muted-foreground sm:text-base">
              Need help?{" "}
              <a
                href="mailto:outshipai@gmail.com"
                className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
              >
                outshipai@gmail.com
              </a>
            </p>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-7 sm:contents">
            <div>
              <h3 className="mb-2.5 text-xs font-bold uppercase tracking-[0.12em] text-foreground">Product</h3>
              <ul className="space-y-1.5 text-sm text-muted-foreground sm:text-[0.9375rem]">
                <li><Link to="/" hash="features" className="inline-block py-0.5 hover:text-foreground">Features</Link></li>
                <li><Link to="/" hash="how" className="inline-block py-0.5 hover:text-foreground">How it works</Link></li>
                <li><Link to="/" hash="pricing" className="inline-block py-0.5 hover:text-foreground">Pricing</Link></li>
                <li><Link to="/demo" className="inline-block py-0.5 hover:text-foreground">Live demo</Link></li>
              </ul>
            </div>
            <div>
              <h3 className="mb-2.5 text-xs font-bold uppercase tracking-[0.12em] text-foreground">Company</h3>
              <ul className="space-y-1.5 text-sm text-muted-foreground sm:text-[0.9375rem]">
                <li><Link to="/about" className="inline-block py-0.5 hover:text-foreground">About</Link></li>
                <li><Link to="/honesty" className="inline-block py-0.5 hover:text-foreground">Honesty Charter</Link></li>
                <li><Link to="/stats" className="inline-block py-0.5 hover:text-foreground">Live stats</Link></li>
                <li><Link to="/status" className="inline-block py-0.5 hover:text-foreground">Status</Link></li>
                <li><Link to="/developers" className="inline-block py-0.5 hover:text-foreground">Developers</Link></li>
              </ul>
            </div>
            <div>
              <h3 className="mb-2.5 text-xs font-bold uppercase tracking-[0.12em] text-foreground">Legal</h3>
              <ul className="space-y-1.5 text-sm text-muted-foreground sm:text-[0.9375rem]">
                <li><Link to="/security" className="inline-block py-0.5 hover:text-foreground">Security</Link></li>
                <li><Link to="/terms" className="inline-block py-0.5 hover:text-foreground">Terms</Link></li>
                <li><Link to="/privacy" className="inline-block py-0.5 hover:text-foreground">Privacy</Link></li>
                <li><Link to="/refunds" className="inline-block py-0.5 hover:text-foreground">Refunds</Link></li>
              </ul>
            </div>
          </div>
        </div>
        <div className="mt-8 flex flex-col items-center justify-between gap-2 border-t border-border/50 pt-5 text-xs text-muted-foreground sm:mt-10 sm:flex-row sm:text-sm">
          <span>© 2026 OutshipAi. All rights reserved.</span>
          <span>Monthly plans · cancel anytime · 14-day money-back guarantee</span>
        </div>
      </div>
    </footer>
  );
}
