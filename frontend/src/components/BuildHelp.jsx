import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Wrench, Plus, ArrowLeft, Robot, Lock, Globe, Trash, ImageSquare, PaperPlaneRight, ChatCircle, X } from "@phosphor-icons/react";

const errMsg = (e) => e?.response?.data?.detail || "Something went wrong";
const when = (s) => new Date(s).toLocaleDateString();

function MediaGrid({ media }) {
  if (!media?.length) return null;
  if (media[0].type === "video") {
    return <video src={media[0].url} controls className="w-full max-h-96 rounded-sm border border-zinc-800 bg-black" data-testid="help-post-video" />;
  }
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" data-testid="help-post-photos">
      {media.map((m, i) => (
        <a key={m.url} href={m.url} target="_blank" rel="noreferrer" data-testid={`help-photo-${i}`}>
          <img src={m.url} alt="" className="w-full aspect-square object-cover rounded-sm border border-zinc-800 hover:border-[#c5ff00] transition-colors" />
        </a>
      ))}
    </div>
  );
}

function AiAnswer({ text }) {
  return (
    <div className="border border-[#c5ff00]/40 bg-[#c5ff00]/5 rounded-sm p-4" data-testid="help-ai-answer">
      <div className="flex items-center gap-2 data-label text-[#c5ff00] mb-2"><Robot size={14} weight="fill" /> THROTTLE LINK AI</div>
      <p className="text-sm text-zinc-200 leading-relaxed">{text || "AI answer unavailable for this post — the community can still help."}</p>
    </div>
  );
}

function NewPostForm({ tags, onCancel, onCreated }) {
  const { user } = useAuth();
  const [form, setForm] = useState({ title: "", body: "", tag: tags[0] || "Other", shared: false });
  const [media, setMedia] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const hasVideo = media.some((m) => m.type === "video");

  const onFiles = async (files) => {
    const list = Array.from(files || []);
    const vids = list.filter((f) => f.type.startsWith("video/"));
    if (vids.length && (list.length > 1 || media.length)) return toast.error("Attach up to 10 photos OR one video");
    if (hasVideo) return toast.error("Remove the video to add photos");
    if (media.length + list.length > 10) return toast.error("Max 10 photos per post");
    setUploading(true);
    try {
      for (const f of list) {
        const r = await api.helpUpload(f);
        setMedia((m) => [...m, { url: r.url, type: r.type }]);
      }
    } catch (e) { toast.error(errMsg(e)); } finally { setUploading(false); }
  };

  const submit = async () => {
    if (form.title.trim().length < 3 || form.body.trim().length < 3) return toast.error("Add a title and describe the problem");
    setSaving(true);
    try {
      const post = await api.helpCreate({ ...form, media });
      toast.success("Posted — AI answer ready");
      onCreated(post.id);
    } catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };

  const input = "w-full bg-zinc-900/60 border border-zinc-800 focus:border-[#c5ff00] outline-none rounded-sm px-3 py-2 text-sm";
  return (
    <div className="p-4 sm:p-6 max-w-2xl space-y-4" data-testid="help-new-form">
      <button onClick={onCancel} className="text-zinc-400 hover:text-white text-sm inline-flex items-center gap-1" data-testid="help-form-cancel"><ArrowLeft size={14} /> Back</button>
      <input data-testid="help-title-input" className={input} placeholder="What's the problem? e.g. Bogs at full throttle" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
      <select data-testid="help-tag-select" className={input} value={form.tag} onChange={(e) => setForm({ ...form, tag: e.target.value })}>
        {tags.map((t) => <option key={t}>{t}</option>)}
      </select>
      <textarea data-testid="help-body-input" rows={6} className={input} placeholder="Engine, parts installed, what you've tried…" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
      <div className="space-y-2">
        <label className="inline-flex items-center gap-2 text-sm border border-dashed border-zinc-700 hover:border-[#c5ff00] px-3 py-2 rounded-sm cursor-pointer transition-colors">
          <ImageSquare size={16} /> {uploading ? "Uploading…" : "Add photos (up to 10) or 1 video"}
          <input data-testid="help-media-input" type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" className="hidden" disabled={uploading} onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
        </label>
        {media.length > 0 && (
          <div className="flex flex-wrap gap-2" data-testid="help-media-preview">
            {media.map((m, i) => (
              <div key={m.url} className="relative">
                {m.type === "video" ? <video src={m.url} className="h-20 w-28 object-cover rounded-sm border border-zinc-800" /> : <img src={m.url} alt="" className="h-20 w-20 object-cover rounded-sm border border-zinc-800" />}
                <button data-testid={`help-media-remove-${i}`} onClick={() => setMedia(media.filter((_, j) => j !== i))} className="absolute -top-1.5 -right-1.5 bg-black border border-zinc-700 rounded-full p-0.5"><X size={10} /></button>
              </div>
            ))}
          </div>
        )}
      </div>
      {!user && <div className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/5 rounded-sm px-3 py-2" data-testid="help-guest-note">Posting as a guest — your post will be visible to the community. Create a free account to keep posts private.</div>}
      {user && <label className="flex items-center gap-2 text-sm text-zinc-300">
        <input data-testid="help-share-checkbox" type="checkbox" checked={form.shared} onChange={(e) => setForm({ ...form, shared: e.target.checked })} className="accent-[#c5ff00]" />
        Share with the community for their opinion (otherwise only you can see it)
      </label>}
      <button data-testid="help-submit-btn" disabled={saving || uploading} onClick={submit} className="w-full sm:w-auto bg-[#c5ff00] hover:bg-[#d4ff3a] disabled:opacity-50 text-black font-bold text-sm px-5 py-2.5 rounded-sm transition-colors">
        {saving ? "Getting AI answer…" : "Post & get AI answer"}
      </button>
    </div>
  );
}

function PostDetail({ id, onBack }) {
  const { user } = useAuth();
  const [post, setPost] = useState(null);
  const [reply, setReply] = useState("");
  const load = () => api.helpGet(id).then(setPost).catch((e) => { toast.error(errMsg(e)); onBack(); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [id]);
  if (!post) return <div className="p-6 text-zinc-500 mono text-sm">LOADING…</div>;

  const toggleShare = async () => {
    try { await api.helpShare(id, !post.shared); setPost({ ...post, shared: !post.shared }); toast.success(post.shared ? "Now private" : "Shared with community"); } catch (e) { toast.error(errMsg(e)); }
  };
  const remove = async () => {
    if (!window.confirm("Delete this post?")) return;
    try { await api.helpDelete(id); toast.success("Deleted"); onBack(); } catch (e) { toast.error(errMsg(e)); }
  };
  const send = async () => {
    if (!reply.trim()) return;
    try { const r = await api.helpReply(id, reply); setPost({ ...post, replies: [...post.replies, r] }); setReply(""); } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <div className="p-4 sm:p-6 max-w-3xl space-y-5" data-testid="help-post-detail">
      <div className="flex items-center gap-2 flex-wrap">
        <button onClick={onBack} className="text-zinc-400 hover:text-white text-sm inline-flex items-center gap-1 mr-auto" data-testid="help-detail-back"><ArrowLeft size={14} /> Back</button>
        {post.is_owner && (
          <>
            <button data-testid="help-share-toggle" onClick={toggleShare} className="text-xs border border-zinc-700 hover:border-[#c5ff00] px-3 py-1.5 rounded-sm inline-flex items-center gap-1.5 transition-colors">
              {post.shared ? <><Lock size={12} /> Make private</> : <><Globe size={12} /> Share with community</>}
            </button>
            <button data-testid="help-delete-btn" onClick={remove} className="text-xs border border-zinc-700 hover:border-red-500 text-red-400 px-3 py-1.5 rounded-sm inline-flex items-center gap-1.5"><Trash size={12} /> Delete</button>
          </>
        )}
      </div>
      <div>
        <div className="flex items-center gap-2 text-xs mono text-zinc-500 mb-1">
          <span className="px-1.5 py-0.5 border border-amber-500/40 text-amber-300 rounded-sm" data-testid="help-detail-tag">{post.tag}</span>
          <span>{post.author?.display_name} · {when(post.created_at)}</span>
          <span data-testid="help-detail-visibility">{post.shared ? "· Shared" : "· Private"}</span>
        </div>
        <h2 className="text-2xl font-bold tracking-tight" data-testid="help-detail-title">{post.title}</h2>
        <p className="text-sm text-zinc-300 mt-2 whitespace-pre-wrap" data-testid="help-detail-body">{post.body}</p>
      </div>
      <MediaGrid media={post.media} />
      <AiAnswer text={post.ai_answer} />
      {(post.shared || post.replies.length > 0) && (
        <div className="space-y-3">
          <div className="data-label text-zinc-500">COMMUNITY ANSWERS · {post.replies.length}</div>
          {post.replies.map((r) => (
            <div key={r.id} className="border border-zinc-800 rounded-sm p-3" data-testid={`help-reply-${r.id}`}>
              <div className="text-xs text-zinc-500 mb-1">{r.author?.display_name} · {when(r.created_at)}</div>
              <p className="text-sm whitespace-pre-wrap">{r.body}</p>
            </div>
          ))}
          <div className="flex gap-2">
            <input data-testid="help-reply-input" value={reply} onChange={(e) => setReply(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} placeholder={user ? "Share your advice…" : "Share your advice (as guest)…"} className="flex-1 bg-zinc-900/60 border border-zinc-800 focus:border-[#c5ff00] outline-none rounded-sm px-3 py-2 text-sm" />
            <button data-testid="help-reply-send" onClick={send} className="bg-[#c5ff00] text-black px-3 rounded-sm"><PaperPlaneRight size={16} weight="fill" /></button>
          </div>
        </div>
      )}
    </div>
  );
}

function PostCard({ p, onOpen }) {
  return (
    <button onClick={() => onOpen(p.id)} data-testid={`help-card-${p.id}`} className="text-left border border-zinc-800 hover:border-[#c5ff00]/60 bg-zinc-950 rounded-sm p-4 transition-colors flex gap-3">
      {p.media?.[0]?.type === "image" && <img src={p.media[0].url} alt="" className="h-16 w-16 object-cover rounded-sm border border-zinc-800 shrink-0" />}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-[10px] mono text-zinc-500 mb-1">
          <span className="px-1.5 py-0.5 border border-amber-500/40 text-amber-300 rounded-sm">{p.tag}</span>
          {p.shared ? <Globe size={11} /> : <Lock size={11} />}
          <span className="truncate">{p.author?.display_name}</span>
        </div>
        <div className="font-semibold truncate">{p.title}</div>
        <div className="text-xs text-zinc-500 mt-1 inline-flex items-center gap-1"><ChatCircle size={11} /> {p.reply_count || 0} · {when(p.created_at)}</div>
      </div>
    </button>
  );
}

export default function BuildHelp() {
  const { user } = useAuth();
  const [scope, setScope] = useState(user ? "mine" : "community");
  const [tags, setTags] = useState([]);
  const [tag, setTag] = useState("");
  const [items, setItems] = useState([]);
  const [mode, setMode] = useState({ name: "list" });

  useEffect(() => { api.helpTags().then((r) => setTags(r.tags)); }, []);
  useEffect(() => {
    if (mode.name !== "list") return;
    api.helpList(scope, tag).then((r) => setItems(r.items || [])).catch(() => setItems([]));
  }, [scope, tag, mode.name]);

  if (mode.name === "new") return <NewPostForm tags={tags} onCancel={() => setMode({ name: "list" })} onCreated={(id) => setMode({ name: "detail", id })} />;
  if (mode.name === "detail") return <PostDetail id={mode.id} onBack={() => setMode({ name: "list" })} />;

  const tabBtn = (k, label) => (
    <button data-testid={`help-scope-${k}`} onClick={() => setScope(k)} className={`px-3 py-1.5 text-xs mono uppercase ${scope === k ? "bg-[#c5ff00] text-black" : "text-zinc-400"}`}>{label}</button>
  );
  return (
    <div className="flex-1 overflow-auto" data-testid="build-help-view">
      <div className="border-b border-zinc-800 bg-zinc-950 px-4 sm:px-6 py-4 flex flex-wrap items-center gap-3 sticky top-0 z-10">
        <Wrench size={20} weight="fill" className="text-[#c5ff00]" />
        <div className="mr-auto">
          <div className="data-label text-zinc-500">BUILD HELP</div>
          <div className="text-xl font-bold tracking-tight">Problems & answers</div>
        </div>
        <button data-testid="help-new-btn" onClick={() => setMode({ name: "new" })} className="inline-flex items-center gap-1.5 bg-[#c5ff00] hover:bg-[#d4ff3a] text-black font-bold text-sm px-3 py-2 rounded-sm transition-colors">
          <Plus size={14} weight="bold" /> Ask for help
        </button>
      </div>
      <div className="px-4 sm:px-6 py-4 flex flex-wrap gap-3 items-center">
        <div className="flex border border-zinc-800 rounded-sm overflow-hidden">
          {user && tabBtn("mine", "My posts")}
          {tabBtn("community", "Community")}
        </div>
        <select data-testid="help-tag-filter" value={tag} onChange={(e) => setTag(e.target.value)} className="bg-zinc-900 border border-zinc-800 rounded-sm px-2 py-1.5 text-xs">
          <option value="">All categories</option>
          {tags.map((t) => <option key={t}>{t}</option>)}
        </select>
      </div>
      <div className="px-4 sm:px-6 pb-6 grid gap-3 md:grid-cols-2" data-testid="help-list">
        {items.length === 0 && <div className="text-zinc-500 text-sm" data-testid="help-empty">{scope === "mine" ? "No posts yet — tap “Ask for help”." : "No shared posts yet."}</div>}
        {items.map((p) => <PostCard key={p.id} p={p} onOpen={(id) => setMode({ name: "detail", id })} />)}
      </div>
    </div>
  );
}
