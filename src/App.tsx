import { useWindowsStore } from './hooks/use-windows-store'
import { WindowsStorePrompt, WindowsStoreSettings } from './components/windows-store-consent'
import { listen } from '@tauri-apps/api/event'
import { useTranslation } from 'react-i18next'
import { userError, t } from './lib/i18n'
import { useManagerChecks, useCachedPip, reconcileGlobalPip } from './hooks/use-manager-checks'
import { pinsStore } from './lib/pins-store'
import { StorageNotice } from './components/storage-gate'
import { ActivityWorkspace } from './components/activity-workspace'
import { activityLimit, loadActivities, saveActivities } from './lib/activity-store'
import { dashboardSnapshots, reconcileInstalled, updateSnapshots } from './lib/package-snapshots'
import { GlobalPipWorkspace } from './components/global-pip'
import { PythonWorkspace } from './components/python-workspace'
import { ManagerWorkspace } from './components/manager-workspace'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Activity as ActivityIcon, ArrowRight, ArrowUpRight, Blocks, Check, ChevronDown, ChevronRight, Command, Grid2X2, Heart, Layers3, LayoutGrid, List, LockKeyhole, Package, Plus, RefreshCw, Search, Settings2, ShieldCheck, Sparkles, Star, X } from 'lucide-react'
import { Button } from './components/ui/button'
import { PackageTile } from './components/package-tile'
import { OperationProgress } from './components/operation-progress'
import { ManagerInstallButton } from "./components/manager-install-button"
import { AppUpdate, AppUpdateNotice } from "./components/app-update"
import { useAppUpdate } from "./hooks/use-app-update"
import { WorkspaceSettings } from './components/workspace-settings'
import { useWorkspace } from './hooks/use-workspace'
import { useOperations } from './hooks/use-operations'
import { usePackageSearch, useUpdates } from './hooks/use-package-search'
import { archName, isDesktop, platformName, supportProject } from './lib/bridge'
import { decoratePackage, findInstalled, findUpdate, inventoryPackage, managerName, packageAction, supportsAction } from './lib/packages'
import type { Activity, Operation, OperationAction, OperationRequest, PackageItem, Page, Preferences } from './lib/types'
const navigation = [{ id: 'discover', label: "navigation.discover", icon: LayoutGrid }, { id: 'installed', label: "navigation.installed", icon: Layers3 }, { id: 'updates', label: "navigation.updates", icon: RefreshCw }, { id: 'managers', label: "navigation.managers", icon: Blocks }, { id: 'python', label: "navigation.pythonEnvironments", icon: Layers3 }, { id: 'activity', label: "navigation.activity", icon: ActivityIcon }] as const
const scopes = [{ id: 'all', label: 'packages.filters.all' }, { id: 'available', label: 'packages.status.available' }, { id: 'installed', label: 'navigation.installed' }, { id: 'updates', label: 'navigation.updates' }] as const
function Logo() { return <span className="logo-symbol"><Package size={22} strokeWidth={1.6} /></span> }
export default function App() {
  useTranslation()
  useManagerChecks(); useCachedPip()
  const workspace = useWorkspace()
  const { dashboard, preferences, loading: inventoryLoading } = workspace
  const [page, setPage] = useState<Page>('discover')
  const [query, setQuery] = useState('')
  const [manager, setManager] = useState('all')
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [catalogPage, setCatalogPage] = useState(1)
  const [installedPage, setInstalledPage] = useState(1)
  const [scope, setScope] = useState<typeof scopes[number]['id']>('all')
  const { ids: pinned, items: pinItems } = useSyncExternalStore(pinsStore.subscribe, pinsStore.snapshot)
  const [onlyPinned, setOnlyPinned] = useState(false)
  const [settings, setSettings] = useState(false)
  const [revision, setRevision] = useState(0)
  const [starting, setStarting] = useState<OperationRequest | null>(null)
  const [toast, setToast] = useState('')
  const [activities, setActivities] = useState<Activity[]>(loadActivities)
  const [completion, setCompletion] = useState<Operation | null>(null)
  const [dismissed, setDismissed] = useState<number | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const collectionRef = useRef<HTMLElement>(null)
  const contentRef = useRef<HTMLElement>(null)
  useEffect(() => { if (contentRef.current) contentRef.current.scrollTop = 0 }, [page])
  function scrollCollection(behavior: ScrollBehavior = 'instant') {
    const content = contentRef.current, collection = collectionRef.current
    if (!content || !collection) return
    const top = content.scrollTop + collection.getBoundingClientRect().top - content.getBoundingClientRect().top
    if (behavior === 'smooth' && typeof content.scrollTo === 'function') content.scrollTo({ top, behavior })
    else content.scrollTop = top
  }
  const updates = useUpdates()
  const search = usePackageSearch(query, manager, revision, page === 'discover')
  const operations = useOperations(completed)
  const connected = dashboard.managers.filter(m => m.available)
  const windowsStore = useWindowsStore(dashboard.platform, () => { dashboardSnapshots.invalidate('current'); updateSnapshots.invalidate('current'); void workspace.refresh(); void updates.refresh(); setRevision(n => n + 1) })
  const packageBusy = operations.active || starting !== null || windowsStore.pending
  const appUpdate = useAppUpdate(packageBusy)
  const busy = packageBusy || appUpdate.active
  useEffect(() => {
    if (!isDesktop) return
    let disposed = false
    const cleanup: (() => void)[] = []
    const register = (name: string, handler: () => void) => {
      void listen(name, handler).then(unlisten => { if (disposed) unlisten(); else cleanup.push(unlisten) }).catch(() => {})
    }
    register('ipak:settings', () => setSettings(true))
    register('ipak:check-updates', () => {
      void appUpdate.refresh().then(result => {
        if (disposed || !result) return
        setToast(result === 'available' ? t('appUpdate.found') : result === 'current' ? t('appUpdate.current') : result === 'managed' ? t('appUpdate.managed') : t('appUpdate.checkFailed'))
      })
    })
    return () => { disposed = true; cleanup.forEach(unlisten => unlisten()) }
  }, [appUpdate.refresh])
  function addActivity(entry: Omit<Activity, 'id' | 'time'>) { setActivities(a => [{ id: crypto.randomUUID(), time: new Date(), ...entry }, ...a].slice(0, activityLimit)) }
  useEffect(() => { saveActivities(activities) }, [activities])
  function completed(op: Operation) {
    setCompletion(op); reconcileInstalled(op); reconcileGlobalPip(op)
    if (op.request.manager !== 'venv') { void workspace.refresh(); void updates.refresh() }
    addActivity({ kind: 'operation', detail: managerName(op.request.manager, dashboard.managers), operation: { action: op.request.action, status: op.status, name: op.request.package } })
  }
  function navigate(next: Page) { setPage(next); setQuery(''); setScope('all') }
  useEffect(() => { const handler = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); searchRef.current?.focus() } if ((e.metaKey || e.ctrlKey) && e.key === ',') { e.preventDefault(); setSettings(true) } }; window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler) }, [])
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 4500); return () => clearTimeout(timer) }, [toast])
  useEffect(() => { if (operations.operation?.status !== 'succeeded') return; const id = operations.operation.id; const timer = setTimeout(() => setDismissed(id), 6500); return () => clearTimeout(timer) }, [operations.operation?.id, operations.operation?.status])
  function pin(item: PackageItem) { pinsStore.toggle(item) }
  async function act(item: PackageItem, action: OperationAction) {
    if (busy || (isDesktop && !workspace.verified) || !supportsAction(dashboard.managers.find(manager => manager.id === item.manager), action)) return
    const current = findInstalled(item, dashboard.packages)
    const request = { manager: item.manager, package: current?.name || (action === 'update' ? findUpdate(item, updates.report.packages)?.package : undefined) || item.package, action }
    setStarting(request)
    try { await operations.start(request) } catch { setToast(t("errors.operationStart")) } finally { setStarting(null) }
  }
  async function refresh() { const [inventoryChecked, updatesChecked] = await Promise.all([workspace.refresh(), updates.refresh()]); setRevision(n => n + 1); if (inventoryChecked && updatesChecked) addActivity({ titleKey: 'activity.refreshed.title', detailKey: 'activity.refreshed.description', kind: 'scan' }); else setToast(t('errors.inventoryRefresh')) }
  async function changePreference(patch: Partial<Preferences>) { try { await workspace.updatePreferences(patch) } catch { setToast(t("errors.preferenceSave")) } }
  useEffect(() => { pinsStore.enrich(search.report.packages.map(decoratePackage)) }, [search.report.packages, pinned])
  const source = useMemo(() => search.report.packages.map(decoratePackage), [search.report.packages])
  const matchesText = (name: string, provider: string) => (!query || `${name} ${provider}`.toLowerCase().includes(query.toLowerCase())) && (manager === 'all' || manager === provider)
  const visible = (onlyPinned ? pinItems.filter(p => matchesText(`${p.name} ${p.package}`, p.manager)) : source).filter(item => (!onlyPinned || pinned.includes(item.id)) && (scope === 'all' || scope === 'available' && !findInstalled(item, dashboard.packages) || scope === 'installed' && !!findInstalled(item, dashboard.packages) || scope === 'updates' && !!findInstalled(item, dashboard.packages) && !!findUpdate(item, updates.report.packages)))
  useEffect(() => { setCatalogPage(1) }, [query, manager, scope, onlyPinned])
  useEffect(() => { setInstalledPage(1) }, [query, manager])
  const totalPages = Math.max(1, Math.ceil(visible.length / 12))
  const currentPage = Math.min(catalogPage, totalPages)
  const pageItems = visible.slice((currentPage - 1) * 12, currentPage * 12)
  function changeCatalogPage(next: number) { setCatalogPage(next); scrollCollection() }
  const inventory = dashboard.packages.filter(p => matchesText(p.name, p.manager)).map(inventoryPackage)
  const installedPages = Math.max(1, Math.ceil(inventory.length / 12))
  useEffect(() => { setInstalledPage(n => Math.min(n, installedPages)) }, [installedPages])
  function changeInstalledPage(next: number) { setInstalledPage(next); scrollCollection() }
  const installedCurrent = Math.min(installedPage, installedPages)
  const installedItems = inventory.slice((installedCurrent - 1) * 12, installedCurrent * 12)
  const upgradeItems = updates.report.packages.filter(p => matchesText(p.package, p.manager)).map(p => decoratePackage({ id: `${p.manager}:${p.package}`, package: p.package, name: p.package, manager: p.manager, description: '', descriptionKey: 'packages.updateDescription', version: p.availableVersion, category: 'Updates' }))
  function tile(item: PackageItem, forceInstalled = false) {
    const current = findInstalled(item, dashboard.packages)
    const upgrade = findUpdate(item, updates.report.packages)
    const provider = dashboard.managers.find(m => m.id === item.manager)
    const stateKnown = !isDesktop || (provider?.available && !provider.error)
    const action = forceInstalled ? upgrade ? 'update' : 'remove' : packageAction(item, dashboard.packages, updates.report.packages)
    const working = operations.active && operations.operation?.request.manager === item.manager && operations.operation.request.package === (current?.name || item.package) || starting?.manager === item.manager && starting.package === (current?.name || item.package)
    return <PackageTile provider={provider} key={item.id} item={item} action={action} currentVersion={current?.version || upgrade?.installedVersion} nextVersion={upgrade?.availableVersion} pinned={pinned.includes(item.id)} onPin={() => pin(item)} busy={!!working} disabled={!isDesktop || !stateKnown || busy || !workspace.verified || (action === 'update' && (!updates.verified || updates.report.issues.some(i => i.manager === item.manager)))} onAction={action => void act(item, action)} />
  }
  const searchField = (<div className="global-search collection-search"><Search size={17} /><input ref={searchRef} maxLength={80} aria-label={t("search.label")} placeholder={page === 'installed' ? t("search.installedPlaceholder") : t("search.managersPlaceholder")} value={query} onChange={e => { setQuery(e.target.value); if (!['discover', 'installed', 'updates'].includes(page)) setPage('discover') }} />{query ? <button onClick={() => setQuery('')} aria-label={t("search.clear")}><X size={15} /></button> : <kbd><Command size={11} /> K</kbd>}</div>)
  const currentNav = navigation.find(n => n.id === page) || { label: 'managers.pip.globalName' } as const
  return <div className={`app-shell ${isDesktop && dashboard.platform === 'macos' ? 'macos-overlay' : ''} ${preferences.compact ? 'is-compact' : ''}`}>
    <aside className="sidebar">{isDesktop && dashboard.platform === 'macos' && <div className="macos-titlebar-drag" data-tauri-drag-region aria-hidden="true" />}<button className="brand" onClick={() => navigate('discover')} aria-label={t("navigation.homeLabel")}><Logo /><span>iPak<span className="brand-dot">.</span></span><span className="brand-label">{t("brand.desktop")}</span></button><div className="sidebar-label">{t("navigation.workspaceHeading")}</div><nav aria-label={t("navigation.mainLabel")}>{navigation.map(({ id, label, icon: Icon }) => <button key={id} className={`nav-item ${page === id ? 'active' : ''}`} aria-label={t(label)} onClick={() => navigate(id)}><Icon size={18} strokeWidth={1.7} /><span>{id === 'python' ? t("navigation.environments") : t(label)}</span>{id === 'installed' && dashboard.packages.length > 0 && <span className="nav-count">{dashboard.packages.length}</span>}{id === 'updates' && updates.report.packages.length > 0 && <span className="nav-count update-count">{updates.report.packages.length}</span>}</button>)}</nav><div className="sidebar-label manager-heading">{t("navigation.managersHeading")}<button aria-label={t("navigation.viewManagersLabel")} onClick={() => navigate('managers')}><Plus size={15} /></button></div><div className="sidebar-managers">{dashboard.managers.map(m => <div className="sidebar-manager-row" key={m.id}><button onClick={() => { if (m.id === 'pip') navigate('pip'); else { setManager(m.id); navigate('discover') } }}><span className={`status-dot ${m.available ? 'online' : ''}`} /><span>{m.name}</span>{m.available && <span className="manager-state">{t("managers.status.connected")}</span>}</button>{!m.available && !inventoryLoading && <ManagerInstallButton manager={m.id} name={m.name} compact onError={setToast} />}</div>)}</div><div className="sidebar-spacer" /><div className="local-card"><ShieldCheck size={19} /><div><strong>{t("workspace.localTitle")}</strong><p>{t("workspace.localDescription")}</p></div></div><button className="nav-item settings-nav" aria-label={t("settings.openLabel")} onClick={() => setSettings(true)}><Settings2 size={18} /><span>{t("navigation.settings")}</span><span className="shortcut-single">{dashboard.platform === 'macos' ? '⌘' : 'Ctrl'} ,</span></button><div className="profile"><span className="profile-avatar">iP</span><span><strong>{t("workspace.localName")}</strong><small>{t("workspace.profileDescription")}</small></span></div></aside>
    <div className="main-shell"><header className="topbar" data-tauri-drag-region={isDesktop && dashboard.platform === 'macos' ? true : undefined}><div className="breadcrumb"><span>{t("navigation.workspace")}</span><ChevronRight size={13} /><strong>{t(currentNav.label)}</strong></div><div className="topbar-actions"><AppUpdate update={appUpdate} packageBusy={packageBusy} /><button className="support-button" title={t("support.description")} onClick={() => void supportProject().catch(() => setToast(t("support.openError")))}><Heart size={18} /><span>{t("support.action")}</span></button></div></header>
      <main ref={contentRef} className={`main-content ${page !== 'discover' ? 'compact-page-content' : ''}`}>
        <StorageNotice />
        <AppUpdateNotice update={appUpdate} />
        {!isDesktop && <div className="preview-banner"><Sparkles size={14} /><span>{t("preview.notice")}</span></div>}
        {workspace.error && <div className="error-banner" role="alert">{t("errors.inventoryRefresh")}<button onClick={() => void refresh()}>{t("common.actions.retry")}</button></div>}
        {dashboard.managers.filter(m => m.available && m.error).map(m => <Notice key={m.id} message={t("errors.managerInventoryNamed", { name: m.name })} onRetry={() => void refresh()} />)}
        {operations.error && <Notice message={t("errors.operationStatus")} onRetry={() => void refresh()} />}
        {page === 'discover' && <>
          {!query && <><section className="hero compact-hero"><div className="hero-copy"><div className="eyebrow"><span /> {t("discover.hero.eyebrow")}</div><h1>{t("discover.hero.title")}<br /><span>{t("discover.hero.titleAccent")}</span></h1><p>{t("discover.hero.description")}</p><div className="hero-actions"><Button onClick={() => { searchRef.current?.focus(); scrollCollection(preferences.reduceMotion ? 'instant' : 'smooth') }}>{t("discover.hero.findTool")} <ArrowRight size={15} /></Button><Button variant="ghost" onClick={() => navigate('installed')}>{t("discover.hero.openWorkspace")} <ArrowUpRight size={14} /></Button></div></div><div className="hero-tool-art" aria-hidden="true"><div className="tool-orbit" /><div className="art-tool tile-one"><Package size={32} /><span>{t("discover.art.together")}</span></div><div className="art-tool tile-two"><Layers3 size={27} /><span>{t("discover.art.flow")}</span></div><span className="art-spark spark-one">✧</span></div></section><section className="overview-strip" aria-label={t("discover.overview.label")}><button onClick={() => navigate('installed')}><span className="overview-icon"><Layers3 size={18} /></span><span className="overview-copy"><small>{t("discover.overview.installed")}</small><strong>{inventoryLoading ? '—' : dashboard.packages.length}<span>{t("discover.overview.installedDescription")}</span></strong></span><ArrowUpRight size={15} /></button><button onClick={() => navigate('updates')}><span className="overview-icon lavender"><RefreshCw size={18} /></span><span className="overview-copy"><small>{t("discover.overview.updates")}</small><strong>{updates.loading ? '—' : updates.report.packages.length}<span>{updates.report.issues.length ? t("discover.overview.partiallyChecked") : t("discover.overview.updatesReady")}</span></strong></span><ArrowUpRight size={15} /></button><button onClick={() => navigate('managers')}><span className="overview-icon mint"><Blocks size={18} /></span><span className="overview-copy"><small>{t("discover.overview.managers")}</small><strong>{connected.length}<span>{t("discover.overview.managersDescription")}</span></strong></span><ArrowUpRight size={15} /></button></section></>}
          <section className="collection" ref={collectionRef}><div className="section-heading"><div><h2>{query ? t("discover.results.title") : t("discover.featured.title")}<span className="count-badge">{search.loading && !visible.length ? '…' : visible.length}</span></h2><p>{query ? t("search.resultsDescription", { query }) : t("discover.featured.description")}</p></div><label className="catalog-source"><Blocks size={14} /><select aria-label={t("search.managerLabel")} value={manager} onChange={e => { if (e.target.value === 'pip') navigate('pip'); else setManager(e.target.value) }}><option value="all">{t("search.allManagers")}</option>{dashboard.managers.filter(m => m.capabilities?.search !== false || m.id === 'pip').map(m => <option key={m.id} value={m.id}>{m.name}{m.available ? '' : t("search.managerNotDetectedSuffix")}</option>)}</select><ChevronDown size={12} /></label></div><div className="collection-toolbar"><div className="category-tabs" role="tablist" aria-label={t("packages.filters.label")}>{scopes.map(s => <button key={s.id} role="tab" aria-selected={scope === s.id} className={scope === s.id ? 'selected' : ''} onClick={() => setScope(s.id)}>{t(s.label)}</button>)}</div><div className="collection-controls">{searchField}<button aria-label={t("packages.pins.filterLabel")} aria-pressed={onlyPinned} className={`filter-button ${onlyPinned ? 'selected' : ''}`} onClick={() => setOnlyPinned(v => !v)}><Star size={14} /> {t("packages.pins.filter")}</button><span className="toolbar-divider" /><button aria-label={t("packages.view.gridLabel")} aria-pressed={view === 'grid'} className={`view-button ${view === 'grid' ? 'selected' : ''}`} onClick={() => setView('grid')}><Grid2X2 size={15} /></button><button aria-label={t("packages.view.listLabel")} aria-pressed={view === 'list'} className={`view-button ${view === 'list' ? 'selected' : ''}`} onClick={() => setView('list')}><List size={16} /></button></div></div>
            {search.error && <Notice message={userError(search.error)} onRetry={() => setRevision(n => n + 1)} />}{search.report.issues.map(i => <Notice key={i.manager} message={userError(i.message)} onRetry={() => setRevision(n => n + 1)} />)}
            {search.loading ? <div className={`package-grid ${view === 'list' ? 'list-view' : ''}`} aria-label={t("search.loadingLabel")}>{Array.from({ length: 6 }, (_, i) => <div key={i} className="package-skeleton"><span /><div><i /><i /></div></div>)}</div> : visible.length ? <div className={`package-grid ${view === 'list' ? 'list-view' : ''}`}>{pageItems.map(item => tile(item))}</div> : <Empty icon={Search} title={search.error || search.report.issues.length ? t("search.empty.incompleteTitle") : query.trim().length === 1 ? t("search.empty.shortQueryTitle") : t("search.empty.title")} description={search.error || search.report.issues.length ? t("search.empty.incompleteDescription") : query.trim().length === 1 ? t("search.empty.shortQueryDescription") : onlyPinned ? t("search.empty.noPins") : query ? t("search.empty.noMatches") : t("search.empty.connectManager")} action={query || onlyPinned || scope !== 'all' ? <Button variant="secondary" onClick={() => { setQuery(''); setOnlyPinned(false); setScope('all') }}>{t("packages.filters.clear")}</Button> : <Button variant="secondary" onClick={() => navigate('managers')}>{t("common.actions.viewManagers")}</Button>} />}
            {visible.length > 12 && <nav className="catalog-pagination" aria-label={t("pagination.label")}><span>{t("pagination.range", { start: (currentPage - 1) * 12 + 1, end: Math.min(currentPage * 12, visible.length), count: visible.length })}</span><div><button aria-label={t("pagination.previousLabel")} disabled={currentPage === 1} onClick={() => changeCatalogPage(currentPage - 1)}>{t("pagination.previous")}</button>{Array.from({ length: totalPages }, (_, i) => i + 1).map(n => <button key={n} aria-label={t("pagination.pageLabel", { page: n })} aria-current={n === currentPage ? 'page' : undefined} onClick={() => changeCatalogPage(n)}>{n}</button>)}<button aria-label={t("pagination.nextLabel")} disabled={currentPage === totalPages} onClick={() => changeCatalogPage(currentPage + 1)}>{t("pagination.next")}</button></div></nav>}
            {search.report.truncated && <p className="catalog-note">{t("search.truncated")}</p>}<div className="collection-note"><span><ShieldCheck size={14} /> {t("workspace.collectionNote")}</span><span>{t("workspace.collectionSignature")} <ArrowRight size={13} /></span></div>
          </section>
        </>}
        {page === 'installed' && <section className="workspace-page" ref={collectionRef}><Heading eyebrow={t("installed.eyebrow")} title={t("installed.title")} description={t("installed.description")} action={<Button variant="secondary" disabled={workspace.refreshing} onClick={() => void refresh()}><RefreshCw size={14} className={workspace.refreshing ? 'spin' : ''} /> {t("common.actions.refresh")}</Button>} /><div className="list-page-toolbar">{searchField}</div><div className="table-heading"><span>{t("installed.count", { count: inventory.length })}</span><span>{t("installed.readyDescription")}</span></div><div className="package-grid list-view inventory-collection">{installedItems.map(item => tile(item, true))}</div>{inventory.length > 12 && <nav className="catalog-pagination" aria-label={t('pagination.installedLabel')}><span>{t('pagination.range', { start: (installedCurrent - 1) * 12 + 1, end: Math.min(installedCurrent * 12, inventory.length), count: inventory.length })}</span><div><button disabled={installedCurrent === 1} onClick={() => changeInstalledPage(installedCurrent - 1)}>{t('pagination.previous')}</button>{Array.from({ length: installedPages }, (_, i) => i + 1).map(n => <button key={n} aria-label={t('pagination.pageLabel', { page: n })} aria-current={n === installedCurrent ? 'page' : undefined} onClick={() => changeInstalledPage(n)}>{n}</button>)}<button disabled={installedCurrent === installedPages} onClick={() => changeInstalledPage(installedCurrent + 1)}>{t('pagination.next')}</button></div></nav>}{!inventory.length && <Empty icon={Layers3} title={inventoryLoading ? t("installed.loading") : t("installed.empty.title")} description={query ? t("installed.empty.noMatches") : t("installed.empty.description")} />}</section>}
        {page === 'updates' && <section className="workspace-page"><Heading eyebrow={t("updates.eyebrow")} title={t("updates.title")} description={t("updates.description")} action={<Button variant="secondary" disabled={updates.refreshing} onClick={() => void updates.refresh()}><RefreshCw size={14} className={updates.refreshing ? 'spin' : ''} /> {t("updates.check")}</Button>} /><div className="list-page-toolbar">{searchField}</div>{updates.error && <Notice message={userError(updates.error)} onRetry={() => void updates.refresh()} />}{updates.report.issues.map(i => <Notice key={i.manager} message={userError(i.message)} onRetry={() => void updates.refresh()} />)}{updates.loading ? <Empty icon={RefreshCw} title={t("updates.loading.title")} description={t("updates.loading.description")} /> : upgradeItems.length ? <div className="package-grid list-view">{upgradeItems.map(item => tile(item, true))}</div> : <Empty icon={Check} title={updates.report.issues.length || updates.error ? t("updates.empty.incompleteTitle") : query ? t("updates.empty.noMatchesTitle") : t("updates.empty.currentTitle")} description={updates.report.issues.length || updates.error ? t("updates.empty.incompleteDescription") : updates.report.checkedManagers.length ? t("updates.empty.currentDescription") : t("updates.empty.connectDescription")} />}</section>}
        {page === 'managers' && <ManagerWorkspace managers={dashboard.managers} busy={busy} revision={revision} onExplore={id => { if (id === 'pip') navigate('pip'); else { setManager(id); navigate('discover') } }} onUpdate={operations.start} onRefresh={refresh} />}
        <div hidden={page !== 'python'}><PythonWorkspace active={page === 'python'} busy={busy} revision={revision} completion={completion} onStarted={operations.poll} /></div>
        {page === 'pip' && <GlobalPipWorkspace revision={revision} busy={busy} onStart={operations.start} />}
        {page === 'activity' && <ActivityWorkspace activities={activities} />}
      </main><footer className="statusbar"><span><span className={`status-dot ${connected.length ? 'online' : ''}`} />{t("statusbar.connectedCount", { count: connected.length })}<span className="footer-separator">|</span>{isDesktop ? t("statusbar.localDevice") : t("statusbar.preview")}</span><span><LockKeyhole size={11} />{platformName(dashboard.platform)} · {archName(dashboard.platform, dashboard.arch)}<span className="footer-separator">|</span>iPak</span></footer></div>
    {operations.operation && operations.operation.id !== dismissed && <OperationProgress managerLabel={managerName(operations.operation.request.manager, dashboard.managers)} operation={operations.operation} onCancel={operations.cancel} onDismiss={() => setDismissed(operations.operation!.id)} />}
    <WindowsStorePrompt store={windowsStore} blocked={operations.active || starting !== null || appUpdate.active} />
    <WorkspaceSettings storeSettings={<WindowsStoreSettings onReview={() => setSettings(false)} store={windowsStore} blocked={operations.active || starting !== null || appUpdate.active} />} open={settings} onOpenChange={setSettings} preferences={preferences} onChange={changePreference} onMessage={setToast} />
    {toast && <div className="toast" role="status"><span>{toast}</span><button aria-label={t("notifications.dismissLabel")} onClick={() => setToast('')}><X size={14} /></button></div>}
  </div>
}
function Heading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: React.ReactNode }) { return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div> }
function Empty({ icon: Icon, title, description, action }: { icon: typeof Package; title: string; description: string; action?: React.ReactNode }) { return <div className="empty-state"><span className="empty-icon"><Icon size={27} strokeWidth={1.4} /></span><h3>{title}</h3><p>{description}</p>{action}</div> }
function Notice({ message, onRetry }: { message: string; onRetry: () => void }) { return <div className="catalog-notice" role="alert"><span>{message}</span><button onClick={onRetry}>{t("common.actions.retry")}</button></div> }
