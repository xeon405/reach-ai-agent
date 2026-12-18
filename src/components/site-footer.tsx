import { Link } from "@tanstack/react-router";
import { Logo } from "./Logo";

/**
 * One footer for every public page that is not the landing page. The landing
 * page keeps its longer footer, but the links and the promises in both are the
 * same. Keeping this in one place is what stops "support@out-ship.com" and
 * "outshipai@gmail.com" from drifting apart again.
 */
export function SiteFooter() {
  return (
    <footer className="border-t border-border/50 bg-card/30">
      <div className="mx-auto max-w-6xl px-6 py-12 md:px-10">
        <div className="grid gap-9 sm:grid-cols-2 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <Logo />
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-muted-foreground">
              An AI cold-email writer and follow-up agent. It writes from what each business
              publishes and sends from your own Gmail.
            </p>
            <a
              href="mailto:outshipai@gmail.com"
              className="mt-3 inline-block text-sm text-primary underline underline-offset-4 hover:opacity-80"
            >
              outshipai@gmail.com
            </a>
          </div>
          <div>
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.16em]">Product</h3>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li><Link to="/" hash="features" className="hover:text-foreground">Features</Link></li>
              <li><Link to="/" hash="pricing" className="hover:text-foreground">Pricing</Link></li>
              <li><Link to="/" hash="how" className="hover:text-foreground">How it works</Link></li>
              <li><Link to="/demo" className="hover:text-foreground">Live demo</Link></li>
            </ul>
          </div>
          <div>
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.16em]">Company</h3>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li><Link to="/about" className="hover:text-foreground">About</Link></li>
              <li><Link to="/honesty" className="hover:text-foreground">Honesty Charter</Link></li>
              <li><Link to="/stats" className="hover:text-foreground">Live stats</Link></li>
              <li><Link to="/status" className="hover:text-foreground">Status</Link></li>
              <li><Link to="/developers" className="hover:text-foreground">Developers</Link></li>
            </ul>
          </div>
          <div>
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.16em]">Legal</h3>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li><Link to="/security" className="hover:text-foreground">Security</Link></li>
              <li><Link to="/terms" className="hover:text-foreground">Terms</Link></li>
              <li><Link to="/privacy" className="hover:text-foreground">Privacy</Link></li>
              <li><Link to="/refunds" className="hover:text-foreground">Refunds</Link></li>
            </ul>
          </div>
        </div>
        <div className="mt-9 flex flex-col items-center justify-between gap-2 border-t border-border/50 pt-5 text-xs text-muted-foreground sm:flex-row">
          <span>© 2026 OutshipAi. All rights reserved.</span>
          <span>One-time payments · 14-day money-back guarantee</span>
        </div>
      </div>
    </footer>
  );
}
