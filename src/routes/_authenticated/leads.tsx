import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Download, Search, Plus, Upload, Sparkles, Trash2, Pencil, Globe, Users } from "lucide-react";
import confetti from "canvas-confetti";
import { toast } from "sonner";
import { parseCsv, cell, normalizeWebsite, headerRow, dataRows } from "@/lib/csv-import";
import { countryFromCell, inferCountry } from "@/lib/country-infer";

export const Route = createFileRoute("/_authenticated/leads")({
  head: () => ({
    meta: [
      { title: "Contacts — OutshipAi" },
      { name: "description", content: "Your leads and contacts." },
    ],
  }),
  component: LeadsPage,
});

type Lead = {
  id: string; name: string | null; company: string | null; job_title: string | null;
  country: string | null; email: string | null; status: string; created_at: string;
  campaign_id: string | null;
  followup_step: number | null; followup_status: string | null; next_followup_at: string | null;
  website: string | null;
  email_status: string | null;
  email_is_role: boolean | null;
};

type Campaign = { id: string; name: string };

const STATUS_COLORS: Record<string, string> = {
  new: "bg-primary/15 text-primary",
  emailed: "bg-secondary text-secondary-foreground",
  replied: "bg-success/15 text-success",
  won: "bg-success text-success-foreground font-semibold",
  booked: "bg-warning/15 text-warning",
};

const PIPELINE_STATUSES = ["new", "emailed", "replied", "booked", "won"] as const;
const SYSTEM_STATUSES = ["bounced", "unsubscribed", "invalid", "skipped"];

function temperature(l: { status: string }): { label: string; cls: string } {
  if (l.status === "won") return { label: "Closed", cls: "bg-success/15 text-success" };
  if (l.status === "replied") return { label: "Hot", cls: "bg-destructive/10 text-destructive" };
  if (l.status === "emailed" || l.status === "booked") return { label: "Warm", cls: "bg-warning/15 text-warning" };
  if (SYSTEM_STATUSES.includes(l.status)) return { label: "—", cls: "text-muted-foreground" };
  return { label: "Cold", cls: "bg-primary/10 text-primary" };
}

function burstConfetti() {
  const colors = ["#7c3aed", "#22c55e", "#f59e0b", "#3b82f6", "#ef4444", "#10b981"];
  confetti({ particleCount: 160, spread: 100, origin: { x: 0.5, y: 0.6 }, colors, zIndex: 9999 });
  setTimeout(() => confetti({ particleCount: 80, angle: 60, spread: 70, origin: { x: 0, y: 0.7 }, colors, zIndex: 9999 }), 250);
  setTimeout(() => confetti({ particleCount: 80, angle: 120, spread: 70, origin: { x: 1, y: 0.7 }, colors, zIndex: 9999 }), 400);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function invokeError(error: unknown): Promise<string> {
  const ctx = (error as { context?: { json?: () => Promise<{ error?: string }> } })?.context;
  if (typeof ctx?.json === "function") {
    const payload = await ctx.json().catch(() => null);
    if (payload?.error) return payload.error;
  }
  return (error as { message?: string })?.message ?? "Request failed";
}

function LeadsPage() {
  const navigate = useNavigate();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [q, setQ] = useState("");
  const [deleting, setDeleting] = useState<Set<string>>(new Set());
  // Bulk selection. Only ever holds ids the owner ticked by hand or via
  // "select all" on the rows currently visible, so a filter can never make
  // hidden contacts disappear along with the visible ones.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkCount, setBulkCount] = useState(0);
  const [bulkAssigning, setBulkAssigning] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);

  async function deleteLead(id: string) {
    if (!window.confirm("Delete this lead? This permanently removes it AND all its history (memory, emails, meetings, tracking, scores). This cannot be undone.")) return;
    setDeleting((s) => new Set(s).add(id));
    const { data, error } = await supabase.functions.invoke("lead-erasure", {
      body: { action: "delete", leadId: id },
    });
    setDeleting((s) => { const n = new Set(s); n.delete(id); return n; });
    if (error) {
      toast.error(await invokeError(error));
      void load();
      return;
    }
    setLeads((prev) => prev.filter((l) => l.id !== id));
    const counts = (data as { row_counts?: Record<string, number> } | null)?.row_counts ?? {};
    const total = Object.values(counts).reduce((a, b) => a + (Number(b) || 0), 0);
    toast.success(`Contact deleted — ${total} history rows erased`);
  }

  async function setLeadStatus(id: string, next: string) {
    setLeads((prev) => prev.map((l) => (l.id === id ? { ...l, status: next } : l)));
    const { error } = await supabase.from("leads").update({ status: next }).eq("id", id);
    if (error) {
      toast.error("Could not update status");
      void load();
    } else if (next === "won") {
      burstConfetti();
      toast.success("Marked as won — great job!");
    }
  }

  /** One-click campaign assignment straight from the Contacts table. */
  async function setLeadCampaign(id: string, campaignId: string | null) {
    setLeads((prev) => prev.map((l) => (l.id === id ? { ...l, campaign_id: campaignId } : l)));
    const { error } = await supabase.from("leads").update({ campaign_id: campaignId }).eq("id", id);
    if (error) {
      toast.error("Could not update campaign");
      void load();
    }
  }

  /** Assign every ticked contact to an existing campaign in one click. */
  async function assignSelectedToCampaign(campaignId: string) {
    const ids = [...selected];
    if (ids.length === 0 || bulkAssigning) return;
    const camp = campaigns.find((c) => c.id === campaignId);
    const previous = leads;
    setBulkAssigning(true);
    setLeads((cur) =>
      cur.map((l) => (selected.has(l.id) ? { ...l, campaign_id: campaignId } : l)),
    );
    let failed = false;
    // Chunked so a large selection never overflows the request URL.
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await supabase
        .from("leads")
        .update({ campaign_id: campaignId })
        .in("id", ids.slice(i, i + 100));
      if (error) {
        failed = true;
        break;
      }
    }
    setBulkAssigning(false);
    if (failed) {
      setLeads(previous);
      toast.error("Could not assign campaign");
      void load();
      return;
    }
    toast.success(
      `${ids.length} contact${ids.length === 1 ? "" : "s"} assigned to ${camp?.name ?? "campaign"}`,
    );
    setSelected(new Set());
  }

  const [country, setCountry] = useState("all");
  const [status, setStatus] = useState("all");
  const [campaignFilter, setCampaignFilter] = useState("all");
  const [addOpen, setAddOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [enriching, setEnriching] = useState(false);
  // Set when the last lookup found nothing left to try. Without it the button
  // stays on screen forever for sites that publish no address at all, and every
  // click looks like a failure.
  const [lookupExhausted, setLookupExhausted] = useState(false);
  const [form, setForm] = useState({
    name: "", email: "", company: "", job_title: "", country: "", campaign_id: "", website: ""
  });
  const [bulkText, setBulkText] = useState("");

  useEffect(() => { void load(); }, []);

  // Deep link from the agent menu ("Add a lead" -> /leads?add=1). Open the
  // dialog straight away, then strip the param so a refresh doesn't reopen it
  // or leave a stray query string behind.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("add") !== "1") return;
    setAddOpen(true);
    params.delete("add");
    const qs = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  }, []);

  async function load() {
    const { data } = await supabase.from("leads").select("*").order("created_at", { ascending: false }).limit(500);
    setLeads((data as Lead[]) ?? []);
    const { data: camps } = await supabase.from("campaigns").select("id, name");
    setCampaigns((camps as Campaign[]) ?? []);
  }

  async function addLead() {
    const website = normalizeWebsite(form.website);
    if (!form.email && !website) {
      toast.error("Enter an email, or a website we can look the email up from");
      return;
    }
    if (form.email && !EMAIL_RE.test(form.email)) { toast.error("Please enter a valid email address"); return; }
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return;

    // Bulk import: one lead per line — "email" or "name, email" or "name, email, company"
    if (bulkText.trim()) {
      const rows = bulkText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 500);
      const inserts = rows.map((line) => {
        const parts = line.split(/[,;\t]/).map((p) => p.trim());
        const email = parts.find((p) => p.includes("@")) ?? "";
        const rest = parts.filter((p) => p !== email);
        return {
          user_id: u.user!.id,
          name: rest[0] || null,
          email,
          normalized_email: email.toLowerCase(),
          company: rest[1] || null,
          // The country picker sits above this textarea, so a pasted batch must
          // inherit it. Without this the lead has no country, the send window
          // falls back to the sender's timezone, and a US lead is mailed at
          // 9:30 PM their time while the UI said nothing.
          country: form.country || null,
          campaign_id: form.campaign_id || null,
          status: "new",
        };
      }).filter((r) => r.email.includes("@") && EMAIL_RE.test(r.email));
      if (inserts.length === 0) { toast.error("No valid emails found"); return; }
      const { error } = await supabase.from("leads").insert(inserts);
      if (error) { toast.error(error.message); return; }
      toast.success(`${inserts.length} leads imported!`);
      setBulkText("");
      setForm({ ...form, email: "" });
      setAddOpen(false);
      load();
      return;
    }

    const { data: inserted, error } = await supabase.from("leads").insert({
      user_id: u.user.id,
      name: form.name || null,
      email: form.email || null,
      normalized_email: form.email ? form.email.trim().toLowerCase() : null,
      company: form.company || null,
      job_title: form.job_title || null,
      country: form.country || null,
      website,
      campaign_id: form.campaign_id || null,
      status: "new",
    }).select("id").single();
    if (error) { toast.error(error.message); return; }

    // A website-only contact is not a lead yet. Look the address up now so the
    // user learns immediately whether that business publishes one.
    if (!form.email && inserted?.id) {
      setEnriching(true);
      try {
        const { data, error: enrichErr } = await supabase.functions.invoke("enrich-leads", {
          body: { lead_ids: [inserted.id] },
        });
        if (enrichErr || data?.error) {
          const reason = enrichErr
            ? await invokeError(enrichErr)
            : (data?.message ?? data?.error ?? "Saved, but the website lookup failed");
          toast.error(`Saved, but the website lookup failed: ${reason}`);
        } else if ((data?.filled ?? 0) > 0) {
          toast.success(
            data.named > 0
              ? `Saved — found ${data.named > 1 ? "a named contact" : "a named contact"} at that website`
              : "Saved — found a published email",
          );
        } else {
          toast.warning("Saved, but no email is published on that website");
        }
      } finally {
        setEnriching(false);
      }
    } else {
      toast.success("Contact added!");
    }
    setForm({ name: "", email: "", company: "", job_title: "", country: "", campaign_id: "", website: "" });
    setAddOpen(false);
    load();
  }

  async function importCsv(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) { setImporting(false); return; }

    const text = await file.text();
    setLookupExhausted(false);
    const table = parseCsv(text);
    if (table.length < 2) {
      toast.error("That file has no data rows");
      setImporting(false);
      e.target.value = "";
      return;
    }
    const headers = headerRow(table);
    const rows = dataRows(table, headers);

    let imported = 0;
    let skipped = 0;
    let capped = false;
    let inferredCountries = 0;
    const toEnrich: string[] = [];

    for (const row of rows) {
      const rawEmail = cell(row, "email");
      const email = rawEmail && EMAIL_RE.test(rawEmail) ? rawEmail : "";
      const website = normalizeWebsite(cell(row, "website"));
      // A row is useful if it carries either a reachable address, or a site we
      // can crawl for one. Requiring an email is what made a scraped directory
      // of businesses useless.
      if (!email && !website) { skipped++; continue; }

      // Most directory CSVs have no country column, so the country picker used
      // to be a manual all-or-nothing choice. Read it from the row's own
      // location data instead; the form picker is now only the fallback for
      // rows that carry no location hint at all.
      const address = cell(row, "address");
      const explicitCountry = countryFromCell(cell(row, "country"));
      const inferredCountry = explicitCountry
        ? null
        : inferCountry({
            address,
            location: cell(row, "location"),
            state: cell(row, "state"),
            city: cell(row, "city"),
            postal: cell(row, "postal"),
            phone: cell(row, "phone"),
            website: website ?? cell(row, "website"),
            email: rawEmail,
          });
      if (inferredCountry) inferredCountries++;

      const { data: inserted, error } = await supabase
        .from("leads")
        .insert({
          user_id: u.user.id,
          email: email || null,
          normalized_email: email ? email.toLowerCase() : null,
          name: cell(row, "name") || null,
          company: cell(row, "company") || null,
          job_title: cell(row, "job_title") || null,
          country: explicitCountry || inferredCountry || form.country || null,
          city: cell(row, "city") || null,
          phone: cell(row, "phone") || null,
          address: address || null,
          website,
          // CSV rows used to arrive with no campaign, so they never got picked
          // up by send-campaign and sat in the list forever. Attach the campaign
          // selected in this dialog, and let the file override it when it names one.
          campaign_id: cell(row, "campaign_id") || form.campaign_id || null,
          status: "new",
        })
        .select("id")
        .single();

      if (error) {
        if (error.code === "P0001") { capped = true; break; }
        skipped++;
        continue;
      }
      imported++;
      if (!email) toEnrich.push(inserted.id);
    }

    // Fill the missing addresses before reporting. The function is capped at 20
    // ids per call, so send batches of 10 and stop after 40 — anything beyond
    // that is one click away with "Find missing emails".
    const batch = toEnrich.slice(0, 40);
    let found = 0, named = 0, role = 0;
    for (let i = 0; i < batch.length; i += 10) {
      const { data, error } = await supabase.functions.invoke("enrich-leads", {
        body: { lead_ids: batch.slice(i, i + 10) },
      });
      if (error || data?.error) break;
      found += data?.filled ?? 0;
      named += data?.named ?? 0;
      role += data?.role_inboxes ?? 0;
    }

    if (capped) {
      toast.error(`Imported ${imported}, then reached your plan's lead limit. Delete some leads or upgrade to import the rest.`);
    } else if (imported === 0) {
      toast.error(skipped > 0 ? "No rows had an email or a website" : "Nothing imported");
    } else {
      const parts = [`${imported} imported`];
      if (found > 0) parts.push(`${found} email${found === 1 ? "" : "s"} found on their website`);
      if (named > 0) parts.push(`${named} named contact${named === 1 ? "" : "s"}`);
      if (role > 0) parts.push(`${role} shared inbox${role === 1 ? "" : "es"}`);
      if (inferredCountries > 0) parts.push(`${inferredCountries} countr${inferredCountries === 1 ? "y" : "ies"} auto-detected`);
      if (toEnrich.length > batch.length) parts.push(`${toEnrich.length - batch.length} can be looked up next`);
      toast.success(parts.join(" · "));
    }
    setImporting(false);
    load();
    e.target.value = "";
  }

  // Website lookup for leads that are still missing an address. Three rounds of
  // 20 keeps one click under a minute; the button stays for the rest.
  async function findMissingEmails() {
    setEnriching(true);
    let found = 0, named = 0, role = 0, remaining = 0, checkedTotal = 0;
    try {
      for (let round = 0; round < 3; round++) {
        const { data, error } = await supabase.functions.invoke("enrich-leads", { body: {} });
        if (error || data?.error) {
          const reason = error
            ? await invokeError(error)
            : (data?.message ?? data?.error ?? "Website lookup failed");
          toast.error(`Website lookup failed: ${reason}`);
          break;
        }
        found += data?.filled ?? 0;
        named += data?.named ?? 0;
        role += data?.role_inboxes ?? 0;
        remaining = data?.remaining ?? 0;
        checkedTotal += data?.checked ?? 0;
        if ((data?.checked ?? 0) === 0 || remaining === 0) break;
      }
      if (checkedTotal === 0 && found === 0) {
        setLookupExhausted(true);
        toast.info("Every lead with a website has been checked — none of the remaining sites publish an address.");
      } else {
        const parts = [`${found} email${found === 1 ? "" : "s"} found`];
        if (named > 0) parts.push(`${named} named`);
        if (role > 0) parts.push(`${role} shared inbox`);
        if (remaining > 0) parts.push(`${remaining} still unchecked`);
        toast.success(parts.join(" · "));
      }
    } finally {
      setEnriching(false);
      load();
    }
  }

  const countries = useMemo(() => Array.from(new Set(leads.map((l) => l.country).filter(Boolean))) as string[], [leads]);

  // Leads that have a website but no address: the queue the lookup button
  // drains. Counted from what is loaded, so it can be slightly conservative.
  const missingWebsiteCount = useMemo(
    () => leads.filter((l) => !l.email && !!l.website).length,
    [leads],
  );

  const campaignMap = useMemo(() => {
    const map: Record<string, string> = {};
    campaigns.forEach((c) => { map[c.id] = c.name; });
    return map;
  }, [campaigns]);

  const filtered = leads.filter((l) => {
    const matchQ = !q || [l.name, l.company, l.email].some((v) => v?.toLowerCase().includes(q.toLowerCase()));
    const matchC = country === "all" || l.country === country;
    const matchS = status === "all" || l.status === status;
    const matchCamp = campaignFilter === "all" || l.campaign_id === campaignFilter;
    return matchQ && matchC && matchS && matchCamp;
  });

  const allVisibleSelected = filtered.length > 0 && filtered.every((l) => selected.has(l.id));

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** Select-all works on the rows in view only: what you see is what you get. */
  function toggleSelectAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) for (const l of filtered) next.delete(l.id);
      else for (const l of filtered) next.add(l.id);
      return next;
    });
  }

  /** Erasure is one lead per call, so bulk runs a small pool of workers and
   *  reports honestly: successes are removed from the list, failures keep
   *  their rows and trigger a reload so the screen matches the database. */
  async function deleteSelected() {
    const ids = [...selected];
    if (ids.length === 0) return;
    setBulkProgress({ done: 0, total: ids.length });

    let ok = 0, failed = 0, rows = 0;
    const queue = [...ids];
    const worker = async () => {
      for (;;) {
        const id = queue.shift();
        if (!id) return;
        const { data, error } = await supabase.functions.invoke("lead-erasure", {
          body: { action: "delete", leadId: id },
        });
        if (error) {
          failed++;
        } else {
          ok++;
          setLeads((prev) => prev.filter((l) => l.id !== id));
          setSelected((prev) => { const n = new Set(prev); n.delete(id); return n; });
          const counts = (data as { row_counts?: Record<string, number> } | null)?.row_counts ?? {};
          rows += Object.values(counts).reduce((a, b) => a + (Number(b) || 0), 0);
        }
        setBulkProgress({ done: ok + failed, total: ids.length });
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, ids.length) }, worker));

    setBulkProgress(null);
    setBulkOpen(false);
    if (failed > 0) {
      toast.error(`${ok} deleted, ${failed} failed — the list has been refreshed`);
      void load();
      return;
    }
    toast.success(`${ok} ${ok === 1 ? "contact" : "contacts"} deleted — ${rows} history rows erased`);
  }

  function exportCsv() {
    const header = ["Name", "Company", "Job Title", "Country", "Email", "Status", "Date Added"];
    const rows = filtered.map((l) => [l.name, l.company, l.job_title, l.country, l.email, l.status, l.created_at]);
    const csv = [header, ...rows].map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "leads.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex min-h-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Contacts</h1>
          <p className="mt-1 text-base text-muted-foreground">
            {filtered.length} contacts · Add people, then launch a campaign to email them.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={exportCsv}>
            <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
          </Button>
          <label title="Country is detected automatically from the CSV — country, address, state, city, postal code, phone, website or email.">
            <Button variant="outline" disabled={importing} asChild>
              <span><Upload className="mr-1.5 h-3.5 w-3.5" /> {importing ? "Importing..." : "Import CSV"}</span>
            </Button>
            <input type="file" accept=".csv" className="hidden" onChange={importCsv} />
          </label>

          {missingWebsiteCount > 0 && !lookupExhausted && (
            <Button variant="outline" onClick={findMissingEmails} disabled={enriching}>
              <Globe className="mr-1.5 h-3.5 w-3.5" />
              {enriching ? "Looking up..." : `Find missing emails (${missingWebsiteCount})`}
            </Button>
          )}

          {/* AI Find Leads */}
          <Button
            variant="outline"
            onClick={() => navigate({ to: "/lead-finder" })}
          >
            <Sparkles className="mr-1.5 h-3.5 w-3.5" /> Find Leads with AI
          </Button>

          <Dialog open={addOpen} onOpenChange={setAddOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Contact
              </Button>
            </DialogTrigger>
            <DialogContent className="w-full max-w-lg">
              <DialogHeader><DialogTitle>Add Contact</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <Input placeholder="Full name" value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })} />
                <Input placeholder="Email address (or leave blank and add a website)" value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })} />
                <Input placeholder="Website — we look the email up from it" value={form.website}
                  onChange={(e) => setForm({ ...form, website: e.target.value })} />
                <Input placeholder="Company" value={form.company}
                  onChange={(e) => setForm({ ...form, company: e.target.value })} />
                <Input placeholder="Job title" value={form.job_title}
                  onChange={(e) => setForm({ ...form, job_title: e.target.value })} />
                <select
                  value={form.country}
                  onChange={(e) => setForm({ ...form, country: e.target.value })}
                  className="flex h-11 w-full rounded-xl border border-input bg-transparent px-3.5 py-2 text-base shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">Country (recommended)</option>
                  <option value="United States">United States</option>
                  <option value="United Kingdom">United Kingdom</option>
                  <option value="Canada">Canada</option>
                  <option value="Australia">Australia</option>
                  <option value="India">India</option>
                  <option value="Germany">Germany</option>
                  <option value="France">France</option>
                  <option value="Spain">Spain</option>
                  <option value="Italy">Italy</option>
                  <option value="Netherlands">Netherlands</option>
                  <option value="Saudi Arabia">Saudi Arabia 🇸🇦</option>
                  <option value="UAE">UAE 🇦🇪</option>
                  <option value="Egypt">Egypt</option>
                  <option value="Pakistan">Pakistan</option>
                  <option value="Singapore">Singapore</option>
                  <option value="Brazil">Brazil</option>
                  <option value="Turkey">Turkey</option>
                </select>
                <Select value={form.campaign_id} onValueChange={(v) => setForm({ ...form, campaign_id: v })}>
                  <SelectTrigger><SelectValue placeholder="Assign to campaign (optional)" /></SelectTrigger>
                  <SelectContent className="max-w-[400px]">
                    {campaigns.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        <span className="block truncate">{c.name}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="rounded-xl border border-dashed border-border p-3">
                  <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Bulk import — paste a list (up to 500)
                  </label>
                  <textarea
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    rows={5}
                    placeholder={"john@acme.com\nSarah Miller, sarah@bigco.com, BigCo"}
                    className="mt-2 w-full rounded-lg border border-input bg-background p-2.5 font-mono text-xs outline-none focus:ring-2 focus:ring-ring"
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    One lead per line: email — or name, email, company. Country and campaign
                    come from the fields above, so set them before you paste.
                  </p>
                </div>
              </div>
              <DialogFooter>
                <Button onClick={addLead}>Add Contact</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:gap-3">
        <div className="relative col-span-2 sm:min-w-[200px] sm:flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, company, email..." className="pl-9" />
        </div>
        <Select value={country} onValueChange={setCountry}>
          <SelectTrigger className="w-full sm:w-[160px]"><SelectValue placeholder="Country" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All countries</SelectItem>
            {countries.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-full sm:w-[160px]"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="new">New</SelectItem>
            <SelectItem value="emailed">Emailed</SelectItem>
            <SelectItem value="replied">Replied</SelectItem>
            <SelectItem value="booked">Booked</SelectItem>
            <SelectItem value="won">Won</SelectItem>
          </SelectContent>
        </Select>
        <Select value={campaignFilter} onValueChange={setCampaignFilter}>
          <SelectTrigger className="w-full sm:w-[180px]"><SelectValue placeholder="Campaign" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All campaigns</SelectItem>
            {campaigns.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-muted/40 px-3 py-2">
          <span className="text-sm font-medium">{selected.size} selected</span>
          {campaigns.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Assign to:</span>
              {campaigns.map((c) => (
                <Button
                  key={c.id}
                  size="sm"
                  variant="outline"
                  disabled={bulkAssigning}
                  onClick={() => void assignSelectedToCampaign(c.id)}
                  className="h-7 max-w-[220px] truncate rounded-full px-2.5 text-xs"
                  title={`Assign ${selected.size} selected to ${c.name}`}
                >
                  {c.name}
                </Button>
              ))}
            </div>
          )}
          <div className="ml-auto flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
            <Button size="sm" variant="destructive" onClick={() => { setBulkCount(selected.size); setBulkOpen(true); }}>
              <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete selected
            </Button>
          </div>
        </div>
      )}

      <Dialog open={bulkOpen} onOpenChange={(o) => { if (!bulkProgress) setBulkOpen(o); }}>
        <DialogContent className="w-full max-w-md">
          <DialogHeader>
            <DialogTitle>
              Delete {bulkCount} {bulkCount === 1 ? "contact" : "contacts"}?
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            This permanently removes {bulkCount === 1 ? "it" : "them"} AND all history (memory,
            emails, meetings, tracking, scores). This cannot be undone.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkOpen(false)} disabled={!!bulkProgress}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void deleteSelected()} disabled={!!bulkProgress}>
              {bulkProgress
                ? `Deleting ${bulkProgress.done} of ${bulkProgress.total}…`
                : `Delete ${bulkCount}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Phone: stacked cards instead of a side-scrolling table */}
      <div className="space-y-3 md:hidden">
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
            <Users className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="mt-3 text-lg font-semibold">No contacts yet</p>
            <p className="mx-auto mt-1 max-w-xs text-base text-muted-foreground">
              Add your first contact, or let Find Leads with AI build a list for you.
            </p>
            <div className="mt-5 flex flex-col items-stretch justify-center gap-2 sm:flex-row">
              <Button onClick={() => setAddOpen(true)}>
                <Plus className="h-4 w-4" /> Add Contact
              </Button>
              <Button variant="outline" onClick={() => navigate({ to: "/lead-finder" })}>
                <Sparkles className="h-4 w-4" /> Find Leads with AI
              </Button>
            </div>
          </div>
        ) : filtered.map((l) => {
          const t = temperature(l);
          return (
            <div
              key={l.id}
              className={`rounded-2xl border bg-card p-4 shadow-[var(--shadow-card)] ${
                selected.has(l.id) ? "border-primary/50" : "border-border/70"
              }`}
            >
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={selected.has(l.id)}
                  onChange={() => toggleSelected(l.id)}
                  aria-label={`Select ${l.name ?? l.email ?? "contact"}`}
                  className="mt-1 h-4 w-4 rounded border-input accent-primary"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{l.name ?? "—"}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {[l.job_title, l.company].filter(Boolean).join(" · ") || "—"}
                      </div>
                    </div>
                    <span className={`inline-block shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${t.cls}`}>
                      {t.label}
                    </span>
                  </div>

                  <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="truncate">{l.email ?? (l.website ? "No email yet" : "—")}</span>
                    {l.email && l.email_is_role && (
                      <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
                        shared
                      </span>
                    )}
                    {l.email && !l.email_is_role && l.email_status === "invalid" && (
                      <span className="shrink-0 rounded-full bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700 dark:bg-red-900/30 dark:text-red-400">
                        invalid
                      </span>
                    )}
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <select
                      value={l.campaign_id && campaignMap[l.campaign_id] ? l.campaign_id : ""}
                      onChange={(e) => void setLeadCampaign(l.id, e.target.value || null)}
                      aria-label={`Campaign for ${l.name ?? l.email ?? "contact"}`}
                      className={`min-h-10 w-full cursor-pointer truncate rounded-lg border border-border/70 px-2.5 py-2 text-sm font-medium outline-none ${
                        l.campaign_id && campaignMap[l.campaign_id]
                          ? "bg-primary/10 text-primary"
                          : "bg-muted/40 text-muted-foreground"
                      }`}
                    >
                      <option value="">No campaign</option>
                      {campaigns.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                    {SYSTEM_STATUSES.includes(l.status) ? (
                      <div className="flex items-center justify-center">
                        <Badge className={STATUS_COLORS[l.status] ?? ""} variant="secondary">{l.status}</Badge>
                      </div>
                    ) : (
                      <select
                        value={PIPELINE_STATUSES.includes(l.status as never) ? l.status : "new"}
                        onChange={(e) => void setLeadStatus(l.id, e.target.value)}
                        className={`min-h-10 w-full cursor-pointer rounded-lg border-0 px-2.5 py-2 text-sm font-medium outline-none ${STATUS_COLORS[l.status] ?? "bg-primary/15 text-primary"}`}
                      >
                        <option value="new">New</option>
                        <option value="emailed">Contacted</option>
                        <option value="replied">Replied</option>
                        <option value="booked">Booked</option>
                        <option value="won">Won</option>
                      </select>
                    )}
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">
                      {[l.country, new Date(l.created_at).toLocaleDateString()].filter(Boolean).join(" · ")}
                      {l.followup_status === "active" && l.followup_step ? ` · Step ${l.followup_step}` : ""}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => navigate({ to: "/lead-edit/$leadId", params: { leadId: l.id } })}
                        className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
                        aria-label="Edit contact"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => void deleteLead(l.id)}
                        disabled={deleting.has(l.id)}
                        className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
                        aria-label="Delete contact"
                      >
                        {deleting.has(l.id) ? (
                          <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="hidden overflow-x-auto rounded-2xl border border-border/70 bg-card shadow-[var(--shadow-card)] md:block">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="w-10 px-4 py-3">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAll}
                  aria-label="Select all contacts in view"
                  className="h-4 w-4 rounded border-input accent-primary"
                />
              </th>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Temp</th>
              <th className="px-4 py-3">Company</th>
              <th className="px-4 py-3">Job Title</th>
              <th className="px-4 py-3">Country</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Campaign</th>
              <th className="px-4 py-3">Follow-up</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={12} className="px-4 py-12 text-center">
                <div className="mx-auto max-w-md">
                  <Users className="mx-auto h-8 w-8 text-muted-foreground" />
                  <p className="mt-3 text-lg font-semibold text-foreground">No contacts yet</p>
                  <p className="mt-1 text-base text-muted-foreground">
                    Add your first contact, or let Find Leads with AI build a list for you.
                  </p>
                  <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
                    <Button onClick={() => setAddOpen(true)}>
                      <Plus className="h-4 w-4" /> Add Contact
                    </Button>
                    <Button variant="outline" onClick={() => navigate({ to: "/lead-finder" })}>
                      <Sparkles className="h-4 w-4" /> Find Leads with AI
                    </Button>
                  </div>
                </div>
              </td></tr>
            ) : filtered.map((l) => (
              <tr key={l.id} className={`border-t border-border hover:bg-muted/20 ${selected.has(l.id) ? "bg-primary/5" : ""}`}>
                <td className="px-4 py-3">
                  <input
                    type="checkbox"
                    checked={selected.has(l.id)}
                    onChange={() => toggleSelected(l.id)}
                    aria-label={`Select ${l.name ?? l.email ?? "contact"}`}
                    className="h-4 w-4 rounded border-input accent-primary"
                  />
                </td>
                <td className="max-w-[160px] truncate px-4 py-3 font-medium" title={l.name ?? ""}>{l.name ?? "—"}</td>
                <td className="px-4 py-3">
                  <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${temperature(l).cls}`}>
                    {temperature(l).label}
                  </span>
                </td>
                <td className="max-w-[140px] truncate px-4 py-3" title={l.company ?? ""}>{l.company ?? "—"}</td>
                <td className="max-w-[120px] truncate px-4 py-3" title={l.job_title ?? ""}>{l.job_title ?? "—"}</td>
                <td className="px-4 py-3">{l.country ?? "—"}</td>
                <td className="px-4 py-3 text-muted-foreground">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate">{l.email ?? "—"}</span>
                    {l.email && l.email_is_role && (
                      <span
                        className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800/50 dark:text-slate-300"
                        title="Shared inbox — sending skips this address until it is replaced with a named person's"
                      >
                        shared
                      </span>
                    )}
                    {l.email && !l.email_is_role && l.email_status === "invalid" && (
                      <span className="shrink-0 rounded-full bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700 dark:bg-red-900/30 dark:text-red-400">
                        invalid
                      </span>
                    )}
                    {!l.email && l.website && (
                      <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                        no email
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <select
                    value={l.campaign_id && campaignMap[l.campaign_id] ? l.campaign_id : ""}
                    onChange={(e) => void setLeadCampaign(l.id, e.target.value || null)}
                    aria-label={`Campaign for ${l.name ?? l.email ?? "contact"}`}
                    title="Click to assign a campaign"
                    className={`min-h-9 max-w-[190px] cursor-pointer truncate rounded-full border-0 px-3 py-1.5 text-sm font-medium outline-none ${
                      l.campaign_id && campaignMap[l.campaign_id]
                        ? "bg-primary/10 text-primary"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    <option value="">No campaign</option>
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-3">
                  {l.followup_status === "active" ? (
                    <span className="inline-block rounded-full bg-blue-100 dark:bg-blue-900/30 px-2 py-0.5 text-xs font-medium text-blue-700 dark:text-blue-400" title={l.next_followup_at ? `Next: ${new Date(l.next_followup_at).toLocaleDateString()}` : ""}>
                      Step {l.followup_step ?? 0}
                    </span>
                  ) : l.followup_status === "completed" ? (
                    <span className="inline-block rounded-full bg-emerald-100 dark:bg-emerald-900/30 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      Complete
                    </span>
                  ) : l.followup_status === "cancelled" ? (
                    <span className="inline-block rounded-full bg-red-100 dark:bg-red-900/30 px-2 py-0.5 text-xs font-medium text-red-700 dark:text-red-400">
                      Stopped
                    </span>
                  ) : l.followup_step && l.followup_step > 0 ? (
                    <span className="inline-block rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                      Step {l.followup_step}
                    </span>
                  ) : (
                    <span className="text-muted-foreground/50">—</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  {SYSTEM_STATUSES.includes(l.status) ? (
                    <Badge className={STATUS_COLORS[l.status] ?? ""} variant="secondary">{l.status}</Badge>
                  ) : (
                    <select
                      value={PIPELINE_STATUSES.includes(l.status as never) ? l.status : "new"}
                      onChange={(e) => void setLeadStatus(l.id, e.target.value)}
                      className={`min-h-9 cursor-pointer rounded-full border-0 px-3 py-1.5 text-sm font-medium outline-none ${STATUS_COLORS[l.status] ?? "bg-primary/15 text-primary"}`}
                    >
                      <option value="new">New</option>
                      <option value="emailed">Contacted</option>
                      <option value="replied">Replied</option>
                      <option value="booked">Booked</option>
                      <option value="won">Won</option>
                    </select>
                  )}
                </td>
                <td className="px-4 py-3 text-muted-foreground">{new Date(l.created_at).toLocaleDateString()}</td>
                <td className="px-4 py-3">
                  <div className="flex gap-1">
                    <button
                      onClick={() => navigate({ to: "/lead-edit/$leadId", params: { leadId: l.id } })}
                      className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
                      aria-label="Edit contact"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => void deleteLead(l.id)}
                      disabled={deleting.has(l.id)}
                      className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
                      aria-label="Delete contact"
                    >
                      {deleting.has(l.id) ? (
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}