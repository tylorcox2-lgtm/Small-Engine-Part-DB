import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { CaretDown, MagnifyingGlass, ArrowsCounterClockwise, Database, ChatCircleDots, Brain, ListChecks, GitFork, SignOut, Engine as EngineIcon } from "@phosphor-icons/react";
import SheetViewer from "@/components/SheetViewer";
import AuditPanel from "@/components/AuditPanel";
import ChatPanel from "@/components/ChatPanel";
import ApprovalQueue from "@/components/ApprovalQueue";
import BuildConfigurator from "@/components/BuildConfigurator";
import EngineBuilderAssistant from "@/components/EngineBuilderAssistant";
import CuratorAgent from "@/components/CuratorAgent";
import ConfidenceHeatmap from "@/components/ConfidenceHeatmap";
import CompatibilityMatrix from "@/components/CompatibilityMatrix";
import AdminInbox from "@/components/AdminInbox";
import SuggestionBox from "@/components/SuggestionBox";
import RatingPopup from "@/components/RatingPopup";
import ConnectSheet from "@/components/ConnectSheet";
import { ProfileEditor, CommunityBrowse, PublicProfileView } from "@/components/Social";
import { Robot, ShieldCheck, Graph, TrayArrowDown, Crown, User, Users, GraduationCap } from "@phosphor-icons/react";

const VIEWS_ALL = {
  data: { label: "Build DB", icon: Database, viewer: true },
  community: { label: "Community", icon: Users, viewer: true },
  profile: { label: "My Profile", icon: User, viewer: true },
  heatmap: { label: "Confidence", icon: ShieldCheck, viewer: true },
  compat: { label: "Compatibility", icon: Graph, viewer: true },
  builder: { label: "Builder Assistant", icon: GraduationCap, viewer: true },
  build: { label: "Build Lab", icon: GitFork, viewer: true },
  chat: { label: "Assistant", icon: ChatCircleDots, viewer: true },
  audit: { label: "AI Audit", icon: Brain, viewer: false },
  curator: { label: "Curator Agent", icon: Robot, viewer: false },
  approvals: { label: "Approvals", icon: ListChecks, viewer: false },
  inbox: { label: "Inbox", icon: TrayArrowDown, viewer: false },
};

export default function Dashboard() {
  const { user, signOut, refresh } = useAuth();
  const [tabs, setTabs] = useState([]);
  const [activeTab, setActiveTab] = useState(null);
  const [view, setView] = useState("data");
  const [viewingProfile, setViewingProfile] = useState(null);
  const [search, setSearch] = useState("");
  const [loadingTabs, setLoadingTabs] = useState(false);
  const [needsConnect, setNeedsConnect] = useState(false);
  const [sheetTitle, setSheetTitle] = useState("");
  const [pendingCount, setPendingCount] = useState(0);

  const loadTabs = async () => {
    setLoadingTabs(true);
    try {
      const t = await api.tabs();
      setTabs(t.tabs || []);
      setSheetTitle(t.title || "");
      if (!activeTab && (t.tabs || []).length) setActiveTab(t.tabs[0].name);
      setNeedsConnect(false);
    } catch (e) {
      if (e?.response?.status === 400) setNeedsConnect(true);
    } finally {
      setLoadingTabs(false);
    }
  };

  const loadPending = async () => {
    try {
      const r = await api.approvals("pending");
      setPendingCount((r.items || []).length);
    } catch (e) {
      // ignore
    }
  };

  useEffect(() => {
    if (user?.connected) {
      if (user.role === "admin") {
        if (user.sheet_id) loadTabs();
        else setNeedsConnect(true);
      } else {
        // Viewers see the admin's shared data — read tabs (admin must have connected)
        loadTabs();
      }
      loadPending();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.user_id]);

  const filteredTabs = useMemo(() => {
    if (!search) return tabs;
    const s = search.toLowerCase();
    return tabs.filter((t) => t.name.toLowerCase().includes(s));
  }, [tabs, search]);

  const isAdmin = user?.role === "admin";
  const VIEWS = useMemo(() => {
    return Object.fromEntries(Object.entries(VIEWS_ALL).filter(([_, v]) => isAdmin || v.viewer));
  }, [isAdmin]);

  if (needsConnect) {
    return (
      <ConnectSheet
        defaultId={user?.default_sheet_id}
        onConnected={async () => {
          await refresh();
          await loadTabs();
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f8fafc] flex">
      {/* Sidebar */}
      <aside className="w-72 border-r border-zinc-800 bg-zinc-950 flex flex-col" data-testid="sidebar">
        <div className="px-4 py-4 border-b border-zinc-800 flex items-center gap-3">
          <div className="h-8 w-8 bg-blue-600 flex items-center justify-center rounded-sm">
            <EngineIcon size={20} weight="fill" className="text-white" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-black text-sm tracking-tight" style={{ fontFamily: "Chivo" }}>THROTTLE LINK</div>
            <div className="data-label truncate text-zinc-500" style={{ fontSize: 9 }}>{sheetTitle || "Build DB"}</div>
          </div>
        </div>

        <nav className="px-2 py-3 border-b border-zinc-800 grid gap-0.5">
          {Object.entries(VIEWS).map(([key, v]) => {
            const Icon = v.icon;
            const isActive = view === key;
            const badge = key === "approvals" && pendingCount > 0 ? pendingCount : null;
            return (
              <button
                key={key}
                data-testid={`nav-${key}`}
                onClick={() => setView(key)}
                className={`flex items-center gap-3 px-3 py-2 rounded-sm text-sm transition-colors duration-150 ${
                  isActive
                    ? "bg-zinc-900 border border-zinc-700 text-white"
                    : "border border-transparent text-zinc-400 hover:text-white hover:bg-zinc-900/60"
                }`}
              >
                <Icon size={16} weight={isActive ? "fill" : "regular"} />
                <span className="flex-1 text-left">{v.label}</span>
                {badge !== null && (
                  <span className="mono text-[10px] bg-blue-600 text-white px-1.5 py-0.5 rounded-sm">{badge}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <div className="data-label">TABS · {tabs.length}</div>
          <button
            onClick={loadTabs}
            className="text-zinc-500 hover:text-white transition-colors"
            title="Refresh tabs"
            data-testid="refresh-tabs-btn"
          >
            <ArrowsCounterClockwise size={14} className={loadingTabs ? "animate-spin" : ""} />
          </button>
        </div>

        <div className="px-3 py-2">
          <div className="flex items-center gap-2 border border-zinc-800 bg-zinc-900/40 px-2 py-1.5 rounded-sm">
            <MagnifyingGlass size={14} className="text-zinc-500" />
            <input
              data-testid="tab-search-input"
              type="text"
              placeholder="search tabs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-transparent text-sm flex-1 outline-none placeholder:text-zinc-600 mono"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-3">
          {filteredTabs.map((t) => (
            <button
              key={t.name}
              data-testid={`tab-item-${t.name}`}
              onClick={() => {
                setActiveTab(t.name);
                if (view !== "data" && view !== "audit") setView("data");
              }}
              className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-left text-sm transition-colors rounded-sm mono ${
                activeTab === t.name
                  ? "bg-zinc-900 border border-zinc-700 text-blue-300"
                  : "border border-transparent text-zinc-400 hover:bg-zinc-900/60 hover:text-white"
              }`}
            >
              <CaretDown size={10} className={activeTab === t.name ? "text-blue-400" : "text-zinc-600"} />
              <span className="truncate flex-1">{t.name}</span>
              <span className="text-zinc-600 text-[10px]">{t.rows}r</span>
            </button>
          ))}
        </div>

        <div className="border-t border-zinc-800 p-3 flex items-center gap-3">
          {user?.picture ? (
            <img src={user.picture} alt="" className="h-7 w-7 rounded-sm border border-zinc-800" />
          ) : (
            <div className="h-7 w-7 rounded-sm bg-zinc-800" />
          )}
          <div className="flex-1 min-w-0 text-xs">
            <div className="truncate text-zinc-200 flex items-center gap-1.5">
              {user?.name || user?.email?.split("@")[0]}
              {isAdmin && (
                <span title="Admin" className="inline-flex items-center gap-1 text-[9px] mono px-1 py-0.5 rounded-sm bg-amber-500/20 border border-amber-500/40 text-amber-300">
                  <Crown size={8} weight="fill" /> ADMIN
                </span>
              )}
            </div>
            <div className="truncate text-zinc-500 mono">{user?.email}</div>
          </div>
          <button
            data-testid="signout-btn"
            onClick={signOut}
            className="text-zinc-500 hover:text-red-400 transition-colors"
            title="Sign out"
          >
            <SignOut size={16} />
          </button>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 flex flex-col min-w-0">
        {view === "data" && activeTab && (
          <SheetViewer
            tabName={activeTab}
            onCreateApproval={async () => {
              await loadPending();
            }}
          />
        )}
        {view === "audit" && activeTab && isAdmin && (
          <AuditPanel
            tabName={activeTab}
            onApprovalCreated={loadPending}
          />
        )}
        {view === "build" && <BuildConfigurator />}
        {view === "builder" && <EngineBuilderAssistant onSwitchToBuildLab={() => setView("build")} />}
        {view === "community" && (
          viewingProfile
            ? <PublicProfileView uid={viewingProfile} onBack={() => setViewingProfile(null)} />
            : <CommunityBrowse onOpenProfile={(uid) => setViewingProfile(uid)} />
        )}
        {view === "profile" && <ProfileEditor />}
        {view === "curator" && isAdmin && <CuratorAgent tabs={tabs} onApprovalCreated={loadPending} />}
        {view === "heatmap" && <ConfidenceHeatmap />}
        {view === "compat" && <CompatibilityMatrix />}
        {view === "inbox" && isAdmin && <AdminInbox />}
        {view === "approvals" && isAdmin && (
          <ApprovalQueue
            onChange={loadPending}
          />
        )}
        {view === "chat" && <ChatPanel currentTab={activeTab} onChange={async () => { await loadTabs(); await loadPending(); }} />}
        {view === "data" && !activeTab && (
          <div className="flex-1 flex items-center justify-center text-zinc-500">
            <div className="text-center">
              <div className="data-label mb-2">SELECT A TAB FROM SIDEBAR</div>
              <div className="text-zinc-600 text-sm">— or refresh tabs —</div>
            </div>
          </div>
        )}
      </main>
      <SuggestionBox />
      <RatingPopup />
    </div>
  );
}
