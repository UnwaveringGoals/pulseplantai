import {readFile} from 'node:fs/promises'
import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import ts from 'typescript'
import * as T from 'three'
const moduleFrom=async name=>{let source=await readFile(new URL('./src/'+name+'.ts',import.meta.url),'utf8');source=source.replace("from 'three'",`from '${import.meta.resolve('three')}'`);return import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText).toString('base64'))}
const {rpmToRadians,flowVelocity,damp,liftPose,vibrationAmplitude}=await moduleFrom('mechanics')
test('unit conversions and bounded vibration are physically consistent',()=>{
  assert.ok(Math.abs(rpmToRadians(60)-2*Math.PI)<1e-12)
  assert.ok(Math.abs(flowVelocity(36,.1)-.01/(Math.PI*.01))<1e-12)
  assert.equal(flowVelocity(0),0);assert.equal(vibrationAmplitude(undefined,2,.2),0)
  assert.equal(vibrationAmplitude(200,2,.2),.045)
})
test('acceleration damping is frame independent and decelerates to rest',()=>{
  let slow=0,fast=0
  for(let i=0;i<30;i++)slow=damp(slow,10,1/30)
  for(let i=0;i<120;i++)fast=damp(fast,10,1/120)
  assert.ok(Math.abs(slow-fast)<1e-10)
  assert.ok(damp(10,0,1)<1)
  let displaced=-1.65;for(let i=0;i<300;i++)displaced=damp(displaced,0,1/30)
  assert.equal(displaced,0,'inspection reset restores the exact assembly transform')
})
test('lift cabin is bounded and doors stay shut during travel',()=>{
  for(let t=0;t<160;t+=.05){const pose=liftPose(t,1.6,8.125,2.2,2.4);assert.ok(pose.height>=.35&&pose.height<=2.95);assert.ok(pose.door>=0&&pose.door<=1);if(pose.travelDirection)assert.equal(pose.door,0)}
})
test('CAD assembly has a square floor, all backend components and a closed hydraulic circuit',async()=>{
  // Canvas labels are stubbed; geometry and curve topology use the actual Three implementation.
  const previous=globalThis.document;globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>({fillRect(){},fillText(){}})})}
  try{
    const {createPlantModel}=await moduleFrom('PlantModel'),scene=new T.Scene(),model=createPlantModel(scene)
    assert.equal(model.bounds.max.x-model.bounds.min.x,16);assert.equal(model.bounds.max.z-model.bounds.min.z,16)
    const floor=new T.Box3().setFromObject(scene.getObjectByName('Structure').children[0])
    assert.equal(floor.max.x-floor.min.x,16);assert.equal(floor.max.z-floor.min.z,16)
    assert.deepEqual(Object.keys(model.components).sort(),['LFT-01.motor','LFT-01.car','LFT-01.door','EP-01.enclosure','EP-01.breaker','EP-01.busbar','CHL-01.compressor','CHL-01.evaporator','PMP-02.motor','PMP-02.bearing','PMP-02.impeller','CL-01.pipework','CL-01.valve'].sort())
    const paths=model.flows.filter(p=>!p.electrical),ends=paths.flatMap(p=>[p.curve.getPoint(0),p.curve.getPoint(1)])
    for(const end of ends)assert.equal(ends.filter(other=>end.distanceTo(other)<1e-6).length,2,'unmatched hydraulic port '+end.toArray())
    assert.equal(model.flows.filter(p=>p.electrical).length,4)
    assert.ok(paths.every(p=>p.asset!=='LFT-01'))
    assert.equal(model.rotors['PMP-02'].length,2)
    for(const group of Object.values(model.groups)){const b=new T.Box3().setFromObject(group);assert.ok(b.min.y>=-.001);assert.ok(b.min.x>=-8&&b.max.x<=8&&b.min.z>=-8&&b.max.z<=8)}
    const assets=Object.entries(model.groups)
    for(let i=0;i<assets.length;i++)for(let j=i+1;j<assets.length;j++)assert.ok(!new T.Box3().setFromObject(assets[i][1]).intersectsBox(new T.Box3().setFromObject(assets[j][1])),'equipment envelopes overlap: '+assets[i][0]+' / '+assets[j][0])
    assert.ok(model.count.instances>150)
    model.dispose()
  }finally{globalThis.document=previous}
})
