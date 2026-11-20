import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { User, Users, MapPin, Wrench, FloppyDisk, UserCirclePlus, UserCircleMinus, Crown, ArrowsClockwise } from "@phosphor-icons/react";

const SKILL = ["beginner", "intermediate", "advanced", "pro"];
const VEHICLES = ["Mini bike", "Go-kart", "Drag kart", "Oval kart", "Lawn mower", "Off-road bike"];
const STYLES = ["drag", "oval", "trail", "street", "kart sprint", "kart oval", "off-road", "pulling"];

export function ProfileEditor() {
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    (async () => { const p = await api.profileMe(); setDraft(p); })();
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      await api.profileUpdate({
        display_name: draft.display_name, bio: draft.bio, city: draft.city,
        state: draft.state, country: draft.country, avatar_url: draft.avatar_url,
        engine_types: draft.engine_types || [], vehicles: draft.vehicles || [],
        skill_level: draft.skill_level, riding_styles: draft.riding_styles || [],
        social_links: draft.social_links || {},
      });
      setSaved(true); setTimeout(() => setSaved(false), 2000);
    } finally { setSaving(false); }
  };

  if (!draft) return <div className="p-6 text-zinc-500 mono">loading…</div>;

  const toggle = (arr, val) => arr.includes(val) ? arr.filter((v) => v !== val) : [...arr, val];

  return (
    <div className="flex-1 overflow-auto">
      <div className="border-b border-zinc-800 bg-zinc-950 px-6 py-4 flex items-center gap-3 sticky top-0 z-10">
        <User size={20} weight="fill" className="text-[#c5ff00]" />
        <div>
          <div className="data-label text-zinc-500">YOUR PROFILE</div>
          <div className="text-xl font-bold tracking-tight">Builder identity</div>
        </div>
        <div className="flex-1" />
        <button onClick={save} disabled={saving} data-testid="save-profile-btn"
          className="inline-flex items-center gap-2 bg-[#c5ff00] hover:bg-[#d4ff3a] disabled:opacity-60 text-black px-4 py-2 rounded-sm text-sm font-medium">
          <FloppyDisk size={14} weight="fill" /> {saved ? "Saved ✓" : saving ? <span className="ticker mono">SAVING…</span> : "Save profile"}
        </button>
      </div>

      <div className="max-w-3xl mx-auto p-6 space-y-5">
        <Field label="DISPLAY NAME">
          <input value={draft.display_name || ""} onChange={(e) => setDraft({ ...draft, display_name: e.target.value })}
            data-testid="profile-display-name" className="w-full bg-zinc-900 border border-zinc-800 focus:border-[#c5ff00] px-3 py-2 text-sm mono outline-none rounded-sm" />
        </Field>
        <Field label="BIO (160 chars)">
          <textarea value={draft.bio || ""} maxLength={160} onChange={(e) => setDraft({ ...draft, bio: e.target.value })}
            data-testid="profile-bio" rows={3} className="w-full bg-zinc-900 border border-zinc-800 focus:border-[#c5ff00] px-3 py-2 text-sm outline-none rounded-sm resize-none" />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="CITY"><input value={draft.city || ""} onChange={(e) => setDraft({ ...draft, city: e.target.value })} className="w-full bg-zinc-900 border border-zinc-800 focus:border-[#c5ff00] px-3 py-2 text-sm mono outline-none rounded-sm" /></Field>
          <Field label="STATE"><input value={draft.state || ""} onChange={(e) => setDraft({ ...draft, state: e.target.value })} className="w-full bg-zinc-900 border border-zinc-800 focus:border-[#c5ff00] px-3 py-2 text-sm mono outline-none rounded-sm" /></Field>
          <Field label="COUNTRY"><input value={draft.country || ""} onChange={(e) => setDraft({ ...draft, country: e.target.value })} className="w-full bg-zinc-900 border border-zinc-800 focus:border-[#c5ff00] px-3 py-2 text-sm mono outline-none rounded-sm" /></Field>
        </div>
        <Field label="ENGINES YOU OWN (comma separated)">
          <input value={(draft.engine_types || []).join(", ")} onChange={(e) => setDraft({ ...draft, engine_types: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })}
            placeholder="e.g. Predator 212 Hemi, GX390" className="w-full bg-zinc-900 border border-zinc-800 focus:border-[#c5ff00] px-3 py-2 text-sm mono outline-none rounded-sm" />
        </Field>
        <Field label="VEHICLES">
          <div className="flex flex-wrap gap-2">{VEHICLES.map((v) => (
            <button key={v} onClick={() => setDraft({ ...draft, vehicles: toggle(draft.vehicles || [], v) })}
              className={`px-3 py-1.5 text-xs mono border rounded-sm ${(draft.vehicles || []).includes(v) ? "border-[#c5ff00] bg-[#c5ff00]/10 text-[#d8ff7a]" : "border-zinc-700 text-zinc-400 hover:border-zinc-500"}`}>{v}</button>
          ))}</div>
        </Field>
        <Field label="SKILL LEVEL">
          <div className="flex gap-2">{SKILL.map((s) => (
            <button key={s} onClick={() => setDraft({ ...draft, skill_level: s })}
              className={`px-3 py-1.5 text-xs mono uppercase border rounded-sm ${draft.skill_level === s ? "border-[#c5ff00] bg-[#c5ff00]/10 text-[#d8ff7a]" : "border-zinc-700 text-zinc-400"}`}>{s}</button>
          ))}</div>
        </Field>
        <Field label="RIDING STYLES">
          <div className="flex flex-wrap gap-2">{STYLES.map((v) => (
            <button key={v} onClick={() => setDraft({ ...draft, riding_styles: toggle(draft.riding_styles || [], v) })}
              className={`px-3 py-1.5 text-xs mono border rounded-sm ${(draft.riding_styles || []).includes(v) ? "border-[#c5ff00] bg-[#c5ff00]/10 text-[#d8ff7a]" : "border-zinc-700 text-zinc-400"}`}>{v}</button>
          ))}</div>
        </Field>
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (<div><label className="data-label text-zinc-500 block mb-1">{label}</label>{children}</div>);
}

export function CommunityBrowse({ onOpenProfile }) {
  const [tab, setTab] = useState("builds");
  const [builds, setBuilds] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
  setLoading(true);
  try {
    const [b, p] = await Promise.all([
      api.publicBuilds(30),
      api.profileBrowse(50)
    ]);
    setBuilds(b.items || []);
    setProfiles(p.items || []);
  } finally {
    setLoading(false);
  }
};

// eslint-disable-next-line react-hooks/exhaustive-deps
useEffect(() => {
  load();
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [load]);

  return (
    <div className="flex-1 overflow-auto">
      <div className="border-b border-zinc-800 bg-zinc-950 px-6 py-4 flex items-center gap-3 sticky top-0 z-10">
        <Users size={20} weight="fill" className="text-[#c5ff00]" />
        <div>
          <div className="data-label text-zinc-500">COMMUNITY</div>
          <div className="text-xl font-bold tracking-tight">Builds & builders</div>
        </div>
        <div className="flex-1" />
        <div className="flex border border-zinc-800 rounded-sm overflow-hidden">
          <button onClick={() => setTab("builds")} className={`px-3 py-1.5 text-xs mono uppercase ${tab === "builds" ? "bg-[#c5ff00] text-black" : "text-zinc-400"}`}>Builds · {builds.length}</button>
          <button onClick={() => setTab("builders")} className={`px-3 py-1.5 text-xs mono uppercase ${tab === "builders" ? "bg-[#c5ff00] text-black" : "text-zinc-400"}`}>Builders · {profiles.length}</button>
        </div>
        <button onClick={load} className="text-zinc-500 hover:text-white p-1.5 border border-zinc-800 rounded-sm"><ArrowsClockwise size={14} className={loading ? "animate-spin" : ""} /></button>
      </div>

      <div className="max-w-5xl mx-auto p-6 grid grid-cols-1 md:grid-cols-2 gap-3">
        {tab === "builds" && builds.length === 0 && !loading && <div className="col-span-2 text-center py-12 text-zinc-500">No public builds yet. Go to <strong>Build Lab → Save & Publish</strong> to share yours.</div>}
        {tab === "builds" && builds.map((b) => (
          <div key={b.id} className="border border-zinc-800 bg-zinc-950 p-4 rounded-sm hover:border-zinc-600 transition-colors">
            <div className="flex items-start gap-3 mb-2">
              <img src={b.author?.avatar_url || "https://placehold.co/40x40/16181a/c5ff00?text=?"} alt="" className="h-8 w-8 rounded-sm border border-zinc-800" />
              <div className="flex-1 min-w-0">
                <button onClick={() => onOpenProfile?.(b.user_id)} className="text-xs mono text-[#c5ff00] hover:text-[#d4ff3a] truncate">{b.author?.display_name}</button>
                <div className="text-[10px] text-zinc-500 mono">{new Date(b.created_at).toLocaleDateString()}</div>
              </div>
            </div>
            <div className="font-bold text-sm mb-1">{b.name}</div>
            {b.description && <div className="text-xs text-zinc-400 mb-2 line-clamp-2">{b.description}</div>}
            {b.spec && (
              <div className="space-y-0.5 text-[10px] mono text-zinc-500">
                {Object.entries(b.spec).slice(0, 4).map(([k, v]) => <div key={k}><span className="text-zinc-600">{k}:</span> <span className="text-zinc-300">{String(v).slice(0, 60)}</span></div>)}
              </div>
            )}
            {b.estimate && (
              <div className="mt-2 flex gap-3 text-[10px] mono">
                <span className="text-emerald-300">HP: {b.estimate.estimated_hp}</span>
                <span className="text-orange-300">TQ: {b.estimate.estimated_torque}</span>
              </div>
            )}
          </div>
        ))}
        {tab === "builders" && profiles.map((p) => <BuilderCard key={p.user_id} p={p} onOpen={onOpenProfile} />)}
      </div>
    </div>
  );
}

function BuilderCard({ p, onOpen }) {
  return (
    <button onClick={() => onOpen?.(p.user_id)} className="text-left border border-zinc-800 bg-zinc-950 p-4 rounded-sm hover:border-zinc-600 transition-colors">
      <div className="flex items-start gap-3">
        <img src={p.avatar_url || "https://placehold.co/48x48/16181a/c5ff00?text=?"} alt="" className="h-12 w-12 rounded-sm border border-zinc-800" />
        <div className="flex-1 min-w-0">
          <div className="font-bold text-sm truncate">{p.display_name}</div>
          {p.city && <div className="text-[10px] text-zinc-500 mono flex items-center gap-1"><MapPin size={10} />{p.city}</div>}
          {p.bio && <div className="text-xs text-zinc-400 mt-1 line-clamp-2">{p.bio}</div>}
          <div className="flex flex-wrap gap-1 mt-2">
            {p.skill_level && <span className="text-[9px] mono uppercase px-1.5 py-0.5 border border-zinc-700 text-zinc-300 rounded-sm">{p.skill_level}</span>}
            {(p.vehicles || []).slice(0, 2).map((v) => <span key={v} className="text-[9px] mono px-1.5 py-0.5 border border-[#c5ff00]/30 text-[#c5ff00] rounded-sm">{v}</span>)}
          </div>
          <div className="text-[10px] text-zinc-500 mono mt-1.5">{p.followers_count} followers</div>
        </div>
      </div>
    </button>
  );
}

export function PublicProfileView({ uid, onBack, onRequireLogin }) {
  const { user } = useAuth();
  const [p, setP] = useState(null);
  const [builds, setBuilds] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [prof, b] = await Promise.all([api.profilePublic(uid), api.userBuilds(uid)]);
    setP(prof); setBuilds(b.items || []);
  };
// eslint-disable-next-line react-hooks/exhaustive-deps
useEffect(() => {
  load();
}, []);

  const toggleFollow = async () => {
    if (!user) { onRequireLogin?.(); return; }
    setBusy(true);
    try {
      if (p.is_following) await api.unfollow(uid); else await api.follow(uid);
      await load();
    } finally { setBusy(false); }
  };

  if (!p) return <div className="p-6 text-zinc-500 mono">loading…</div>;

  return (
    <div className="flex-1 overflow-auto">
      <div className="border-b border-zinc-800 bg-zinc-950 px-6 py-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={onBack} className="text-zinc-500 hover:text-white text-xs mono">← community</button>
        <div className="flex-1" />
        <button onClick={toggleFollow} disabled={busy} data-testid="follow-btn"
          className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-sm text-sm font-medium ${p.is_following ? "border border-zinc-700 text-zinc-300 hover:bg-zinc-800" : "bg-[#c5ff00] hover:bg-[#d4ff3a] text-black"}`}>
          {p.is_following ? <><UserCircleMinus size={14} /> Following</> : <><UserCirclePlus size={14} /> Follow</>}
        </button>
      </div>
      <div className="max-w-3xl mx-auto p-6">
        <div className="flex items-start gap-4 mb-6">
          <img src={p.avatar_url || "https://placehold.co/96x96/16181a/c5ff00?text=?"} className="h-24 w-24 rounded-sm border border-zinc-800" alt="" />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-2xl font-bold" style={{ fontFamily: "Chivo" }}>{p.display_name}</h2>
              {p.role === "admin" && <span className="inline-flex items-center gap-1 text-[10px] mono px-1.5 py-0.5 rounded-sm bg-amber-500/20 border border-amber-500/40 text-amber-300"><Crown size={10} weight="fill" /> ADMIN</span>}
            </div>
            {(p.city || p.state) && <div className="text-xs text-zinc-500 mono mt-1 flex items-center gap-1"><MapPin size={11} />{[p.city, p.state, p.country].filter(Boolean).join(", ")}</div>}
            {p.bio && <p className="text-sm text-zinc-300 mt-2">{p.bio}</p>}
            <div className="flex gap-4 mt-3 text-xs mono text-zinc-400">
              <span><strong className="text-zinc-200">{p.followers_count}</strong> followers</span>
              <span><strong className="text-zinc-200">{p.following_count}</strong> following</span>
              <span><strong className="text-zinc-200">{p.public_builds_count}</strong> builds</span>
            </div>
          </div>
        </div>
        {p.engine_types?.length > 0 && (
          <div className="mb-4">
            <div className="data-label text-zinc-500 mb-1">ENGINES</div>
            <div className="flex flex-wrap gap-1.5">{p.engine_types.map((e) => <span key={e} className="text-xs mono px-2 py-1 border border-[#c5ff00]/30 text-[#c5ff00] rounded-sm bg-[#c5ff00]/10">{e}</span>)}</div>
          </div>
        )}
        {p.riding_styles?.length > 0 && (
          <div className="mb-4">
            <div className="data-label text-zinc-500 mb-1">RIDING STYLES</div>
            <div className="flex flex-wrap gap-1.5">{p.riding_styles.map((s) => <span key={s} className="text-xs mono px-2 py-1 border border-zinc-700 text-zinc-300 rounded-sm">{s}</span>)}</div>
          </div>
        )}
        <div className="data-label text-zinc-500 mb-2 mt-6">BUILDS · {builds.length}</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {builds.length === 0 && <div className="col-span-2 text-zinc-600 mono text-xs text-center py-6">No public builds yet</div>}
          {builds.map((b) => (
            <div key={b.id} className="border border-zinc-800 bg-zinc-950 p-3 rounded-sm">
              <div className="font-bold text-sm">{b.name}</div>
              {b.estimate && <div className="text-[10px] text-emerald-300 mono mt-1">HP: {b.estimate.estimated_hp} · TQ: {b.estimate.estimated_torque}</div>}
              {b.description && <div className="text-xs text-zinc-400 mt-1 line-clamp-2">{b.description}</div>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
