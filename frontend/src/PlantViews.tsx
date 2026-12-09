import { useState, type ReactNode } from 'react'
import { Activity, AlertTriangle, ArrowUpRight, CalendarClock, ChevronRight, Clock3, Gauge, Layers3, Play, TrendingUp } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { type Analysis, type Asset, type Diagnostic, type Monitoring, type Page, date, groups, human, priority, query, riskText, rounded, severityOrder, time, useApi, base } from './api'
import { AssetIcon, Badge, Card, Empty, Heading, Hint, Select, Term } from './ui'

export type Navigate = (page: Page, asset?: string) => void

export function Overview({ catalog, snapshot, demo, onDemo, navigate }: {
  catalog: Asset[]; snapshot: Analysis; demo: boolean; onDemo: () => void; navigate: Navigate
}) {
  const [group, setGroup] = useState('all')
  const assets = snapshot.equipment
  const anomalies = [...assets].filter(d => severityOrder[d.severity] >= 2)
    .sort((a, b) => severityOrder[b.severity] - severityOrder[a.severity] || (a.health_score ?? 100) - (b.health_score ?? 100))
  const focal = anomalies[0]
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
        <button className="button hero-button" onClick={focal ? () => navigate('insights', focal.equipment_id) : onDemo}>
          {focal ? <TrendingUp size={17} /> : <Play size={16} />}{focal ? 'Review AI findings' : demo ? 'Change demo scenario' : 'Run guided demo'}
        </button>
      </div>
      <div className="hero-art" aria-hidden="true" />
    </section>
    <div className="metrics">
      {metrics.map(({ title, value, detail, icon: Icon, mode, suffix }) => <article className="metric" key={title}>
        <div className="metric-label"><span className={`metric-icon ${mode}`}><Icon size={18} /></span>{title}</div>
        <strong>{value}{suffix && <small>{suffix}</small>}</strong>
        <p>{detail}</p>
      </article>)}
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
              return <tr key={asset.id}>
                <th scope="row"><button className="asset-link" onClick={() => navigate('equipment', asset.id)}><AssetIcon id={asset.id} />
                  <span><strong>{asset.name}</strong><small>{asset.id}</small></span></button></th>
                <td><span className="mini-health"><strong>{d?.health_score ?? '—'}</strong>{d?.health_score != null && <progress value={d.health_score} max={100} className={`health-${d.severity}`} />}</span></td>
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
        <Card title="Priority watch" subtitle="Equipment that needs attention" action={<span className="metric-icon amber"><AlertTriangle size={17} /></span>}>
          {anomalies.length ? <div className="watch-list">
            {anomalies.slice(0, 4).map(d => <button className="watch-row" key={d.equipment_id} onClick={() => navigate('insights', d.equipment_id)}>
              <div><strong>{d.equipment_name}</strong><small>{human(d.fault_category)}</small></div>
              <Badge severity={d.severity}>{priority(d.severity)}</Badge><ChevronRight size={16} />
            </button>)}
          </div> : <Empty title={scores.length ? 'No active warnings' : 'No warnings yet'}>{scores.length ? 'No equipment currently needs intervention.' : 'Analytical warnings will appear here when supported by telemetry.'}</Empty>}
          <button className="text-button card-link" onClick={() => navigate('insights')}>Open AI insights <ArrowUpRight size={16} /></button>
        </Card>
        <Card title="Data status" subtitle="Source and latest analysis">
          <dl className="status-list"><div><dt><span className="signal-dot" /> Data source</dt><dd>{demo ? 'Synthetic demo' : snapshot.observation_provenance === 'synthetic' ? 'Synthetic live' : 'Reported · unverified'}</dd></div>
            <div><dt><Clock3 size={15} /> Last analysis</dt><dd>{date(snapshot.as_of)} MYT</dd></div></dl>
        </Card>
      </div>
    </div>
  </>
}

export function EquipmentPicker({ catalog, asset, onChange }: { catalog: Asset[]; asset: string; onChange: (asset: string) => void }) {
  return <Select aria-label="Select equipment" value={asset} onChange={e => onChange(e.target.value)}>
    {groups.map(group => <optgroup key={group} label={group}>{catalog.filter(item => item.group === group).map(item =>
      <option key={item.id} value={item.id}>{item.name} · {item.id}</option>)}</optgroup>)}
  </Select>
}

export function Trend({ rows, unit }: { rows: Monitoring['points']; unit: string }) {
  const chart = rows.map(point => ({ ...point, epoch: Date.parse(point.timestamp), observed: typeof point.observed === 'number' ? point.observed : null }))
  if (!chart.some(row => row.observed != null)) return <Empty title="No numeric trend">{unit === 'state' ? 'Status signals are shown in the measurements table.' : 'This signal has no valid readings in the selected time window.'}</Empty>
  return <div className="plot" role="img" aria-label={`Observed and expected measurement trend in ${unit}`}>
    <div className="legend"><span><i /> Observed</span><span><i /> Expected baseline</span><span className="muted">{unit}</span></div>
    <ResponsiveContainer width="100%" height={290} minWidth={0}>
      <LineChart data={chart} margin={{ top: 12, right: 20, left: 0, bottom: 6 }}>
        <CartesianGrid stroke="#e9eef2" vertical={false} />
        <XAxis dataKey="epoch" type="number" domain={['dataMin', 'dataMax']} tickFormatter={v => date(new Date(v).toISOString())} minTickGap={38}
          tick={{ fill: '#526579', fontSize: 11 }} tickLine={false} axisLine={false} />
        <YAxis tickFormatter={v => rounded(v, 2)} tick={{ fill: '#526579', fontSize: 11 }} tickLine={false} axisLine={false}
          domain={['auto', 'auto']} width={49} />
        <Tooltip labelFormatter={value => date(new Date(Number(value)).toISOString())} formatter={(value, name) => [typeof value === 'number' ? `${rounded(value, 3)} ${unit}` : value, name]} />
        <Line type="linear" dataKey="expected" name="Expected" stroke="#8a9db1" strokeWidth={1.8} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
        <Line type="linear" dataKey="observed" name="Observed" stroke="#007c72" strokeWidth={2.6} dot={chart.length === 1} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  </div>
}

export const liveValue = (reading: string | number | null | undefined, unit = ''): ReactNode =>
  typeof reading === 'number' ? <>{rounded(reading, 3)} <span className="muted">{unit}</span></> : human(reading)

export function EquipmentView({ catalog, selected, diagnosis, args, revision, navigate }: {
  catalog: Asset[]; selected: string; diagnosis: Diagnostic; args: Record<string, string | undefined>; revision: number; navigate: Navigate
}) {
  const [reading, setReading] = useState('')
  const [hours, setHours] = useState(24)
  const equipment = catalog.find(asset => asset.id === selected)!
  const signals = equipment.components.flatMap(component => Object.entries(component.signals))
  const monitoring = useApi<Monitoring>(`${base}/monitoring/${selected}${query({ ...args, signal: reading || undefined, hours })}`, revision)
  const data = monitoring.data
  const readingLink = (id: string) => setReading(id)
  return <>
    <Heading title="Equipment monitoring" description="Compare observed measurements with expected behaviour under similar conditions."
      action={<EquipmentPicker catalog={catalog} asset={selected} onChange={asset => navigate('equipment', asset)} />} />
    <section className="asset-banner"><AssetIcon id={selected} /><div><h2>{equipment.name}</h2><p>{equipment.id} · {equipment.group}</p></div>
      <div className="asset-banner-stat"><small>Health score</small><strong>{diagnosis.health_score ?? '—'}<span> / 100</span></strong></div>
      <Badge severity={diagnosis.severity}>{diagnosis.stage ?? human(diagnosis.fault_category)}</Badge>
      <button className="button secondary" onClick={() => navigate('insights', selected)}>View AI findings <ChevronRight size={16} /></button></section>
    <div className="overview-grid">
      <Card title="Measurement trend" subtitle={data?.last_updated ? `Last sample ${date(data.last_updated)} MYT` : undefined} action={<div className="controls">
        <Select aria-label="Signal" value={reading || data?.signal || ''} onChange={e => setReading(e.target.value)}>
          <option value="" disabled>Select a signal</option>{signals.map(([id, unit]) => <option key={id} value={id}>{human(id)} · {unit}</option>)}
        </Select>
        <Select aria-label="Time range" value={hours} onChange={e => setHours(Number(e.target.value))}>
          <option value="6">6 hours</option><option value="24">24 hours</option><option value="72">72 hours</option>
        </Select>
      </div>}>
        {monitoring.error ? <Empty title="Measurements unavailable" error>{monitoring.error}</Empty> : data ?
          <Trend rows={data.points} unit={data.unit} /> : <div className="loading">Loading trend…</div>}
      </Card>
      <Card title="Operating context" subtitle="At the latest observation">
        {Object.keys(data?.context ?? {}).length ? <dl className="status-list">
          {Object.entries(data!.context).map(([key, value]) => <div key={key}><dt>{human(key.replace('_percent', '').replace('_c', ''))}</dt>
            <dd>{typeof value === 'number' ? `${rounded(value)}${key.endsWith('_percent') ? '%' : key.endsWith('_c') ? ' °C' : ''}` : human(value)}</dd></div>)}
        </dl> : <Empty title="Context unavailable">Context is included when the current observation carries it.</Empty>}
      </Card>
    </div>
    <Card title="Signal measurements" subtitle="Select a signal to inspect its trend"
      action={<Term title="An expected baseline estimates a normal reading for the observed operating conditions.">Expected baseline</Term>}>
      <div className="table-wrap"><table><thead><tr><th scope="col">Signal</th><th scope="col">Observed</th><th scope="col">Expected</th><th scope="col">Deviation</th><th scope="col">Data quality</th></tr></thead>
        <tbody>{data?.readings.map(item => {
          const quality = Object.entries(diagnosis.data_quality).filter(([name, list]) => name !== 'missing_context' && list.includes(item.id)).map(([name]) => human(name))
          return <tr key={item.id}><th scope="row"><button className="text-button" onClick={() => readingLink(item.id)}>{human(item.id)}</button></th>
            <td>{liveValue(item.observed, item.unit)}</td><td>{liveValue(item.expected, item.unit)}</td>
            <td>{item.deviation == null ? '—' : <>{item.deviation > 0 ? '+' : ''}{liveValue(item.deviation, item.unit)}</>}</td>
            <td>{quality.length ? <Badge severity="warning">{quality.join(', ')}</Badge> : item.observed == null ? 'Unavailable' : 'Available'}</td></tr>
        })}</tbody></table></div>
      {!data?.readings.length && <Empty title="No readings in this period" />}
      {diagnosis.fault_category === 'connectivity_interruption' && <Hint alert>Last available readings are historical. {diagnosis.recommended_intervention}</Hint>}
    </Card>
  </>
}
