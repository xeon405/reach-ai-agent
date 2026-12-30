export type Template = {
  niche: string;
  name: string;
  subject: string;
  body: string;
};

/**
 * Plain cold-email starting points. Every body follows the same honest shape:
 * the prospect's problem first, what OutshipAi does (writes and sends from
 * their Gmail, follows up, answers replies and flags anything that needs a
 * human), then the free start and monthly pricing. One link CTA, brand-only
 * sign-off, AI disclosure and reply opt-out included; no invented results.
 */
function bodyFor(pain: string): string {
  return [
    "Hi {{first_name}},",
    "",
    pain,
    "",
    "OutshipAi writes personal cold emails, sends them from your own Gmail with automatic follow-ups, and answers replies from your Gmail — anything that needs a human is flagged as Needs Human Attention on your dashboard.",
    "",
    "Start with 100 emails free — no card needed. Monthly plans are $37, $79 or $149.",
    "",
    "Want to take a look? https://out-ship.com",
    "",
    "Best regards,",
    "OutshipAi",
    "",
    "PS: I use OutshipAi to help write and follow up on these emails.",
    'Reply "no" if you\'d rather not hear from me.',
  ].join("\n");
}

export const TEMPLATES: Template[] = [
  {
    niche: "Real Estate",
    name: "Listing exposure audit",
    subject: "real estate listings",
    body: bodyFor("Most listings go quiet after the first week, and the follow-up stops too early."),
  },
  {
    niche: "Real Estate",
    name: "Expired listing revival",
    subject: "expired listing followup",
    body: bodyFor("Expired listings rarely come back from one call alone."),
  },
  {
    niche: "Marketing Agencies",
    name: "New business pipeline",
    subject: "agency new business",
    body: bodyFor("Agencies spend most of the week on client work and almost none on their own pipeline."),
  },
  {
    niche: "Marketing Agencies",
    name: "Capacity overflow",
    subject: "agency overflow leads",
    body: bodyFor("When a busy month turns into a slow one, there is no waiting list to fall back on."),
  },
  {
    niche: "Recruiting / Staffing",
    name: "Client pipeline for agencies",
    subject: "staffing client pipeline",
    body: bodyFor("Recruiters fill other companies' roles all week, then have no time left to fill their own client pipeline."),
  },
  {
    niche: "Recruiting / Staffing",
    name: "New client conversations",
    subject: "hiring manager outreach",
    body: bodyFor("Most hiring managers only hear from staffing firms when a role is already urgent."),
  },
  {
    niche: "SaaS / Startups",
    name: "Founder-led sales",
    subject: "founder led sales",
    body: bodyFor("Early founders know outbound matters, but writing and chasing every email eats the week."),
  },
  {
    niche: "SaaS / Startups",
    name: "Demo follow-up",
    subject: "demo followup emails",
    body: bodyFor("Most demos are not lost on the call; they are lost in the silent week that follows."),
  },
  {
    niche: "Coaches / Consultants",
    name: "Discovery call follow-up",
    subject: "discovery call followup",
    body: bodyFor("Good discovery calls go cold when nobody follows up after the first conversation."),
  },
  {
    niche: "E-commerce",
    name: "Wholesale stockist outreach",
    subject: "wholesale stockist outreach",
    body: bodyFor("Retail buyers get pitched constantly and can spot a mass blast in one line."),
  },
  {
    niche: "Law Firms",
    name: "Business development",
    subject: "firm client development",
    body: bodyFor("Partners lose billable hours to manual business development with mixed results."),
  },
  {
    niche: "Accounting / Finance",
    name: "Advisory client outreach",
    subject: "advisory client outreach",
    body: bodyFor("Compliance work pays the bills, while advisory conversations wait for a quiet week that never comes."),
  },
  {
    niche: "Home Services",
    name: "Commercial contracts",
    subject: "commercial contract outreach",
    body: bodyFor("Residential jobs keep the crew busy, but commercial contracts are what steady the slow months."),
  },
  {
    niche: "Photography / Creative",
    name: "Corporate client outreach",
    subject: "corporate client outreach",
    body: bodyFor("Weddings and one-off shoots are feast or famine between corporate clients."),
  },
  {
    niche: "IT / MSPs",
    name: "Recurring IT outreach",
    subject: "managed it outreach",
    body: bodyFor("Most growing companies only think about IT support after something breaks."),
  },
  {
    niche: "Insurance",
    name: "Policy review outreach",
    subject: "policy review outreach",
    body: bodyFor("Businesses change size and risk every year, while their policy review waits on a busy broker."),
  },
];
