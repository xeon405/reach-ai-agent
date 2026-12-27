import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Menu, X, ArrowRight } from "lucide-react";
import { Logo } from "./Logo";
import { ThemeToggle } from "./theme-provider";
import { Button } from "./ui/button";
import { LangToggle } from "@/lib/i18n";

export type SiteNavItem = {
  label: string;
  /** Router path — renders a TanStack <Link>. Mutually exclusive with href. */
  to?: string;
  /** Plain anchor (e.g. "#features") — renders an <a>. Mutually exclusive with to. */
  href?: string;
  /** Marks anchor items for the scroll-spy highlight on the marketing pages. */
  spy?: boolean;
};

export function SiteHeader({
  cta = "Open app",
  ctaVariant = "outline",
  nav,
  secondaryCta,
  showLangToggle = false,
}: {
  cta?: string;
  /** "outline" for the plain secondary pages, "primary" for the gradient homepage CTA. */
  ctaVariant?: "outline" | "primary";
  nav?: SiteNavItem[];
  /** Optional second (ghost) CTA, e.g. the homepage's "Login" link. */
  secondaryCta?: string;
  showLangToggle?: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const showNav = !!nav?.length;
  const spy = nav?.some((n) => n.spy) ?? false;

  useEffect(() => {
    if (!showNav) return;
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [showNav]);

  useEffect(() => {
    if (!spy) return;
    const spyEls = Array.from(document.querySelectorAll<HTMLElement>("[data-spy]"));
    const ids = spyEls.map((a) => a.getAttribute("href")?.slice(1) ?? "").filter(Boolean);
    const onSpy = () => {
      const pos = window.scrollY + 168;
      let current = "";
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.offsetTop <= pos) current = id;
      }
      spyEls.forEach((a) =>
        a.classList.toggle("is-active", current !== "" && a.getAttribute("href") === `#${current}`),
      );
    };
    onSpy();
    window.addEventListener("scroll", onSpy, { passive: true, capture: true });
    return () => window.removeEventListener("scroll", onSpy, true);
  }, [spy]);

  // Close the mobile menu when the viewport grows to desktop.
  useEffect(() => {
    if (!menuOpen) return;
    const mq = window.matchMedia("(min-width: 768px)");
    const onChange = () => {
      if (mq.matches) setMenuOpen(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [menuOpen]);

  const closeMenu = () => setMenuOpen(false);

  const renderNavItem = (item: SiteNavItem, mobile: boolean) => {
    if (item.to) {
      return (
        <Link
          key={item.label}
          to={item.to as never}
          onClick={mobile ? closeMenu : undefined}
          className={
            mobile
              ? "flex items-center justify-between rounded-xl px-3.5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-accent"
              : "nav-link text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          }
        >
          {item.label}
          {mobile && <ArrowRight className="h-4 w-4 text-muted-foreground/50" />}
        </Link>
      );
    }
    return (
      <a
        key={item.label}
        href={item.href}
        data-spy={item.spy ? true : undefined}
        onClick={mobile ? closeMenu : undefined}
        className={
          mobile
            ? "flex items-center justify-between rounded-xl px-3.5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-accent"
            : "nav-link text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
        }
      >
        {item.label}
        {mobile && <ArrowRight className="h-4 w-4 text-muted-foreground/50" />}
      </a>
    );
  };

  const ctaClasses =
    ctaVariant === "primary"
      ? "rounded-full bg-gradient-primary shadow-glow"
      : "rounded-full";

  return (
    <header
      className={`sticky top-0 z-50 border-b border-border/50 bg-background/75 backdrop-blur-xl transition-all duration-300 ${
        showNav ? (scrolled ? "py-2.5 shadow-sm" : "py-3.5") : "py-3"
      }`}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 md:px-6">
        <Link to="/" aria-label="OutshipAi home" className="shrink-0">
          <Logo />
        </Link>

        {showNav && (
          <nav className="hidden items-center gap-7 md:flex">
            {nav!.map((item) => renderNavItem(item, false))}
          </nav>
        )}

        <div className="flex items-center gap-2">
          {showLangToggle && (
            <div className="hidden md:flex">
              <LangToggle />
            </div>
          )}
          <ThemeToggle />
          {secondaryCta && (
            <Button
              asChild
              variant="ghost"
              size="sm"
              className={`rounded-full ${showNav ? "hidden md:inline-flex" : ""}`}
            >
              <Link to="/auth" onClick={closeMenu}>
                {secondaryCta}
              </Link>
            </Button>
          )}
          {showNav && (
            <Button
              asChild
              size="sm"
              variant={ctaVariant === "primary" ? "default" : "outline"}
              className={`hidden md:inline-flex ${ctaClasses}`}
            >
              <Link to="/auth" onClick={closeMenu}>
                {cta}
              </Link>
            </Button>
          )}
          {!showNav && (
            <Button asChild size="sm" variant={ctaVariant === "primary" ? "default" : "outline"} className={ctaClasses}>
              <Link to="/auth" onClick={closeMenu}>
                {cta}
              </Link>
            </Button>
          )}
          {showNav && (
            <button
              type="button"
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-border/70 bg-card/70 text-foreground shadow-sm transition-colors hover:bg-accent md:hidden"
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          )}
        </div>
      </div>

      {showNav && menuOpen && (
        <>
          <div
            className="fixed inset-0 top-[64px] z-40 bg-black/20 backdrop-blur-[2px] md:hidden"
            onClick={closeMenu}
            aria-hidden
          />
          <div className="absolute inset-x-3 top-full z-50 mt-2 overflow-hidden rounded-2xl border border-border/70 bg-background/95 shadow-2xl backdrop-blur-xl md:hidden">
            <nav className="flex flex-col gap-0.5 p-2.5">
              {nav!.map((item) => renderNavItem(item, true))}
              <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border/60 px-1.5 pt-3 pb-1.5">
                {showLangToggle && <LangToggle />}
                {secondaryCta && (
                  <Button asChild variant="ghost" size="sm" className="ml-auto rounded-full">
                    <Link to="/auth" onClick={closeMenu}>
                      {secondaryCta}
                    </Link>
                  </Button>
                )}
                <Button
                  asChild
                  size="sm"
                  variant={ctaVariant === "primary" ? "default" : "outline"}
                  className={`${secondaryCta ? "" : "ml-auto"} ${ctaClasses}`}
                >
                  <Link to="/auth" onClick={closeMenu}>
                    {cta}
                  </Link>
                </Button>
              </div>
            </nav>
          </div>
        </>
      )}
    </header>
  );
}
