import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { buildGmailAuthUrl } from "@/lib/gmail-oauth";
import { ADDRESS_EXAMPLE, addressProblem, isPlausibleAddress } from "@/lib/address";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { ArrowRight, ArrowLeft, Check, Mail, Rocket } from "lucide-react";

export const Route = createFileRoute("/_authenticated/onboarding")({
  head: () => ({
    meta: [
      { title: "Get started — OutshipAi" },
      { name: "description", content: "Set up your OutshipAi account." },
    ],
  }),
  component: Onboarding,
});

const COUNTRIES = [
  "United States",
  "United Kingdom",
  "Canada",
  "Australia",
  "India",
  "Germany",
  "France",
  "Spain",
  "Netherlands",
  "Singapore",
  "United Arab Emirates",
  "South Africa",
  "Nigeria",
  "Brazil",
  "Global",
];

const TOTAL_STEPS = 6;
const STEP_TITLES = [
  "Connect Gmail",
  "Your business",
  "Ideal customer",
  "Your details",
  "Voice & rules",
  "Review & launch",
];

function Onboarding() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [gmailConnected, setGmailConnected] = useState(false);

  // Step 1: Your Business
  const [businessDescription, setBusinessDescription] = useState("");
  const [offer, setOffer] = useState("");
  const [problemSolved, setProblemSolved] = useState("");

  // Step 2: Target Customer
  const [targetCustomer, setTargetCustomer] = useState("");
  const [jobTitles, setJobTitles] = useState("");
  const [industries, setIndustries] = useState("");
  const [countries, setCountries] = useState<string[]>([]);
  const [cities, setCities] = useState("");
  const [companySize, setCompanySize] = useState("1-10");

  // Step 3: Links & Assets
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [businessAddress, setBusinessAddress] = useState("");
  const [addressError, setAddressError] = useState<string | null>(null);
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [bookingLink, setBookingLink] = useState("");
  const [hasProductImage, setHasProductImage] = useState(false);

  // Step 4: Voice & Guardrails
  const [communicationStyle, setCommunicationStyle] = useState("");
  const [dontClaim, setDontClaim] = useState("");
  const [signature, setSignature] = useState("");

  useEffect(() => {
    let cancelled = false;
    supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) {
        if (!cancelled) setProfileLoaded(true);
        return;
      }
      const { data: p } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", data.user.id)
        .single();
      if (cancelled) return;
      if (p) {
        setName(p.name ?? "");
        setCompany(p.company ?? "");
        setBusinessAddress(p.business_address ?? "");
        setOffer(p.offer ?? "");
        setWebsiteUrl(p.website_url ?? "");
        setBookingLink(p.booking_link ?? "");
        setSignature(p.signature ?? "");
        setGmailConnected(p.gmail_connected ?? false);
        // Returning from Google OAuth lands on the business form, never back
        // on the connect step — the form must not restart after connecting.
        if (p.gmail_connected) setStep(2);
        setBusinessDescription(p.business_description ?? "");
        setProblemSolved(p.problem_solved ?? "");
        setTargetCustomer(p.target_customer ?? "");
        setCountries((p.icp as Record<string, string[]> | null)?.countries ?? []);
        setCities((p.cities ?? []).join(", "));
        const savedSize = (p.icp as Record<string, string> | null)?.companySize;
        setCompanySize(
          savedSize && ["1-10", "10-50", "50-200", "200+"].includes(savedSize) ? savedSize : "1-10",
        );
        setJobTitles((p.icp as Record<string, string> | null)?.jobTitle ?? "");
        setIndustries((p.icp as Record<string, string> | null)?.industry ?? "");
        setCommunicationStyle(p.communication_style ?? "");
        setDontClaim(p.dont_claim ?? "");
        setHasProductImage(p.has_product_image ?? false);
      }
      setProfileLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function toggleCountry(c: string) {
    setCountries((cs) => (cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]));
  }

  async function launch() {
    setSaving(true);
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) {
      setSaving(false);
      return;
    }

    // The database refuses to send without a street-level address, so catch it
    // here rather than letting the user "launch" into a blocked account.
    const problem = addressProblem(businessAddress);
    if (!company.trim() || problem) {
      setAddressError(company.trim() ? problem : "Add your business or brand name first.");
      setStep(4);
      setSaving(false);
      return;
    }

    const icp = {
      jobTitle: jobTitles || null,
      industry: industries || null,
      companySize,
      countries,
    };
    const citiesArray = cities
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);

    const { error } = await supabase
      .from("profiles")
      .update({
        name,
        company: company || null,
        business_address: businessAddress.trim() || null,
        offer: offer || null,
        icp,
        website_url: websiteUrl.trim() || null,
        booking_link: bookingLink.trim() || null,
        signature: signature.trim() || null,
        business_description: businessDescription.trim() || null,
        problem_solved: problemSolved.trim() || null,
        target_customer: targetCustomer.trim() || null,
        cities: citiesArray.length > 0 ? citiesArray : null,
        communication_style: communicationStyle.trim() || null,
        dont_claim: dontClaim.trim() || null,
        has_product_image: hasProductImage,
        onboarded: true,
      })
      .eq("id", u.user.id);

    if (error) {
      toast.error(error.message);
      setSaving(false);
      return;
    }

    // Only create the starter campaign once — re-running onboarding should not
    // pile up duplicates.
    const { count: existingCampaigns, error: countError } = await supabase
      .from("campaigns")
      .select("id", { count: "exact", head: true })
      .eq("user_id", u.user.id);
    if (!countError && (existingCampaigns ?? 0) === 0) {
      const { error: campaignError } = await supabase.from("campaigns").insert({
        user_id: u.user.id,
        name: `${industries || "ICP"} Outreach`,
        status: "active",
        target_icp: icp,
      });
      if (campaignError) {
        toast.error(`Setup saved, but your starter campaign could not be created: ${campaignError.message}`);
      }
    }

    // The duplicate-business trigger may have flagged this account while we
    // saved. If so, send the user straight to the explanation instead of
    // dropping them on a dashboard where nothing sends.
    const { data: after } = await supabase
      .from("profiles")
      .select("domain_required, domain_verified")
      .eq("id", u.user.id)
      .single();

    if (after?.domain_required && !after.domain_verified) {
      toast.success("Setup saved. One more step before sending.");
      navigate({ to: "/verify-domain" });
      return;
    }

    toast.success("Your AI agent is configured and ready!");
    navigate({ to: "/dashboard" });
  }

  const canNext = () => {
    if (step === 2) return businessDescription.trim().length > 0 || offer.trim().length > 0;
    if (step === 3) return countries.length > 0;
    if (step === 4) return company.trim().length > 0 && isPlausibleAddress(businessAddress);
    return true;
  };

  if (!profileLoaded) {
    return (
      <div className="mx-auto max-w-2xl">
        <div className="rounded-2xl border border-border/70 bg-card p-10 text-center text-base text-muted-foreground shadow-[var(--shadow-card)]">
          Loading your setup…
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Set up your AI agent</h1>
          <span className="rounded-full border border-border/70 bg-card px-3.5 py-1.5 text-sm font-semibold text-foreground shadow-sm">
            Step {step} of {TOTAL_STEPS} · {STEP_TITLES[step - 1]}
          </span>
        </div>
        <p className="mt-2 text-base leading-relaxed text-muted-foreground">
          Six short steps — we tell you exactly what to do next. It takes about 3 minutes, and you can
          change anything later in Settings.
        </p>
      </div>

      <div className="mb-8 flex gap-2">
        {Array.from({ length: TOTAL_STEPS }, (_, i) => i + 1).map((s) => (
          <div
            key={s}
            className={`h-2 flex-1 rounded-full transition-colors duration-300 ${s <= step ? "bg-primary" : "bg-muted"}`}
          />
        ))}
      </div>

      <div className="rounded-3xl border border-border/70 bg-card p-5 shadow-[var(--shadow-card)] sm:p-8">
        {/* STEP 1: Connect Gmail first */}
        {step === 1 && (
          <div className="space-y-5">
            <h2 className="text-2xl font-semibold tracking-tight">Connect Gmail first</h2>
            <p className="text-base leading-relaxed text-muted-foreground">
              OutshipAi writes and sends cold emails from your own Gmail, and reads your mailbox
              only to find replies to your outreach. Connect now — the redirect to Google happens
              before you fill in your business details, so it never interrupts the form.
            </p>
            <div className="space-y-3 rounded-xl border border-border bg-background/40 p-4 text-base">
              <div className="font-semibold">What Google will show you</div>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Google will say OutshipAi is an{" "}
                <span className="font-semibold text-foreground">"unverified app."</span> That is
                Google's label for an app that has not completed Google's app-verification review
                yet — it does not mean your Google account is at risk. You sign in on Google's own
                page, and OutshipAi never sees your password.
              </p>
              <p className="text-sm leading-relaxed text-muted-foreground">
                To continue, click{" "}
                <span className="font-semibold text-foreground">Advanced</span>, then{" "}
                <span className="font-semibold text-foreground">Go to OutshipAi (unsafe)</span> —
                Google uses "(unsafe)" for every unverified app. Then approve the two permissions:
              </p>
              <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted-foreground">
                <li>
                  <span className="font-semibold text-foreground">Send email on your behalf</span> —
                  so campaigns go out from your Gmail.
                </li>
                <li>
                  <span className="font-semibold text-foreground">Read your mailbox</span> — Google
                  requires read access to detect replies; we only look for replies to campaigns
                  you sent.
                </li>
              </ul>
              <p className="text-sm leading-relaxed text-muted-foreground">
                You can disconnect anytime in Settings or revoke access in your Google Account. If
                you are not comfortable with those permissions, skip for now — nothing sends until
                you connect Gmail in Settings before launching a campaign.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button
                size="lg"
                className="flex-1 bg-primary"
                onClick={() => {
                  window.location.href = buildGmailAuthUrl({ returnTo: "/onboarding" });
                }}
              >
                <Mail className="h-5 w-5" /> Connect Gmail
              </Button>
              <Button size="lg" variant="outline" className="flex-1" onClick={() => setStep(2)}>
                Skip for now <ArrowRight className="h-5 w-5" />
              </Button>
            </div>
          </div>
        )}

        {/* STEP 2: Your Business */}
        {step === 2 && (
          <div className="space-y-5">
            <h2 className="text-2xl font-semibold tracking-tight">Tell us about your business</h2>
            <p className="text-base leading-relaxed text-muted-foreground">
              This helps the AI understand what you do before writing any outreach.
            </p>
            <div className="space-y-1.5">
              <Label>What is your business? *</Label>
              <Textarea
                rows={3}
                value={businessDescription}
                onChange={(e) => setBusinessDescription(e.target.value)}
                placeholder="e.g. We build AI-powered sales automation software for B2B companies."
              />
              <p className="text-sm leading-relaxed text-muted-foreground">
                One or two sentences describing what your company does.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label>What product or service are you selling? *</Label>
              <Textarea
                rows={3}
                value={offer}
                onChange={(e) => setOffer(e.target.value)}
                placeholder="e.g. A monthly SaaS subscription that automates cold email outreach with AI-generated personalized messages."
              />
              <p className="text-sm leading-relaxed text-muted-foreground">
                Be specific — the AI uses this offer, your selling points and your website to write emails.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label>What problem does it solve?</Label>
              <Textarea
                rows={3}
                value={problemSolved}
                onChange={(e) => setProblemSolved(e.target.value)}
                placeholder="e.g. Sales teams waste hours writing cold emails that get ignored. Our tool writes the first email and follows up for them."
              />
              <p className="text-sm leading-relaxed text-muted-foreground">
                Why should anyone care? What pain do you take away?
              </p>
            </div>
            <div className="flex gap-3">
              <Button
                size="lg"
                className="flex-1 bg-primary"
                onClick={() => setStep(3)}
                disabled={!canNext()}
              >
                Next: ideal customer <ArrowRight className="h-5 w-5" />
              </Button>
            </div>
          </div>
        )}

        {/* STEP 3: Target Customer */}
        {step === 3 && (
          <div className="space-y-5">
            <h2 className="text-2xl font-semibold tracking-tight">Who is your ideal customer?</h2>
            <p className="text-base leading-relaxed text-muted-foreground">
              Used as context when the AI writes each email and as the default for lead searches.
            </p>
            <div className="space-y-1.5">
              <Label>Describe your ideal customer</Label>
              <Textarea
                rows={3}
                value={targetCustomer}
                onChange={(e) => setTargetCustomer(e.target.value)}
                placeholder="e.g. Marketing directors at mid-size SaaS companies who are struggling to generate pipeline through outbound."
              />
              <p className="text-sm leading-relaxed text-muted-foreground">
                Free-text description — the AI reads this to understand who you're after.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Job titles</Label>
                <Input
                  value={jobTitles}
                  onChange={(e) => setJobTitles(e.target.value)}
                  placeholder="e.g. Marketing Manager, VP Sales, CEO"
                />
                <p className="text-sm text-muted-foreground">Comma-separated</p>
              </div>
              <div className="space-y-1.5">
                <Label>Industries</Label>
                <Input
                  value={industries}
                  onChange={(e) => setIndustries(e.target.value)}
                  placeholder="e.g. SaaS, E-commerce, Real Estate"
                />
                <p className="text-sm text-muted-foreground">Comma-separated</p>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Company size</Label>
              <Select value={companySize} onValueChange={setCompanySize}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1-10">1-10 employees</SelectItem>
                  <SelectItem value="10-50">10-50 employees</SelectItem>
                  <SelectItem value="50-200">50-200 employees</SelectItem>
                  <SelectItem value="200+">200+ employees</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Target countries *</Label>
              <div className="flex flex-wrap gap-2">
                {COUNTRIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => toggleCountry(c)}
                    className={`min-h-10 rounded-full border px-4 py-2 text-sm font-medium transition ${countries.includes(c) ? "border-primary bg-primary/15 text-primary" : "border-border hover:bg-accent/30"}`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Cities or regions (optional)</Label>
              <Input
                value={cities}
                onChange={(e) => setCities(e.target.value)}
                placeholder="e.g. New York, London, Singapore"
              />
              <p className="text-sm text-muted-foreground">
                Comma-separated. Leave blank for nationwide.
              </p>
            </div>
            <div className="flex flex-col-reverse gap-3 sm:flex-row">
              <Button size="lg" variant="outline" onClick={() => setStep(2)}>
                <ArrowLeft className="h-5 w-5" /> Back
              </Button>
              <Button
                size="lg"
                className="flex-1 bg-primary"
                onClick={() => setStep(4)}
                disabled={!canNext()}
              >
                Next: details &amp; links <ArrowRight className="h-5 w-5" />
              </Button>
            </div>
          </div>
        )}

        {/* STEP 4: Links & Assets */}
        {step === 4 && (
          <div className="space-y-5">
            <h2 className="text-2xl font-semibold tracking-tight">Your details &amp; links</h2>
            <p className="text-base leading-relaxed text-muted-foreground">
              How the AI represents you and where it sends people.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Your name</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Business or brand name *</Label>
                <Input
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="Acme Inc."
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Business address *</Label>
              <Input
                value={businessAddress}
                onChange={(e) => {
                  setBusinessAddress(e.target.value);
                  if (addressError) setAddressError(null);
                }}
                onBlur={() => setAddressError(addressProblem(businessAddress))}
                placeholder={ADDRESS_EXAMPLE}
                aria-invalid={Boolean(addressError)}
                className={addressError ? "border-destructive" : undefined}
              />
              {addressError ? (
                <p className="text-sm font-medium text-destructive">{addressError}</p>
              ) : (
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Your real business name and street address. We use the pair only to keep one free
                  trial per business — a duplicate has to confirm it owns that business's domain. It is
                  never published or shown to the people you email; the postal address in your email
                  footer is OutshipAi's platform address, not this one.
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Website or app URL</Label>
              <Input
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder="https://yourproduct.com"
              />
              <p className="text-sm leading-relaxed text-muted-foreground">
                Used as background when the AI drafts replies for you to review. With Autopilot
                replies switched on for a campaign, the AI can answer simple questions from it and
                point people to your site. If you leave the booking link blank, this URL is also
                the plain-text CTA link in first-touch and six-month re-touch emails.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label>Booking link (optional)</Label>
              <Input
                value={bookingLink}
                onChange={(e) => setBookingLink(e.target.value)}
                placeholder="https://cal.com/you/15min"
              />
              <p className="text-sm leading-relaxed text-muted-foreground">
                When set, this is added as the plain-text link on the "Want to take a look?" line
                of each first-touch and six-month re-touch email (preferred over your website
                URL). Follow-ups stay link-free. To track confirmed bookings automatically, connect
                Calendly in Settings after launch.
              </p>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-border bg-background/40 p-4">
              <input
                type="checkbox"
                checked={hasProductImage}
                onChange={(e) => setHasProductImage(e.target.checked)}
                className="h-5 w-5 rounded border-input accent-primary"
              />
              <div>
                <div className="text-base font-medium">I have a product/demo image to include</div>
                <div className="text-sm text-muted-foreground">
                  You can upload it later in Settings.
                </div>
              </div>
            </div>
            {!gmailConnected && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                Gmail is not connected yet. You can connect it in Settings anytime before launching
                a campaign — nothing sends without it.
              </p>
            )}
            <div className="flex flex-col-reverse gap-3 sm:flex-row">
              <Button size="lg" variant="outline" onClick={() => setStep(3)}>
                <ArrowLeft className="h-5 w-5" /> Back
              </Button>
              <Button
                size="lg"
                className="flex-1 bg-primary"
                onClick={() => {
                  // Left clickable on purpose: a disabled button gives no
                  // feedback, so typing "India" would just find it dead.
                  if (!company.trim()) {
                    setAddressError("Add your business or brand name first.");
                    return;
                  }
                  const problem = addressProblem(businessAddress);
                  if (problem) {
                    setAddressError(problem);
                    return;
                  }
                  setAddressError(null);
                  setStep(5);
                }}
              >
                Next: voice &amp; rules <ArrowRight className="h-5 w-5" />
              </Button>
            </div>
          </div>
        )}

        {/* STEP 5: Voice & Guardrails */}
        {step === 5 && (
          <div className="space-y-5">
            <h2 className="text-2xl font-semibold tracking-tight">How the AI communicates</h2>
            <p className="text-base leading-relaxed text-muted-foreground">
              Set the tone and guardrails — what the AI should and should never say.
            </p>
            <div className="space-y-1.5">
              <Label>What should OutshipAi communicate when answering leads?</Label>
              <Textarea
                rows={4}
                value={communicationStyle}
                onChange={(e) => setCommunicationStyle(e.target.value)}
                placeholder="e.g. Be direct and value-focused. Sound like a peer, not a salesperson."
              />
              <p className="text-sm leading-relaxed text-muted-foreground">
                Product facts and tone used when the AI drafts replies to leads (with Autopilot
                replies on) and in support chat — not in cold emails. Cold emails use your email
                voice in Settings.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label>What should OutshipAi NEVER claim?</Label>
              <Textarea
                rows={4}
                value={dontClaim}
                onChange={(e) => setDontClaim(e.target.value)}
                placeholder="e.g. Never promise specific revenue numbers. Never claim we're endorsed by competitors. Never mention pricing — book a call for that."
              />
              <p className="text-sm leading-relaxed text-muted-foreground">
                Guardrails — the AI will not say anything you list here.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label>Email signature (optional)</Label>
              <Textarea
                rows={3}
                value={signature}
                onChange={(e) => setSignature(e.target.value)}
                placeholder={"Alex Rivera\nFounder, Acme Inc.\n+1 555 010 2030"}
              />
              <p className="text-sm leading-relaxed text-muted-foreground">
                Appended to every email your agent sends, including follow-ups.
              </p>
            </div>
            <div className="flex flex-col-reverse gap-3 sm:flex-row">
              <Button size="lg" variant="outline" onClick={() => setStep(4)}>
                <ArrowLeft className="h-5 w-5" /> Back
              </Button>
              <Button size="lg" className="flex-1 bg-primary" onClick={() => setStep(6)}>
                Review &amp; Launch <ArrowRight className="h-5 w-5" />
              </Button>
            </div>
          </div>
        )}

        {/* STEP 6: Review & Launch */}
        {step === 6 && (
          <div className="space-y-5">
            <h2 className="text-2xl font-semibold tracking-tight">Review your setup</h2>
            <p className="text-base leading-relaxed text-muted-foreground">
              Check everything looks right, then press <strong className="font-semibold text-foreground">Launch My AI Agent</strong>.
              You can edit any of this later in Settings.
            </p>
            <div className="rounded-xl border border-border bg-background/40 p-5 text-base space-y-0.5">
              <Row label="Your business">{businessDescription || "—"}</Row>
              <Row label="Product / service">{offer || "—"}</Row>
              <Row label="Problem solved">{problemSolved || "—"}</Row>
              <Row label="Ideal customer">{targetCustomer || "—"}</Row>
              <Row label="Job titles">{jobTitles || "—"}</Row>
              <Row label="Industries">{industries || "—"}</Row>
              <Row label="Company size">{companySize}</Row>
              <Row label="Countries">
                <div className="flex flex-wrap gap-1">
                  {countries.map((c) => (
                    <Badge key={c} variant="secondary">
                      {c}
                    </Badge>
                  ))}
                  {countries.length === 0 && "—"}
                </div>
              </Row>
              <Row label="Cities">{cities || "Nationwide"}</Row>
              <Row label="Sender">
                {name || "—"} {company ? `· ${company}` : ""}
              </Row>
              <Row label="Business address">{businessAddress || "—"}</Row>
              <Row label="Website">{websiteUrl || "—"}</Row>
              <Row label="Booking link">{bookingLink || "—"}</Row>
              <Row label="Voice">{communicationStyle || "Default (professional, direct)"}</Row>
              <Row label="Never claim">{dontClaim || "None set"}</Row>
              <Row label="Gmail">
                {gmailConnected ? (
                  <span className="inline-flex items-center gap-1 text-success">
                    <Check className="h-3.5 w-3.5" /> Connected
                  </span>
                ) : (
                  "Not connected — connect in Settings before sending"
                )}
              </Row>
            </div>
            <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-base leading-relaxed text-muted-foreground">
              The AI writes each email from the offer, audience and voice details above, plus the
              business details on each lead in your list (company, category, city, and website or
              phone when saved). It will not invent facts about your product.
            </div>
            <div className="flex flex-col-reverse gap-3 sm:flex-row">
              <Button size="lg" variant="outline" onClick={() => setStep(5)}>
                <ArrowLeft className="h-5 w-5" /> Back
              </Button>
              <Button size="lg" className="flex-1 bg-primary" onClick={launch} disabled={saving}>
                <Rocket className="h-5 w-5" /> {saving ? "Launching…" : "Launch my AI agent"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/60 py-2.5 last:border-0">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <span className="text-right font-medium">{children}</span>
    </div>
  );
}
