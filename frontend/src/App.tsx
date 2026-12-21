import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  BookOpenText,
  Boxes,
  Database,
  Download,
  FileCode2,
  GitBranch,
  Globe,
  Moon,
  Network,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Server,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Table2,
  Upload,
  User as UserIcon,
  Wand2,
  Workflow,
  X,
} from 'lucide-react';
import type {
  AuthSessionState,
  ConnectionConfig,
  DriverInfo,
  SavedScript,
  ServerConfiguration,
  StorageMode,
  UserProfile,
} from '../shared/types';
import { useI18n } from '../shared/i18n';
import {
  api,
  getStoredRolePreview,
  isPersistenceUnavailableError,
  setStoredRolePreview,
  setStoredSessionToken,
} from '../services/api/client';
import { DatabaseNavigator } from '../modules/explorer/DatabaseNavigator';
import { SqlEditorTab } from '../modules/sql-editor/SqlEditorTab';
import { TableViewerTab } from '../modules/explorer/TableViewerTab';
import { ConnectionModal } from '../modules/connections/ConnectionModal';
import { AdminModal } from '../modules/administration/AdminModal';
import { ConnectionsHubView } from '../modules/connections/ConnectionsHubView';
import { DataModelingView } from '../modules/modeling/DataModelingView';
import { QueryBuilderView } from '../modules/sql-editor/QueryBuilderView';
import { DataPreparationView } from '../modules/modeling/DataPreparationView';
import { DataImportExportView } from '../modules/modeling/DataImportExportView';
import { EtlStudioView } from '../modules/modeling/EtlStudioView';
import { MonitoringView } from '../modules/administration/MonitoringView';
import { GovernanceSuiteView } from '../modules/administration/GovernanceSuiteView';
import { MarketplaceView } from '../modules/administration/MarketplaceView';
import { AiAssistantView } from '../modules/ai/AiAssistantView';
import { NotebooksView } from '../modules/notebooks/NotebooksView';

type StudioModuleId =
  | 'workspace'
  | 'notebooks'
  | 'connections'
  | 'modeling'
  | 'query_builder'
  | 'preparation'
  | 'import'
  | 'export'
  | 'etl'
  | 'catalog'
  | 'lineage'
  | 'governance'
  | 'quality'
  | 'ai'
  | 'monitoring'
  | 'marketplace'
  | 'admin';

type WorkbenchTab =
  | {
      id: string;
      type: 'sql';
      title: string;
      connectionId: string;
      initialSql: string;
    }
  | {
      id: string;
      type: 'table';
      title: string;
      connectionId: string;
      schema: string;
      tableName: string;
    };

export function App() {
  const { lang, toggleLang, t } = useI18n();
  const [serverConfig, setServerConfig] = useState<ServerConfiguration | null>(null);
  const [activeUser, setActiveUser] = useState<UserProfile | null>(null);
  const [drivers, setDrivers] = useState<DriverInfo[]>([]);
  const [connections, setConnections] = useState<ConnectionConfig[]>([]);
  const [scripts, setScripts] = useState<SavedScript[]>([]);
  const [tabs, setTabs] = useState<WorkbenchTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>('');
  const [activeModule, setActiveModule] = useState<StudioModuleId>('workspace');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fb_theme_mode') === 'dark';
    } catch {
      return false;
    }
  });
  const [authSession, setAuthSession] = useState<AuthSessionState | null>(null);
  const [activeRole, setActiveRole] = useState<string>(() => getStoredRolePreview());
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showConnectionModal, setShowConnectionModal] = useState(false);
  const [preselectedDriverId, setPreselectedDriverId] = useState<string | undefined>(undefined);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [storageMode, setStorageMode] = useState<StorageMode | null>(null);
  const [ephemeralBannerDismissed, setEphemeralBannerDismissed] = useState(false);
  const [writeError, setWriteError] = useState<string | null>(null);

  // Resizable & Collapsible Sidebars
  const [railWidth, setRailWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('fb_rail_width_px'));
    return Number.isFinite(saved) && saved >= 156 && saved <= 320 ? saved : 196;
  });
  const [railCollapsed, setRailCollapsed] = useState<boolean>(
    () => localStorage.getItem('fb_rail_collapsed') === 'true',
  );
  const [explorerWidth, setExplorerWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('fb_explorer_width_px'));
    return Number.isFinite(saved) && saved >= 200 && saved <= 480 ? saved : 280;
  });
  const [explorerCollapsed, setExplorerCollapsed] = useState<boolean>(
    () => localStorage.getItem('fb_explorer_collapsed') === 'true',
  );
  const [draggingPanel, setDraggingPanel] = useState<'rail' | 'explorer' | null>(null);

  useEffect(() => {
    localStorage.setItem('fb_rail_collapsed', String(railCollapsed));
  }, [railCollapsed]);

  useEffect(() => {
    localStorage.setItem('fb_explorer_collapsed', String(explorerCollapsed));
  }, [explorerCollapsed]);

  useEffect(() => {
    try {
      localStorage.setItem('fb_theme_mode', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage quota / privacy mode errors
    }
    document.documentElement.classList.toggle('dark', darkMode);
    document.documentElement.style.colorScheme = darkMode ? 'dark' : 'light';
  }, [darkMode]);

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'fb_theme_mode') {
        setDarkMode(e.newValue === 'dark');
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const toggleTheme = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('fb_theme_mode', next ? 'dark' : 'light');
      } catch {
        // ignore storage errors
      }
      document.documentElement.classList.toggle('dark', next);
      document.documentElement.style.colorScheme = next ? 'dark' : 'light';
      return next;
    });
  }, []);

  useEffect(() => {
    if (!draggingPanel) return;
    const startHandleMove = (e: PointerEvent) => {
      if (draggingPanel === 'rail') {
        const next = Math.min(320, Math.max(156, Math.round(e.clientX)));
        setRailWidth(next);
        localStorage.setItem('fb_rail_width_px', String(next));
      } else if (draggingPanel === 'explorer') {
        const leftOffset = railCollapsed ? 44 : railWidth + 6;
        const next = Math.min(480, Math.max(200, Math.round(e.clientX - leftOffset)));
        setExplorerWidth(next);
        localStorage.setItem('fb_explorer_width_px', String(next));
      }
    };
    const stopHandle = () => setDraggingPanel(null);
    window.addEventListener('pointermove', startHandleMove);
    window.addEventListener('pointerup', stopHandle);
    window.addEventListener('pointercancel', stopHandle);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      window.removeEventListener('pointermove', startHandleMove);
      window.removeEventListener('pointerup', stopHandle);
      window.removeEventListener('pointercancel', stopHandle);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [draggingPanel, railCollapsed, railWidth]);

  function openNewConnectionModal(driverId?: string) {
    setPreselectedDriverId(driverId);
    setShowConnectionModal(true);
  }

  const loadWorkspace = useCallback(async () => {
    const [healthRes, cfgRes, connRes, scrRes, authRes] = await Promise.all([
      api.getHealth().catch(() => null),
      api.getServerConfig(),
      api.getConnections(),
      api.getScripts(),
      api.getAuthSession().catch(() => null),
    ]);
    const resolvedStorage = healthRes?.storage_mode ?? cfgRes.storage_mode ?? null;
    setStorageMode(resolvedStorage);
    setServerConfig(cfgRes.serverConfig);
    setActiveUser(authRes?.activeUser || cfgRes.activeUser);
    if (authRes) {
      setAuthSession(authRes);
      if (authRes.activeUser?.teams?.[0]) {
        setActiveRole(authRes.activeUser.teams[0]);
      }
      if (authRes.authMode !== 'none' && authRes.activeUser.isAnonymous) {
        setShowAuthModal(true);
      }
    }
    setDrivers(cfgRes.drivers);
    setConnections(connRes.connections);
    setScripts(scrRes.scripts);

    setTabs((prev) => {
      if (prev.length > 0) return prev;
      const defaultConn = connRes.connections[0];
      const initialTab: WorkbenchTab = {
        id: 'tab-sql-1',
        type: 'sql',
        title: 'SQL Editor 1',
        connectionId: defaultConn?.id || '',
        initialSql: '',
      };
      setActiveTabId(initialTab.id);
      return [initialTab];
    });
  }, []);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  async function handleRoleSwitch(nextRole: string) {
    setActiveRole(nextRole);
    setStoredRolePreview(nextRole);
    if (authSession?.authMode && authSession.authMode !== 'none') {
      const loginRes = await api.loginSession({ role: nextRole });
      setStoredSessionToken(loginRes.token);
      setActiveUser(loginRes.activeUser);
      setShowAuthModal(false);
    }
    const nextSess = await api.getAuthSession().catch(() => null);
    if (nextSess) {
      setAuthSession(nextSess);
      setActiveUser(nextSess.activeUser);
    }
  }

  function openSqlTab(connectionId?: string, initialSql?: string, title?: string) {
    const id = `tab-sql-${Date.now()}`;
    const sqlCount = tabs.filter((t) => t.type === 'sql').length + 1;
    const newTab: WorkbenchTab = {
      id,
      type: 'sql',
      title: title || `SQL Editor ${sqlCount}`,
      connectionId: connectionId || connections[0]?.id || '',
      initialSql: initialSql ?? '',
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(id);
    setActiveModule('workspace');
  }

  function openTableTab(connectionId: string, schema: string, tableName: string) {
    const existing = tabs.find(
      (t) =>
        t.type === 'table' &&
        t.connectionId === connectionId &&
        t.schema === schema &&
        t.tableName === tableName,
    );
    if (existing) {
      setActiveTabId(existing.id);
      setActiveModule('workspace');
      return;
    }
    const id = `tab-tbl-${connectionId}-${schema}-${tableName}`;
    const newTab: WorkbenchTab = {
      id,
      type: 'table',
      title: tableName,
      connectionId,
      schema,
      tableName,
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(id);
    setActiveModule('workspace');
  }

  function closeTab(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (activeTabId === id && next.length > 0) {
        setActiveTabId(next[next.length - 1].id);
      } else if (next.length === 0) {
        setActiveTabId('');
      }
      return next;
    });
  }

  async function refreshConnections() {
    const res = await api.getConnections();
    setConnections(res.connections);
    setRefreshSignal((s) => s + 1);
  }

  function reportWriteError(err: unknown) {
    if (isPersistenceUnavailableError(err)) {
      setWriteError(t('storage.write_blocked'));
    } else {
      setWriteError(err instanceof Error ? err.message : 'Operation failed');
    }
  }

  async function handleToggleConnection(id: string) {
    setWriteError(null);
    try {
      await api.toggleConnection(id);
      await refreshConnections();
    } catch (err) {
      reportWriteError(err);
    }
  }

  async function handleDeleteConnection(id: string) {
    setWriteError(null);
    try {
      await api.deleteConnection(id);
      await refreshConnections();
      setTabs((prev) => prev.filter((t) => t.connectionId !== id));
    } catch (err) {
      reportWriteError(err);
    }
  }

  async function handleSaveScript(name: string, connectionId: string, content: string) {
    setWriteError(null);
    try {
      await api.saveScript({ name, connectionId, content });
      const res = await api.getScripts();
      setScripts(res.scripts);
    } catch (err) {
      reportWriteError(err);
      throw err;
    }
  }

  async function handleDeleteScript(id: string) {
    setWriteError(null);
    try {
      await api.deleteScript(id);
      const res = await api.getScripts();
      setScripts(res.scripts);
    } catch (err) {
      reportWriteError(err);
    }
  }

  const isAdmin = Boolean(activeUser?.teams.includes('admin'));
  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';

  const topNavItems: Array<{
    label: string;
    target: StudioModuleId;
    matches: StudioModuleId[];
  }> = [
    { label: t('nav.workspace'), target: 'workspace', matches: ['workspace', 'connections'] },
    { label: t('nav.notebooks'), target: 'notebooks', matches: ['notebooks'] },
    { label: t('nav.modeling'), target: 'modeling', matches: ['modeling', 'query_builder'] },
    { label: t('nav.etl_prep'), target: 'etl', matches: ['etl', 'preparation', 'import', 'export'] },
    {
      label: t('nav.governance'),
      target: 'catalog',
      matches: ['catalog', 'lineage', 'governance', 'quality', 'ai'],
    },
    {
      label: t('nav.monitoring'),
      target: 'monitoring',
      matches: ['monitoring', 'marketplace', 'admin'],
    },
  ];

  const railGroups: Array<{
    title: string;
    items: Array<{ id: StudioModuleId; label: string; icon: React.ReactNode }>;
  }> = [
    {
      title: t('rail.group.core'),
      items: [
        { id: 'workspace', label: t('rail.workspace'), icon: <FileCode2 className="w-3.5 h-3.5" /> },
        { id: 'notebooks', label: t('rail.notebooks'), icon: <BookOpenText className="w-3.5 h-3.5" /> },
        { id: 'connections', label: t('rail.connections'), icon: <Server className="w-3.5 h-3.5" /> },
      ],
    },
    {
      title: t('rail.group.design'),
      items: [
        { id: 'modeling', label: t('rail.modeling'), icon: <Network className="w-3.5 h-3.5" /> },
        { id: 'query_builder', label: t('rail.query_builder'), icon: <Boxes className="w-3.5 h-3.5" /> },
        {
          id: 'preparation',
          label: t('rail.preparation'),
          icon: <SlidersHorizontal className="w-3.5 h-3.5" />,
        },
        { id: 'import', label: t('rail.import'), icon: <Upload className="w-3.5 h-3.5" /> },
        { id: 'export', label: t('rail.export'), icon: <Download className="w-3.5 h-3.5" /> },
        { id: 'etl', label: t('rail.etl'), icon: <Workflow className="w-3.5 h-3.5" /> },
      ],
    },
    {
      title: t('rail.group.enterprise'),
      items: [
        { id: 'catalog', label: t('rail.catalog'), icon: <BookOpen className="w-3.5 h-3.5" /> },
        { id: 'lineage', label: t('rail.lineage'), icon: <GitBranch className="w-3.5 h-3.5" /> },
        { id: 'governance', label: t('rail.governance'), icon: <ShieldCheck className="w-3.5 h-3.5" /> },
        { id: 'quality', label: t('rail.quality'), icon: <ShieldAlert className="w-3.5 h-3.5" /> },
        { id: 'ai', label: t('rail.ai'), icon: <Sparkles className="w-3.5 h-3.5" /> },
      ],
    },
    {
      title: t('rail.group.platform'),
      items: [
        { id: 'monitoring', label: t('rail.monitoring'), icon: <Activity className="w-3.5 h-3.5" /> },
        { id: 'marketplace', label: t('rail.marketplace'), icon: <Package className="w-3.5 h-3.5" /> },
        { id: 'admin', label: t('rail.admin'), icon: <Wand2 className="w-3.5 h-3.5" /> },
      ],
    },
  ];

  return (
    <div
      className={`h-screen flex flex-col overflow-hidden ${
        darkMode ? 'dark bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
      }`}
    >
      {/* Top Bar — 3 clean zones separated by gap-8 */}
      <header
        className={`h-12 shrink-0 flex items-center justify-between gap-8 px-4 border-b select-none ${borderCls} ${
          darkMode ? 'bg-slate-900' : 'bg-white'
        }`}
      >
        <div className="flex items-center gap-2.5 shrink-0 whitespace-nowrap">
          <div className="w-7 h-7 rounded-md bg-sky-600 flex items-center justify-center text-white">
            <Database className="w-4 h-4" />
          </div>
          <span className="font-bold text-sm tracking-tight whitespace-nowrap">
            ForgeBox Database Studio
          </span>
        </div>

        <nav className="flex items-center gap-6 text-xs font-medium overflow-x-auto cb-scrollbar">
          {topNavItems.map((item) => {
            const isActive = item.matches.includes(activeModule);
            return (
              <button
                key={item.target}
                onClick={() => setActiveModule(item.target)}
                className={`py-3.5 border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                  isActive
                    ? 'border-sky-600 text-sky-600 dark:text-sky-400 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0 flex items-center gap-2.5">
          {storageMode === 'sqlite_local' && (
            <span
              title={t('storage.sqlite_local_tooltip')}
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap ${
                darkMode
                  ? 'bg-teal-950/40 border-teal-800/60 text-teal-300'
                  : 'bg-teal-50 border-teal-200 text-teal-800'
              }`}
            >
              <Database className="w-3 h-3 shrink-0" />
              {t('storage.sqlite_local_badge')}
            </span>
          )}
          <button
            onClick={() => openNewConnectionModal()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {t('action.new_connection')}
          </button>
        </div>
      </header>

      {/* Non-blocking ephemeral storage notice */}
      {storageMode === 'ephemeral' && !ephemeralBannerDismissed && (
        <div
          role="status"
          className={`shrink-0 px-4 py-1.5 border-b flex items-center justify-between gap-3 text-[11px] ${
            darkMode
              ? 'bg-amber-950/35 border-amber-800/50 text-amber-200'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-500" />
            <span className="truncate">{t('storage.ephemeral_warning')}</span>
          </div>
          <button
            type="button"
            onClick={() => setEphemeralBannerDismissed(true)}
            title={t('storage.dismiss')}
            className="p-0.5 rounded hover:bg-amber-500/15 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Blocking write-attempt error banner (only shown after a failed POST/PATCH/DELETE) */}
      {writeError && (
        <div
          role="alert"
          className={`shrink-0 px-4 py-2 border-b flex items-center justify-between gap-3 text-xs ${
            darkMode
              ? 'bg-rose-950/60 border-rose-800 text-rose-200'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-500" />
            <span className="truncate">{writeError}</span>
          </div>
          <button
            type="button"
            onClick={() => setWriteError(null)}
            className="text-[11px] underline shrink-0 cursor-pointer"
          >
            OK
          </button>
        </div>
      )}

      {/* Main Studio Shell */}
      <div className="flex-1 flex min-h-0">
        {/* Left Studio Module Rail (Collapsible & Resizable) */}
        <aside
          style={railCollapsed ? undefined : { width: railWidth }}
          className={`${
            railCollapsed ? 'w-11 items-center' : ''
          } shrink-0 border-r flex flex-col justify-between select-none ${borderCls} ${
            darkMode ? 'bg-slate-900/90' : 'bg-white'
          }`}
        >
          {railCollapsed ? (
            <>
              <div className="flex-1 w-full overflow-y-auto cb-scrollbar py-2 flex flex-col items-center gap-1">
                <button
                  onClick={() => setRailCollapsed(false)}
                  className="p-1.5 mb-1 rounded-md hover:bg-slate-500/15 text-slate-500 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                  title={t('panel.expand_nav')}
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
                {railGroups.flatMap((g) => g.items).map((item) => {
                  const selected = activeModule === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setActiveModule(item.id)}
                      title={item.label}
                      className={`p-2 rounded-md cursor-pointer transition-colors ${
                        selected
                          ? darkMode
                            ? 'bg-sky-600/20 text-sky-400'
                            : 'bg-sky-50 text-sky-700'
                          : darkMode
                            ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                            : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {item.icon}
                    </button>
                  );
                })}
              </div>

              <div className={`w-full py-2 border-t flex flex-col items-center gap-1.5 ${borderCls}`}>
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-pressed={darkMode}
                  title={darkMode ? t('theme.light') : t('theme.dark')}
                  className={`p-1.5 rounded-md cursor-pointer ${
                    darkMode ? 'hover:bg-slate-800 text-amber-400' : 'hover:bg-slate-100 text-slate-600'
                  }`}
                >
                  {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                </button>

                <button
                  onClick={toggleLang}
                  title={t('lang.tooltip')}
                  className={`px-1.5 py-1 rounded-md text-[10px] font-bold flex flex-col items-center gap-0.5 cursor-pointer ${
                    darkMode ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5 text-sky-500" />
                  <span>{lang.toUpperCase()}</span>
                </button>

                <div
                  title={activeUser?.displayName || 'ForgeBox Workspace'}
                  className="p-1.5 rounded-md text-sky-600"
                >
                  <UserIcon className="w-3.5 h-3.5" />
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="flex-1 overflow-y-auto cb-scrollbar px-2.5 py-2.5 space-y-4">
                {railGroups.map((group, idx) => (
                  <div key={group.title} className="space-y-1">
                    <div className="px-2 flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        {group.title}
                      </span>
                      {idx === 0 && (
                        <button
                          onClick={() => setRailCollapsed(true)}
                          className="p-1 rounded hover:bg-slate-500/15 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                          title={t('panel.collapse_nav')}
                        >
                          <PanelLeftClose className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="space-y-0.5">
                      {group.items.map((item) => {
                        const selected = activeModule === item.id;
                        return (
                          <button
                            key={item.id}
                            onClick={() => setActiveModule(item.id)}
                            className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs text-left cursor-pointer transition-colors ${
                              selected
                                ? darkMode
                                  ? 'bg-sky-600/20 text-sky-400 font-semibold'
                                  : 'bg-sky-50 text-sky-700 font-semibold'
                                : darkMode
                                  ? 'text-slate-300 hover:bg-slate-800'
                                  : 'text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <span className="shrink-0">{item.icon}</span>
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Rail Footer: Theme, Language (FR/EN), Account */}
              <div className={`p-2.5 border-t space-y-1.5 text-xs ${borderCls}`}>
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-pressed={darkMode}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md cursor-pointer ${
                    darkMode ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    {darkMode ? (
                      <Sun className="w-3.5 h-3.5 text-amber-400" />
                    ) : (
                      <Moon className="w-3.5 h-3.5 text-slate-500" />
                    )}
                    <span className="truncate">
                      {darkMode ? t('theme.light') : t('theme.dark')}
                    </span>
                  </span>
                </button>

                <button
                  onClick={toggleLang}
                  title={t('lang.tooltip')}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md cursor-pointer ${
                    darkMode ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Globe className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                    <span className="truncate">{t('lang.label')}</span>
                  </span>
                  <span
                    className={`font-mono text-[11px] font-bold px-1.5 py-0.5 rounded ${
                      darkMode ? 'bg-slate-800 text-sky-400' : 'bg-slate-100 text-sky-700'
                    }`}
                  >
                    {lang.toUpperCase()}
                  </span>
                </button>

                <div
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md ${
                    darkMode ? 'bg-slate-800/70 text-slate-200' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <UserIcon className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                    <span className="truncate font-medium text-[11px]">
                      {activeUser?.displayName || 'ForgeBox'}
                    </span>
                  </div>
                  <select
                    value={activeRole}
                    onChange={(e) => handleRoleSwitch(e.target.value)}
                    title={`AUTH_MODE=${authSession?.authMode || 'none'} — RBAC Role`}
                    className={`px-1 py-0.5 rounded text-[10px] font-semibold outline-none cursor-pointer ${
                      darkMode ? 'bg-slate-900 text-sky-400 border border-slate-700' : 'bg-white text-sky-700 border border-slate-200'
                    }`}
                  >
                    <option value="admin">admin</option>
                    <option value="data-engineer">engineer</option>
                    <option value="analyst">analyst</option>
                    <option value="viewer">viewer</option>
                  </select>
                </div>
              </div>
            </>
          )}
        </aside>

        {/* Splitter 1: Between Left Navigation Rail and Explorer / Main Viewport */}
        {!railCollapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            title={t('panel.resize_hint')}
            onPointerDown={(e) => {
              e.preventDefault();
              setDraggingPanel('rail');
            }}
            onDoubleClick={() => {
              setRailWidth(196);
              localStorage.setItem('fb_rail_width_px', '196');
            }}
            className={`w-1.5 shrink-0 cursor-col-resize flex items-center justify-center transition-colors ${
              draggingPanel === 'rail'
                ? 'bg-sky-500/40'
                : darkMode
                  ? 'hover:bg-sky-500/25 bg-slate-950'
                  : 'hover:bg-sky-500/25 bg-slate-100'
            }`}
          >
            <div className={`w-0.5 h-8 rounded-full ${darkMode ? 'bg-slate-700' : 'bg-slate-300'}`} />
          </div>
        )}

        {/* Active Module Viewport */}
        <div className="flex-1 flex min-w-0 min-h-0">
          {activeModule === 'workspace' && (
            <>
              <DatabaseNavigator
                connections={connections}
                drivers={drivers}
                scripts={scripts}
                darkMode={darkMode}
                width={explorerWidth}
                collapsed={explorerCollapsed}
                onToggleCollapse={() => setExplorerCollapsed((c) => !c)}
                onSelectTable={openTableTab}
                onOpenSqlEditor={openSqlTab}
                onNewConnection={() => openNewConnectionModal()}
                onToggleConnection={handleToggleConnection}
                onDeleteConnection={handleDeleteConnection}
                onDeleteScript={handleDeleteScript}
                refreshSignal={refreshSignal}
              />

              {/* Splitter 2: Between Database Explorer and Main SQL Editor */}
              {!explorerCollapsed && (
                <div
                  role="separator"
                  aria-orientation="vertical"
                  title={t('panel.resize_hint')}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    setDraggingPanel('explorer');
                  }}
                  onDoubleClick={() => {
                    setExplorerWidth(280);
                    localStorage.setItem('fb_explorer_width_px', '280');
                  }}
                  className={`w-1.5 shrink-0 cursor-col-resize flex items-center justify-center transition-colors ${
                    draggingPanel === 'explorer'
                      ? 'bg-sky-500/40'
                      : darkMode
                        ? 'hover:bg-sky-500/25 bg-slate-950'
                        : 'hover:bg-sky-500/25 bg-slate-100'
                  }`}
                >
                  <div
                    className={`w-0.5 h-8 rounded-full ${darkMode ? 'bg-slate-700' : 'bg-slate-300'}`}
                  />
                </div>
              )}

              <main className="flex-1 flex flex-col min-w-0 min-h-0">
                {/* Open Tabs Strip */}
                <div
                  className={`flex items-center gap-0.5 px-2 pt-1 border-b overflow-x-auto cb-scrollbar shrink-0 ${borderCls} ${
                    darkMode ? 'bg-slate-900/70' : 'bg-slate-100'
                  }`}
                >
                  {tabs.map((tab) => {
                    const active = tab.id === activeTabId;
                    return (
                      <div
                        key={tab.id}
                        onClick={() => setActiveTabId(tab.id)}
                        className={`group flex items-center gap-1.5 px-2.5 py-1 rounded-t-md border-t border-x text-xs cursor-pointer shrink-0 max-w-48 ${
                          active
                            ? darkMode
                              ? 'bg-slate-950 border-slate-700 text-sky-400 font-semibold -mb-px pb-1.5'
                              : 'bg-white border-slate-200 text-sky-700 font-semibold -mb-px pb-1.5'
                            : darkMode
                              ? 'bg-slate-900/40 border-transparent text-slate-400 hover:text-slate-200'
                              : 'bg-slate-200/60 border-transparent text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab.type === 'sql' ? (
                          <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Table2 className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="truncate">{tab.title}</span>
                        <button
                          onClick={(e) => closeTab(tab.id, e)}
                          className="p-0.5 rounded opacity-60 hover:opacity-100 hover:bg-slate-500/20 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                  <button
                    onClick={() => openSqlTab(connections[0]?.id)}
                    className="p-1 ml-1 rounded hover:bg-slate-500/15 text-slate-500 cursor-pointer shrink-0"
                    title={t('ws.new_tab_tooltip')}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Active Tab Body */}
                <div className={`flex-1 min-h-0 ${darkMode ? 'bg-slate-950' : 'bg-white'}`}>
                  {tabs.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs gap-3 p-6">
                      <Database className="w-10 h-10 opacity-25" />
                      <div className="text-sm font-medium text-slate-500">
                        {t('ws.empty_title')}
                      </div>
                      <p className="max-w-md text-center">
                        {t('ws.empty_desc')}
                      </p>
                      <div className="flex gap-2">
                        <button
                          onClick={() => openSqlTab(connections[0]?.id)}
                          className="px-3 py-1.5 rounded bg-sky-600 text-white font-medium hover:bg-sky-700 cursor-pointer"
                        >
                          {t('ws.open_sql')}
                        </button>
                        <button
                          onClick={() => openNewConnectionModal()}
                          className={`px-3 py-1.5 rounded border cursor-pointer ${borderCls}`}
                        >
                          {t('action.new_connection')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    tabs.map((tab) => (
                      <div
                        key={tab.id}
                        className={tab.id === activeTabId ? 'h-full' : 'hidden'}
                      >
                        {tab.type === 'sql' ? (
                          <SqlEditorTab
                            tabId={tab.id}
                            title={tab.title}
                            initialSql={tab.initialSql}
                            initialConnectionId={tab.connectionId}
                            connections={connections}
                            darkMode={darkMode}
                            onSaveScript={handleSaveScript}
                          />
                        ) : (
                          <TableViewerTab
                            connectionId={tab.connectionId}
                            schema={tab.schema}
                            tableName={tab.tableName}
                            darkMode={darkMode}
                            onOpenSql={(sql, cid) => openSqlTab(cid, sql)}
                          />
                        )}
                      </div>
                    ))
                  )}
                </div>
              </main>
            </>
          )}

          {activeModule === 'notebooks' && (
            <main className="flex-1 min-w-0 min-h-0">
              <NotebooksView
                connections={connections}
                darkMode={darkMode}
                storageMode={storageMode}
              />
            </main>
          )}

          {activeModule === 'connections' && (
            <main className="flex-1 min-w-0 min-h-0">
              <ConnectionsHubView
                connections={connections}
                drivers={drivers}
                darkMode={darkMode}
                storageMode={storageMode}
                onNewConnection={(driverId) => openNewConnectionModal(driverId)}
                onOpenSql={(cid) => openSqlTab(cid)}
                onToggleConnection={handleToggleConnection}
                onDeleteConnection={handleDeleteConnection}
                onRefreshConnections={refreshConnections}
              />
            </main>
          )}

          {activeModule === 'modeling' && (
            <main className="flex-1 min-w-0 min-h-0">
              <DataModelingView
                connections={connections}
                darkMode={darkMode}
                onOpenSql={(cid, sql, title) => openSqlTab(cid, sql, title)}
              />
            </main>
          )}

          {activeModule === 'query_builder' && (
            <main className="flex-1 min-w-0 min-h-0">
              <QueryBuilderView
                connections={connections}
                darkMode={darkMode}
                onRunInWorkspace={(cid, sql, title) => openSqlTab(cid, sql, title)}
              />
            </main>
          )}

          {activeModule === 'preparation' && (
            <main className="flex-1 min-w-0 min-h-0">
              <DataPreparationView
                connections={connections}
                darkMode={darkMode}
                onDatasetCommitted={refreshConnections}
              />
            </main>
          )}

          {(activeModule === 'import' || activeModule === 'export') && (
            <main className="flex-1 min-w-0 min-h-0">
              <DataImportExportView
                mode={activeModule}
                connections={connections}
                darkMode={darkMode}
                onImported={refreshConnections}
              />
            </main>
          )}

          {activeModule === 'etl' && (
            <main className="flex-1 min-w-0 min-h-0">
              <EtlStudioView
                connections={connections}
                darkMode={darkMode}
                onRefreshExplorer={refreshConnections}
              />
            </main>
          )}

          {(activeModule === 'catalog' ||
            activeModule === 'lineage' ||
            activeModule === 'governance' ||
            activeModule === 'quality') && (
            <main className="flex-1 min-w-0 min-h-0">
              <GovernanceSuiteView
                initialSection={activeModule}
                connections={connections}
                darkMode={darkMode}
              />
            </main>
          )}

          {activeModule === 'ai' && (
            <main className="flex-1 min-w-0 min-h-0">
              <AiAssistantView
                connections={connections}
                darkMode={darkMode}
                onOpenSql={(cid, sql, title) => openSqlTab(cid, sql, title)}
              />
            </main>
          )}

          {activeModule === 'monitoring' && (
            <main className="flex-1 min-w-0 min-h-0">
              <MonitoringView darkMode={darkMode} connections={connections} />
            </main>
          )}

          {activeModule === 'marketplace' && (
            <main className="flex-1 min-w-0 min-h-0">
              <MarketplaceView
                darkMode={darkMode}
                onConnectTechnology={(driverId) => openNewConnectionModal(driverId)}
              />
            </main>
          )}

          {activeModule === 'admin' && serverConfig && (
            <main className="flex-1 min-w-0 min-h-0">
              <AdminModal
                serverConfig={serverConfig}
                drivers={drivers}
                darkMode={darkMode}
                isAdmin={isAdmin}
                embedded
                onConfigUpdated={(cfg) => setServerConfig(cfg)}
              />
            </main>
          )}
        </div>
      </div>

      {/* Modals */}
      {showConnectionModal && drivers.length > 0 && (
        <ConnectionModal
          drivers={drivers}
          darkMode={darkMode}
          storageMode={storageMode}
          initialDriverId={preselectedDriverId}
          onClose={() => {
            setShowConnectionModal(false);
            setPreselectedDriverId(undefined);
          }}
          onCreated={refreshConnections}
        />
      )}

      {showAuthModal && authSession && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div
            className={`w-full max-w-md rounded-xl border p-5 space-y-4 shadow-2xl text-xs ${borderCls} ${
              darkMode ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="font-bold text-sm">
                ForgeBox Enterprise Sign-In ({authSession.authMode.toUpperCase()})
              </div>
              <button
                onClick={() => setShowAuthModal(false)}
                className="p-1 rounded hover:bg-slate-500/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-500">
              Select an authenticated enterprise workspace profile to issue a scoped RBAC session token.
            </p>
            <div className="space-y-2">
              {authSession.availableRoles.map((r) => (
                <button
                  key={r.userId}
                  onClick={() => handleRoleSwitch(r.role)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border cursor-pointer ${borderCls} hover:border-sky-500`}
                >
                  <span className="font-semibold">{r.displayName}</span>
                  <span className="px-2 py-0.5 rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 font-mono text-[10px]">
                    {r.role}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
