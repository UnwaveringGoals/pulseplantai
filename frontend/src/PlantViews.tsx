import { useState, type ReactNode } from 'react'
import { Activity, AlertTriangle, ArrowUpRight, CalendarClock, ChevronRight, Clock3, Gauge, Layers3, Play, TrendingUp, RefreshCw } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { type Analysis, type Asset, type Diagnostic, type Monitoring, type MonitoringDetails, type Notice, type Schedule, type Page, date, groups, human, priority, query, riskText, rounded, severityOrder, time, useApi, base } from './api'
import type { NavigationOptions } from './navigation'
import { AssetIcon, Badge, Card, Empty, Heading, Hint, Select, Term } from './ui'

export type Navigate = (page: Page, asset?: string, options?:NavigationOptions) => void

export function Overview({ catalog, snapshot, demo, onDemo, navigate, args, revision, notices }: {
  catalog: Asset[]; snapshot: Analysis; demo: boolean; onDemo: () => void; navigate: Navigate; args:Record<string,string|undefined>; revision:number; notices:Notice[]
}) {
  const [group, setGroup] = useState('all')
  const assets = snapshot.equipment
  const anomalies = [...assets].filter(d => severityOrder[d.severity] >= 2)
    .sort((a, b) => severityOrder[b.severity] - severityOrder[a.severity] || (a.health_score ?? 100) - (b.health_score ?? 100))
  const ranked = useApi<{tasks:{equipment_id:string;rank:number;score:number;role:string}[]}>(base+'/solutions'+query(args),revision,args.run_id??args.source??'synthetic')
  const focal = assets.find(d=>d.equipment_id===ranked.data?.tasks[0]?.equipment_id) ?? anomalies[0]
  const rankedAssets = ranked.data?.tasks.map(task=>({task,d:assets.find(d=>d.equipment_id===task.equipment_id)!})).filter(item=>item.d) ?? []
  const scores = assets.flatMap(d => d.health_score == null ? [] : [d.health_score])
  const health = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null
  const deadlines = assets.filter(d => d.intervention_deadline).length
  const metrics = [
    { title: 'Equipment monitored', value: assets.length, detail: `${groups.length} equipment groups`, icon: Layers3, mode: 'blue' },
    { title: 'Average health', value: rounded(health, 0), detail: health == null ? 'Waiting for readings' : `Across ${scores.length} scored assets`, icon: Activity, mode: 'mint', suffix: health == null ? '' : '/ 100' },
    { title: 'Active incidents', value: snapshot.incidents.length, detail: `${snapshot.incidents.filter(i => i.severity === 'critical').length} critical incidents`, icon: AlertTriangle, mode: 'amber' },
    { title: 'Maintenance priorities', value: deadlines, detail: 'With intervention deadlines', icon: CalendarClock, mode: 'violet' },
  ]
  return <>
    <Heading title="Plant overview" description="Monitor equipment condition and act on early signs of deterioration."
      action={<button className="button secondary" onClick={() => navigate('equipment')}><Gauge size={17} /> View equipment</button>} />
    <section className="hero">
      <div className="hero-copy">
        <span className="hero-label"><Activity size={15} /> Plant condition</span>
        <h2>{focal ? focal.equipment_name : scores.length ? 'Plant operating normally' : 'Waiting for equipment data'}</h2>
        <p>{focal ? focal.explanation : scores.length ? 'No active incidents across the monitored plant. PulsePlant continues to check for abnormal trends.' : 'Equipment health will appear after enough comparable observations are available.'}</p>
        <div className="hero-actions"><button className="button hero-button" onClick={focal ? () => navigate('insights', focal.equipment_id) : onDemo}>
          {focal ? <TrendingUp size={17} /> : <Play size={16} />}{focal ? 'Investigate fault' : demo ? 'Change demo scenario' : 'Run guided demo'}
        </button>{focal&&<button className="button hero-secondary" onClick={()=>navigate('maintenance',focal.equipment_id)}>Review maintenance plan <ArrowUpRight size={16}/></button>}</div>
      </div>
      <div className="hero-art" aria-hidden="true" />
    </section>
    <div className="metrics">
      {metrics.map(({ title, value, detail, icon: Icon, mode, suffix },index) => <button type="button" className="metric selectable-surface" key={title}
        onClick={()=>navigate(index<2?'equipment':index===2?'insights':'maintenance',index>=2?focal?.equipment_id:undefined)}>
        <div className="metric-label"><span className={`metric-icon ${mode}`}><Icon size={18} /></span>{title}</div>
        <strong>{value}{suffix && <small>{suffix}</small>}</strong>
        <p>{detail}</p>
      </button>)}
    </div>
    <div className="overview-grid">
      <Card title="Equipment health" subtitle="Current condition by equipment group"
        action={<Select aria-label="Filter equipment group" value={group} onChange={e => setGroup(e.target.value)}>
          <option value="all">All groups</option>{groups.map(group => <option key={group}>{group}</option>)}
        </Select>}>
        <div className="table-wrap"><table className="equipment-table"><thead><tr><th scope="col">Equipment</th><th scope="col">Health</th><th scope="col">Condition</th><th scope="col">Priority</th><th scope="col">Risk window</th></tr></thead>
          <tbody>{groups.filter(g => group === 'all' || group === g).flatMap(g => [
            <tr className="section-row" key={g}><th colSpan={5}>{g}</th></tr>,
            ...catalog.filter(a => a.group === g).map(asset => {
              const d = assets.find(d => d.equipment_id === asset.id)
              return <tr className="selectable-row" key={asset.id} onClick={e=>{if(!(e.target as HTMLElement).closest('button'))navigate('equipment',asset.id)}}>
                <th scope="row"><button className="asset-link" onClick={() => navigate('equipment', asset.id)}><AssetIcon id={asset.id} />
                  <span><strong>{asset.name}</strong><small>{asset.id}</small></span></button></th>
                <td><span className="mini-health"><strong title={d?.health_explanation}>{d?.health_score ?? 'Unscored'}</strong>{d?.health_score != null && <progress value={d.health_score} max={100} className={`health-${d.severity}`} />}</span></td>
                <td><Badge severity={d?.severity}>{d?.stage ?? human(d?.fault_category)}</Badge>
                  {d?.last_known_condition&&<small className="row-fault">Last known · {human(d.last_known_condition.stage)} · {d.last_known_condition.health_score??'—'}/100</small>}
                  {d && (severityOrder[d.severity] > 1 ? <small className="row-fault">{human(d.fault_category)}</small> :
                    d.operating_mode && <small className="row-fault">{d.operating_mode === 'normal' ? 'Running' : human(d.operating_mode)}</small>)}</td>
                <td>{priority(d?.severity ?? '')}</td><td className="risk-cell">{riskText(d?.risk_window)}</td>
              </tr>
            }),
          ])}</tbody></table></div>
      </Card>
      <div className="stack">
        <Card title="Maintenance priorities" subtitle="Ranked by risk, urgency and downstream impact" action={<span className="metric-icon amber"><AlertTriangle size={17} /></span>}>
          {rankedAssets.length ? <div className="watch-list">
            {rankedAssets.map(({d,task}) => <button className="watch-row" key={d.equipment_id} onClick={() => navigate('insights', d.equipment_id)}>
              <span className="rank-number">{String(task.rank).padStart(2,'0')}</span><div><strong>{d.equipment_name}</strong><small>{task.score}/100 priority · {human(task.role)}</small></div>
              <Badge severity={d.severity}>{priority(d.severity)}</Badge><ChevronRight size={16} />
            </button>)}
          </div> : <Empty title={scores.length ? 'No active warnings' : 'No warnings yet'}>{scores.length ? 'No equipment currently needs intervention.' : 'Analytical warnings will appear here when supported by telemetry.'}</Empty>}
          <button className="text-button card-link" onClick={() => navigate('insights')}>Open AI insights <ArrowUpRight size={16} /></button>
        </Card>
        {focal&&<UpcomingWindow diagnosis={focal} args={args} revision={revision} navigate={navigate}/>}
        <Card title="Data status" subtitle="Source and latest analysis">
          <dl className="status-list"><div><dt><span className="signal-dot" /> Data source</dt><dd>{demo ? 'Synthetic demo' : snapshot.observation_provenance === 'synthetic' ? 'Synthetic live' : 'Reported · unverified'}</dd></div>
            <div><dt><Clock3 size={15} /> Last analysis</dt><dd>{date(snapshot.as_of)} MYT</dd></div></dl>
        </Card>
      </div>
    </div>
    <Card title="Recent meaningful alerts" subtitle="Evidence-driven changes and early warnings">
      {notices.length?<div className="alert-stream">{notices.slice(0,3).map(note=><button key={note.notification_id} onClick={()=>navigate('insights',note.equipment_id,{incidentId:note.incident_id})}><Badge severity={note.urgency}>{priority(note.urgency)}</Badge> <strong>{note.equipment_name}</strong><p>{note.summary}</p><small>{date(note.timestamp)} MYT · {note.reasons.map(human).join(', ')}</small></button>)}</div>:<Empty title="No recent alerts">New symptoms and risk changes will appear as the engine detects them.</Empty>}
    </Card>
  </>
}

function UpcomingWindow({diagnosis:d,args,revision,navigate}:{diagnosis:Diagnostic;args:Record<string,string|undefined>;revision:number;navigate:Navigate}) {
  const plan=useApi<Schedule>(base+'/maintenance-windows/'+d.equipment_id+query({...args,duration:90}),revision,d.equipment_id+':'+(args.run_id??args.source??'synthetic'))
  const window=plan.data?.windows[0]
  return <Card title="Next maintenance opportunity" subtitle={d.equipment_name}>
    <dl className="status-list"><div><dt>Approved plan</dt><dd>{d.maintenance?.planned_at?date(d.maintenance.planned_at)+' MYT':'No approved plan'}</dd></div><div><dt>Proposed window</dt><dd>{window?date(window.start)+' MYT':plan.pending?'Checking windows…':plan.error?'Window lookup unavailable':'No suitable window before deadline'}</dd></div>{window&&<div><dt>Expected load</dt><dd>{window.load_period} · {rounded(window.expected_demand_percent)}%</dd></div>}</dl>
    <button className="text-button card-link" onClick={()=>navigate('maintenance',d.equipment_id)}>Review duration & approve <ArrowUpRight size={16}/></button>
  </Card>
}

export function EquipmentPicker({ catalog, asset, onChange }: { catalog: Asset[]; asset: string; onChange: (asset: string) => void }) {
  return <Select aria-label="Select equipment" value={asset} onChange={e => onChange(e.target.value)}>
    {groups.map(group => <optgroup key={group} label={group}>{catalog.filter(item => item.group === group).map(item =>
      <option key={item.id} value={item.id}>{item.name} · {item.id}</option>)}</optgroup>)}
  </Select>
}

export function Trend({ rows, unit, gaps=[] }: { rows: Monitoring['points']; unit: string; gaps?:MonitoringDetails['gaps'] }) {
  const chart = rows.map(point => ({ ...point, epoch: Date.parse(point.timestamp), observed: typeof point.observed === 'number' ? point.observed : null }))
  if (!chart.some(row => row.observed != null)) return <Empty title="No numeric trend">{unit === 'state' ? 'Status signals are shown in the measurements table.' : 'This signal has no valid readings in the selected time window.'}</Empty>
  return <div className="plot" role="img" aria-label={`Observed and expected measurement trend in ${unit}`}>
    <div className="legend"><span><i /> Observed readings</span><span><i /> Expected baseline</span><span className="muted">{unit} · MYT</span>{gaps.length>0&&<span>Shaded · telemetry interruption</span>}</div>
    <ResponsiveContainer width="100%" height={290} minWidth={0}>
      <LineChart data={chart} margin={{ top: 12, right: 20, left: 0, bottom: 6 }}>
        <CartesianGrid stroke="#e9eef2" vertical={false} />
        <XAxis dataKey="epoch" type="number" domain={['dataMin', 'dataMax']} tickFormatter={v => date(new Date(v).toISOString())} minTickGap={38}
          tick={{ fill: '#526579', fontSize: 11 }} tickLine={false} axisLine={false} />
        <YAxis tickFormatter={v => rounded(v, 2)} tick={{ fill: '#526579', fontSize: 11 }} tickLine={false} axisLine={false}
          domain={['auto', 'auto']} width={49} />
        {gaps.map(gap=><ReferenceArea key={gap.start_at} x1={Date.parse(gap.start_at)} x2={Date.parse(gap.resumed_at)} fill="#d1d9e0" fillOpacity={.5}/>)}
        <Tooltip labelFormatter={value => date(new Date(Number(value)).toISOString())} formatter={(value, name) => [typeof value === 'number' ? `${rounded(value, 3)} ${unit}` : value, name]} />
        <Line type="linear" dataKey="expected" name="Expected" stroke="#8a9db1" strokeWidth={1.8} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
        <Line type="linear" dataKey="observed" name="Observed" stroke="var(--chart)" strokeWidth={2.6} dot={chart.length === 1} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  </div>
}

export const liveValue = (reading: string | number | null | undefined, unit = ''): ReactNode =>
  typeof reading === 'number' ? <>{rounded(reading, 3)} <span className="muted">{unit}</span></> : human(reading)

export function EquipmentView({ catalog, selected, diagnosis, args, revision, navigate }: {
  catalog: Asset[]; selected: string; diagnosis: Diagnostic; args: Record<string, string | undefined>; revision: number; navigate: Navigate
}) {
  const [readings, setReadings] = useState<Record<string,string>>({})
  const [hours, setHours] = useState(24)
  const [trendRefresh,setTrendRefresh]=useState(0)
  const equipment = catalog.find(asset => asset.id === selected)!
  const signals = equipment.components.flatMap(component => Object.entries(component.signals))
  const reading=readings[selected]||''
  const monitoring = useApi<MonitoringDetails>(`${base}/monitoring/${selected}${query({ ...args, signal: reading || undefined, hours, refresh:trendRefresh||undefined })}`, revision,
    selected+':'+(args.run_id??args.source??'synthetic'))
  const data = monitoring.data
  const abnormal=new Set(diagnosis.current_symptoms.map(item=>item.signal_id))
  const ordered=[...(data?.readings??[])].sort((a,b)=>Number(abnormal.has(b.id))-Number(abnormal.has(a.id)) || Number(b.expected!=null)-Number(a.expected!=null))
  const readingLink = (id: string) => setReadings(current=>({...current,[selected]:id}))
  return <>
    <Heading title="Equipment monitoring" description="Compare observed measurements with expected behaviour under similar conditions."
      action={<EquipmentPicker catalog={catalog} asset={selected} onChange={asset => navigate('equipment', asset)} />} />
    <section className="asset-banner"><AssetIcon id={selected} /><div><h2>{equipment.name}</h2><p>{equipment.id} · {equipment.group} · {human(diagnosis.operating_mode)}</p></div>
      <div className="asset-banner-stat"><small>Health score</small><strong title={diagnosis.health_explanation}>{diagnosis.health_score ?? 'Awaiting evidence'}{diagnosis.health_score!=null&&<span> / 100</span>}</strong></div>
      <Badge severity={diagnosis.severity}>{diagnosis.stage ?? human(diagnosis.fault_category)}</Badge>
      <button className="button secondary" onClick={() => navigate('insights', selected)}>View AI findings <ChevronRight size={16} /></button></section>
    <div className="reading-strip" aria-label="Priority live measurements">{ordered.slice(0,4).map(item=><button className={'reading-tile'+(abnormal.has(item.id)?' abnormal':'')} key={item.id} onClick={()=>readingLink(item.id)} aria-pressed={data?.signal===item.id}><small>{human(item.id)}</small><strong>{item.observed==null?'Unavailable':liveValue(item.observed,item.unit)}</strong><em>{abnormal.has(item.id)?'Abnormal symptom':item.expected==null?'Baseline unavailable':'Expected '+rounded(item.expected,2)+' '+item.unit}</em></button>)}</div>
    <div className="overview-grid monitoring-grid">
      <Card className="monitor-chart" title="Measurement trend" subtitle={data?.last_updated ? `Last sample ${date(data.last_updated)} MYT` : 'Waiting for a sample'} action={<div className="controls">
        <button type="button" className="button secondary" aria-label="Refresh measurement trend" title="Reload this trend without resetting selections" disabled={monitoring.pending} onClick={()=>setTrendRefresh(n=>n+1)}><RefreshCw size={16}/> Refresh</button>
        <Select aria-label="Signal" value={reading || data?.signal || ''} onChange={e => readingLink(e.target.value)}>
          <option value="" disabled>Select a signal</option>{signals.map(([id, unit]) => <option key={id} value={id}>{human(id)} · {unit}</option>)}
        </Select>
        <Select aria-label="Time range" value={hours} onChange={e => setHours(Number(e.target.value))}>
          <option value="6">6 hours</option><option value="24">24 hours</option><option value="72">72 hours</option>
        </Select>
      </div>}>
        <div className="chart-region" aria-busy={monitoring.pending}>
          {data?<Trend rows={data.points} unit={data.chart_unit} gaps={data.gaps}/>:<div className="loading">Loading trend…</div>}
        </div>
        <p className="request-state" role="status">{monitoring.error?monitoring.error:monitoring.pending?'Updating selected signal…':
          data?`${human(data.signal)} · ${data.series_basis}. ${data.sampling_policy}.`:'Waiting for telemetry'}</p>
        {!!data?.gaps.length&&<details className="disclosure"><summary>{data.gaps.length} telemetry interruption(s)</summary><ul className="detail-body">{data.gaps.map(gap=><li key={gap.start_at}>{date(gap.start_at)} to {date(gap.resumed_at)} MYT</li>)}</ul></details>}
      </Card>
      <Card title="Operating context" subtitle="At the latest observation">
        {Object.keys(data?.context ?? {}).length ? <dl className="status-list">
          {Object.entries(data!.context).map(([key, value]) => <div key={key}><dt>{human(key.replace('_percent', '').replace('_c', ''))}</dt>
            <dd>{typeof value === 'number' ? `${rounded(value)}${key.endsWith('_percent') ? '%' : key.endsWith('_c') ? ' °C' : ''}` : human(value)}</dd></div>)}
        </dl> : <Empty title="Context unavailable">Context is included when the current observation carries it.</Empty>}
      </Card>
    </div>
    <Card title="Signal measurements" subtitle={data?.last_updated?`All values from ${date(data.last_updated)} MYT. Select a row to inspect its trend.`:'Waiting for equipment measurements'}
      action={<Term title="An expected baseline estimates a normal reading for the observed operating conditions.">Expected baseline</Term>}>
      <div className="table-wrap"><table><thead><tr><th scope="col">Signal</th><th scope="col">Observed</th><th scope="col">Expected</th><th scope="col">Deviation</th><th scope="col">Data quality</th></tr></thead>
        <tbody>{ordered.map(item => {
          const quality = Object.entries(diagnosis.data_quality).filter(([name, list]) => name !== 'missing_context' && list.includes(item.id)).map(([name]) => human(name))
          return <tr className={`selectable-row ${data?.signal===item.id?'is-selected':''}`} key={item.id} onClick={e=>{if(!(e.target as HTMLElement).closest('button'))readingLink(item.id)}}><th scope="row"><button className="text-button" aria-pressed={data?.signal===item.id} onClick={() => readingLink(item.id)}>{human(item.id)}</button></th>
            <td>{item.observed==null?<span className="muted">{item.observed_reason??'Measurement unavailable'}</span>:liveValue(item.observed, item.unit)}</td>
            <td>{item.expected==null?<span className="muted">{item.baseline_reason??'Baseline awaiting analysis'}</span>:<>{liveValue(item.expected, item.unit)}<small className="row-fault">± {rounded(item.band,3)} {item.unit}</small></>}</td>
            <td>{item.deviation == null ? <span className="muted">{item.expected==null?'No comparable baseline':'Reading unavailable'}</span> : <>{item.deviation > 0 ? '+' : ''}{liveValue(item.deviation, item.unit)}</>}</td>
            <td>{quality.length ? <Badge severity="warning">{quality.join(', ')}</Badge> : item.observed == null ? 'Unavailable' : 'Available'}</td></tr>
        })}</tbody></table></div>
      {!data?.readings.length && <Empty title="No readings in this period" />}
      {diagnosis.fault_category === 'connectivity_interruption' && <Hint alert>Last available readings are historical. {diagnosis.recommended_intervention}</Hint>}
    </Card>
    <Card title="Maintenance history" subtitle="Recorded service context for this equipment">
      {data?.maintenance_history.length?<div className="table-wrap"><table><thead><tr><th>Performed (MYT)</th><th>Work recorded</th><th>Provenance</th></tr></thead><tbody>{data.maintenance_history.map((record,index)=><tr key={index}><td>{date(record.performed_at)}</td><td>{record.action}</td><td>{human(record.provenance)}</td></tr>)}</tbody></table></div>:
        <Empty title={monitoring.pending?'Loading maintenance records':'No maintenance records'}>Service history appears when it is recorded for the selected equipment and source.</Empty>}
    </Card>
  </>
}
