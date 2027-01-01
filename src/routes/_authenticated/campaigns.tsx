import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Pause, Play, Plus, Trash2, Sparkles, Loader2, Send, Pencil, Eye, Clock, Zap } from "lucide-react";
import { toast } from "sonner";
import { TEMPLATES } from "@/lib/templates";
import { invokeJson } from "@/lib/invoke";
import { countContactedLeads, countRepliedLeads } from "@/lib/reply-metrics";
import { SendGate } from "@/components/send-gate";
import {
  suggestCampaignName,
  suggestCampaignNameFromLeads,
  type CampaignLeadSample,
} from "@/lib/campaign-name";

export const Route = createFileRoute("/_authenticated/campaigns")({
  head: () => ({
    meta: [
      { title: "Campaigns — OutshipAi" },
      { name: "description", content: "Your cold-email campaigns." },
    ],
  }),
  component: CampaignsPage,
});

type Campaign = { id: string; name: string; status: string; created_at: string; ab_test?: boolean; autopilot?: boolean; delivery?: string };

type CampaignSendRow = { lead_id: string | null; replied: boolean | null };

// Reply metrics are per LEAD: one card counts once no matter how many sequence
// emails were sent to that lead. Fetch all sends for the campaign in pages so
// counts stay exact beyond the default 1000-row response cap.
async function fetchCampaignSendRows(campaignId: string): Promise<CampaignSendRow[]> {
  const out: CampaignSendRow[] = [];
  const pageSize = 1000;
  for (let from = 0; from < 100000; from += pageSize) {
    const { data, error } = await supabase
      .from("emails_sent")
      .select("lead_id, replied")
      .eq("campaign_id", campaignId)
      .range(from, from + pageSize - 1);
    if (error) break;
    const rows = (data as CampaignSendRow[] | null) ?? [];
    out.push(...rows);
    if (rows.length < pageSize) break;
  }
  return out;
}

// Fills a template's greeting from the form: a person's first name when given,
// otherwise the company team, otherwise a neutral greeting. Never leaves a
// raw {{first_name}} placeholder in the copyable email.
function templateGreetingName(leadName: string, leadCompany: string): string {
  const name = leadName.trim();
  const company = leadCompany.trim();
  if (name && name.toLowerCase() !== company.toLowerCase()) {
    const first = name.split(/\s+/)[0]?.replace(/[^\p{L}\p{M}'’-]/gu, "") ?? "";
    if (first) return first.charAt(0).toUpperCase() + first.slice(1);
  }
  return company ? `${company} team` : "there";
}

// Substitutes the greeting and the owner's real booking link when set;
// otherwise drops the booking line entirely — never emits a placeholder/fake
// scheduling URL.
function finalizeTemplateBody(
  body: string,
  bookingLink: string | null,
  leadName = "",
  leadCompany = "",
): string {
  const withGreeting = body.replace(/{{first_name}}/g, templateGreetingName(leadName, leadCompany));
  if (bookingLink) return withGreeting.replace(/{{booking_link}}/g, bookingLink);
  return withGreeting
    .split("\n")
    .filter((line) => !line.includes("{{booking_link}}"))
    .join("\n");
}

function CampaignsPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<Campaign[]>([]);
  const [stats, setStats] = useState<Record<string, { leads: number; emails: number; replies: number; contacted: number }>>({});
  const [abStats, setAbStats] = useState<Record<string, { a: number; aOpen: number; b: number; bOpen: number }> | null>(null);
  const [open, setOpen] = useState(false);
  const [autoName, setAutoName] = useState("");
  const [name, setName] = useState("");
  const [nameLoading, setNameLoading] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generatedEmail, setGeneratedEmail] = useState("");
  const [generatedSubject, setGeneratedSubject] = useState("");
  const [templateIdx, setTemplateIdx] = useState("");
  const [spam, setSpam] = useState<{ score: number; grade: string; issues: { message: string }[]; good: string[] } | null>(null);
  const [checkingSpam, setCheckingSpam] = useState(false);
  const [sending, setSending] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const renameHandledRef = useRef(false);
  const [aiForm, setAiForm] = useState({
    leadName: "", leadCompany: "", leadJobTitle: "",
    yourCompany: "OutshipAi",
    yourOffer: "OutshipAi writes personal cold emails and sends them from your own Gmail with automatic follow-ups; it also answers replies from your Gmail and flags anything that needs a human as Needs Human Attention on your dashboard",
  });
  const [bookingLink, setBookingLink] = useState<string | null>(null);

  useEffect(() => { void load(); }, []);

  useEffect(() => {
    void supabase.auth
      .getUser()
      .then(async ({ data }) => {
        if (!data.user) return;
        const { data: p } = await supabase
          .from("profiles")
          .select("booking_link, offer, company")
          .eq("id", data.user.id)
          .maybeSingle();
        setBookingLink(p?.booking_link ?? null);
        // The preview writer reads Settings; prefill the form from the same
        // source so the dialog shows the real business facts being used.
        setAiForm((prev) => ({
          ...prev,
          yourCompany: (p?.company ?? "").trim() || prev.yourCompany,
          yourOffer: (p?.offer ?? "").trim() || prev.yourOffer,
        }));
      })
      .catch(() => {});
  }, []);

  async function load() {
    const { data } = await supabase.from("campaigns").select("*").order("created_at", { ascending: false });
    setItems((data as Campaign[]) ?? []);
    if (data && data.length) {
      const s: typeof stats = {};
      const ab: Record<string, { a: number; aOpen: number; b: number; bOpen: number }> = {};
      for (const c of data) {
        const [l, e, sendRows] = await Promise.all([
          supabase.from("leads").select("id", { count: "exact", head: true }).eq("campaign_id", c.id),
          supabase.from("emails_sent").select("id", { count: "exact", head: true }).eq("campaign_id", c.id),
          fetchCampaignSendRows(c.id),
        ]);
        const rows = sendRows as CampaignSendRow[];
        s[c.id] = {
          leads: l.count ?? 0,
          emails: e.count ?? 0,
          replies: countRepliedLeads(rows),
          contacted: countContactedLeads(rows),
        };
        const [va, vb] = await Promise.all([
          supabase.from("emails_sent").select("opened").eq("campaign_id", c.id).eq("variant", "A"),
          supabase.from("emails_sent").select("opened").eq("campaign_id", c.id).eq("variant", "B"),
        ]);
        if (c.ab_test) {
          const rowsA = (va.data as { opened: boolean }[] | null) ?? [];
          const rowsB = (vb.data as { opened: boolean }[] | null) ?? [];
          ab[c.id] = {
            a: rowsA.length,
            aOpen: rowsA.filter((x) => x.opened).length,
            b: rowsB.length,
            bOpen: rowsB.filter((x) => x.opened).length,
          };
        }
      }
      setStats(s);
      setAbStats(ab);
    }
  }

  async function setFlag(c: Campaign, key: "ab_test" | "autopilot", value: boolean) {
    const patch = key === "ab_test" ? { ab_test: value } : { autopilot: value };
    const { error } = await supabase.from("campaigns").update(patch).eq("id", c.id);
    if (error) toast.error(error.message);
    else toast.success(value ? "Enabled" : "Disabled");
    load();
  }

  async function setDelivery(c: Campaign, delivery: "smart" | "instant") {
    const { error } = await supabase.from("campaigns").update({ delivery }).eq("id", c.id);
    if (error) toast.error(error.message);
    else toast.success(delivery === "instant" ? "Sending instantly on launch" : "Sending at each contact's local morning");
    load();
  }

  async function prepareCampaignName() {
    setNameLoading(true);
    setAutoName("");
    setName("");
    try {
      const [{ data: leadRows }, { data: campRows }] = await Promise.all([
        supabase
          .from("leads")
          .select("company, category, city, country, campaign_id")
          .order("created_at", { ascending: false })
          .limit(300),
        supabase.from("campaigns").select("name"),
      ]);
      const rows = (leadRows ?? []) as (CampaignLeadSample & { campaign_id?: string | null })[];
      const unassigned = rows.filter((r) => !r.campaign_id);
      const sample = unassigned.length ? unassigned : rows;
      const existing = campRows
        ? ((campRows ?? []) as { name: string }[]).map((c) => c.name)
        : items.map((c) => c.name);
      const generated = suggestCampaignNameFromLeads(sample, { existingNames: existing });
      setAutoName(generated);
      setName(generated);
    } catch {
      const generated = suggestCampaignName({ existingNames: items.map((c) => c.name) });
      setAutoName(generated);
      setName(generated);
    } finally {
      setNameLoading(false);
    }
  }

  async function create() {
    if (nameLoading) return;
    const finalName = name.trim() || autoName.trim() || suggestCampaignName({ existingNames: items.map((c) => c.name) });
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return;
    const { error } = await supabase.from("campaigns").insert({ user_id: u.user.id, name: finalName, status: "active" });
    if (error) toast.error(error.message);
    else {
      toast.success(`Campaign "${finalName}" created`);
      setAutoName("");
      setName("");
      setOpen(false);
      load();
    }
  }

  function startRename(c: Campaign) {
    renameHandledRef.current = false;
    setEditingId(c.id);
    setEditingName(c.name);
  }

  function finishRename(c: Campaign, save: boolean) {
    if (renameHandledRef.current || editingId !== c.id) return;
    renameHandledRef.current = true;
    if (!save) { setEditingId(null); return; }
    void saveRename(c);
  }

  async function saveRename(c: Campaign) {
    const trimmed = editingName.trim();
    if (!trimmed || trimmed === c.name) { setEditingId(null); return; }
    const { error } = await supabase.from("campaigns").update({ name: trimmed }).eq("id", c.id);
    if (error) toast.error(error.message || "Could not rename campaign");
    else { toast.success("Campaign renamed"); load(); }
    setEditingId(null);
  }

  async function toggle(c: Campaign) {
    const status = c.status === "active" ? "paused" : "active";
    const { error } = await supabase.from("campaigns").update({ status }).eq("id", c.id);
    if (error) toast.error(error.message);
    else load();
  }

  async function remove(id: string) {
    const target = items.find((c) => c.id === id);
    if (!window.confirm(
      `Delete campaign "${target?.name ?? ""}"? Its queued sends and scheduled follow-ups are cancelled. Contacts, sent emails and meetings are kept but no longer assigned to this campaign.`,
    )) return;
    const { error } = await supabase.from("campaigns").delete().eq("id", id);
    if (error) {
      toast.error(error.message || "Could not delete campaign");
      return;
    }
    toast.success("Campaign deleted");
    load();
  }

  function openCreateDialog() {
    setOpen(true);
    void prepareCampaignName();
  }

  async function launchCampaign(campaignId: string) {
    setSending(campaignId);
    toast.info("Queueing campaign...");

    try {
      const data = await invokeJson<{
        queued?: number;
        message?: string;
        error?: string;
      }>("send-campaign", { campaignId });

      if ((data.queued ?? 0) > 0) {
        toast.success(`${data.message}`);
        // stats refresh as the background worker sends
        setTimeout(() => load(), 15000);
        setTimeout(() => load(), 45000);
      } else {
        toast.info(data?.message ?? "Nothing new to send.");
      }
      load();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to launch campaign");
    } finally {
      setSending(null);
    }
  }

  async function handleGenerateEmail() {
    if (!aiForm.leadName || !aiForm.leadCompany) {
      toast.error("Please fill in the name and company");
      return;
    }
    setGenerating(true);
    setGeneratedEmail("");
    setGeneratedSubject("");
    setSpam(null);
    try {
      const data = await invokeJson<{ content?: string; subject?: string }>("generate-email", aiForm);
      setGeneratedEmail(data.content ?? "");
      setGeneratedSubject(data.subject ?? "");
      toast.success("Email generated by AI!");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to generate email. Please try again.");
    }
    setGenerating(false);
  }

  return (
    <div className="flex min-h-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Campaigns</h1>
          <p className="mt-1 text-base text-muted-foreground">
            Create a campaign, review the AI-written emails, then start sending.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Dialog open={aiOpen} onOpenChange={(next) => {
            setAiOpen(next);
            if (!next) { setTemplateIdx(""); setGeneratedSubject(""); setGeneratedEmail(""); setSpam(null); }
          }}>
            <DialogTrigger asChild>
              <Button variant="outline">
                <Sparkles className="mr-1.5 h-3.5 w-3.5" /> Generate AI Email
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl">
              <DialogHeader>
                <DialogTitle>AI Email Generator</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div>
                  <label className="text-sm font-medium">Start from a template</label>
                  <select
                    className="mt-1.5 min-h-11 w-full rounded-xl border border-input bg-background px-3.5 py-2 text-base"
                    value={templateIdx}
                    onChange={(e) => {
                      const idx = e.target.value;
                      setTemplateIdx(idx);
                      if (!idx) return;
                      const t = TEMPLATES[Number(idx)];
                      if (!t) return;
                      setGeneratedEmail(finalizeTemplateBody(t.body, bookingLink, aiForm.leadName, aiForm.leadCompany));
                      setGeneratedSubject(t.subject);
                      setSpam(null);
                      toast.success(`Template loaded: ${t.name}`);
                    }}
                  >
                    <option value="">Choose a niche template…</option>
                    {Array.from(new Set(TEMPLATES.map((t) => t.niche))).map((niche) => (
                      <optgroup key={niche} label={niche}>
                        {TEMPLATES.map((t, i) =>
                          t.niche === niche ? <option key={t.name} value={i}>{t.name}</option> : null
                        )}
                      </optgroup>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-sm font-medium">Lead Name</label>
                    <Input placeholder="John Smith" value={aiForm.leadName}
                      onChange={(e) => setAiForm({ ...aiForm, leadName: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Lead Company</label>
                    <Input placeholder="Acme Corp" value={aiForm.leadCompany}
                      onChange={(e) => setAiForm({ ...aiForm, leadCompany: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Job Title</label>
                    <Input placeholder="Optional — only if you know their title" value={aiForm.leadJobTitle}
                      onChange={(e) => setAiForm({ ...aiForm, leadJobTitle: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Your Company</label>
                    <Input placeholder="OutshipAi" value={aiForm.yourCompany}
                      onChange={(e) => setAiForm({ ...aiForm, yourCompany: e.target.value })} />
                  </div>
                </div>
                <div>
                  <label className="text-sm font-medium">What you offer</label>
                  <Input placeholder="AI-powered cold email automation..." value={aiForm.yourOffer}
                    onChange={(e) => setAiForm({ ...aiForm, yourOffer: e.target.value })} />
                </div>
                <Button onClick={handleGenerateEmail} disabled={generating} className="w-full bg-primary">
                  {generating ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Generating...</>
                    : <><Sparkles className="mr-2 h-4 w-4" /> Generate Email</>}
                </Button>
                {generatedEmail && (
                  <div className="rounded-xl border border-primary/30 bg-primary/5 p-4">
                    <div className="mb-2 text-xs font-semibold uppercase text-primary">Generated Email</div>
                    {generatedSubject && (
                      <p className="mb-2 text-sm font-medium">
                        <span className="text-muted-foreground">Subject: </span>{generatedSubject}
                      </p>
                    )}
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">{generatedEmail}</p>
                    {spam && (
                      <div className={`mt-3 rounded-lg border p-3 text-xs ${
                        spam.score >= 70 ? "border-success/30 bg-success/10" : spam.score >= 50 ? "border-warning/40 bg-warning/10" : "border-destructive/40 bg-destructive/10"
                      }`}>
                        <div className="font-bold">Spam-check score: {spam.score}/100 — {spam.grade}</div>
                        {spam.issues?.length > 0 && (
                          <ul className="mt-2 list-disc space-y-1 pl-4">
                            {spam.issues.map((i: { message: string }, k: number) => <li key={k}>{i.message}</li>)}
                          </ul>
                        )}
                        {spam.good?.length > 0 && <div className="mt-2 opacity-80">✓ {spam.good.join(" · ")}</div>}
                      </div>
                    )}
                    <div className="mt-3 flex gap-2">
                      <Button className="flex-1" variant="outline" disabled={checkingSpam}
                        onClick={async () => {
                          setCheckingSpam(true);
                          try {
                            const data = await invokeJson<{ score: number; grade: string; issues: { message: string }[]; good: string[] }>(
                              "spam-check",
                              { subject: generatedSubject, body: generatedEmail },
                            );
                            setSpam(data);
                          } catch (e) {
                            toast.error(e instanceof Error ? e.message : "Spam check failed");
                          }
                          setCheckingSpam(false);
                        }}>
                        {checkingSpam ? "Checking…" : "Check spam score"}
                      </Button>
                      <Button className="flex-1" variant="outline"
                        onClick={async () => {
                          const text = generatedSubject
                            ? `Subject: ${generatedSubject}\n\n${generatedEmail}`
                            : generatedEmail;
                          try {
                            await navigator.clipboard.writeText(text);
                            toast.success("Copied!");
                          } catch {
                            toast.error("Could not copy — select the text and copy it manually");
                          }
                        }}>
                        Copy Email
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </DialogContent>
          </Dialog>

          <Dialog open={open} onOpenChange={(next) => {
            setOpen(next);
            if (next) void prepareCampaignName();
            else {
              setAutoName("");
              setName("");
            }
          }}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="mr-1.5 h-3.5 w-3.5" /> New Campaign
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>Create campaign</DialogTitle></DialogHeader>
              <div className="space-y-2">
                <label className="text-sm font-medium">Campaign name</label>
                <Input
                  placeholder={nameLoading ? "Naming your campaign..." : "Campaign name"}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={nameLoading}
                />
                <p className="text-xs text-muted-foreground">
                  Auto-filled from your contacts, place and the current month. Edit it if you prefer.
                </p>
              </div>
              <DialogFooter>
                <Button onClick={create} disabled={nameLoading || !name.trim()} className="bg-primary">Create</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <SendGate />

      <div className="grid gap-4">
        {items.length === 0 && (
          <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
            <Send className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="mt-3 text-lg font-semibold">No campaigns yet</p>
            <p className="mx-auto mt-1 max-w-md text-base text-muted-foreground">
              A campaign decides who to email and what to say. Each email is written from your offer
              and the contact's business, and you review it before it sends.
            </p>
            <Button className="mt-5" onClick={openCreateDialog}>
              <Plus className="h-4 w-4" /> Create your first campaign
            </Button>
          </div>
        )}
        {items.map((c) => {
          const s = stats[c.id] ?? { leads: 0, emails: 0, replies: 0, contacted: 0 };
          const ab = abStats?.[c.id];
          // Replied leads ÷ leads emailed (distinct leads), never rows.
          const replyRate = s.contacted ? Math.round((s.replies / s.contacted) * 100) : 0;
          return (
            <div
              key={c.id}
              className="rounded-2xl border border-border/70 bg-card p-4 shadow-[var(--shadow-card)] transition-shadow hover:shadow-lift sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    {editingId === c.id ? (
                      <input
                        autoFocus
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onBlur={() => finishRename(c, true)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") { e.preventDefault(); finishRename(c, true); }
                          if (e.key === "Escape") { e.preventDefault(); finishRename(c, false); }
                        }}
                        className="rounded-md border border-input bg-background px-2 py-1 text-lg font-semibold outline-none focus:ring-2 focus:ring-ring"
                      />
                    ) : (
                      <h3
                        className="cursor-pointer rounded-md px-2 py-1 text-base font-semibold transition-colors hover:bg-muted/50"
                        onClick={() => startRename(c)}
                        title="Click to rename"
                      >
                        {c.name}
                      </h3>
                    )}
                    <Badge variant="secondary" className={c.status === "active" ? "bg-success/15 text-success" : ""}>
                      {c.status}
                    </Badge>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-3 text-sm sm:gap-6">
                    <Stat label="Leads targeted" value={s.leads} />
                    <Stat label="Emails sent" value={s.emails} />
                    <Stat label="Reply rate" value={`${replyRate}%`} title="Replied leads ÷ leads emailed" />
                  </div>
                  {ab && (ab.a > 0 || ab.b > 0) ? (
                    <div className="mt-2 text-xs text-muted-foreground">
                      A/B: A opened {ab.aOpen}/{ab.a} · B opened {ab.bOpen}/{ab.b}
                      {ab.a >= 10 && ab.b >= 10
                        ? ` — higher opens: ${ab.aOpen / ab.a >= ab.bOpen / ab.b ? "A" : "B"} (indicative only)`
                        : " — need 10+ sends each to compare"}
                    </div>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setFlag(c, "ab_test", !c.ab_test)}
                      className={`rounded-full border px-3 py-1 text-xs transition-colors ${c.ab_test ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
                    >
                      A/B subjects {c.ab_test ? "ON" : "OFF"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFlag(c, "autopilot", !c.autopilot)}
                      className={`rounded-full border px-3 py-1 text-xs transition-colors ${c.autopilot ? "border-success bg-success/10 text-success" : "border-border text-muted-foreground hover:text-foreground"}`}
                    >
                      Autopilot replies {c.autopilot ? "ON" : "OFF"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDelivery(c, c.delivery === "instant" ? "smart" : "instant")}
                      className={`rounded-full border px-3 py-1 text-xs transition-colors ${c.delivery === "instant" ? "border-warning bg-warning/10 text-warning" : "border-border text-muted-foreground hover:text-foreground"}`}
                      title={c.delivery === "instant" ? "Sends right away when you launch, even outside the contact's morning — daily caps, review mode and quiet hours still apply" : "Waits for 8–11 AM where the contact is, and never before 8am"}
                    >
                      {c.delivery === "instant" ? <><Zap className="mr-1 inline h-3 w-3" /> Instant send</> : <><Clock className="mr-1 inline h-3 w-3" /> Local morning</>}
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => navigate({ to: "/campaign-review/$campaignId", params: { campaignId: c.id } })}
                  >
                    <Eye className="mr-2 h-4 w-4" /> Review
                  </Button>
                  <Button
                    size="sm"
                    className="bg-primary"
                    disabled={sending === c.id || c.status !== "active"}
                    onClick={() => launchCampaign(c.id)}
                  >
                    {sending === c.id
                      ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Sending...</>
                      : <><Send className="mr-2 h-4 w-4" /> Launch</>}
                  </Button>
                  <Button size="icon" variant="outline" onClick={() => navigate({ to: "/campaign-edit/$campaignId", params: { campaignId: c.id } })} aria-label="Edit campaign">
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button size="icon" variant="outline" onClick={() => toggle(c)}>
                    {c.status === "active" ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  </Button>
                  <Button size="icon" variant="outline" onClick={() => remove(c.id)} className="text-destructive">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Stat({ label, value, title }: { label: string; value: number | string; title?: string }) {
  return (
    <div title={title}>
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-xl font-semibold tabular-nums tracking-tight">{value}</div>
    </div>
  );
}