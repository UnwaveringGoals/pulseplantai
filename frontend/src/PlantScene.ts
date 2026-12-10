import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { createPlantModel, CAD, ASSET_IDS } from './PlantModel'
import { damp, flowVelocity, liftPose, rpmToRadians, ROTATION_SCALE, vibrationAmplitude } from './mechanics'
import type { Analysis, Diagnostic, Monitoring } from './api'
import type { Guide } from './Solutions'

export type SceneInput={snapshot:Analysis;selected:string;part:string;inspection:'auto'|'on'|'off';guide:Guide|null;recovered:boolean;motion:boolean;fleet:Record<string,Monitoring|undefined>;staleEquipment?:string[]}
export function visualStatus(d:Diagnostic,recovered:boolean) {
  if(d.fault_category==='connectivity_interruption')return {label:'Stale telemetry · motion paused',color:0x7e858b,pulse:false,mechanical:false}
  if(d.fault_category==='sensor_error')return {label:'Sensor warning',color:0xd99b22,pulse:false,mechanical:false}
  if(recovered&&d.stage==='Healthy')return {label:'Recovery verified against comparable observations',color:0x23945c,pulse:false,mechanical:true}
  if(d.originating_equipment_id&&d.originating_equipment_id!==d.equipment_id)return {label:'Consequential abnormality',color:0xd69920,pulse:false,mechanical:true}
  if(d.severity==='critical'||d.stage==='Severe'||d.stage==='Critical')return {label:'Severe or critical · suspected origin',color:0xdc4045,pulse:true,mechanical:true}
  if(['notice','warning','urgent'].includes(d.severity))return {label:'Suspected deterioration',color:0xd69920,pulse:true,mechanical:true}
  return {label:d.stage==='Healthy'?'Normal':'Evidence limited',color:CAD.edge,pulse:false,mechanical:false}
}

export function createPlantScene(container:HTMLDivElement,initial:SceneInput,onPick:(asset:string,component:string)=>void,onHover:(asset:string,component:string)=>void) {
  const renderer=new T.WebGLRenderer({antialias:true,alpha:false});renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));renderer.setClearColor(0xf0f0ec)
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;container.appendChild(renderer.domElement)
  renderer.domElement.setAttribute('aria-label','Engineering CAD plant room. Drag to orbit, wheel to zoom, right-drag to pan. Internal components are selectable in inspection mode.')
  const scene=new T.Scene();scene.add(new T.HemisphereLight(0xffffff,0x7d858a,2.3))
  const light=new T.DirectionalLight(0xffffff,2.8);light.position.set(-8,18,12);light.castShadow=true;light.shadow.mapSize.set(1024,1024);Object.assign(light.shadow.camera,{left:-13,right:13,top:13,bottom:-13,near:.1,far:50});light.shadow.bias=-.0005;light.shadow.normalBias=.03;scene.add(light)
  const model=createPlantModel(scene),camera=new T.OrthographicCamera(-12,12,12,-12,.1,120),controls=new OrbitControls(camera,renderer.domElement)
  controls.enableDamping=true;controls.dampingFactor=.09;controls.minPolarAngle=0;controls.maxPolarAngle=Math.PI/2-.025;controls.minZoom=.4;controls.maxZoom=12;controls.autoRotateSpeed=.5
  let input=initial,last=0,elapsed=0,disposed=false,liftClock=0,waterTravel=0,energyTravel=0,pumpOmega=0,chillerOmega=0,fanOmega=0,liftOmega=0,waterVelocity=0
  const pumpEquilibrium=model.bearing.position.clone(),compressorEquilibrium=model.components['CHL-01.compressor'].position.clone(),liftEquilibrium=model.components['LFT-01.motor'].position.clone()
  const heatMaterial=new T.MeshBasicMaterial({color:0xd69920,transparent:true,opacity:.7,depthTest:false})
  const symbolGeo=new T.OctahedronGeometry(.15),thermalGeo=new T.TorusGeometry(.4,.025,8,32),flowGeo=new T.ConeGeometry(.17,.32,8)
  const helpers:Record<string,T.BoxHelper>={},selectors:Record<string,T.BoxHelper>={},markers:Record<string,T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>>={},thermal:Record<string,T.Mesh>={}
  for(const id of ASSET_IDS){helpers[id]=new T.BoxHelper(model.groups[id],0xd69920);scene.add(helpers[id]);selectors[id]=new T.BoxHelper(model.groups[id],CAD.accent);scene.add(selectors[id]);const m=new T.MeshBasicMaterial({color:0xd69920});markers[id]=new T.Mesh(symbolGeo,m);scene.add(markers[id]);thermal[id]=new T.Mesh(thermalGeo,heatMaterial);scene.add(thermal[id])}
  const guideRegion=new T.BoxHelper(model.groups['PMP-02'],0x855025);guideRegion.material.transparent=true;scene.add(guideRegion)
  const selectedComponent=new T.BoxHelper(model.groups['PMP-02'],CAD.accent);scene.add(selectedComponent)
  const supplyFault=new T.BoxHelper(model.supplyNode,0xdc4045);scene.add(supplyFault)
  const flowMaterials=[new T.MeshBasicMaterial({color:0x477e8c}),new T.MeshBasicMaterial({color:0xaa8052})]
  const flows=model.flows.map(flow=>({...flow,dots:Array.from({length:flow.electrical?2:5},()=>{const dot=new T.Mesh(flowGeo,flowMaterials[flow.electrical?1:0]);dot.renderOrder=5;scene.add(dot);return dot})}))
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
  let transition:{position:T.Vector3;target:T.Vector3;zoom:number;up:T.Vector3}|null=null
  const fit=(bounds:T.Box3,direction:T.Vector3,animate=true)=>{
    const target=bounds.getCenter(new T.Vector3()),corners=[] as T.Vector3[]
    for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z])corners.push(new T.Vector3(x,y,z).sub(target))
    const forward=direction.clone().normalize(),right=new T.Vector3().crossVectors(new T.Vector3(0,1,0),forward).normalize(),up=new T.Vector3().crossVectors(forward,right).normalize()
    const width=Math.max(...corners.map(p=>Math.abs(p.dot(right))))*2,height=Math.max(...corners.map(p=>Math.abs(p.dot(up))))*2
    const zoom=Math.min((camera.right-camera.left)/Math.max(width*1.16,1),(camera.top-camera.bottom)/Math.max(height*1.16,1),6)
    const next={position:target.clone().add(forward.multiplyScalar(33)),target,zoom,up:new T.Vector3(0,1,0)}
    if(animate&&!reduced)transition=next;else{transition=null;camera.position.copy(next.position);controls.target.copy(target);camera.up.copy(next.up);camera.zoom=zoom;camera.updateProjectionMatrix();controls.update()}
  }
  let presetIndex:number|null=0
  const preset=(n:number,animate=true)=>{presetIndex=n;const a=(45+n*90)*Math.PI/180;fit(model.bounds,n===4?new T.Vector3(0,1,.0001):new T.Vector3(Math.sin(a),.85,Math.cos(a)),animate)}
  const focus=(id:string,component?:string,view?:number)=>{presetIndex=null;const object=component&&model.components[component]||model.groups[id];if(!object)return;const bounds=new T.Box3().setFromObject(object);bounds.expandByScalar(component?.25:.35);const angle=(45+(view??0)*90)*Math.PI/180;const direction=view==null?camera.position.clone().sub(controls.target):new T.Vector3(Math.sin(angle),.85,Math.cos(angle));if(direction.length()<1)direction.set(1,.9,1);fit(bounds,direction)}
  const resize=()=>{const w=container.clientWidth,h=container.clientHeight;if(!w||!h)return;renderer.setSize(w,h);camera.left=-12*w/h;camera.right=12*w/h;camera.top=12;camera.bottom=-12;camera.updateProjectionMatrix();if(presetIndex!=null)preset(presetIndex,false)}
  const observer=new ResizeObserver(resize);observer.observe(container);resize();preset(0,false)
  let heldTurn=0
  const turn=(degrees:number)=>{heldTurn=0;controls.autoRotate=false;presetIndex=null;const target=(transition?.target??controls.target).clone(),offset=(transition?.position??camera.position).clone().sub(target);offset.applyAxisAngle(new T.Vector3(0,1,0),degrees*Math.PI/180);transition={position:target.clone().add(offset),target,zoom:transition?.zoom??camera.zoom,up:new T.Vector3(0,1,0)}}
  const holdTurn=(direction:number)=>{transition=null;controls.autoRotate=false;heldTurn=direction;if(direction)presetIndex=null}
  const interrupt=()=>{heldTurn=0;transition=null;presetIndex=null};controls.addEventListener('start',interrupt)
  const pointer=new T.Vector2(),ray=new T.Raycaster();let downX=0,downY=0,lastHover=''
  const hit=(event:PointerEvent)=>{const r=renderer.domElement.getBoundingClientRect();pointer.set((event.clientX-r.left)/r.width*2-1,-(event.clientY-r.top)/r.height*2+1);ray.setFromCamera(pointer,camera)
    const hits=ray.intersectObjects(Object.values(model.groups),true)
    for(const found of hits){if(!(found.object instanceof T.Mesh))continue;const material=found.object.material as T.Material;if(material.transparent&&material.opacity<.5)continue
      let object:T.Object3D|null=found.object,asset='',component='';while(object){component||=object.userData.component??'';asset||=object.userData.asset??'';object=object.parent}if(asset)return {asset,component}}
    return {asset:'',component:''}}
  const down=(e:PointerEvent)=>{downX=e.clientX;downY=e.clientY},up=(e:PointerEvent)=>{if(Math.hypot(e.clientX-downX,e.clientY-downY)<5){const h=hit(e);if(h.asset)onPick(h.asset,h.component)}}
  const move=(e:PointerEvent)=>{const h=hit(e),key=h.asset+h.component;if(key!==lastHover){lastHover=key;onHover(h.asset,h.component)}renderer.domElement.style.cursor=h.asset?'pointer':'grab'},leave=()=>{lastHover='';onHover('','')}
  renderer.domElement.addEventListener('pointerdown',down);renderer.domElement.addEventListener('pointerup',up);renderer.domElement.addEventListener('pointermove',move);renderer.domElement.addEventListener('pointerleave',leave)
  const numeric=(d:Diagnostic,key:string)=>{const data=input.fleet[d.equipment_id];if(input.staleEquipment?.includes(d.equipment_id)||d.fault_category==='connectivity_interruption'||['implausible','flatlined','missing','stale'].some(q=>d.data_quality[q]?.includes(key)))return undefined;const r=data?.readings.find(item=>item.id===key)?.observed;return typeof r==='number'&&Number.isFinite(r)?r:undefined}
  const thermalTarget=(d:Diagnostic)=>model.components[d.component_id??'']??model.components[d.equipment_id+'.motor']??model.components[d.equipment_id+'.compressor']??model.groups[d.equipment_id]
  renderer.setAnimationLoop(ms=>{
    if(disposed)return
    const dt=Math.min(.05,last?(ms-last)/1000:0);last=ms;elapsed+=dt;const moving=input.motion&&!reduced,step=moving?dt:0
    if(transition){
      const alpha=1-Math.exp(-5*dt),current=new T.Spherical().setFromVector3(camera.position.clone().sub(controls.target)),goal=new T.Spherical().setFromVector3(transition.position.clone().sub(transition.target))
      const angleDelta=Math.atan2(Math.sin(goal.theta-current.theta),Math.cos(goal.theta-current.theta))
      current.theta+=angleDelta*alpha;current.phi=T.MathUtils.lerp(current.phi,goal.phi,alpha);current.radius=T.MathUtils.lerp(current.radius,goal.radius,alpha)
      controls.target.lerp(transition.target,alpha);camera.position.copy(controls.target).add(new T.Vector3().setFromSpherical(current));camera.zoom=damp(camera.zoom,transition.zoom,dt,5);camera.updateProjectionMatrix()
      if(Math.abs(angleDelta)<.0005&&Math.abs(current.phi-goal.phi)<.0005&&controls.target.distanceTo(transition.target)<.01&&Math.abs(camera.zoom-transition.zoom)<.002){camera.position.copy(transition.position);controls.target.copy(transition.target);camera.zoom=transition.zoom;camera.updateProjectionMatrix();transition=null}
    }
    controls.update(dt)
    if(heldTurn){const offset=camera.position.clone().sub(controls.target);offset.applyAxisAngle(new T.Vector3(0,1,0),heldTurn*dt*.9);camera.position.copy(controls.target).add(offset);camera.lookAt(controls.target)}
    const get=(id:string)=>input.snapshot.equipment.find(d=>d.equipment_id===id)!,pump=get('PMP-02'),chiller=get('CHL-01'),lift=get('LFT-01'),loop=get('CL-01'),panel=get('EP-01')
    const running=(d:Diagnostic)=>!input.staleEquipment?.includes(d.equipment_id)&&d.operating_mode!=='unpowered'&&d.operating_mode!=='shutdown'&&d.fault_category!=='connectivity_interruption'
    const pumpRPM=numeric(pump,'rotational_speed'),chillerPower=numeric(chiller,'power_draw'),liftSpeed=numeric(lift,'travel_speed'),demand=numeric(chiller,'cooling_demand')
    // Only the pump carries an RPM sensor. Chiller/fan speed is an explicitly
    // illustrative load proxy; lift traction derives from measured travel speed.
    pumpOmega=damp(pumpOmega,running(pump)&&pumpRPM!=null?rpmToRadians(pumpRPM)*ROTATION_SCALE:0,dt)
    chillerOmega=damp(chillerOmega,running(chiller)&&chillerPower!=null&&chillerPower>0?2:0,dt)
    fanOmega=damp(fanOmega,running(chiller)&&chillerPower!=null&&chillerPower>0&&demand!=null?rpmToRadians(300+6*demand)*ROTATION_SCALE:0,dt)
    const validLift=running(lift)&&input.fleet['LFT-01']?.readings.find(r=>r.id==='fault_status')?.observed==='normal'&&liftSpeed!=null&&liftSpeed>0&&numeric(lift,'travel_duration')!=null&&numeric(lift,'door_opening_duration')!=null&&numeric(lift,'door_closing_duration')!=null
    if(validLift)liftClock+=step
    const pose=liftPose(liftClock,liftSpeed??.01,numeric(lift,'travel_duration')??10,numeric(lift,'door_opening_duration')??2,numeric(lift,'door_closing_duration')??2)
    liftOmega=damp(liftOmega,validLift?pose.travelDirection*(liftSpeed??0)/.37:0,dt)
    if(moving){if(pumpRPM!=null)for(const rotor of model.rotors['PMP-02'])rotor.rotation.z+=pumpOmega*step;if(chillerPower!=null){model.compressorRotor.rotation.y+=chillerOmega*step;model.fans.forEach(f=>f.rotation.y+=fanOmega*step)}if(liftSpeed!=null)model.sheave.rotation.z+=liftOmega*step;if(validLift){model.cabin.position.y=pose.height;model.counterweight.position.y=2.95-pose.height;model.leftDoor.position.x=-.47-pose.door*.7;model.rightDoor.position.x=.47+pose.door*.7}}
    // Cable endpoints follow their cabin/counterweight, not free-floating motion.
    model.cables.forEach((c,i)=>{const end=i%2===0?model.cabin.position.y+1.98:model.counterweight.position.y+2.2;c.position.y=(5.88+end)/2;c.scale.y=5.88-end})
    const visualVibration=(d:Diagnostic,key:string)=>{const r=input.fleet[d.equipment_id]?.readings.find(r=>r.id===key);return moving&&d.originating_equipment_id===d.equipment_id&&d.fault_category==='mechanical_deterioration'?vibrationAmplitude(numeric(d,key),typeof r?.expected==='number'?r.expected:undefined,r?.band??undefined):0}
    const shake=(o:T.Object3D,home:T.Vector3,amplitude:number)=>{o.position.x=home.x+amplitude*Math.sin(elapsed*17);o.position.y=home.y+amplitude*.5*Math.sin(elapsed*23);o.position.z=home.z}
    shake(model.bearing,pumpEquilibrium,visualVibration(pump,'vibration'));shake(model.components['CHL-01.compressor'],compressorEquilibrium,visualVibration(chiller,'compressor_vibration'));shake(model.components['LFT-01.motor'],liftEquilibrium,visualVibration(lift,'motor_vibration'))
    const selected=get(input.selected),guide=input.guide,stage=guide?.stage??-1,hasGuide=!!guide
    for(const id of ASSET_IDS){const d=get(id),stale=input.staleEquipment?.includes(id),status=visualStatus(stale?{...d,fault_category:'connectivity_interruption'}:d,input.recovered&&id===input.selected),precise=d.component_id&&model.components[d.component_id],origin=!d.originating_equipment_id||d.originating_equipment_id===id
      const target=origin&&precise?precise:model.groups[id],helper=helpers[id];helper.visible=status.mechanical;helper.setFromObject(target);helper.material.color.setHex(status.color);helper.material.transparent=true;helper.material.opacity=status.pulse&&!reduced?.55+.45*(Math.sin(elapsed*1.4)+1)/2:1
      selectors[id].visible=id===input.selected;selectors[id].setFromObject(model.groups[id])
      const marker=markers[id];marker.visible=!!stale||['sensor_error','connectivity_interruption'].includes(d.fault_category);marker.material.color.setHex(status.color);const sensorPart=d.data_quality.flatlined?.includes('vibration')?model.components[id+'.bearing']:thermalTarget(d);new T.Box3().setFromObject(sensorPart??model.groups[id]).getCenter(marker.position);marker.position.y+=.6
      const tempSignal=d.current_symptoms.find(s=>s.signal_id.includes('temperature'));thermal[id].visible=!!tempSignal&&numeric(d,tempSignal.signal_id)!=null&&d.fault_category!=='sensor_error';new T.Box3().setFromObject(thermalTarget(d)).getCenter(thermal[id].position)
      const auto=!!precise&&status.mechanical&&origin&&d.fault_category!=='sensor_error',guideReveal=hasGuide&&id===input.selected&&stage>=1&&stage<=3
      const reveal=id===input.selected&&input.inspection!=='off'&&(input.inspection==='on'||guideReveal||(!hasGuide&&auto))
      for(const material of model.housings[id]){material.opacity=damp(material.opacity,reveal?.18:1,dt,6);material.depthWrite=material.opacity>.95}
    }
    // Family-specific inspection targets. The manual component choice does not
    // become diagnostic evidence or change AI localisation.
    let guideTarget:T.Object3D=model.groups[input.selected]
    if(hasGuide&&stage>0){if(selected.component_id&&model.components[selected.component_id])guideTarget=model.components[selected.component_id];else if(guide?.intervention.family==='hydraulic')guideTarget=model.filter;else if(guide?.intervention.family==='electrical')guideTarget=model.components['EP-01.breaker']}
    guideRegion.visible=hasGuide&&stage===3;guideRegion.setFromObject(guideTarget)
    selectedComponent.visible=!!input.part&&!!model.components[input.part];if(selectedComponent.visible)selectedComponent.setFromObject(model.components[input.part])
    // Controlled component displacement is only an illustration of a service
    // region; all transformations return to assembly when the guide is reset.
    const service=guide?.intervention.id.endsWith('-service'),exploded=service&&stage===2&&input.inspection!=='off'
    model.impellerRotor.position.z=damp(model.impellerRotor.position.z,exploded&&guide?.intervention.family==='pump'&&selected.component_id==='PMP-02.impeller'?.5:0,dt)
    model.bearingCore.position.z=damp(model.bearingCore.position.z,exploded&&guide?.intervention.family==='pump'&&selected.component_id==='PMP-02.bearing'?-1.65:0,dt)
    model.filterCore.position.z=damp(model.filterCore.position.z,exploded&&guide?.intervention.family==='hydraulic'&&selected.component_id==='CL-01.pipework'?.9:0,dt)
    model.compressorRotor.position.y=damp(model.compressorRotor.position.y,exploded&&guide?.intervention.family==='chiller'?.5:0,dt)
    const valveOpening=numeric(loop,'valve_opening');if(valveOpening!=null)model.valveWheels.forEach(w=>w.rotation.y=damp(w.rotation.y,valveOpening/100*Math.PI*2,dt))
    const pressure=[numeric(loop,'supply_pressure'),numeric(loop,'return_pressure')];model.gaugeNeedles.forEach((needle,i)=>{if(pressure[i]!=null)needle.rotation.z=damp(needle.rotation.z,Math.PI*.75-pressure[i]!/8*Math.PI*1.5,dt)})
    const q=numeric(pump,'flow_rate');waterVelocity=damp(waterVelocity,q==null?0:flowVelocity(q)*.4,dt);if(q!=null)waterTravel+=step*waterVelocity;energyTravel+=step*1.5
    const powered=numeric(panel,'voltage')!=null&&(numeric(panel,'voltage')??0)>0&&input.fleet['EP-01']?.readings.find(r=>r.id==='breaker_status')?.observed==='closed'
    const breakerState=input.fleet['EP-01']?.readings.find(r=>r.id==='breaker_status')?.observed
    if(breakerState==='open'||breakerState==='closed')model.breakerLevers.forEach(lever=>lever.rotation.x=damp(lever.rotation.x,breakerState==='open'?-.65:.15,dt))
    const supplyIncident=input.snapshot.incidents.find(i=>i.originating_equipment_id==='SUPPLY-01');supplyFault.visible=!!supplyIncident;supplyFault.material.color.setHex(supplyIncident?.severity==='critical'?0xdc4045:0xd69920);supplyFault.material.transparent=true;supplyFault.material.opacity=reduced?1:.6+.4*(Math.sin(elapsed*2)+1)/2
    for(const flow of flows){const d=get(flow.asset),active=running(d)&&(flow.electrical?powered:q!=null&&q>0),length=flow.curve.getLength();flow.dots.forEach((dot,i)=>{dot.visible=active;const t=((flow.electrical?energyTravel:waterTravel)/length+i/flow.dots.length)%1;dot.position.copy(flow.curve.getPointAt(t));dot.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),flow.curve.getTangentAt(t))})}
    // Inspectable DOM metadata supports accessibility/test evidence without
    // exposing a second analytical engine or fabricated sensor measurements.
    container.dataset.motion=moving?'telemetry-driven':'paused';container.dataset.pumpRpm=pumpRPM==null?'unavailable':String(pumpRPM);container.dataset.housing=String(Math.round((model.housings[input.selected][0]?.opacity??1)*100));container.dataset.guideFamily=guide?.intervention.family??'none'
    container.dataset.pumpAngle=String(model.drive.rotation.z.toFixed(4));container.dataset.liftHeight=String(model.cabin.position.y.toFixed(4));container.dataset.doorGap=String((Math.abs(model.leftDoor.position.x)-.47).toFixed(4));container.dataset.flowVelocity=q==null?'unavailable':flowVelocity(q).toFixed(4);container.dataset.supply=powered?'energised':'no-current-evidence'
    container.dataset.bearingOffset=model.bearingCore.position.z.toFixed(3)
    if(presetIndex!=null&&!transition){camera.updateMatrixWorld();let visible=true;for(const x of [-8,8])for(const y of [-.46,6.9])for(const z of [-8,8]){const p=new T.Vector3(x,y,z).project(camera);if(Math.abs(p.x)>1.001||Math.abs(p.y)>1.001)visible=false}container.dataset.framing=visible?'complete':'clipped';container.dataset.preset=String(presetIndex)}else{container.dataset.framing=transition?'transition':'focused';container.dataset.preset='custom'}
    light.shadow.autoUpdate=false;light.shadow.needsUpdate=Math.floor(elapsed*8)!==Math.floor((elapsed-dt)*8)
    container.dataset.drawCalls=String(renderer.info.render.calls);container.dataset.componentCount=String(Object.keys(model.components).length)
    renderer.render(scene,camera)
  })
  return {model,camera,controls,preset,focus,turn,holdTurn,update:(next:SceneInput)=>{input=next},walls:(value:boolean)=>{model.walls.visible=value},opacity:(value:number)=>{model.wallMaterial.opacity=value/100;model.wallMaterial.depthWrite=value===100},rotate:(value:boolean)=>{interrupt();controls.autoRotate=value&&!reduced},
    dispose:()=>{disposed=true;observer.disconnect();renderer.setAnimationLoop(null);controls.removeEventListener('start',interrupt);controls.dispose();renderer.domElement.removeEventListener('pointerdown',down);renderer.domElement.removeEventListener('pointerup',up);renderer.domElement.removeEventListener('pointermove',move);renderer.domElement.removeEventListener('pointerleave',leave);for(const h of [...Object.values(helpers),...Object.values(selectors),guideRegion,selectedComponent,supplyFault]){h.geometry.dispose();h.material.dispose()}Object.values(markers).forEach(m=>m.material.dispose());heatMaterial.dispose();symbolGeo.dispose();thermalGeo.dispose();flowGeo.dispose();flowMaterials.forEach(m=>m.dispose());model.dispose();light.shadow.dispose();renderer.dispose();renderer.domElement.remove()}}
}
