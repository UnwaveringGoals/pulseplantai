import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Activity, Bell, Box, CalendarDays, ChevronRight, CirclePlay, ClipboardList, Gauge, LayoutDashboard, Leaf, Menu, Pause, Play, RotateCcw, Settings2, TrendingUp, X } from 'lucide-react'
import { type Analysis, type Catalog, type Notice, type Page, type Run, type Scenario, type Source, base, date, human, priority, query, replayTime, riskText, send, time, useApi } from './api'
import { EquipmentView, Overview } from './PlantViews'
import { Diagnostics, Insights } from './InsightViews'
import { Impact, Maintenance } from './MaintenanceViews'
import { Badge, Empty, Hint, Select } from './ui'
import { ExportsPanel } from './ExportsPanel'
import type { Connectivity } from './api'
import { demoSteps } from './demo'
import { parseRoute, routeHash, type NavigationOptions } from './navigation'

const navigation = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'equipment', label: 'Equipment Monitoring', icon: Gauge },
  { id: 'insights', label: 'AI Insights', icon: TrendingUp },
  { id: 'diagnostics', label: '3D Diagnostics & Solutions', icon: Box },
  { id: 'maintenance', label: 'Maintenance & Scheduling', icon: ClipboardList },
  { id: 'impact', label: 'Impact & Sustainability', icon: Leaf },
] as const
const initialRoute = () => {
  return parseRoute(location.hash,sessionStorage.getItem('pulseplant-asset')||'PMP-02')
}

function Dialog({ children, title, close, className = '' }: { children: ReactNode; title: string; close: () => void; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} className={`dialog ${className}`} onCancel={event => { event.preventDefault(); close() }}>
    <header><h2>{title}</h2><button className="icon-button" onClick={close} aria-label={`Close ${title.toLowerCase()}`}><X size={21} /></button></header>
    {children}
  </dialog>
}

export function App() {
  const [route, setRoute] = useState(initialRoute)
  const [revision, setRevision] = useState(0)
  const refresh = () => setRevision(value => value + 1)
  const [source, setSource] = useState<Source>(() => localStorage.getItem('pulseplant-source') === 'reported_unverified' ? 'reported_unverified' : 'synthetic')
  const [dialog, setDialog] = useState<'demo' | 'settings' | 'notifications' | 'exports' | null>(null)
  const [mobileNav, setMobileNav] = useState(false)
  const [run, setRun] = useState<Run | null>(null)
  const [hour, setHour] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [demoStage,setDemoStage]=useState(-1)
  const [playbackMs,setPlaybackMs]=useState(1250)
  const [scenario, setScenario] = useState(new URLSearchParams(location.search).get('demo') ?? 'pump_bearing')
  const [demoError, setDemoError] = useState('')
  const [demoLoading, setDemoLoading] = useState(false)
  const triedDeepLink = useRef(false)
  const catalogState = useApi<Catalog>(`${base}/equipment`)
  const scenarios = useApi<Scenario[]>(dialog === 'demo' ? `${base}/demo/scenarios` : '')
  const at = run ? replayTime(run, hour) : undefined
  const analysisPath = run ? `${base}/demo/runs/${run.id}/analysis` : `${base}/analysis`
  const streamQuery = `source=${source}`
  const state = useApi<Analysis>(`${analysisPath}${run ? query({ at }) : `?${streamQuery}`}`, revision, analysisPath+streamQuery)
  const snapshot = state.url.startsWith(analysisPath + '?') ? state.data : undefined
  const noticeState = useApi<Notice[]>(run ? `${base}/demo/runs/${run.id}/notifications?limit=500` :
    `${base}/notifications?${streamQuery}&limit=500`, revision)
  const notices = [...(noticeState.data ?? [])].filter(item => !at || Date.parse(item.timestamp) <= Date.parse(at))
    .sort((a, b) => b.notification_id - a.notification_id)
  const readKey = `pulseplant-read-${run?.id ?? source}`
  const [seen, setSeen] = useState<Record<string, number>>({})
  const lastSeen = seen[readKey] ?? Number(localStorage.getItem(readKey) || 0)
  const newNotices = notices.filter(notice => notice.notification_id > lastSeen).length
  const catalog = catalogState.data?.equipment ?? []
  const selected = catalog.some(asset => asset.id === route.asset) ? route.asset : catalog[0]?.id
  const diagnostic = snapshot?.equipment.find(item => item.equipment_id === selected)
  const incidentId=snapshot?.incidents.find(item=>item.id===route.incident&&item.equipment_ids.includes(selected))?.id
    ?? snapshot?.incidents.find(item=>item.equipment_ids.includes(selected))?.id
  const title = navigation.find(item => item.id === route.page)!.label
  const params = { source: run ? undefined : source, run_id: run?.id, at }
  const connectivity=useApi<Connectivity>(base+'/connectivity'+query({source}),revision)

  useEffect(() => {
    const change = () => setRoute(initialRoute())
    window.addEventListener('hashchange', change)
    window.addEventListener('popstate', change)
    const timer = window.setInterval(() => setRevision(n => n + 1), 15000)
    return () => { removeEventListener('hashchange', change);removeEventListener('popstate',change); clearInterval(timer) }
  }, [])

  useEffect(() => { document.title = `${title} | PulsePlant AI` }, [title])
  useEffect(() => {
    if (!playing || !run) return
    if (hour >= run.duration_hours - 1) { setPlaying(false); return }
    const timer = window.setTimeout(() => setHour(value => value + 1), playbackMs)
    return () => clearTimeout(timer)
  }, [playing, run, hour, playbackMs])

  const navigate = (page: Page, asset = route.asset, options:NavigationOptions={}) => {
    const requested=options.incidentId===undefined?incidentId:options.incidentId
    const incident=snapshot?.incidents.find(item=>item.id===requested&&item.equipment_ids.includes(asset))?.id
    const next={page,asset,incident}
    if(routeHash(next)!==location.hash)history.pushState(null, '', routeHash(next))
    setRoute(next)
    sessionStorage.setItem('pulseplant-asset',asset)
    setMobileNav(false)
    if(page!==route.page)requestAnimationFrame(()=>window.scrollTo({ top: 0 }))
  }
  const launch = async (key: string, startHour: number) => {
    setDemoLoading(true); setDemoError(''); setPlaying(false)
    try {
      const loaded = await send<Run>(`${base}/demo/runs`, 'POST', { scenario: key, seed: 27, fresh_session:true })
      setRun(loaded); setHour(Math.min(startHour, loaded.duration_hours - 1)); setDialog(null)
      setDemoStage(key==='main_demo'?0:-1)
    } catch (cause) { setDemoError((cause as Error).message); setDialog('demo') }
    finally { setDemoLoading(false) }
  }

  useEffect(() => {
    if (triedDeepLink.current) return
    triedDeepLink.current = true
    const key = new URLSearchParams(location.search).get('demo')
    if (key) void launch(key, key.startsWith('recovery_') ? 68 : 35)
  }, [])

  const openNotices = () => {
    if (notices[0]) {
      localStorage.setItem(readKey, String(notices[0].notification_id))
      setSeen(values => ({ ...values, [readKey]: notices[0].notification_id }))
    }
    setDialog('notifications')
  }
  const exitDemo = () => {
    setPlaying(false); setRun(null); setDialog(null); refresh()
    const url = new URL(location.href)
    url.searchParams.delete('demo')
    history.replaceState(null, '', url)
  }
  const connectionError = state.error || catalogState.error
  const now = snapshot?.as_of
  const fresh = now && Date.now() - Date.parse(now) < 45000 && (connectivity.data?.status==='live')
  const body = () => {
    if (!snapshot || !catalog.length || !selected || !diagnostic) {
      if (connectionError) return <><Empty title="Plant data unavailable" error>{connectionError}</Empty>
        <button className="button secondary" onClick={refresh}>Retry connection</button></>
      return <div className="loading screen-loading" role="status"><Activity size={23} /> Loading plant operations…</div>
    }
    switch (route.page) {
      case 'overview': return <Overview args={params} revision={revision} notices={notices} catalog={catalog} snapshot={snapshot} demo={Boolean(run)} onDemo={() => setDialog('demo')} navigate={navigate} />
      case 'equipment': return <EquipmentView catalog={catalog} selected={selected} diagnosis={diagnostic} args={params} revision={revision} navigate={navigate} />
      case 'insights': return <Insights catalog={catalog} snapshot={snapshot} selected={selected} navigate={navigate} incidentId={incidentId} />
      case 'diagnostics': return <Diagnostics catalog={catalog} snapshot={snapshot} selected={selected} navigate={navigate} args={params} revision={revision} incidentId={incidentId} />
      case 'maintenance': return <Maintenance catalog={catalog} snapshot={snapshot} selected={selected} args={params} revision={revision} demo={Boolean(run)} notices={notices} refresh={refresh} navigate={navigate} initialTab={demoStage===8?'priority':demoStage===9?'verify':'plan'} />
      case 'impact': return <Impact catalog={catalog} selected={selected} diagnosis={diagnostic} args={params} revision={run ? 0 : revision} navigate={navigate} />
    }
  }
  return <div className="shell">
    <a className="skip" href="#main-content">Skip to content</a>
    {mobileNav && <button type="button" aria-label="Close navigation" className="mobile-backdrop" onClick={() => setMobileNav(false)} />}
    <aside className={`sidebar ${mobileNav ? 'open' : ''}`}>
      <a className="brand" href="#overview" onClick={e => { e.preventDefault(); navigate('overview') }}>
        <span className="brand-mark"><Activity size={25} strokeWidth={2.4} /></span><div>PulsePlant <strong>AI</strong><small>Industrial intelligence</small></div>
      </a>
      <div className="nav-heading">WORKSPACE</div>
      <nav aria-label="Main navigation">
        {navigation.map(({ id, label, icon: Icon }) => <a key={id} href={`#${id}`} aria-current={route.page === id ? 'page' : undefined}
          onClick={e => { e.preventDefault(); navigate(id) }}><Icon size={19} strokeWidth={1.8} /><span>{label}</span></a>)}
      </nav>
      <div className="sidebar-utilities">
        <button onClick={() => setDialog('demo')} className={run ? 'utility-active' : ''}><CirclePlay size={19} /> Demo Mode {run && <span className="signal-dot" />}</button>
        <button onClick={() => setDialog('settings')}><Settings2 size={19} /> Settings</button>
      </div>
      <div className="sidebar-foot"><span className="signal-dot" /><div>Plant Operations<small>Asia/Kuala Lumpur</small></div></div>
    </aside>
    <div className="main-wrap">
      <header className="topbar">
        <div className="crumbs"><button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobileNav(!mobileNav)}><Menu size={23} /></button>
          <span className="crumb-parent">Plant Operations</span><ChevronRight className="crumb-arrow" size={15} /><strong>{title}</strong></div>
        <div className="top-actions">
          <button className={`connection ${connectionError || (snapshot && !run && !fresh) ? 'attention' : ''}`} onClick={()=>setDialog('settings')}
            title={run?'Synthetic replay · network untested':`Last received ${date(connectivity.data?.last_received_at)} MYT · Verified network: unverified`}><span className="signal-dot" />
            {connectionError ? 'Connection issue' : run ? 'Demo replay' : !snapshot ? 'Connecting' : !fresh ? 'Feed delayed' : 'Live feed'}</button>
          <span className="top-time"><CalendarDays size={15} /> {now ? `${time(now)} MYT` : 'MYT'}</span>
          <button className="text-button" onClick={()=>setDialog('exports')}>Export</button>
          <button className="icon-button notification-button" aria-label={`Notifications${newNotices ? `, ${newNotices} unread` : ''}`} onClick={openNotices}><Bell size={21} />{newNotices > 0 && <span />}</button>
        </div>
      </header>
      <main id="main-content" className="content">
        {run && <section className="replay-banner" aria-label="Demo playback"><div><span className="neutral-tag"><CirclePlay size={15} /> Demo Mode</span><strong>{run.label}</strong></div>
          <div className="replay-controls">
            <button className="icon-button" aria-label={playing ? 'Pause replay' : 'Play replay'} onClick={() => { if (hour >= run.duration_hours - 1) setHour(0); setPlaying(!playing) }}>{playing ? <Pause size={18} /> : <Play size={18} />}</button>
            <button className="icon-button" aria-label="Reset replay" onClick={() => { void launch(run.scenario,run.scenario==='main_demo'?7:0); }}><RotateCcw size={17} /></button>
            <input aria-label="Demo hour" type="range" value={hour} min="0" max={run.duration_hours - 1} onChange={e => { setHour(Number(e.target.value)); setPlaying(false) }} /><span>{date(at)} MYT</span>
          </div><button className="text-button" onClick={exitDemo}>Exit demo</button></section>}
        {run&&<section className="presenter-controls" aria-label="Presenter controls">
          <span>Presenter session · Simulated equipment time {date(at)} MYT</span>
          <label>Playback<Select aria-label="Playback speed" value={playbackMs} onChange={e=>setPlaybackMs(Number(e.target.value))}>
            <option value="2500">1 simulated hour / 2.5 s</option><option value="1250">1 simulated hour / 1.25 s</option><option value="500">1 simulated hour / 0.5 s</option>
          </Select></label>
          {run.scenario==='main_demo'&&demoStage>=0&&<><strong>{demoStage+1}/{demoSteps.length} · {demoSteps[demoStage].title}</strong>
            <button className="button secondary" disabled={demoStage===0} onClick={()=>{const step=demoStage-1;setDemoStage(step);setHour(demoSteps[step].hour);setPlaying(false);navigate(demoSteps[step].page,'PMP-02')}}>Previous demo stage</button>
            <button className="button primary" disabled={demoStage===demoSteps.length-1} onClick={()=>{const step=demoStage+1;setDemoStage(step);setHour(demoSteps[step].hour);setPlaying(false);navigate(demoSteps[step].page,'PMP-02')}}>Next demo stage</button></>}
          <button className="text-button" onClick={()=>setDialog('demo')}>Change scenario</button>
        </section>}
        {connectionError && snapshot && <Hint alert>Connection interrupted. Showing the last loaded analysis.</Hint>}
        {source === 'reported_unverified' && !run && snapshot?.calibration_note && <Hint>{snapshot.calibration_note}</Hint>}
        {source==='reported_unverified'&&!run&&connectivity.data?.equipment.some(item=>item.transport_metadata?.synthetic_reported)&&
          <Hint>Incoming telemetry includes sender-labelled synthetic measurements. Transmission network type is unverified.</Hint>}
        {body()}
      </main>
    </div>
    {dialog === 'demo' && <Dialog title="Demo Mode" close={() => setDialog(null)}><form className="dialog-body" onSubmit={(e: FormEvent) => { e.preventDefault(); void launch(scenario, 0) }}>
      <p>Replay a reproducible synthetic scenario. The live workspace keeps collecting and analysing data.</p>
      <button type="button" className="button primary" disabled={demoLoading} onClick={()=>{void launch('main_demo',7);navigate('overview','PMP-02')}}>Start main demonstration</button>
      <label>Scenario<Select aria-label="Demo scenario" value={scenario} onChange={e => setScenario(e.target.value)}>
        {!scenarios.data?.some(item => item.id === scenario) && <option value={scenario}>{human(scenario)}</option>}
        {scenarios.data?.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
      </Select></label>
      {(demoError || scenarios.error) && <p role="alert" className="form-error">{demoError || scenarios.error}</p>}
      <div className="dialog-actions"><button className="button primary" disabled={demoLoading || !scenarios.data} type="submit"><Play size={17} /> {demoLoading ? 'Loading replay…' : 'Start replay'}</button></div>
    </form></Dialog>}
    {dialog === 'settings' && <Dialog title="Settings" close={() => setDialog(null)}><div className="dialog-body">
      <label>Live data source<Select aria-label="Live data source" value={source} onChange={e => {
        const next = e.target.value as Source; setSource(next); localStorage.setItem('pulseplant-source', next)
      }}><option value="synthetic">Synthetic telemetry</option><option value="reported_unverified">Reported · unverified</option></Select></label>
      <p>Times are displayed in Malaysia Time (MYT). Demo playback uses synthetic data in its own workspace.</p>
      <strong>{run?'Synthetic replay · network untested':connectivity.data?.network_status??'Network type unverified'}</strong>
      <p>Last received · {date(connectivity.data?.last_received_at)} MYT</p>
      <div className="table-wrap"><table><thead><tr><th>Equipment</th><th>Data</th><th>Last observation</th></tr></thead>
        <tbody>{connectivity.data?.equipment.map(item=><tr key={item.equipment_id}><th>{item.equipment_id}</th><td>{human(item.status)}{item.transport_metadata?.synthetic_reported&&<small> · Synthetic</small>}</td><td>{date(item.last_measurement_at)}</td></tr>)}</tbody></table></div>
      <p>Verified network type · {connectivity.data?.network_type_verified??'Not verified'}. A hotspot label from the transmitter is operator-reported.</p>
    </div></Dialog>}
    {dialog==='exports'&&<Dialog title="Operational exports" close={()=>setDialog(null)}><ExportsPanel args={params}/></Dialog>}
    {dialog === 'notifications' && <Dialog title="Notifications" close={() => setDialog(null)} className="notification-dialog">
      <div className="dialog-body">{noticeState.error ? <Empty error title="Notifications unavailable">{noticeState.error}</Empty> :
        !notices.length ? <Empty title="No notifications">New deterioration and risk changes will appear here.</Empty> : <div className="notification-list">
          {notices.slice(0, 35).map(notice => <article className="selectable-surface" key={notice.notification_id}><header><strong>{notice.equipment_name}</strong>
            <Badge severity={notice.urgency}>{priority(notice.urgency)}</Badge></header><small>{date(notice.timestamp)} · {notice.reasons.map(human).join(', ')}</small>
            <p>{notice.summary}</p>{notice.risk_window && <p className="muted">Risk window {riskText(notice.risk_window)}</p>}
            {notice.recommended_action && <p>{notice.recommended_action}</p>}
            <button className="text-button surface-action" onClick={() => { navigate('insights', notice.equipment_id,{incidentId:notice.incident_id}); setDialog(null) }}>Review finding <ChevronRight size={15} /></button></article>)}
        </div>}</div>
    </Dialog>}
  </div>
}
