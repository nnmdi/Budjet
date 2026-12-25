import { useState, useEffect, useRef } from "react";
import {
  Menu,
  X,
  LayoutDashboard,
  Wallet,
  Landmark,
  History,
  Calculator,
  Settings,
  HelpCircle,
  LogOut,
  Radio,
  Users,
  Globe,
  Wifi,
  WifiOff,
  TrendingUp,
  Sparkles,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
} from "lucide-react";
import { Collaborator } from "../types";

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapsed: () => void;
  currentTab: string;
  onChangeTab: (tab: string) => void;
  online: boolean;
  roomId: string | null;
  activeUsers: Collaborator[];
  onTriggerNewScenario: () => void;
  userEmail?: string;
  userName?: string;
  onShowJoinModal: () => void;
  onDisconnectRoom: () => void;
  onLogout?: () => void;
  onShowToast?: (msg: string, type?: "success" | "info" | "warning") => void;
}

export default function Sidebar({
  collapsed,
  onToggleCollapsed,
  currentTab,
  onChangeTab,
  online,
  roomId,
  activeUsers,
  onTriggerNewScenario,
  userEmail = "guest@example.com",
  userName = "Guest User",
  onShowJoinModal,
  onDisconnectRoom,
  onLogout,
  onShowToast,
}: SidebarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLElement>(null);
  const closeMenu = () => {
    setMobileOpen(false);
    if (mobileOpen) menuButton.current?.focus();
  };
  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    drawer.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu();
      }
      if (event.key === "Tab") {
        const buttons =
          drawer.current?.querySelectorAll<HTMLButtonElement>("button");
        if (!buttons?.length) return;
        const first = buttons[0],
          last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    const media = window.matchMedia("(min-width: 1024px)");
    const onResize = () => {
      if (media.matches) setMobileOpen(false);
    };
    media.addEventListener("change", onResize);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      media.removeEventListener("change", onResize);
    };
  }, [mobileOpen]);

  const menuItems = [
    { id: "dashboard", label: "Overview", icon: LayoutDashboard },
    { id: "budgets", label: "Budgets", icon: Wallet },
    { id: "accounts", label: "Accounts", icon: Landmark },
    { id: "transactions", label: "Transactions", icon: History },
    { id: "projections", label: "Forecasts", icon: TrendingUp },
    { id: "assistant", label: "AI Assistant", icon: Sparkles },
    { id: "calculator", label: "Calculator", icon: Calculator },
    { id: "settings", label: "Settings", icon: Settings },
  ];

  return (
    <>
      <div
        id="mobile-nav-bar"
        className="lg:hidden sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-slate-50/95 px-4 py-3 backdrop-blur-md"
      >
        <span className="font-bold text-slate-900">Cash Diet</span>
        <button
          ref={menuButton}
          aria-label="Open navigation"
          aria-expanded={mobileOpen}
          aria-controls="app-sidebar"
          onClick={() => setMobileOpen(true)}
          className="min-h-11 min-w-11 flex items-center justify-center rounded-xl border border-slate-200 text-brand-700"
        >
          <Menu className="w-5 h-5" />
        </button>
      </div>
      {mobileOpen && (
        <button
          aria-label="Close navigation"
          tabIndex={-1}
          onClick={closeMenu}
          className="lg:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-sm"
        />
      )}
      <aside
        ref={drawer}
        id="app-sidebar"
        className={`${mobileOpen ? "flex" : "hidden"} lg:flex w-72 lg:w-64 max-w-[85vw] bg-slate-50 border-r border-slate-200 flex-col justify-between gap-8 h-dvh overflow-y-auto overscroll-contain fixed top-0 left-0 z-50 lg:z-30 font-sans p-5 lg:p-6 text-slate-600 backdrop-blur-md`}
      >
        <div>
          <button
            aria-label="Close menu"
            onClick={closeMenu}
            className="lg:hidden ml-auto mb-3 flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-slate-200 text-brand-700"
          >
            <X className="w-5 h-5" />
          </button>
          {/* Brand Header */}
          <div id="brand-header" className="mb-8 flex items-center gap-3 px-1">
            <div className="bento-mark" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <h1
                  id="brand-title"
                  className="text-[14px] font-black tracking-tight text-slate-900 leading-none"
                >
                  Cash Diet
                </h1>
              </div>
            </div>
          </div>

          <button
            type="button"
            id="sidebar-collapse-toggle"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            aria-controls="sidebar-nav"
            onClick={onToggleCollapsed}
            className="hidden lg:flex sidebar-collapse-toggle"
          >
            {collapsed ? (
              <PanelLeftOpen size={19} />
            ) : (
              <PanelLeftClose size={19} />
            )}
            <span className="sidebar-expanded-label">Collapse sidebar</span>
          </button>
          {/* Primary Navigation Hub */}
          <nav id="sidebar-nav" className="space-y-1">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const active = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  id={`nav-${item.id}`}
                  aria-current={active ? "page" : undefined}
                  aria-label={item.label}
                  title={item.label}
                  onClick={() => {
                    onChangeTab(item.id);
                    closeMenu();
                  }}
                  className={`w-full flex items-center gap-3.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer ${
                    active
                      ? "bg-brand-100 text-brand-700 font-semibold"
                      : "text-slate-700 hover:text-brand-700 hover:bg-slate-100"
                  }`}
                >
                  <Icon
                    className={`w-4.5 h-4.5 ${active ? "text-brand-700" : "text-slate-600"}`}
                  />
                  <span className="sidebar-expanded-label">{item.label}</span>
                  {active && (
                    <span className="ml-auto w-1.5 h-1.5 bg-brand-400 rounded-full" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* New Scenario Sidebar Shortcut */}
          <div
            id="new-scenario-box"
            className="mt-8 pt-4 border-t border-slate-200"
          >
            <button
              onClick={() => {
                onTriggerNewScenario();
                closeMenu();
              }}
              id="btn-sidebar-new-scenario"
              aria-label="New Scenario"
              title="New Scenario"
              className="w-full py-2.5 px-4 bg-brand-700 hover:bg-brand-600 text-white text-sm font-semibold rounded-xl transition-all shadow-sm shadow-brand-700/30 text-center cursor-pointer"
            >
              <Plus
                size={17}
                className="sidebar-compact-icon"
                aria-hidden="true"
              />
              <span className="sidebar-expanded-label">New Scenario</span>
            </button>
          </div>
          <button
            type="button"
            className="sidebar-compact-connection"
            aria-label={`Connection ${online ? "online" : "offline"}; expand sidebar for shared workspace`}
            title={`Connection ${online ? "online" : "offline"}`}
            onClick={onToggleCollapsed}
          >
            {online ? <Wifi size={18} /> : <WifiOff size={18} />}
          </button>
          {/* Dynamic Synchronization State Unit (styled as Bento item) */}
          <div
            id="sync-status-capsule"
            className="mt-6 p-4 rounded-xl border border-slate-200 bg-white hover:bg-white/80 transition-all text-xs"
          >
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <span className="font-semibold text-slate-600 uppercase tracking-wider text-xs">
                Connection
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-bold text-xs ${
                  online
                    ? "bg-emerald-500/10 text-emerald-700 border border-emerald-500/20"
                    : "bg-amber-500/10 text-amber-700 border border-amber-500/20"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${online ? "bg-emerald-500 animate-pulse" : "bg-amber-500"}`}
                ></span>
                {online ? "Online" : "Offline"}
              </span>
            </div>

            {!roomId ? (
              <button
                onClick={() => {
                  onShowJoinModal();
                  closeMenu();
                }}
                className="w-full py-2 px-3 bg-brand-700 hover:bg-brand-600 text-xs font-semibold text-white rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-sm shadow-brand-700/30"
              >
                <Radio className="w-3.5 h-3.5 animate-pulse" />
                Shared workspace
              </button>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs bg-slate-100 p-2 rounded-lg border border-slate-300">
                  <span className="font-mono text-brand-700 font-bold">
                    Room: {roomId}
                  </span>
                  <button
                    onClick={onDisconnectRoom}
                    className="text-brand-700 hover:text-brand-700 font-bold hover:underline cursor-pointer"
                  >
                    Leave
                  </button>
                </div>

                {activeUsers.length > 0 && (
                  <div className="mt-2">
                    <div className="flex items-center gap-1 text-xs text-slate-600 mb-1 font-semibold">
                      <Users className="w-3 h-3" />
                      <span>Shared workspace</span>
                    </div>
                    <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto pt-1">
                      {/* Logged in self */}
                      <span
                        title={userEmail}
                        className="px-1.5 py-0.5 rounded text-xs font-medium bg-brand-50 text-brand-700 border border-brand-200 max-w-[100px] truncate"
                      >
                        Me ({userName ? userName.slice(0, 8) : "Me"})
                      </span>
                      {/* Other connected users */}
                      {activeUsers.slice(0, 3).map((u, i) => (
                        <span
                          key={i}
                          title={u.email}
                          className="px-1.5 py-0.5 rounded text-xs font-medium border text-slate-900 max-w-[100px] truncate"
                          style={{
                            backgroundColor: u.color,
                            borderColor: u.color,
                          }}
                        >
                          {u.name.split(" ")[0] || "Peer"}
                        </span>
                      ))}
                      {activeUsers.length > 3 && (
                        <span className="text-xs self-center text-slate-600 font-bold">
                          +{activeUsers.length - 3}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer Utilities */}
        <div id="sidebar-footer" className="space-y-4">
          {/* User profile (The Reliable Advisor profile metadata at bottom) */}
          <div
            id="advisor-profile-card"
            title={userName}
            className="flex items-center gap-3 p-3 rounded-xl border border-slate-200"
          >
            <div className="w-9 h-9 rounded-full bg-slate-100 border border-slate-300 flex items-center justify-center text-xs font-bold text-slate-800 overflow-hidden shrink-0">
              <span aria-hidden="true">
                {(userName || "Guest").slice(0, 2).toUpperCase()}
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-800 truncate">
                {userName}
              </p>
              <p className="text-xs text-slate-600 truncate">{userEmail}</p>
            </div>
          </div>

          <div className="flex flex-col gap-1 text-slate-600 text-xs font-medium">
            <button
              id="btn-sidebar-help"
              aria-label="Help"
              title="Help"
              onClick={() => {
                if (onShowToast) {
                  onShowToast(
                    "Your ledger saves when a change is accepted. Export a backup from the workspace before making major changes.",
                    "info",
                  );
                }
              }}
              className="flex items-center gap-2 px-3 py-1.5 hover:text-brand-700 text-slate-600 transition-colors cursor-pointer"
            >
              <HelpCircle className="w-4 h-4" />
              <span className="sidebar-expanded-label">Help</span>
            </button>
            <button
              id="btn-sidebar-logout"
              aria-label="Logout"
              title="Logout"
              onClick={() => {
                if (onLogout) {
                  onLogout();
                } else if (onShowToast) {
                  onShowToast(
                    "You logged out! Your app is still saved and ready on the server.",
                    "info",
                  );
                }
              }}
              className="flex items-center gap-2 px-3 py-1.5 hover:text-brand-700 text-slate-600 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span className="sidebar-expanded-label">Logout</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
