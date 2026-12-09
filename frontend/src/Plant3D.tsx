import { useEffect, useRef, useState } from 'react'
import { createPlantScene, visualStatus, type SceneInput } from './PlantScene'
export { visualStatus } from './PlantScene'
import { type Analysis, type Diagnostic, type Monitoring, type Recovery, base, query, useApi, human, rounded, riskText } from './api'
import type { Guide } from './Solutions'

export function Plant3D({ snapshot, selected, onSelect, args, revision, guide, setGuide }: {
  snapshot: Analysis; selected: string; onSelect: (id: string) => void;
  args: Record<string, string | undefined>; revision: number; guide:Guide|null;setGuide:(guide:Guide|null)=>void
}) {
  const host = useRef<HTMLDivElement>(null)
  const workspace = useRef<HTMLDivElement>(null)
  const [opacity,setOpacity]=useState(100)
  const [expanded,setExpanded]=useState(false)
  useEffect(()=>{const exit=()=>{if(!document.fullscreenElement)setExpanded(false)};const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')setExpanded(false)};document.addEventListener('fullscreenchange',exit);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('fullscreenchange',exit);document.removeEventListener('keydown',escape)}},[])
  const api=useRef<ReturnType<typeof createPlantScene>|null>(null)
  const state=useRef({onSelect})
  state.current={onSelect}
  const [part,setPart]=useState('')
  const [hoveredPart,setHoveredPart]=useState('')
  const [inspection,setInspection]=useState<SceneInput['inspection']>('auto')
  const [motion,setMotion]=useState(()=>!matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [guidePlaying,setGuidePlaying]=useState(false)
  const [error, setError] = useState('')
  const [hover, setHover] = useState('')
  const [view, setView] = useState('Isometric 0°')
  const [walls, setWalls] = useState(false)
  const [rotating, setRotating] = useState(false)
  const recovery = useApi<Recovery>(`${base}/recovery/${selected}${query(args)}`, revision)
  const scope=args.run_id??args.source??'synthetic'
  const endpoint=(id:string)=>`${base}/monitoring/${id}${query({...args,hours:6})}`
  const pump=useApi<Monitoring>(endpoint('PMP-02'),revision,'PMP-02:'+scope)
  const lift=useApi<Monitoring>(endpoint('LFT-01'),revision,'LFT-01:'+scope)
  const chiller=useApi<Monitoring>(endpoint('CHL-01'),revision,'CHL-01:'+scope)
  const loop=useApi<Monitoring>(endpoint('CL-01'),revision,'CL-01:'+scope)
  const panel=useApi<Monitoring>(endpoint('EP-01'),revision,'EP-01:'+scope)
  const fleet={'PMP-02':pump.data,'LFT-01':lift.data,'CHL-01':chiller.data,'CL-01':loop.data,'EP-01':panel.data} as Record<string,Monitoring|undefined>
  const diagnosis=snapshot.equipment.find(d=>d.equipment_id===selected)!
  const input=useRef<SceneInput>({snapshot,selected,part,inspection,guide,recovered:false,motion,fleet})
  input.current={snapshot,selected,part,inspection,guide,recovered:recovery.data?.status==='within_expected_bands',motion,fleet}
  useEffect(()=>{
    try {
      const controller=createPlantScene(host.current!,input.current,(asset,component)=>{state.current.onSelect(asset);setPart(component);setHover('')},(asset,component)=>{setHover(asset);setHoveredPart(component)})
      api.current=controller
      const lost=(event:Event)=>{event.preventDefault();setError('Graphics context interrupted. Reload to restore CAD inspection; analytical panels remain available.')}
      const canvas=host.current!.querySelector('canvas')!;canvas.addEventListener('webglcontextlost',lost)
      return()=>{canvas.removeEventListener('webglcontextlost',lost);controller.dispose();api.current=null}
    }catch(cause){setError('3D rendering unavailable. Use the equipment selectors and analytical panels. '+(cause as Error).message)}
  },[])
  useEffect(()=>{api.current?.update(input.current)})
  const previousSelection=useRef(selected)
  useEffect(()=>{if(previousSelection.current!==selected){setPart('');setHover('');setInspection('auto');setGuidePlaying(false);api.current?.focus(selected);setView('Focused · '+selected);previousSelection.current=selected}},[selected])
  useEffect(()=>{if(guide){api.current?.focus(selected,guide.stage>0?diagnosis.component_id??undefined:undefined,guide.intervention.stages[guide.stage].view);setView('Guided · '+guide.intervention.stages[guide.stage].title)}},[guide?.token])
  useEffect(()=>{if(!guidePlaying||!guide)return;const timer=setTimeout(()=>{if(guide.stage<4)setGuide({...guide,stage:guide.stage+1,token:Date.now()});else setGuidePlaying(false)},6000);return()=>clearTimeout(timer)},[guidePlaying,guide?.token])
  useEffect(()=>setGuidePlaying(false),[guide?.intervention.id])
  const d=snapshot.equipment.find(d=>d.equipment_id===(hover||selected))!
  const status=visualStatus(d,!hover && input.current.recovered)
  const readings=fleet[hover||selected]
  const parts=Object.keys(api.current?.model.components??{}).filter(id=>id.startsWith(selected+'.'))
  const manualFocus=(id:string)=>{setPart(id);if(id)api.current?.focus(selected,id)}
  return <div className={`plant3d${expanded?' is-expanded':''}`} ref={workspace}>
    <div className="camera-tools"><select aria-label="3D equipment" value={selected} onChange={e=>onSelect(e.target.value)}>{snapshot.equipment.map(d=><option key={d.equipment_id} value={d.equipment_id}>{d.equipment_name}</option>)}</select>{[0,1,2,3,4].map((n)=><button key={n} className="button secondary" onClick={()=>{api.current?.preset(n);setView(n===4?'Orthographic top':`Isometric ${n*90}°`)}}>{n===4?'Top view':`${n*90}°`}</button>)}
      <button className="button secondary" onClick={()=>{api.current?.preset(0);setView('Isometric 0°')}}>Reset</button>
      <button className="button secondary" onClick={()=>api.current?.focus(selected,part||undefined)}>Focus selection</button>
      <button className="button secondary" aria-pressed={rotating} onClick={()=>{setRotating(!rotating);api.current?.rotate(!rotating)}}>{rotating?'Stop rotation':'Rotate 360°'}</button>
      <select aria-label="Inspect internal component" value={part} onChange={e=>manualFocus(e.target.value)}><option value="">Equipment-level selection</option>{parts.map(id=><option key={id} value={id}>{human(id.split('.')[1])} · {id}</option>)}</select>
      <select aria-label="Housing inspection" value={inspection} onChange={e=>setInspection(e.target.value as SceneInput['inspection'])}><option value="auto">Auto · supported fault only</option><option value="on">Inspect selected housing</option><option value="off">Restore opaque housing</option></select>
      <button className="button secondary" aria-pressed={motion} onClick={()=>setMotion(!motion)}>{motion?'Pause mechanics':'Resume mechanics'}</button>
      <label><input type="checkbox" checked={walls} onChange={e=>{setWalls(e.target.checked);api.current?.walls(e.target.checked)}} /> Show walls</label>
      <label title="Show walls to inspect their transparency">Wall opacity <input aria-label="Wall opacity" type="range" min="10" max="100" value={opacity} onChange={e=>{setOpacity(Number(e.target.value));api.current?.opacity(Number(e.target.value))}}/></label>
      <button className="button secondary" aria-pressed={expanded} onClick={async()=>{if(expanded){if(document.fullscreenElement)await document.exitFullscreen();setExpanded(false)}else{try{await workspace.current?.requestFullscreen()}catch{/* Embedded browsers use the expanded workspace fallback. */}setExpanded(true)}}}>{expanded?'Exit fullscreen':'Fullscreen'}</button>
    </div>
    <div className="scene-host" ref={host}>{error && <div className="webgl-fallback" role="alert">{error}</div>}
      {guide&&<div className="guide-annotation"><strong>{guide.stage+1}/5 · {guide.intervention.stages[guide.stage].title}</strong><p>{guide.intervention.stages[guide.stage].text}</p>
        {guide.stage===2&&guide.intervention.id.endsWith('-service')&&<p>Illustrative assembly-axis inspection view. Displaced internals are not live disassembly; exact component emphasis requires diagnostic evidence.</p>}
        {guide.stage===3&&<p>Illustrative proposed work area · subject to confirmed findings and engineering approval</p>}
        {guide.stage===4&&<p>Current verification · {human(recovery.data?.status??'awaiting_comparable_data')}. {recovery.data?.status==='persistent_abnormalities'?'Return to diagnosis before closing the incident.':''}</p>}
        <div className="card-actions"><button className="button secondary" disabled={guide.stage===0} onClick={()=>setGuide({...guide,stage:guide.stage-1,token:Date.now()})}>Previous stage</button>
          <button className="button secondary" disabled={guide.stage===4} onClick={()=>setGuide({...guide,stage:guide.stage+1,token:Date.now()})}>Next stage</button>
          <button className="button secondary" aria-pressed={guidePlaying} onClick={()=>setGuidePlaying(!guidePlaying)}>{guidePlaying?'Pause guide':'Play guide'}</button>
          <button className="button secondary" onClick={()=>{setGuidePlaying(false);setGuide({...guide,stage:0,token:Date.now()})}}>Replay stages</button>
          <button className="button secondary" onClick={()=>{setGuidePlaying(false);setGuide(null);setInspection('off');setPart('')}}>Reset stages</button></div>
      </div>}
    </div>
    <div className="scene-caption"><span>{view} · Drag to orbit · Scroll to zoom · Right-drag to pan</span><span>16 × 16 illustrative model units · +Y up · no verified dimensions</span></div>
    <div className="scene-inspection" aria-live="polite"><strong>{d.equipment_name} · {status.label}</strong><span>Health {d.health_score==null?'Unscored':d.health_score+'/100'} · {d.stage??'Evidence limited'} · {riskText(d.risk_window)}</span>
      {d.last_known_condition&&<span>Last known · {human(d.last_known_condition.stage)} · Health {d.last_known_condition.health_score??'—'} · {d.last_known_condition.explanation}</span>}
      <span>{d.explanation}{d.current_symptoms.length ? ' Symptoms: '+d.current_symptoms.map(s=>human(s.signal_id)).join(', '):''}</span>
      {d.originating_equipment_id&&d.originating_equipment_id!==d.equipment_id&&<span>Suspected originating equipment · {d.originating_equipment_id}. This unit is affected.</span>}
      {(part||hoveredPart)&&<span>Inspected component · {hoveredPart||part} · manual inspection does not confirm a fault</span>}
      <span>{readings?.readings.slice(0,3).map(r=>`${human(r.id)} ${typeof r.observed==='number'?rounded(r.observed,2):r.observed ?? 'Unavailable'} ${r.unit}`).join(' · ')}</span></div>
    <div className="scene-legend">{[['#c8cbcd','Neutral · normal'],['#e8a568','Orange · selected'],['#d69920','Amber pulse · deterioration'],['#dc4045','Red pulse · critical origin'],['#d69920','Solid amber · consequence'],['#23945c','Green · verified recovery'],['#7e858b','Diamond · stale'],['#d99b22','Diamond · sensor']].map(([c,label])=><span key={label}><i style={{background:c}}/>{label}</span>)}</div>
    <details className="disclosure mechanics-notes"><summary>Mechanical motion & inspection assumptions</summary><div className="detail-body"><p>Pump rotation uses measured RPM × 2π / 60 with 1:120 visual speed scaling. Shaft, coupling and impeller share the same angular movement. Lift motion follows a compressed shaft trajectory using reported speed, travel and door durations; no live cabin-position sensor is available.</p><p>The illustrative packaged air-cooled chiller uses top condenser fans, a lower water evaporator and a hermetic compressor. Fan and compressor motion indicates measured demand/power; their exact RPM is unavailable. Ventilation and room dimensions are schematic.</p><p>Flow arrows follow continuous rendered pipe centrelines. Velocity uses m³/h ÷ 3600 ÷ πr² with an illustrative 0.12 m pipe radius and 0.4 visual speed scale. Electrical pulses are symbolic supply relationships. Local vibration is amplified up to 0.045 model units and is not physical displacement. Thermal rings indicate abnormal sensor readings, not temperature distributions. Missing/stale signals pause associated motion.</p><p>Inspection and displaced parts are educational assembly views. They do not perform repairs, change maintenance records or verify recovery. Use qualified engineering assessments and manufacturer procedures.</p></div></details>
  </div>
}
