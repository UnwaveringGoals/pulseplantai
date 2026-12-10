import { useState } from 'react'
import { Activity, ArrowUpRight, Box, CalendarClock, ChevronRight, CircleHelp, GitBranch, ScanLine, TrendingUp, Wrench } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { type Analysis, type Asset, type Diagnostic, date, human, priority, riskText, rounded, severityOrder } from './api'
import { EquipmentPicker, type Navigate } from './PlantViews'
import { AssetIcon, Badge, Card, Empty, Heading, Hint, Select, Term } from './ui'
import { Plant3D } from './Plant3D'
import { QuickSolution, SolutionPanel, type Guide } from './Solutions'
import { deviation, elapsedSince, eventTitle } from './diagnosticPresentation'

export function Insights({ catalog, snapshot, selected, navigate, incidentId }: { catalog: Asset[]; snapshot: Analysis; selected: string; navigate: Navigate;incidentId?:string }) {
  const [tab, setTab] = useState('diagnosis')
  const d = snapshot.equipment.find(item => item.equipment_id === selected)!
  const incident = snapshot.incidents.find(item=>item.id===incidentId)??snapshot.incidents.find(item => item.equipment_ids.includes(selected))
  const units=Object.assign({},...catalog.find(asset=>asset.id===selected)!.components.map(component=>component.signals)) as Record<string,string>
  const chronological = [...(incident?.timeline ?? d.timeline)].sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp))
  const onset=chronological.find(event=>['abnormality_first_observed','loss_of_service_observed','telemetry_overdue','sensor_validation_failed'].includes(event.event))?.timestamp??incident?.first_abnormal_at??d.first_abnormal_at??undefined
  const suspectedOrigin=incident?.originating_equipment_id??d.originating_equipment_id
  const related = snapshot.dependency_relationships.filter(link => link.source === selected || link.target === selected)
  return <div className="diagnosis-view">
    <Heading title="AI insights" description="Understand abnormal symptoms, equipment dependencies and what may happen next."
      action={<EquipmentPicker catalog={catalog} asset={selected} onChange={id => navigate('insights', id)} />} />
    <div className="tabs" role="tablist" aria-label="Analysis view">
      <button role="tab" aria-selected={tab === 'diagnosis'} onClick={() => setTab('diagnosis')}><Activity size={17} /> Diagnosis & root cause</button>
      <button role="tab" aria-selected={tab === 'forecast'} onClick={() => setTab('forecast')}><TrendingUp size={17} /> Predictive intelligence</button>
    </div>
    {tab === 'diagnosis' ? <>
      <div className="overview-grid">
        <Card className="analysis-summary" title={d.equipment_name} subtitle={`${d.equipment_id} · ${human(d.fault_category)}`}
          action={<Badge severity={d.severity}>{d.stage ?? priority(d.severity)}</Badge>}>
          <div className="answer-grid">
            <div><small>What happened</small><strong>{d.explanation}</strong></div>
            <div><small>Why it happened · suspected origin</small><strong>{d.originating_equipment_id || 'No origin identified'}</strong>
              {d.component_id && <p>Suspected component {human(d.component_id.split('.')[1])}</p>}</div>
            <div><small>What may happen next</small><p>{d.operational_consequence ?? 'No operational consequence has been established.'}</p></div>
            <div><small>Recommended action</small><p>{d.recommended_intervention ?? 'Continue monitoring current operating conditions.'}</p></div>
            <div><small>Affected equipment</small><p>{d.affected_equipment_ids.length?d.affected_equipment_ids.join(', '):'No propagated abnormalities established'}</p></div>
            <div><small>Health assessment</small><p>{d.health_score==null?'Awaiting sufficient evidence':d.health_score+'/100'} · {d.health_explanation}</p></div>
          </div>
          <div className="card-actions"><button className="button secondary" onClick={()=>navigate('diagnostics',selected)}><Box size={16}/> Locate in 3D</button><button className="button secondary" onClick={() => navigate('equipment', selected)}>View live measurements</button>
            {severityOrder[d.severity] >= 2 && <button className="button primary" onClick={() => navigate('maintenance', selected)}><Wrench size={17} /> Maintenance options</button>}
          </div>
        </Card>
        <Card title="Related equipment" subtitle="Suspected propagation and plant dependencies" action={<GitBranch size={20} className="muted" />}>
          {incident?.dependency_evidence.length ? <div className="relationship-list">{incident.dependency_evidence.map(link =>
            <div key={`${link.source}-${link.target}`}><strong>{link.source} <ChevronRight size={16} /> {link.target}</strong><p>{link.evidence?.reason ?? human(link.kind)}</p></div>)}</div> :
            <Empty title="No propagated symptoms">Connected equipment is listed below.</Empty>}
          <div className="relationship-list compact">{related.map(link => {
            const target=link.source===selected?link.target:link.source
            return <div className="selectable-surface" key={`${link.source}-${link.target}`}><strong>{link.source} <ChevronRight size={15} /> {link.target}</strong><p>{human(link.kind)}</p>
              {catalog.some(asset=>asset.id===target)&&<button className="text-button surface-action" onClick={()=>navigate('insights',target)}>Inspect {target}</button>}</div>
          })}</div>
          <button className="text-button card-link" onClick={() => navigate('diagnostics', selected)}>Open diagnostics workspace <ArrowUpRight size={16} /></button>
        </Card>
      </div>
      <div className="overview-grid">
        <Card title="Diagnostic evidence" subtitle={`Evidence level · ${human(d.evidence_strength)}`} action={<Term title="Evidence level describes how consistently the measurements support this finding. Corroborated evidence means multiple signals support the same explanation; it does not confirm the physical cause.">Evidence level ⓘ</Term>}>
          {d.current_symptoms.length ? <div className="table-wrap"><table><thead><tr><th>Symptom</th><th>Observed</th><th>Expected</th><th><Term title="Absolute deviation is observed minus the context-aware expected reading, in the same unit. Status readings have no numeric deviation.">Deviation ⓘ</Term></th><th>First seen</th></tr></thead>
            <tbody>{d.current_symptoms.map((item, i) => <tr key={`${item.signal_id}-${i}`}><th scope="row">{human(item.signal_id)}</th><td>{typeof item.observed === 'number' ? rounded(item.observed, 3)+' '+units[item.signal_id] : human(item.observed)}</td>
              <td>{item.expected==null?'Direct evidence; baseline not applicable':rounded(item.expected, 3)+' '+units[item.signal_id]}</td><td>{deviation(item.observed,item.expected)==null?'Numeric comparison not available':<>{deviation(item.observed,item.expected)!>0?'+':''}{rounded(deviation(item.observed,item.expected),3)} {units[item.signal_id]==='%'?'percentage points':units[item.signal_id]??''}</>}</td><td>{item.first_seen_at?date(item.first_seen_at):'Timestamp unavailable'}</td></tr>)}</tbody></table></div> :
            <Empty title="No sustained equipment symptoms">{d.explanation}</Empty>}
          <details className="disclosure"><summary>Supporting and contradictory evidence</summary>
            <div className="detail-body"><ul>{d.supporting_evidence.map((item, i) => <li key={i}>
              {item.signal_id != null ? `${human(String(item.signal_id))}${item.observed != null ? ` · ${item.observed}` : ''}${item.reason ? ` · ${item.reason}` : ''}` : String(item.reason ?? (item.last_packet_at ? `Last packet ${date(String(item.last_packet_at))}` : 'Telemetry supports the finding.'))}
            </li>)}</ul>{d.contradictory_evidence.length ? <ul>{d.contradictory_evidence.map(text => <li key={text}>{text}</li>)}</ul> : <p>No contradictory evidence was identified from the current observations.</p>}</div>
          </details>
          {Object.values(d.data_quality).some(items=>items.length>0)&&<details className="disclosure"><summary>Measurement quality</summary><div className="detail-body">
            {Object.entries(d.data_quality).filter(([,items])=>items.length>0).map(([key,items])=><p key={key}>{human(key)} · {items.map(human).join(', ')}</p>)}
          </div></details>}
          <details className="disclosure"><summary>Alternative explanations</summary><div className="detail-body">
            {d.alternative_causes.length ? <ul>{d.alternative_causes.map(text => <li key={text}>{text}</li>)}</ul> : <p>No alternative is supported by the available evidence.</p>}
          </div></details>
        </Card>
        <Card title="Incident timeline" subtitle="First observations and symptom progression">
          <p className="details-block muted">Sequence and dependencies support a suspected origin; the earliest observation alone does not establish causation.</p>
          {chronological.length ? <ol className="timeline">{chronological.map((event, index) => <li key={index}><time>{date(event.timestamp)}</time>
            <strong>{eventTitle(event,human)}</strong><small>{elapsedSince(onset,event.timestamp)}</small><small>{event.equipment_id} · {suspectedOrigin===event.equipment_id?'Suspected originating equipment':suspectedOrigin&&(incident?.affected_equipment_ids.includes(event.equipment_id)||snapshot.equipment.find(d=>d.equipment_id===event.equipment_id)?.originating_equipment_id===suspectedOrigin)?'Potential downstream effect':'Origin not established for this event'}{event.residual_bands != null ? <> · {event.residual_bands} <Term title="Deviation bands express distance from the learned normal range under comparable operating conditions. They are screening evidence, not a confirmed failure probability.">deviation bands</Term></> : ''}</small></li>)}</ol> :
            <Empty title="No incident events" />}
        </Card>
      </div>
    </> : <Forecast diagnosis={d} threshold={snapshot.risk_threshold_bands} at={snapshot.as_of} navigate={navigate} />}
  </div>
}

function Forecast({ diagnosis: d, threshold, at, navigate }: { diagnosis: Diagnostic; threshold: number; at: string; navigate: Navigate }) {
  const stages = ['Healthy', 'Early Deterioration', 'Developing', 'Severe', 'Critical']
  const risk = d.risk_window
  const timeline = risk?.estimated_at && risk.fitted_residual_bands != null ? [
    { time: Date.parse(at), bands: risk.fitted_residual_bands },
    { time: Date.parse(risk.estimated_at), bands: risk.threshold_bands },
  ] : []
  return <>
    <Card title="Deterioration stage" subtitle={d.equipment_name} action={<Badge severity={d.severity}>{d.stage ?? 'Evidence limited'}</Badge>}>
      <div className="stage-strip">{stages.map((stage, index) => <span className={`stage-${index}${stage === d.stage ? ' active' : ''}`} key={stage}>{stage}</span>)}</div>
    </Card>
    <div className="overview-grid">
      <Card title="Estimated risk window" subtitle="Projected crossing of the configured screening threshold">
        <div className="forecast-display"><TrendingUp size={24} /><strong>{d.risk_window ? riskText(d.risk_window) : 'No supported forecast'}</strong></div>
        <div className="forecast-metrics"><div><small>Intervention deadline</small><strong>{d.intervention_deadline?date(d.intervention_deadline)+' MYT':'No intervention deadline supported'}</strong></div>
          <div><small>Deterioration rate</small><strong>{d.deterioration_rate ? `${rounded(d.deterioration_rate.residual_bands_per_day)} bands/day` : 'Trend awaiting sufficient evidence'}</strong>
            {d.deterioration_rate && <p>{human(d.deterioration_rate.signal_id)} · {d.deterioration_rate.sample_count} observations</p>}</div>
          <div><small><Term title="Baseline bands measure how far the reading is from the normal range for these operating conditions.">Screening threshold</Term></small><strong>{threshold} bands</strong></div></div>
        {timeline.length > 0 && <div className="plot" role="img" aria-label="Projected residual trend to the screening threshold">
          <div className="legend"><span><i /> Estimated trend</span><span><i /> Screening threshold</span><span>Baseline bands</span></div>
          <ResponsiveContainer width="100%" height={170} minWidth={0}>
            <LineChart data={timeline} margin={{ top: 10, left: 1, right: 18 }}>
              <CartesianGrid stroke="#e9eef2" vertical={false} />
              <XAxis dataKey="time" type="number" domain={['dataMin', 'dataMax']} ticks={timeline.map(item => item.time)}
                tickFormatter={value => date(new Date(value).toISOString())} tickLine={false} axisLine={false}
                tick={{ fill: '#536579', fontSize: 11 }} />
              <YAxis domain={['auto', 'auto']} width={39} tickLine={false} axisLine={false} tick={{ fill: '#536579', fontSize: 11 }} />
              <Tooltip labelFormatter={value => date(new Date(Number(value)).toISOString())} />
              <ReferenceLine y={threshold} stroke="#8a9db1" strokeDasharray="5 4" />
              <Line dataKey="bands" name="Estimated bands" stroke="#087969" strokeWidth={2.6} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>}
        <Hint>{d.risk_window?.uncertainty ?? 'A crossing window needs enough comparable observations and a sustained trend.'}</Hint>
        {d.intervention_deadline && <div className="card-actions"><button className="button primary" onClick={() => navigate('maintenance', d.equipment_id)}><CalendarClock size={17} /> Review maintenance windows</button></div>}
      </Card>
      <Card title="Current & potential symptoms" subtitle="Observed evidence and projected changes">
        {d.current_symptoms.length ? <div className="relationship-list symptom-progression">
          {d.current_symptoms.map((item, index) => <div key={`current-${index}`}><strong>{human(item.signal_id)} <span className="small-label">Observed</span></strong>
            <p>{item.residual_bands != null ? `${item.residual_bands} bands from expected` : item.reason ?? 'Direct status observation'}</p></div>)}
          {d.predicted_symptoms.map(item => <div key={item.signal_id}><strong>{human(item.signal_id)} <span className="small-label forecast">Projection</span></strong>
            <p>{item.description} {riskText(item.risk_window)}</p></div>)}
        </div> : <Empty title="No current symptoms" />}
      </Card>
    </div>
  </>
}

export function Diagnostics({ catalog, snapshot, selected, navigate, args, revision, incidentId }: { catalog: Asset[]; snapshot: Analysis; selected: string; navigate: Navigate; args: Record<string,string|undefined>; revision:number;incidentId?:string }) {
  const [guide,setGuide]=useState<Guide|null>(null)
  const activeGuide=guide&&guide.intervention.why===snapshot.equipment.find(d=>d.equipment_id===selected)?.explanation?guide:null
  const d = snapshot.equipment.find(item => item.equipment_id === selected)!
  const incident = snapshot.incidents.find(item=>item.id===incidentId)??snapshot.incidents.find(item => item.equipment_ids.includes(selected))
  const selectIncident = (id: string) => {
    const item = snapshot.incidents.find(incident => incident.id === id)
    if (item) navigate('diagnostics', item.equipment_ids.includes(item.originating_equipment_id ?? '') ?
      item.originating_equipment_id! : item.equipment_ids[0],{incidentId:id})
  }
  return <>
    <Heading title="3D diagnostics & solutions" description="Review the suspected fault location and open the related action plan." />
    <div className="diagnostics-workspace">
      <Card title="Interactive plant room" subtitle="Telemetry-driven equipment and dependency inspection"
        action={<span className="neutral-tag"><Box size={15} /> Single 3D scene</span>}>
        <Plant3D snapshot={snapshot} selected={selected} onSelect={id=>{setGuide(null);navigate('diagnostics',id)}} args={args} revision={revision} guide={activeGuide} setGuide={setGuide} />
      </Card>
      <aside className="stack">
        <Card title="Diagnostic selection">
          <div className="picker-stack"><label>Equipment<EquipmentPicker catalog={catalog} asset={selected} onChange={id => navigate('diagnostics', id)} /></label>
            <label>Incident<Select aria-label="Select incident" value={incident?.id ?? ''} onChange={e => selectIncident(e.target.value)}>
              <option value="" disabled>{snapshot.incidents.length ? 'Select an incident' : 'No active incidents'}</option>
              {snapshot.incidents.map(item => <option key={item.id} value={item.id}>{item.originating_equipment_id ?? item.equipment_ids[0]} · {priority(item.severity)}</option>)}
            </Select></label></div>
        </Card>
        <Card title="Suspected location">
          <div className="location"><AssetIcon id={selected} /><div><strong>{d.equipment_name}</strong><p>{d.component_id ? `Component · ${human(d.component_id.split('.')[1])}` : 'Equipment-level focus'}</p></div></div>
          <div className="details-block"><Badge severity={d.severity}>{human(d.fault_category)}</Badge><p>{d.explanation}</p><p><strong>Risk · </strong>{riskText(d.risk_window)}</p>{d.risk_window&&<details><summary>Forecast uncertainty</summary><p>{d.risk_window.uncertainty}</p></details>}</div>
          <button className="text-button card-link" onClick={() => navigate('insights', selected)}>View supporting evidence <ChevronRight size={16} /></button>
        </Card>
        <Card title="Recommended solution" action={<CircleHelp size={18} className="muted" />}><QuickSolution selected={selected} args={args} revision={revision} guide={activeGuide} setGuide={setGuide}/>
          <p className="details-block">{d.recommended_intervention ?? 'Continue monitoring this asset.'}</p>
          <button className="text-button card-link" onClick={() => navigate('maintenance', selected)}>Compare interventions <ChevronRight size={16} /></button>
        </Card>
      </aside>
    </div>
    <SolutionPanel key={selected} snapshot={snapshot} selected={selected} args={args} revision={revision}
      guide={activeGuide} setGuide={setGuide} onPlan={()=>navigate('maintenance',selected)}/>
  </>
}
