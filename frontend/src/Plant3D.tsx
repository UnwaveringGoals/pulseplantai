import { useEffect, useRef, useState } from 'react'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { type Analysis, type Diagnostic, type Monitoring, type Recovery, base, query, useApi, human, rounded, riskText } from './api'
import type { Guide } from './Solutions'

const positions: Record<string, [number, number, number]> = {
  'LFT-01': [-4, 0, -3], 'EP-01': [1, 0, -4], 'CHL-01': [3.5, 0, 1.5],
  'PMP-02': [2, 0, 3.3], 'CL-01': [-3.5, 0, 2],
}
const category = (id: string) => id === 'CL-01' ? 0x38b8cf : ['LFT-01','EP-01'].includes(id) ? 0x9574bc : 0xd99959
export function visualStatus(d: Diagnostic, recovered: boolean) {
  if (d.fault_category === 'connectivity_interruption') return { label: 'Stale telemetry', color: 0x718096, pulse: false, mechanical: false }
  if (d.fault_category === 'sensor_error') return { label: 'Sensor warning', color: 0xd99b22, pulse: false, mechanical: false }
  if (recovered && d.stage === 'Healthy') return { label: 'Recovery verified against synthetic baseline', color: 0x23945c, pulse: false, mechanical: true }
  if (d.originating_equipment_id && d.originating_equipment_id !== d.equipment_id) return { label: 'Consequential abnormality', color: 0xd69920, pulse: false, mechanical: true }
  if (d.severity === 'critical') return { label: 'Critical originating fault', color: 0xdc4045, pulse: true, mechanical: true }
  if (['notice','warning','urgent'].includes(d.severity)) return { label: 'Suspected deterioration', color: 0xd69920, pulse: true, mechanical: true }
  return { label: d.stage === 'Healthy' ? 'Normal' : 'Evidence limited', color: category(d.equipment_id), pulse: false, mechanical: false }
}

export function Plant3D({ snapshot, selected, onSelect, args, revision, guide, setGuide }: {
  snapshot: Analysis; selected: string; onSelect: (id: string) => void;
  args: Record<string, string | undefined>; revision: number; guide:Guide|null;setGuide:(guide:Guide|null)=>void
}) {
  const host = useRef<HTMLDivElement>(null)
  const api = useRef<{ preset: (n:number) => void; focus: (id:string) => void; walls: (value:boolean) => void; rotate: (value:boolean) => void } | null>(null)
  const state = useRef({ snapshot, selected, recovered: false, onSelect, guide })
  const [error, setError] = useState('')
  const [hover, setHover] = useState('')
  const [view, setView] = useState('Isometric 0°')
  const [walls, setWalls] = useState(false)
  const [rotating, setRotating] = useState(false)
  const recovery = useApi<Recovery>(`${base}/recovery/${selected}${query(args)}`, revision)
  const readings = useApi<Monitoring>(`${base}/monitoring/${hover || selected}${query({...args, hours:6})}`, revision)
  state.current = { snapshot, selected, recovered: recovery.data?.status === 'within_expected_bands', onSelect, guide }
  useEffect(() => {
    const container = host.current!
    let renderer: T.WebGLRenderer
    try { renderer = new T.WebGLRenderer({antialias:true, alpha:false}) }
    catch { setError('WebGL is unavailable. Equipment selection and diagnostic findings remain available in the panels.'); return }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7))
    renderer.setClearColor(0xeaf0f3)
    container.appendChild(renderer.domElement)
    renderer.domElement.setAttribute('aria-label','Interactive plant room. Drag to orbit, wheel to zoom, right-drag to pan.')
    const scene = new T.Scene()
    scene.add(new T.HemisphereLight(0xffffff,0x607181,2.7))
    const sun = new T.DirectionalLight(0xffffff,3); sun.position.set(-5,12,8); scene.add(sun)
    const camera = new T.OrthographicCamera(-9,9,7,-7,.1,120)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true; controls.minZoom=.5; controls.maxZoom=4; controls.maxPolarAngle=Math.PI*.94
    const materials = new Map<number,T.MeshStandardMaterial>()
    const geometries: T.BufferGeometry[] = []
    const cube = new T.BoxGeometry(1,1,1), cylinder = new T.CylinderGeometry(1,1,1,20)
    geometries.push(cube,cylinder)
    const dark = 0x53616a, grey = 0xc5ced2
    const material = (color:number) => {
      if (!materials.has(color)) materials.set(color,new T.MeshStandardMaterial({color,roughness:.65,metalness:.22}))
      return materials.get(color)!
    }
    const groups: Record<string,T.Group> = {}, components: Record<string,T.Object3D> = {}
    const outlineMat = new T.LineBasicMaterial({color:0x52616a,transparent:true,opacity:.65})
    const cubeEdges = new T.EdgesGeometry(cube); geometries.push(cubeEdges)
    const box = (parent:T.Object3D, pos:number[], size:number[], color=grey, component?:string) => {
      const mesh = new T.Mesh(cube,material(color)); mesh.position.set(...pos as [number,number,number]); mesh.scale.set(...size as [number,number,number]); parent.add(mesh)
      const edge = new T.LineSegments(cubeEdges,outlineMat); mesh.add(edge)
      if(component) { mesh.userData.component=component; components[component] ??= mesh }
      return mesh
    }
    const rod = (parent:T.Object3D, a:number[], b:number[], radius:number, color:number, component?:string) => {
      const from=new T.Vector3(...a as [number,number,number]), to=new T.Vector3(...b as [number,number,number])
      const mesh=new T.Mesh(cylinder,material(color)); mesh.position.copy(from).add(to).multiplyScalar(.5)
      mesh.scale.set(radius,from.distanceTo(to),radius); mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),to.sub(from).normalize()); parent.add(mesh)
      if(component) {mesh.userData.component=component; components[component] ??= mesh}
      return mesh
    }
    const pipe=(parent:T.Object3D, points:number[][],color:number,r=.12) => points.slice(1).forEach((point,i)=>rod(parent,points[i],point,r,color))
    box(scene,[0,-.18,0],[12,.35,10],0xb6c2c9)
    const wallGroup=new T.Group(); scene.add(wallGroup); wallGroup.visible=false
    box(wallGroup,[0,1.7,-5],[12,3.5,.15],0xc5cdd2); box(wallGroup,[-6,1.7,0],[.15,3.5,10],0xc5cdd2)
    box(scene,[0,.05,1],[1.2,.1,8],0x8b9ba4)
    for(let z=-3;z<5;z+=.22) box(scene,[0,.12,z],[1.15,.03,.025],dark)
    for(const x of [-.7,.7]) {
      rod(scene,[x,.15,-2],[x,.15,4.8],.035,dark)
      rod(scene,[x,1.05,-2],[x,1.05,4.8],.035,dark)
      for(let z=-2;z<5;z+=1.3) rod(scene,[x,.15,z],[x,1.05,z],.035,dark)
    }
    for(const [id,pos] of Object.entries(positions)) {const group=new T.Group();group.position.set(...pos);group.userData.asset=id;scene.add(group);groups[id]=group}
    const lift=groups['LFT-01'], purple=category('LFT-01')
    box(lift,[0,.15,0],[2.4,.25,2.3],dark)
    for(const x of [-1,1]) for(const z of [-.8,.8]) box(lift,[x,2,z],[.12,4,.12],purple)
    box(lift,[0,1.6,0],[1.8,2.3,1.7],0xc9bfd5,'LFT-01.car')
    box(lift,[-.43,1.45, .88],[.8,2,.08],purple,'LFT-01.door')
    box(lift,[.43,1.45,.88],[.8,2,.08],purple)
    box(lift,[0,3.65,0],[2.35,.25,2],purple)
    rod(lift,[-.5,3.95,0],[.5,3.95,0],.32,dark,'LFT-01.motor')
    for(const x of [-.2,.2]) rod(lift,[x,2.8,0],[x,4,0],.025,dark)
    const panel=groups['EP-01']
    for(let i=0;i<5;i++) {
      box(panel,[-1.6+i*.8,1.15,0],[.77,2.3,.7],0xc8bfd4,i===0?'EP-01.enclosure':undefined)
      box(panel,[-1.6+i*.8,1.65,.37],[.45,.22,.06],dark,i===0?'EP-01.breaker':undefined)
      for(let k=0;k<3;k++) box(panel,[-1.85+i*.8+k*.2,1.2,.37],[.06,.06,.06],k===0?purple:0x51a98b)
    }
    rod(panel,[-1.9,2.4,0],[1.9,2.4,0],.07,purple,'EP-01.busbar')
    const chiller=groups['CHL-01'],orange=category('CHL-01')
    box(chiller,[0,.25,0],[2.25,.35,3.2],dark)
    box(chiller,[0,1.1,0],[2,1.5,3],0xe5cdb7,'CHL-01.evaporator')
    box(chiller,[.95,.8,0],[.2,.8,1.3],orange,'CHL-01.compressor')
    for(const z of [-.8,.8]) {
      rod(chiller,[0,1.85,z],[0,1.98,z],.7,dark)
      for(let angle=0;angle<Math.PI*2;angle+=Math.PI/4) rod(chiller,[0,2,z],[Math.cos(angle)*.6,2,z+Math.sin(angle)*.6],.035,0xaebbc1)
      rod(chiller,[0,1.99,z],[0,2.08,z],.16,orange)
    }
    const pump=groups['PMP-02']
    box(pump,[0,.18,0],[1.1,.2,2],orange)
    rod(pump,[0,.65,-.7],[0,.65,.25],.38,dark,'PMP-02.motor')
    rod(pump,[0,.65,.25],[0,.65,.6],.18,orange,'PMP-02.bearing')
    rod(pump,[0,.65,.6],[0,.65,.9],.43,orange,'PMP-02.impeller')
    for(let z=-.6;z<.2;z+=.13) box(pump,[0,1,z],[.7,.04,.04],0x8a989f)
    const loop=groups['CL-01'],cyan=category('CL-01')
    const circuit=[[-1,.55,-1.4],[1,.55,-1.4],[1,.55,1.5],[-1,.55,1.5],[-1,.55,-1.4]]
    pipe(loop,circuit,cyan,.15); loop.userData.component='CL-01.pipework';components['CL-01.pipework']=loop
    for(const x of [-1,1]) {
      rod(loop,[x,.55,-.3],[x,1.15,-.3],.055,dark)
      rod(loop,[x,1.15,-.3],[x,1.22,-.3],.25,cyan,'CL-01.valve')
      rod(loop,[x,.5,.65],[x,1,.65],.04,dark)
      rod(loop,[x,1,.65],[x,1,.78],.16,0xf3f4ef)
      for(const z of [-1.4,1.5]) box(loop,[x,.2,z],[.3,.4,.3],dark)
    }
    pipe(scene,[[-2.5,.55,.6],[1,.55,.6],[1,.55,4.2],[2,.55,4.2]],cyan)
    pipe(scene,[[2,.65,4.2],[4.8,.65,4.2],[4.8,.65,-.5],[3.5,.65,-.5]],orange)
    for(let i=0;i<3;i++) pipe(scene,[[-4+i*.1,3.7,-3],[ -3.5+i*.1,3.7,-4.6],[1,3.7,-4.6]],purple,.035)
    const labels:T.Sprite[]=[]
    for(const [id,group] of Object.entries(groups)) {
      const c=document.createElement('canvas');c.width=256;c.height=64
      const ctx=c.getContext('2d')!;ctx.fillStyle='#ffffffee';ctx.fillRect(0,0,256,64);ctx.fillStyle='#20364a';ctx.font='bold 29px sans-serif';ctx.textAlign='center';ctx.fillText(id,128,43)
      const texture=new T.CanvasTexture(c),sprite=new T.Sprite(new T.SpriteMaterial({map:texture,depthTest:false}))
      sprite.position.copy(group.position).add(new T.Vector3(0,id==='LFT-01'?4.7:2.8,0));sprite.scale.set(1.6,.4,1);scene.add(sprite);labels.push(sprite)
    }
    const helpers:Record<string,T.BoxHelper>={}, selectors:Record<string,T.BoxHelper>={}, markers:Record<string,T.Mesh>={}
    const inspectionRing=new T.Mesh(new T.TorusGeometry(.65,.035,8,40),new T.MeshBasicMaterial({color:0x247dc5,transparent:true,opacity:.8}))
    geometries.push(inspectionRing.geometry);scene.add(inspectionRing)
    const serviceEnvelope=new T.BoxHelper(groups['PMP-02'],0x9b61c3)
    serviceEnvelope.material.transparent=true;serviceEnvelope.material.opacity=.75;scene.add(serviceEnvelope)
    const probe=new T.Mesh(new T.CylinderGeometry(.025,.025,1,8),material(0x247dc5))
    geometries.push(probe.geometry);scene.add(probe)
    for(const [id,group] of Object.entries(groups)) {
      helpers[id]=new T.BoxHelper(group,category(id));scene.add(helpers[id])
      selectors[id]=new T.BoxHelper(group,0x255ec0);scene.add(selectors[id])
      const marker=new T.Mesh(new T.OctahedronGeometry(.17),material(0xd99b22)); marker.position.copy(group.position).add(new T.Vector3(.6,2.4,.2));scene.add(marker);markers[id]=marker;geometries.push(marker.geometry)
    }
    const flows:{path:T.CatmullRomCurve3;dot:T.Mesh;electrical:boolean}[]=[]
    const paths = [
      {p:[[1,2.6,-4],[-4,2.6,-4],[-4,2.6,-3]],c:purple,e:true},
      {p:[[1,2.6,-4],[4.8,2.6,-4],[4.8,1,1.5],[3.5,1,1.5]],c:purple,e:true},
      {p:[[1,2.6,-4],[2,2.6,-4],[2,1,3.3]],c:purple,e:true},
      {p:[[3.5,.8,1.5],[2,.8,3.3],[-3.5,.8,2],[3.5,.8,1.5]],c:cyan,e:false},
    ]
    for(const item of paths) {
      const path=new T.CatmullRomCurve3(item.p.map(p=>new T.Vector3(...p as [number,number,number])))
      const geo=new T.BufferGeometry().setFromPoints(path.getPoints(40));geometries.push(geo)
      scene.add(new T.Line(geo,new T.LineBasicMaterial({color:item.c,transparent:true,opacity:.35})))
      const dot=new T.Mesh(new T.ConeGeometry(.08,.25,8),material(item.c));geometries.push(dot.geometry);scene.add(dot);flows.push({path,dot,electrical:item.e})
    }
    const preset=(n:number) => {
      controls.target.set(0,.7,0);camera.zoom=1;camera.up.set(0,1,0)
      if(n===4) {camera.position.set(0,23,.001);camera.up.set(0,0,-1)}
      else {const angle=(45+n*90)*Math.PI/180;camera.position.set(Math.sin(angle)*17,15,Math.cos(angle)*17)}
      camera.updateProjectionMatrix();controls.update()
    }
    const focus=(id:string) => {
      const d=state.current.snapshot.equipment.find(d=>d.equipment_id===id)
      const target=d?.component_id && components[d.component_id] ? components[d.component_id] : groups[id]
      if(!target)return
      const center=new T.Box3().setFromObject(target).getCenter(new T.Vector3()),offset=camera.position.clone().sub(controls.target)
      controls.target.copy(center);camera.position.copy(center).add(offset);camera.zoom=1.65;camera.updateProjectionMatrix();controls.update()
    }
    api.current={preset,focus,walls:value=>{wallGroup.visible=value},rotate:value=>{controls.autoRotate=value;controls.autoRotateSpeed=.6}}
    preset(0)
    const resize=new ResizeObserver(()=>{const w=container.clientWidth,h=container.clientHeight;renderer.setSize(w,h);camera.left=-8*w/h;camera.right=8*w/h;camera.top=8;camera.bottom=-8;camera.updateProjectionMatrix()});resize.observe(container)
    const ray=new T.Raycaster(),pointer=new T.Vector2()
    const hit=(event:PointerEvent) => {
      const r=renderer.domElement.getBoundingClientRect();pointer.set((event.clientX-r.left)/r.width*2-1,-(event.clientY-r.top)/r.height*2+1);ray.setFromCamera(pointer,camera)
      const found=ray.intersectObjects(Object.values(groups),true)[0];let object:T.Object3D|undefined=found?.object
      while(object && !object.userData.asset)object=object.parent ?? undefined
      return object?.userData.asset as string|undefined
    }
    let downX=0,downY=0
    const down=(e:PointerEvent)=>{downX=e.clientX;downY=e.clientY}
    const move=(e:PointerEvent)=>{const id=hit(e);setHover(id ?? '');renderer.domElement.style.cursor=id?'pointer':'grab'}
    const up=(e:PointerEvent)=>{if(Math.hypot(e.clientX-downX,e.clientY-downY)<5){const id=hit(e);if(id)state.current.onSelect(id)}}
    const leave=()=>setHover('')
    const lost=(e:Event)=>{e.preventDefault();setError('The graphics context was interrupted. Reload to restore the scene. Diagnostic panels remain available.')}
    renderer.domElement.addEventListener('pointerdown',down);renderer.domElement.addEventListener('pointermove',move);renderer.domElement.addEventListener('pointerup',up);renderer.domElement.addEventListener('pointerleave',leave);renderer.domElement.addEventListener('webglcontextlost',lost)
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
    renderer.setAnimationLoop(ms=>{
      controls.update()
      const current=state.current
      inspectionRing.visible=Boolean(current.guide)
      probe.visible=current.guide?.stage===1
      serviceEnvelope.visible=current.guide?.stage===2
      if(current.guide) {
        const d=current.snapshot.equipment.find(d=>d.equipment_id===current.selected)!
        const target=d.component_id&&components[d.component_id]?components[d.component_id]:groups[current.selected]
        new T.Box3().setFromObject(target).getCenter(inspectionRing.position)
        probe.position.copy(inspectionRing.position).add(new T.Vector3(0,.6,0))
        serviceEnvelope.setFromObject(target)
        inspectionRing.rotation.set(Math.PI/2,current.guide.stage*.6,0)
        inspectionRing.scale.setScalar([1,1.4,1.1,1.6,1.8][current.guide.stage])
        inspectionRing.material.color.setHex([0xd69920,0x247dc5,0x9b61c3,0x238774,0x247dc5][current.guide.stage])
      }
      for(const d of current.snapshot.equipment) {
        const status=visualStatus(d,current.recovered && d.equipment_id===current.selected)
        const helper=helpers[d.equipment_id],marker=markers[d.equipment_id]
        helper.visible=status.mechanical
        const target=d.component_id && components[d.component_id] ? components[d.component_id] : groups[d.equipment_id]
        if(helper.userData.target!==target){helper.setFromObject(target);helper.userData.target=target}
        helper.material.color.setHex(status.color);helper.material.transparent=true
        helper.material.opacity=status.pulse && !reduced ? .55+.45*(Math.sin(ms/950)+1)/2 : 1
        selectors[d.equipment_id].visible=d.equipment_id===current.selected
        marker.visible=['sensor_error','connectivity_interruption'].includes(d.fault_category)
        if(d.fault_category==='sensor_error') {
          const signal=d.data_quality.flatlined?.[0] ?? d.data_quality.implausible?.[0]
          const part=signal?.includes('vibration') ? components[d.equipment_id+'.bearing'] ?? components[d.equipment_id+'.motor'] ?? components[d.equipment_id+'.compressor'] : undefined
          if(part) {part.getWorldPosition(marker.position);marker.position.y+=.5}
        }
        marker.material=material(status.color)
      }
      const unpowered=current.snapshot.equipment.find(d=>d.equipment_id==='EP-01')?.operating_mode==='unpowered'
      const hydraulicStopped=current.snapshot.equipment.some(d=>d.equipment_id==='PMP-02' && d.operating_mode==='unpowered')
      for(const flow of flows){flow.dot.visible=!(flow.electrical?unpowered:hydraulicStopped);const t=reduced?.25:(ms/11000)%1;flow.dot.position.copy(flow.path.getPoint(t));flow.dot.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),flow.path.getTangent(t))}
      renderer.render(scene,camera)
    })
    return ()=>{api.current=null;resize.disconnect();controls.dispose();renderer.setAnimationLoop(null);renderer.dispose();renderer.domElement.remove();scene.traverse(o=>{if(o instanceof T.BoxHelper){o.geometry.dispose();o.material.dispose()}else if(o instanceof T.Line && !(o instanceof T.LineSegments)){(o.material as T.Material).dispose()}});geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());outlineMat.dispose();labels.forEach(s=>{s.material.map?.dispose();s.material.dispose()})}
  },[])
  useEffect(()=>{api.current?.focus(selected)},[selected,snapshot.equipment.find(d=>d.equipment_id===selected)?.component_id])
  useEffect(()=>{
    if(guide){api.current?.preset(guide.intervention.stages[guide.stage].view);api.current?.focus(selected);setView('Guided · '+guide.intervention.stages[guide.stage].title)}
    else api.current?.preset(0)
  },[guide?.token])
  const d=snapshot.equipment.find(d=>d.equipment_id===(hover||selected))!
  const status=visualStatus(d,!hover && state.current.recovered)
  return <div className="plant3d">
    <div className="camera-tools">{[0,1,2,3,4].map((n)=><button key={n} className="button secondary" onClick={()=>{api.current?.preset(n);setView(n===4?'Orthographic top':`Isometric ${n*90}°`)}}>{n===4?'Top view':`${n*90}°`}</button>)}
      <button className="button secondary" onClick={()=>{api.current?.preset(0);setView('Isometric 0°')}}>Reset</button>
      <button className="button secondary" onClick={()=>api.current?.focus(selected)}>Focus selection</button>
      <button className="button secondary" aria-pressed={rotating} onClick={()=>{setRotating(!rotating);api.current?.rotate(!rotating)}}>{rotating?'Stop rotation':'Rotate 360°'}</button>
      <label><input type="checkbox" checked={walls} onChange={e=>{setWalls(e.target.checked);api.current?.walls(e.target.checked)}} /> Show walls</label>
    </div>
    <div className="scene-host" ref={host}>{error && <div className="webgl-fallback" role="alert">{error}</div>}
      {guide&&<div className="guide-annotation"><strong>{guide.stage+1}/5 · {guide.intervention.stages[guide.stage].title}</strong><p>{guide.intervention.stages[guide.stage].text}</p>
        {guide.stage===2&&<p>Illustrative proposed work area · subject to confirmed findings and engineering approval</p>}
        {guide.stage===3&&<p>Current verification · {human(recovery.data?.status??'awaiting_comparable_data')}. {recovery.data?.status==='persistent_abnormalities'?'Return to diagnosis before closing the incident.':''}</p>}
        <div className="card-actions"><button className="button secondary" disabled={guide.stage===0} onClick={()=>setGuide({...guide,stage:guide.stage-1,token:Date.now()})}>Previous stage</button>
          <button className="button secondary" disabled={guide.stage===4} onClick={()=>setGuide({...guide,stage:guide.stage+1,token:Date.now()})}>Next stage</button>
          <button className="button secondary" onClick={()=>setGuide({...guide,stage:0,token:Date.now()})}>Replay stages</button>
          <button className="button secondary" onClick={()=>setGuide(null)}>Reset stages</button></div>
      </div>}
    </div>
    <div className="scene-caption"><span>{view} · Drag to orbit · Scroll to zoom · Right-drag to pan</span><span>Illustrative dimensions</span></div>
    <div className="scene-inspection" aria-live="polite"><strong>{d.equipment_name} · {status.label}</strong><span>Health {d.health_score ?? '—'}/100 · {human(d.stage)} · {riskText(d.risk_window)}</span>
      {d.last_known_condition&&<span>Last known · {human(d.last_known_condition.stage)} · Health {d.last_known_condition.health_score??'—'} · {d.last_known_condition.explanation}</span>}
      <span>{d.explanation}{d.current_symptoms.length ? ' Symptoms: '+d.current_symptoms.map(s=>human(s.signal_id)).join(', '):''}</span>
      <span>{readings.data?.readings.slice(0,3).map(r=>`${human(r.id)} ${typeof r.observed==='number'?rounded(r.observed,2):r.observed ?? '—'} ${r.unit}`).join(' · ')}</span></div>
    <div className="scene-legend">{[['#9574bc','Lift & Panel'],['#d99959','Chiller & Pump'],['#38b8cf','Cooling Loop'],['#d69920','Amber pulse · deterioration'],['#dc4045','Red pulse · critical origin'],['#d69920','Solid amber · consequence'],['#23945c','Green · verified recovery'],['#718096','Diamond · stale'],['#d99b22','Diamond · sensor']].map(([c,label])=><span key={label}><i style={{background:c}}/>{label}</span>)}</div>
  </div>
}
