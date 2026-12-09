import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, CalendarCheck, CalendarClock, CheckCircle2, ChevronRight, Clock3, Leaf, ListChecks, Wrench, Zap } from 'lucide-react'
import { type Analysis, type Asset, type Diagnostic, type Notice, type Recovery, type Schedule, type Window, base, date, human, priority, query, riskText, rounded, send, time, useApi } from './api'
import { EquipmentPicker, type Navigate } from './PlantViews'
import { Badge, Card, Empty, Heading, Hint, Term } from './ui'

type Args = Record<string, string | undefined>
const formTime = (value: string) => new Date(Date.parse(value) + 8 * 3600000).toISOString().slice(0, 16)

export function Maintenance({ catalog, snapshot, selected, args, revision, demo, notices, refresh, navigate, initialTab='plan' }: {
  catalog: Asset[]; snapshot: Analysis; selected: string; args: Args; revision: number; demo: boolean;
  notices: Notice[]; refresh: () => void; navigate: Navigate;initialTab?:string
}) {
  const [tab, setTab] = useState(initialTab)
  useEffect(()=>setTab(initialTab),[initialTab])
  const d = snapshot.equipment.find(item => item.equipment_id === selected)!
  return <>
    <Heading title="Maintenance & scheduling" description="Compare interventions, check low-demand windows and verify completed work."
      action={<EquipmentPicker catalog={catalog} asset={selected} onChange={id => navigate('maintenance', id)} />} />
    <div className="tabs" role="tablist" aria-label="Maintenance workflow">
      <button role="tab" aria-selected={tab === 'plan'} onClick={() => setTab('plan')}><CalendarClock size={17} /> Plan intervention</button>
      <button role="tab" aria-selected={tab === 'priority'} onClick={() => setTab('priority')}><ListChecks size={17} /> Priority changes</button>
      <button role="tab" aria-selected={tab === 'verify'} onClick={() => setTab('verify')}><CheckCircle2 size={17} /> Recovery verification</button>
    </div>
    {tab === 'plan' ? <Plan key={selected} diagnosis={d} args={args} revision={revision} demo={demo} refresh={refresh} /> :
      tab === 'priority' ? <PriorityChanges snapshot={snapshot} notices={notices} args={args} revision={revision} navigate={navigate} /> :
        <RecoveryView key={selected} selected={selected} args={args} revision={revision} demo={demo} refresh={refresh} navigate={navigate} />}
  </>
}

function Plan({ diagnosis: d, args, revision, demo, refresh }: {
  diagnosis: Diagnostic; args: Args; revision: number; demo: boolean; refresh: () => void
}) {
  const onlyInvestigate = d.stage == null || d.stage === 'Healthy'
  const alternatives = [
    { name: onlyInvestigate ? 'Condition check' : 'Targeted intervention', duration: 90,
      action: d.recommended_intervention ?? 'Review baseline trends and verify the condition on site.',
      impact: d.operational_consequence ?? 'Coordinate access around normal equipment service.' },
    { name: 'Independent verification', duration: 30,
      action: d.severity === 'critical' ? 'Verify the alarm alongside the immediate site response.' :
        'Take an independent reading and review equipment operation under comparable load.',
      impact: 'A shorter check can confirm the evidence before more disruptive work.' },
  ]
  const [selected, setSelected] = useState(0)
  const [start, setStart] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const option = alternatives[selected]
  const planning = useApi<Schedule>(`${base}/maintenance-windows/${d.equipment_id}${query({ ...args, duration: option.duration })}`, revision)
  const schedule = planning.data
  const useWindow = (window: Window) => { setStart(formTime(window.start)); setMessage(''); setError('') }
  const save = async (event: FormEvent) => {
    event.preventDefault()
    setMessage(''); setError(''); setSaving(true)
    try {
      const result = demo ? await send<{schedule_unsuitable:boolean}>(base+'/demo/runs/'+args.run_id+'/actions','POST',
        {equipment_id:d.equipment_id,kind:'schedule',at:args.at,planned_at:`${start}:00+08:00`,duration_minutes:option.duration,approved:true}) :
        await send<{ schedule_unsuitable: boolean }>(`${base}/maintenance-plans/${d.equipment_id}${query({ source: args.source })}`, 'PUT',
          { planned_at: `${start}:00+08:00`, duration_minutes: option.duration })
      setMessage(result.schedule_unsuitable ? 'Plan saved. This date needs review against the intervention deadline.' : 'Maintenance plan saved.')
      refresh()
    } catch (cause) { setError((cause as Error).message) } finally { setSaving(false) }
  }
  return <>
    <div className="overview-grid">
      <Card title="Compare interventions" subtitle={d.equipment_name} action={<Badge severity={d.severity}>{priority(d.severity)}</Badge>}>
        <div className="option-list" role="group" aria-label="Intervention">
          {alternatives.map((item, i) => <button className={`option ${selected === i ? 'chosen' : ''}`} key={item.name} aria-pressed={selected === i} onClick={() => { setSelected(i); setStart(''); setMessage('') }}>
            <span className="radio-mark" /><span><strong>{item.name}</strong><p>{item.action}</p><small>{item.impact}</small></span>
            <span className="option-meta"><span className="neutral-tag"><Clock3 size={14} /> {item.duration} min</span>
              <small>{priority(d.severity)}{i === 1 && d.severity === 'critical' ? ' · parallel check' : ''}</small></span>
          </button>)}
        </div>
        <Hint>Durations are planning allowances. Repair costs require a site estimate.</Hint>
      </Card>
      <Card title="Current plan" subtitle={d.equipment_id} action={<CalendarCheck className="muted" size={20} />}>
        <dl className="status-list"><div><dt>Scheduled start</dt><dd>{date(d.maintenance?.planned_at)}</dd></div>
          <div><dt>Planned duration</dt><dd>{d.maintenance?.planned_duration_minutes ? `${d.maintenance.planned_duration_minutes} min` : '—'}</dd></div>
          <div><dt>Intervention deadline</dt><dd>{date(d.intervention_deadline)}</dd></div>
          <div><dt>Standby equipment</dt><dd>{schedule ? 'None registered' : '—'}</dd></div></dl>
        {d.maintenance?.schedule_unsuitable && <Hint alert>Review this plan against the latest risk and intervention deadline.</Hint>}
        {schedule && <p className="details-block muted">{schedule.redundancy}</p>}
      </Card>
    </div>
    <Card title="Recommended maintenance windows" subtitle="Times shown in Malaysia Time (MYT)">
      {planning.error ? <Empty title="Windows unavailable" error>{planning.error}</Empty> :
        schedule?.windows.length ? <div className="table-wrap"><table><thead><tr><th>Start</th><th>Finish</th><th>Load period</th>
          <th><Term title="Median historical cooling demand for comparable hours.">Expected cooling demand</Term></th><th>Plan</th></tr></thead>
          <tbody>{schedule.windows.map(window => <tr key={window.start}><td>{date(window.start)}</td><td>{date(window.end)}</td>
            <td><Badge severity={window.load_period === 'Off-peak' ? 'normal' : 'warning'}>{window.load_period}</Badge></td>
            <td>{rounded(window.expected_demand_percent)}%</td>
            <td><button className="text-button" onClick={() => useWindow(window)}>Use this window</button></td></tr>)}</tbody></table></div> :
          schedule ? <Empty title="No window fits before the deadline">{d.recommended_intervention ?? 'Review the duration or assess alternative operational arrangements.'}</Empty> :
            <div className="loading">Finding windows…</div>}
      {demo && <Hint>Approving this window records a simulated plan in the isolated presenter session.</Hint>}
        <form className="compact-form" onSubmit={save}>
          <label>Planned start (MYT)<input aria-label="Planned start (MYT)" type="datetime-local" required value={start} onChange={e => setStart(e.target.value)} /></label>
          <button type="submit" className="button primary" disabled={saving || !start}><CalendarCheck size={17} /> {saving ? 'Saving…' : 'Approve & save plan'}</button>
          {message && <p role="status">{message}</p>}{error && <p role="alert" className="form-error">{error}</p>}
        </form>
    </Card>
  </>
}

function ScheduleReview({ diagnosis: d, args, revision }: { diagnosis: Diagnostic; args: Args; revision: number }) {
  const needsReview = Boolean(d.maintenance?.schedule_unsuitable || (d.intervention_deadline && !d.maintenance?.planned_at))
  const plan = useApi<Schedule>(needsReview ? `${base}/maintenance-windows/${d.equipment_id}${query({
    ...args, duration: d.maintenance?.planned_duration_minutes ?? 90,
  })}` : '', revision)
  if (!needsReview) return <>{d.maintenance?.planned_at ? date(d.maintenance.planned_at) : 'No change proposed'}</>
  const proposal = plan.data?.windows[0]
  return <span className="stacked-cell">
    {d.maintenance?.planned_at && <small>Previous · {date(d.maintenance.planned_at)}</small>}
    <strong>{proposal ? `Proposed · ${date(proposal.start)}` : `Review by ${date(d.intervention_deadline)}`}</strong>
    {proposal ? <small>{proposal.load_period} · {rounded(proposal.expected_demand_percent)}% demand</small> :
      plan.data && <small>No matching window before deadline</small>}
  </span>
}

function PriorityChanges({ snapshot, notices, args, revision, navigate }: {
  snapshot: Analysis; notices: Notice[]; args: Args; revision: number; navigate: Navigate
}) {
  return <Card title="Reprioritisation across the plant" subtitle="Recent notification changes alongside the current analysis">
    <div className="table-wrap"><table><thead><tr><th>Equipment</th><th>Previous → current</th><th>Risk window</th><th>Schedule review</th><th>Reason</th></tr></thead>
      <tbody>{snapshot.equipment.map(d => {
        const events = notices.filter(note => note.equipment_id === d.equipment_id)
        const update = events[0]
        const previous = update?.previous_urgency ?? events[1]?.urgency
        const previousRisk = update?.previous_risk_window ?? events[1]?.risk_window
        return <tr key={d.equipment_id}><th scope="row"><button className="text-button" onClick={() => navigate('insights', d.equipment_id)}>{d.equipment_name}</button></th>
          <td><span className="priority-change">{previous ? priority(previous) : '—'}<ArrowRight size={13} /><Badge severity={d.severity}>{priority(d.severity)}</Badge></span></td>
          <td><span className="stacked-cell">{previousRisk && <small>Previous · {riskText(previousRisk)}</small>}{riskText(d.risk_window)}</span></td>
          <td><ScheduleReview diagnosis={d} args={args} revision={revision} /></td>
          <td>{update?.reasons.map(human).join(', ') ?? 'No recorded escalation'}</td></tr>
      })}</tbody></table></div>
  </Card>
}

function recoveryLabel(status?: string) {
  return ({ no_completion: 'No completed maintenance', awaiting_comparable_data: 'Waiting for comparable observations',
    persistent_abnormalities: 'Abnormalities persist', within_expected_bands: 'Within expected operating bands' } as Record<string, string>)[status ?? ''] ?? 'Checking recovery'
}

function RecoveryView({ selected, args, revision, demo, refresh, navigate }: {
  selected: string; args: Args; revision: number; demo: boolean; refresh: () => void; navigate: Navigate
}) {
  const recovery = useApi<Recovery>(`${base}/recovery/${selected}${query(args)}`, revision)
  const result = recovery.data
  const [action, setAction] = useState('')
  const [when, setWhen] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [approved,setApproved]=useState(false)
  const record = async (event: FormEvent) => {
    event.preventDefault()
    setStatus(''); setError(''); setSending(true)
    try {
      if(demo) {
        await send(base+'/demo/runs/'+args.run_id+'/actions','POST',
          {equipment_id:selected,kind:'completion',at:args.at,approved,findings:action})
      }else await send(`${base}/completed-maintenance/${selected}${query({ source: args.source })}`, 'POST',
          { action, performed_at: when ? `${when}:00+08:00` : new Date().toISOString() })
      setStatus('Maintenance recorded. Recovery is checked against subsequent comparable readings.')
      setAction(''); setWhen(''); refresh()
    } catch (cause) { setError((cause as Error).message) } finally { setSending(false) }
  }
  return <div className="overview-grid">
    <Card title="Before and after service" subtitle="Measurements matched by ambient conditions, occupancy, cooling demand and operating mode">
      {recovery.error ? <Empty title="Recovery comparison unavailable" error>{recovery.error}</Empty> : <>
        <div className="card-actions"><Badge severity={result?.status === 'persistent_abnormalities' ? 'warning' : result?.status === 'within_expected_bands' ? 'normal' : 'unknown'}>{recoveryLabel(result?.status)}</Badge>
          {result?.pair_count ? <span className="muted">{result.pair_count} matched pairs</span> : null}</div>
        {result?.record && <p className="details-block">{result.record.action} · {date(result.record.performed_at)} MYT</p>}
        {result?.measurements.length ? <div className="table-wrap"><table><thead><tr><th>Measurement</th><th>Before</th><th>After</th><th>Valid pairs</th></tr></thead>
          <tbody>{result.measurements.map(item => <tr key={item.signal_id}><th scope="row">{human(item.signal_id)}</th><td>{rounded(item.before, 3)} {item.unit}</td>
            <td>{rounded(item.after, 3)} {item.unit}</td><td>{item.pairs}</td></tr>)}</tbody></table></div> :
          <Empty title={result?.record ? 'Comparison pending' : 'No service comparison yet'}>{result?.record ? 'At least three comparable pairs are needed.' : 'Record a service or play past a maintenance event in Demo Mode.'}</Empty>}
        {result?.status === 'persistent_abnormalities' && <button className="text-button card-link" onClick={() => navigate('insights', selected)}>Return to diagnosis <ChevronRight size={17} /></button>}
      </>}
    </Card>
    <Card title="Record completed maintenance" action={<Wrench className="muted" size={20} />}>
      {demo && <Hint>Completion is recorded at the current simulated equipment time. Advance playback to obtain subsequent recovery observations.</Hint>}
        <form className="record-form" onSubmit={record}><label>Work completed<textarea required minLength={4} maxLength={300} value={action} onChange={e => setAction(e.target.value)} placeholder="Describe the work performed" /></label>
          {!demo&&<label>Completion time (MYT)<input type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} /><small>Leave blank to record completion now.</small></label>}
          {demo&&<label><span><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}/> Approve simulated maintenance completion</span></label>}
          <button className="button primary" type="submit" disabled={sending || action.trim().length < 4 || (demo&&!approved)}>{sending ? 'Recording…' : demo?'Record simulated completion':'Record maintenance'}</button>
          {error && <p className="form-error" role="alert">{error}</p>}{status && <p role="status">{status}</p>}
        </form>
    </Card>
  </div>
}

export function Impact({ catalog, selected, diagnosis, args, revision, navigate }: {
  catalog: Asset[]; selected: string; diagnosis: Diagnostic; args: Args; revision: number; navigate: Navigate
}) {
  const data = useApi<Recovery>(`${base}/recovery/${selected}${query(args)}`, revision)
  const benefits = useApi<{benefits:{early_detection_lead_times:{equipment_id:string;hours:number;basis:string}[]};preventive_measures:{equipment_id:string;finding:string;recommendation:string}[]}>(base+'/solutions'+query(args),revision)
  const [tariff, setTariff] = useState('')
  const result = data.data
  const energy = result?.energy_change_kwh ?? null
  const rate = tariff.trim() && Number(tariff) >= 0 ? Number(tariff) : null
  const power = result?.measurements.find(item => item.signal_id === 'power_draw')
  return <>
    <Heading title="Impact & sustainability" description="Compare energy use after maintenance and plan future prevention."
      action={<EquipmentPicker catalog={catalog} asset={selected} onChange={id => navigate('impact', id)} />} />
    <div className="overview-grid">
      <Card title="Estimated energy impact" subtitle={diagnosis.equipment_name} action={<span className="metric-icon mint"><Leaf size={19} /></span>}>
        {data.error && <Empty title="Energy comparison unavailable" error>{data.error}</Empty>}
        <div className="forecast-metrics">
          <div><small>Energy {energy != null && energy < 0 ? 'increase' : 'savings'}</small><strong>{energy == null ? '—' : `${rounded(Math.abs(energy), 3)} kWh`}</strong></div>
          <div><small>Matched observation time</small><strong>{result?.observed_hours == null ? '—' : `${rounded(result.observed_hours, 3)} h`}</strong></div>
          <div><small>Estimated cost {energy != null && energy < 0 ? 'increase' : 'savings'}</small><strong>{energy != null && rate != null ? `RM ${rounded(Math.abs(energy) * rate, 2)}` : '—'}</strong></div>
        </div>
        <div className="compact-form"><label>Electricity tariff (RM/kWh)<input type="number" min="0" step="0.001" value={tariff} onChange={e => setTariff(e.target.value)} placeholder="Enter site tariff" /></label></div>
        {power && <div className="power-comparison">{([['Before', power.before], ['After', power.after]] as const).map(([label, value]) =>
          <div key={label}><span>{label}</span><progress max={Math.max(power.before, power.after, 1)} value={value} /><strong>{rounded(value, 2)} kW</strong></div>)}</div>}
        <Hint>{energy == null ? 'An estimate requires completed maintenance and comparable power measurements. Assets without power metering have no separate estimate.' :
          'The estimate applies to the matched observation intervals. Real savings require verified readings and your site tariff.'}</Hint>
      </Card>
      <Card title="Future prevention" subtitle={diagnosis.equipment_id} action={<span className="metric-icon blue"><Zap size={19} /></span>}>
        <div className="answer-grid single">
          <div><small>Practical benefit</small><p>{diagnosis.operational_consequence ? `Addressing the condition can help reduce exposure to this consequence: ${diagnosis.operational_consequence.toLowerCase()}` : 'Matched post-service checks help show whether equipment is operating inside its expected ranges.'}</p></div>
          <div><small>Preventive action</small><p>{diagnosis.recommended_intervention ?? 'Review trends at comparable operating loads and recheck after changes to the equipment.'}</p></div>
          {result?.record && <div><small>Latest service</small><p>{result.record.action} · {date(result.record.performed_at)} MYT</p></div>}
        </div>
        <button className="text-button card-link" onClick={() => navigate('maintenance', selected)}>Review maintenance workflow <ChevronRight size={16} /></button>
      </Card>
    </div>
    <Card title="Detection & prevention evidence" subtitle={args.run_id?'Simulated outcomes':'Current observation evidence'}>
      <div className="forecast-metrics"><div><small>Early detection lead time</small><strong>{benefits.data?.benefits.early_detection_lead_times.find(t=>t.equipment_id===selected)?.hours??'—'} h</strong><p>To observed screening-threshold crossing</p></div>
        <div><small>False-alarm reduction</small><strong>Not established</strong><p>Requires a labelled evaluation set</p></div>
        <div><small>Avoided downtime</small><strong>Not established</strong><p>Requires an observed counterfactual</p></div></div>
      {benefits.data?.preventive_measures.filter(p=>p.equipment_id===selected).map((p,i)=><div className="details-block" key={i}><strong>{p.finding}</strong><p>{p.recommendation}</p></div>)}
    </Card>
  </>
}
