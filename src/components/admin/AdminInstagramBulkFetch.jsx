import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { api } from "../../lib/api";
import { appConfirm } from "../common/Popup"; // v509
import SocialLogo from "../common/SocialLogo"; // v364: real platform logos

// v354 (Ravi: "admin panel se ek button — sab creators + unclaimed + waitlist ka Instagram fetch ho jaaye; photo sirf
// unka jinki uploaded nahi hai").
// v363 (Ravi: "waitlist mai fetch hi nahi kar raha"): the server can't keep a job running between requests on our
// hosting, so this screen now drives the run — it asks POST /admin/creators/instagram-bulk/step for the next few again
// and again until nothing is left. Pending waitlist goes first. Keep this page open while it runs.

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// v487 (Ravi: "jitne filter pe select kar rakhe hain, sirf unpe refresh — jaise private wale, kya pata khul jaye; koi
// filter nahi to sab"): the parent passes `targets` = keys of the rows its filters show ("w:<waitlist id>" /
// "c:<user id>"). With a filter on, the button fetches only those again (even if fetched recently); a small switch
// goes back to everyone. No filter → the old behaviour.
export default function AdminInstagramBulkFetch({ compact = false, onProgress, targets = null }) {
  const [cfg, setCfg] = useState(null);
  const [force, setForce] = useState(false);
  const [scope, setScope] = useState("filtered"); // v487
  const [run, setRun] = useState(null); // { running, total, fresh, remaining, done, failed, photos, errors, waiting_until }
  const stopRef = useRef(false);

  useEffect(() => {
    let alive = true;
    api.get("admin/creators/instagram-bulk", { bypassCache: true }).then(({ data }) => { if (alive) setCfg(data); }).catch(() => { if (alive) setCfg({ configured: false }); });
    return () => { alive = false; stopRef.current = true; };
  }, []);

  const start = async () => {
    stopRef.current = false;
    const since = Date.now();
    const skip = [];
    const only = useFiltered ? targets.slice(0, 5000) : null; // v487
    const st = { running: true, total: 0, fresh: 0, remaining: null, done: 0, failed: 0, photos: 0, errors: [], waiting_until: null };
    setRun({ ...st });
    let rounds = 0;
    try {
      while (!stopRef.current && rounds < 2000) {
        rounds += 1;
        let data;
        try { ({ data } = await api.post("admin/creators/instagram-bulk/step", { mode: force ? "old" : "new", since, skip, ...(only ? { only } : {}) }, { timeout: 60000 })); } // v373: new only, unless "refresh old" is ticked
        catch (e) {
          if (e?.response?.status === 503 || e?.response?.status === 403) { toast.error(e?.response?.data?.error || "Couldn't start."); break; }
          st.errors = [...st.errors, "Network hiccup — retrying…"].slice(-6); setRun({ ...st }); await sleep(4000); continue;
        }
        st.total = data.total; st.fresh = data.fresh; st.remaining = data.remaining;
        st.done += data.done?.length || 0; st.photos += data.photos || 0;
        for (const f of data.failed || []) { skip.push(f.key); st.failed += 1; st.errors = [...st.errors, `@${f.who}: ${f.error}`].slice(-8); }
        st.waiting_until = data.waiting_until || null; st.reserved = Boolean(data.reserved);
        setRun({ ...st });
        if (rounds % 8 === 0) onProgress?.();
        if (!data.remaining) break;
        if (data.waiting_until) { await sleep(Math.min(Math.max(Date.parse(data.waiting_until) - Date.now(), 15000), 5 * 60 * 1000)); continue; }
        await sleep(400);
      }
    } finally {
      st.running = false; st.waiting_until = null; setRun({ ...st });
      onProgress?.();
      if (!stopRef.current) toast.success(`Instagram fetch done · ${st.done} updated${st.failed ? ` · ${st.failed} failed` : ""}`);
    }
  };

  const hasTargets = Array.isArray(targets) && targets.length > 0;
  const useFiltered = hasTargets && scope === "filtered";
  if (!cfg) return null;
  const total = run?.total || 0;
  const handled = total ? total - (run?.remaining ?? total) : 0;
  const pct = total ? Math.round((handled / total) * 100) : 0;
  const waiting = run?.running && run?.waiting_until ? new Date(run.waiting_until).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : null;

  // v419 (Ravi: "itna bada box koi nahi padhta — Upload CSV ke bagal mein chhota sa button + tick"): one small row.
  // Auto refresh now = only creators who use the app, 50 a day in turns (server); this button = never-fetched ones,
  // the tick also redoes ones fetched 7+ days ago.
  return (
    <div className="inline-flex flex-col items-end gap-1" data-testid="admin-ig-bulk">
      <div className="inline-flex items-center gap-2">
        {run?.running ? (
          <button type="button" onClick={() => { stopRef.current = true; }} title="Stop fetching"
            className="h-9 px-3 rounded-xl bg-white border border-slate-300 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
            <RefreshCw size={13} className="animate-spin" /> {total ? `${handled}/${total}` : "…"} · Stop
          </button>
        ) : (
          <button type="button" onClick={start} disabled={!cfg.configured} data-testid="ig-fetch-btn"
            title={cfg.configured ? "Fetch Instagram numbers + photo for usernames never fetched" : "Add IG_GRAPH_TOKEN and IG_BUSINESS_ID in server settings first"}
            className="h-9 px-3 rounded-xl bg-white border border-pink-200 text-slate-900 text-xs font-bold inline-flex items-center gap-1.5 hover:border-pink-400 disabled:opacity-40 cursor-pointer">
            <SocialLogo platform="instagram" size={16} variant="tile" /> {useFiltered ? `Update Instagram · ${targets.length} filtered` : "Update Instagram numbers"}
          </button>
        )}
        {hasTargets && (
          <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden text-[11px] font-bold" role="group" aria-label="Which creators" data-testid="ig-scope">
            {[["filtered", `Filtered (${targets.length})`], ["all", "Everyone"]].map(([k, t]) => (
              <button key={k} type="button" disabled={run?.running} onClick={() => setScope(k)} aria-pressed={scope === k}
                className={`px-2 h-7 cursor-pointer ${scope === k ? "bg-slate-900 text-white" : "bg-white text-slate-600"}`}>{t}</button>
            ))}
          </div>
        )}
        {!useFiltered && (
          <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 font-semibold cursor-pointer" title="Also fetch again the ones fetched 7+ days ago">
            <input type="checkbox" checked={force} disabled={run?.running} onChange={(e) => setForce(e.target.checked)} className="w-3.5 h-3.5" data-testid="ig-fetch-old" /> Redo older than 7 days
          </label>
        )}
      </div>
      {run && !run.running && <div className="text-[11px] text-[#5F6672] font-semibold">Done · {run.done} updated{run.failed ? ` · ${run.failed} failed` : ""}</div>}
      {waiting && <div className="text-[11px] text-amber-700 font-semibold">Paused till ~{waiting} (Instagram limit) — keep page open</div>}
      {run?.errors?.length > 0 && !run.running && (
        <details className="text-[11px] text-[#5F6672] max-w-xs"><summary className="cursor-pointer font-semibold">Why some failed</summary>
          <ul className="mt-1 space-y-0.5">{run.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

/* v509 (Ravi): AI screening — AI looks at each pending creator's Instagram (photo, bio, last 9 posts) and scores the
 * content + presentation (not followers). Good ones are approved at night by themselves; flagged / weak ones wait here.
 * Same for creator KYC (PAN photo vs typed PAN + name, UPI QR vs typed UPI, bank details) — only after the profile is
 * approved. "Test" only scores (nothing is approved), "Run now" applies the rules. */
const VERDICT = {
  approve: ["Good — approve", "bg-green-100 text-green-800"], review: ["Check by hand", "bg-amber-100 text-amber-800"],
  low: ["Weak / personal", "bg-orange-100 text-orange-800"], flag: ["Not brand-safe", "bg-red-100 text-red-700"],
  no_access: ["Private / personal IG", "bg-gray-100 text-gray-700"], error: ["Error — retry", "bg-gray-100 text-gray-700"],
  waiting_profile: ["Profile not approved", "bg-gray-100 text-gray-700"],
};
export function AiScreenPanel({ onChanged }) {
  const [d, setD] = useState(null);
  const [tab, setTab] = useState("waitlist");
  const [busy, setBusy] = useState("");
  const [filter, setFilter] = useState("all");
  const load = () => api.get("admin/ai-screen", { bypassCache: true }).then((r) => setD(r.data || {})).catch(() => setD({ error: true }));
  useEffect(() => { load(); }, []);
  const cfg = d?.cfg || {};
  const save = async (patch) => {
    try { const { data } = await api.post("admin/ai-screen/settings", { ...cfg, ...patch }); setD((x) => ({ ...x, cfg: data.cfg })); toast.success("Saved"); }
    catch (e) { toast.error(e?.response?.data?.detail || "Couldn't save"); }
  };
  const check = async () => {
    setBusy("check");
    try { const { data } = await api.post("admin/ai-screen/check", {}); data.ok ? toast.success(`AI is working (${data.provider === "claude" ? "Claude" : "Gemini backup"})`) : toast.error(`AI not working: ${data.error}`); }
    catch { toast.error("Couldn't check"); } finally { setBusy(""); }
  };
  const run = async (dry) => {
    setBusy(dry ? "test" : "run");
    try {
      const { data } = await api.post("admin/ai-screen/run", { kind: tab, dry, max: dry ? 5 : 20 }, { timeout: 70000 });
      const n = data?.results?.length || 0;
      toast.success(n ? `${n} checked${dry ? " (test — nothing approved)" : ""}` : "Nothing new to check");
      load(); if (!dry) onChanged?.();
    } catch (e) { toast.error(e?.response?.data?.error || e?.response?.data?.detail || "AI run failed"); }
    finally { setBusy(""); }
  };
  if (!d) return <div className="rounded-2xl border border-[var(--border-default)] p-4 text-sm">Loading AI screening…</div>;
  if (d.error) return <div className="rounded-2xl border border-[var(--border-default)] p-4 text-sm text-red-600">Couldn't load AI screening.</div>;
  const list = (tab === "kyc" ? d.kyc : d.waitlist) || [];
  const shown = filter === "all" ? list : list.filter((r) => r.verdict === filter);
  const Toggle = ({ k, label }) => (
    <label className="flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" checked={!!cfg[k]} onChange={(e) => save({ [k]: e.target.checked })} className="w-4 h-4 accent-[#7C3AED]" />{label}</label>
  );
  return (
    <div className="rounded-2xl border border-[var(--border-default)] bg-white p-4 md:p-5 space-y-4" data-testid="ai-screen-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold">AI screening</h3>
          <p className="text-xs text-[#5F6672] mt-0.5 max-w-xl">AI checks each pending creator's Instagram — photo, bio and last 9 posts — and scores content and presentation (not followers). Runs at night by itself when switched on.</p>
        </div>
        <div className="text-right text-xs text-[#5F6672]">
          <div>Today: <b>{d.usage?.checks || 0}</b> checks · ~₹{Math.round((d.usage?.usd || 0) * 88)}</div>
          <div>Claude key: {d.key?.claude ? "set" : <b className="text-red-600">missing</b>} · Gemini backup: {d.key?.gemini ? "set" : "missing"}</div>
        </div>
      </div>
      <div className="grid md:grid-cols-2 gap-2 rounded-xl bg-[#F7F7FB] p-3">
        <Toggle k="on" label="Waitlist: run at night by itself" />
        <Toggle k="kyc_on" label="KYC: run at night by itself" />
        <Toggle k="auto_approve" label={`Approve when score ≥ ${cfg.approve_min ?? 70}`} />
        <Toggle k="auto_reject" label={`Reject not-safe and score ≤ ${cfg.reject_max ?? 30} (email waits in queue)`} />
        <label className="text-sm flex items-center gap-2">Approve score
          <input type="number" inputMode="numeric" defaultValue={cfg.approve_min} onBlur={(e) => save({ approve_min: Number(e.target.value) })} className="w-16 h-8 px-2 rounded-lg border" /></label>
        <label className="text-sm flex items-center gap-2">Night (IST)
          <input type="number" inputMode="numeric" defaultValue={cfg.night_start} onBlur={(e) => save({ night_start: Number(e.target.value) })} className="w-14 h-8 px-2 rounded-lg border" />to
          <input type="number" inputMode="numeric" defaultValue={cfg.night_end} onBlur={(e) => save({ night_end: Number(e.target.value) })} className="w-14 h-8 px-2 rounded-lg border" />
          · max/day <input type="number" inputMode="numeric" defaultValue={cfg.daily_max} onBlur={(e) => save({ daily_max: Number(e.target.value) })} className="w-20 h-8 px-2 rounded-lg border" /></label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {[["waitlist", "Waitlist"], ["kyc", "KYC"]].map(([k, l]) => (
          <button key={k} type="button" onClick={() => { setTab(k); setFilter("all"); }} className={`h-9 px-4 rounded-xl text-sm font-semibold ${tab === k ? "bg-[#1A1033] text-white" : "bg-[#F2F1F7]"}`}>{l}</button>
        ))}
        <span className="flex-1" />
        <button type="button" onClick={check} disabled={!!busy} className="h-9 px-3 rounded-xl border text-sm font-semibold disabled:opacity-50">{busy === "check" ? "Checking…" : "Check AI key"}</button>
        <button type="button" onClick={() => run(true)} disabled={!!busy} className="h-9 px-3 rounded-xl border border-[#7C3AED] text-[#7C3AED] text-sm font-semibold disabled:opacity-50" data-testid="ai-test">{busy === "test" ? "Testing…" : "Test on 5 (no approve)"}</button>
        <button type="button" onClick={async () => { if (await appConfirm(`Run AI on the next ${tab === "kyc" ? "KYCs" : "creators"} now and apply the rules (approve${cfg.auto_reject ? " / reject" : ""})?`)) run(false); }} disabled={!!busy} className="h-9 px-3 rounded-xl bg-[#7C3AED] text-white text-sm font-semibold disabled:opacity-50" data-testid="ai-run">{busy === "run" ? "Running…" : "Run now"}</button>
      </div>
      {tab === "waitlist" && d.counts && (
        <div className="flex flex-wrap gap-1.5 text-xs">
          {[["all", "All", list.length], ...Object.entries(d.counts).map(([k, n]) => [k, VERDICT[k]?.[0] || k, n])].map(([k, l, n]) => (
            <button key={k} type="button" onClick={() => setFilter(k)} className={`px-2.5 py-1 rounded-full border ${filter === k ? "bg-[#1A1033] text-white" : "bg-white"}`}>{l} · {n}</button>
          ))}
        </div>
      )}
      <div className="max-h-[420px] overflow-auto divide-y rounded-xl border">
        {shown.length === 0 ? <p className="p-4 text-sm text-[#5F6672]">Nothing checked yet. Press "Test on 5" to see how the AI judges.</p> : shown.map((r) => (
          <div key={r.id} className="p-3 flex flex-wrap items-start gap-3 text-sm">
            <div className="min-w-[170px]">
              <div className="font-semibold">{r.name || "—"}</div>
              {r.handle ? <a href={`https://instagram.com/${r.handle}`} target="_blank" rel="noreferrer" className="text-xs text-[#7C3AED]">@{r.handle}</a> : null}
            </div>
            <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${VERDICT[r.verdict]?.[1] || "bg-gray-100"}`}>{VERDICT[r.verdict]?.[0] || r.verdict}{r.score != null ? ` · ${r.score}` : ""}</span>
            {r.category ? <span className="text-xs text-[#5F6672]">{r.category}</span> : null}
            <div className="flex-1 min-w-[220px] text-xs text-[#3B3F47]">{r.reason}{r.red_flags?.length ? <span className="text-red-600"> · {r.red_flags.join(", ")}</span> : null}</div>
            <span className="text-[11px] text-[#5F6672]">{r.action === "approved" ? "✓ approved" : r.action === "rejected" ? "✗ rejected" : r.action === "test" ? "test" : r.status || "waiting"}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
