import { useState } from 'react'
import { type Analysis, base, date, human, query, riskText, send, useApi } from './api'
import { Card, Empty, Hint } from './ui'

export type Intervention = {
  id:string; family:string; title:string; why:string; urgency:string; duration_minutes:number;
  estimated_cost:number|null; prerequisites:string[]; operational_impact:string; expected_improvement:string;
  stages:{title:string;text:string;view:number}[];
}
export type Guide = { intervention:Intervention; stage:number; token:number }

export function QuickSolution({selected,args,revision,guide,setGuide}:{selected:string;args:Record<string,string|undefined>;revision:number;guide:Guide|null;setGuide:(guide:Guide|null)=>void}) {
  const result=useApi<{interventions:Record<string,Intervention[]>}>(base+'/solutions'+query(args),revision,args.run_id??args.source??'synthetic')
  const options=result.data?.interventions[selected]??[]
  const active=options.find(option=>option.id===guide?.intervention.id)
  const option=active??options[0]
  const step=(stage:number)=>{if(option)setGuide({intervention:option,stage,token:Date.now()})}
  return <div className="quick-solution">{option?<>
    <label>Inspection & intervention<select aria-label="Guided solution" value={option.id} onChange={e=>{const intervention=options.find(item=>item.id===e.target.value);if(intervention)setGuide({intervention,stage:0,token:Date.now()})}}>{options.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
    <p>{option.why}</p><small>{human(option.urgency)} · {option.duration_minutes} min planning allowance</small>
    <details><summary>Impact & prerequisites</summary><p>{option.operational_impact}</p><ul>{option.prerequisites.map(item=><li key={item}>{item}</li>)}</ul></details>
    {active&&guide?<><strong>Stage {guide.stage+1} of {option.stages.length} · {option.stages[guide.stage].title}</strong><p>{option.stages[guide.stage].text}</p><div className="card-actions"><button className="button secondary" disabled={guide.stage===0} onClick={()=>step(guide.stage-1)}>Previous</button><button className="button primary" disabled={guide.stage===option.stages.length-1} onClick={()=>step(guide.stage+1)}>Next</button><button className="text-button" onClick={()=>step(0)}>Replay</button><button className="text-button" onClick={()=>setGuide(null)}>Reset</button></div></>:<button className="button primary" onClick={()=>step(0)}>Start guided inspection</button>}
  </>:<Empty title={result.pending?'Loading solutions':'No intervention indicated'}>{result.error??'Continue monitoring. Solutions appear when diagnostic evidence supports investigation.'}</Empty>}</div>
}
type Order = {id:string;equipment_id:string;title:string;intervention_id:string;status:string;
  inspection_findings:string;confirmed_fault:string;engineering_approved:boolean;created_at:string}
type Solutions = {
  interventions:Record<string,Intervention[]>;work_orders:Order[];
  tasks:{rank:number;equipment_id:string;score:number;factors:Record<string,number>;role:string;intervention_deadline:string|null;risk_window:Analysis['equipment'][0]['risk_window']}[];
}

export function SolutionPanel({snapshot,selected,args,revision,guide,setGuide,onPlan}:{
  snapshot:Analysis;selected:string;args:Record<string,string|undefined>;revision:number;
  guide:Guide|null;setGuide:(guide:Guide|null)=>void;onPlan:()=>void
}) {
  const [refresh,setRefresh]=useState(0)
  const result=useApi<Solutions>(base+'/solutions'+query(args),revision+refresh,args.run_id??args.source??'synthetic')
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  const [findings,setFindings]=useState('')
  const [confirmed,setConfirmed]=useState('')
  const [completion,setCompletion]=useState('')
  const [approved,setApproved]=useState(false)
  const [orderId,setOrderId]=useState('')
  const options=result.data?.interventions[selected]??[]
  const active=options.find(i=>i.id===guide?.intervention.id)
  const order=result.data?.work_orders.find(o=>o.id===orderId)
  const d=snapshot.equipment.find(d=>d.equipment_id===selected)!
  const create=async(option:Intervention)=>{
    setBusy(true);setMessage('')
    try{const value=await send<Order>(base+'/work-orders'+query({source:args.source}),'POST',{equipment_id:selected,intervention_id:option.id})
      setOrderId(value.id);setFindings(value.inspection_findings);setConfirmed(value.confirmed_fault);setApproved(value.engineering_approved);setRefresh(n=>n+1);setMessage('Work order ready for inspection.')}
    catch(e){setMessage((e as Error).message)}finally{setBusy(false)}
  }
  const save=async()=>{
    setBusy(true);setMessage('')
    try{await send(base+'/work-orders/'+orderId+query({source:args.source}),'PUT',{
      inspection_findings:findings,confirmed_fault:confirmed,engineering_approved:approved,
      completion_action:completion.trim()||null});setRefresh(n=>n+1);setMessage(completion?'Completion recorded. Await sustained recovery measurements.':'Inspection findings saved.')}
    catch(e){setMessage((e as Error).message)}finally{setBusy(false)}
  }
  return <div className="solution-workspace">
    <Card title="Evidence & predicted condition" subtitle={d.equipment_name}>
      <div className="answer-grid">
        <div><small>Suspected cause</small><strong>{d.explanation}</strong><p>Origin · {d.originating_equipment_id??'Undetermined'}</p></div>
        <div><small>Affected equipment</small><p>{d.affected_equipment_ids.join(', ')||'No propagated effects established'}</p></div>
        <div><small>Current symptoms</small><p>{d.current_symptoms.map(s=>human(s.signal_id)).join(', ')||'No sustained symptoms'}</p></div>
        <div><small>Risk window</small><p>{riskText(d.risk_window)}</p><p>{d.predicted_symptoms.map(s=>s.description).join(' ')}</p></div>
      </div>
      <details className="disclosure"><summary>Supporting evidence and alternatives</summary><div className="detail-body">
        <p>{d.current_symptoms.map(s=>human(s.signal_id)+': '+s.observed+(s.expected!=null?' (expected '+s.expected+')':'')).join(' · ')}</p>
        <p>{d.contradictory_evidence.join(' ')}</p><p>{d.alternative_causes.join(' ')}</p>
      </div></details>
    </Card>
    <Card title="Applicable interventions" subtitle="Planning allowances and inspection guidance">
      {result.error?<Empty title="Solutions unavailable" error>{result.error}</Empty>:!options.length?<Empty title="Continue monitoring">Current findings do not support a repair intervention.</Empty>:
        <div className="option-list">{options.map(option=><article className={'option selectable-surface '+(active?.id===option.id?'chosen':'')} key={option.id}>
          <div><strong>{option.title}</strong><p>{option.why}</p><p>{human(option.urgency)} · {option.duration_minutes} min · Cost requires site estimate</p>
            <p>{option.operational_impact}</p><details><summary>Prerequisites</summary><ul>{option.prerequisites.map(p=><li key={p}>{p}</li>)}</ul></details>
            <div className="card-actions"><button className="button primary surface-action" aria-pressed={active?.id===option.id} onClick={()=>setGuide({intervention:option,stage:0,token:Date.now()})}>Start guided solution</button>
              {!args.run_id&&<button className="button secondary" disabled={busy} onClick={()=>create(option)}>Generate work order</button>}
            </div></div></article>)}</div>}
      <Hint>Guidance is educational and inspection-oriented. Corrective work requires confirmed findings, qualified personnel, engineering approval and the manufacturer procedure.</Hint>
      <div className="card-actions"><button className="button secondary" onClick={onPlan}>Review and approve maintenance schedule</button></div>
    </Card>
    <Card className="guide-progress" title={guide&&active?'Guided solution · '+active.title:'Guided solution'} subtitle={guide&&active?'Stage '+(guide.stage+1)+' of '+active.stages.length:'Choose an applicable intervention to begin'}>
    {guide&&active?<>
      <div className="details-block"><progress max={active.stages.length} value={guide.stage+1}/><h3>{active.stages[guide.stage].title}</h3><p>{active.stages[guide.stage].text}</p>
        {guide.stage===4&&<p>{active.expected_improvement}</p>}</div>
      <div className="card-actions"><button className="button secondary" disabled={guide.stage===0} onClick={()=>setGuide({...guide,stage:guide.stage-1,token:Date.now()})}>Previous</button>
        <button className="button primary" disabled={guide.stage===4} onClick={()=>setGuide({...guide,stage:guide.stage+1,token:Date.now()})}>Next</button>
        <button className="button secondary" onClick={()=>setGuide({...guide,stage:0,token:Date.now()})}>Replay</button>
        <button className="button secondary" onClick={()=>setGuide(null)}>Reset solution</button></div>
    </>:<div className="details-block">The camera, evidence and inspection guidance update within the same scene when you select a solution.</div>}
    </Card>
    <Card title="Maintenance priority queue" subtitle="Reassessed from the latest diagnosis across all five units">
      <div className="table-wrap"><table><thead><tr><th>Rank</th><th>Equipment</th><th>Score</th><th>Role</th><th>Deadline</th><th>Reason</th></tr></thead>
        <tbody>{result.data?.tasks.map(task=><tr key={task.equipment_id}><td>{task.rank}</td><th>{task.equipment_id}</th><td>{task.score}</td><td>{human(task.role)}</td><td>{date(task.intervention_deadline)}</td>
          <td><details><summary>Priority factors</summary>{Object.entries(task.factors).map(([key,value])=><p key={key}>{human(key)} · {value.toFixed(1)}</p>)}</details></td></tr>)}</tbody></table></div>
    </Card>
    {!args.run_id&&<Card title="Equipment work orders" subtitle="Inspection findings and confirmed maintenance">
      <div className="picker-stack"><label>Work order<select value={orderId} onChange={e=>{const o=result.data?.work_orders.find(o=>o.id===e.target.value);setOrderId(e.target.value);setFindings(o?.inspection_findings??'');setConfirmed(o?.confirmed_fault??'');setApproved(o?.engineering_approved??false);setCompletion('')}}>
        <option value="">Select a work order</option>{result.data?.work_orders.filter(o=>o.equipment_id===selected).map(o=><option key={o.id} value={o.id}>{o.title} · {o.status}</option>)}</select></label></div>
      {order&&<form className="record-form" onSubmit={e=>{e.preventDefault();void save()}}>
        <label>Inspection findings<textarea required minLength={4} value={findings} onChange={e=>setFindings(e.target.value)} disabled={order.status==='completed'}/></label>
        <label>Confirmed fault (leave blank until confirmed)<input value={confirmed} onChange={e=>setConfirmed(e.target.value)} disabled={order.status==='completed'}/></label>
        <label>Completed work<textarea value={completion} onChange={e=>setCompletion(e.target.value)} placeholder="Leave blank to save findings only" disabled={order.status==='completed'}/></label>
        <label><span><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)} disabled={order.status==='completed'}/> Engineering approval confirmed</span></label>
        <button className="button primary" disabled={busy||order.status==='completed'}>Save work order</button>
      </form>}
      {message&&<p className="details-block" role="status">{message}</p>}
    </Card>}
  </div>
}
