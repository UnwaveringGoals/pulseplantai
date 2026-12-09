import * as T from 'three'

type P = [number,number,number]
export const CAD={exterior:0xc8cbcd,internal:0x92979c,edge:0x50555a,accent:0xe8a568}
export const ASSET_IDS=['LFT-01','EP-01','CHL-01','PMP-02','CL-01'] as const
export type FlowPath={curve:T.CurvePath<T.Vector3>;asset:string;electrical:boolean}
export function roundedPath(points:P[],radius=.26) {
  const path=new T.CurvePath<T.Vector3>(),vertices=points.map(p=>new T.Vector3(...p))
  let previous=vertices[0]
  for(let i=1;i<vertices.length-1;i++) {
    const a=vertices[i-1],b=vertices[i],c=vertices[i+1],cut=Math.min(radius,a.distanceTo(b)/3,b.distanceTo(c)/3)
    const incoming=b.clone().add(a.clone().sub(b).normalize().multiplyScalar(cut)),outgoing=b.clone().add(c.clone().sub(b).normalize().multiplyScalar(cut))
    path.add(new T.LineCurve3(previous,incoming));path.add(new T.QuadraticBezierCurve3(incoming,b,outgoing));previous=outgoing
  }
  path.add(new T.LineCurve3(previous,vertices[vertices.length-1]));return path
}

export function createPlantModel(scene:T.Scene) {
  const geometries=new Set<T.BufferGeometry>(),materials=new Set<T.Material>(),textures=new Set<T.Texture>()
  const geometry=<G extends T.BufferGeometry>(g:G)=>{geometries.add(g);return g}
  const mat=(color:number,extra:T.MeshStandardMaterialParameters={})=>{const m=new T.MeshStandardMaterial({color,roughness:.74,metalness:.15,...extra});materials.add(m);return m}
  const exterior=mat(CAD.exterior),inside=mat(CAD.internal),dark=mat(CAD.edge),floorMat=mat(0xd6d8d8),white=mat(0xeeeedd),rubber=mat(0x64696c)
  const edgeMaterial=new T.LineBasicMaterial({color:CAD.edge,transparent:true,opacity:.62});materials.add(edgeMaterial)
  const cube=geometry(new T.BoxGeometry(1,1,1)),cylinder=geometry(new T.CylinderGeometry(1,1,1,24)),edgeCache=new Map<T.BufferGeometry,T.EdgesGeometry>()
  const profile=new T.Shape();profile.moveTo(-.47,-.47);profile.lineTo(.47,-.47);profile.lineTo(.47,.47);profile.lineTo(-.47,.47);profile.closePath()
  const bevelled=geometry(new T.ExtrudeGeometry(profile,{depth:.94,steps:1,bevelEnabled:true,bevelSegments:1,bevelSize:.03,bevelThickness:.03}));bevelled.translate(0,0,-.47)
  const groups:Record<string,T.Group>={},components:Record<string,T.Group>={},housings:Record<string,T.MeshStandardMaterial[]>={},rotors:Record<string,T.Object3D[]>={}
  const part=(parent:T.Object3D,id:string,pos:P=[0,0,0])=>{const g=new T.Group();g.position.set(...pos);g.name=id;g.userData.component=id;parent.add(g);components[id]=g;return g}
  const add=(parent:T.Object3D,g:T.BufferGeometry,m:T.Material,pos:P=[0,0,0],scale:P=[1,1,1],edges=true)=>{
    const mesh=new T.Mesh(g,m);mesh.position.set(...pos);mesh.scale.set(...scale);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh)
    if(edges){let e=edgeCache.get(g);if(!e){e=geometry(new T.EdgesGeometry(g,35));edgeCache.set(g,e)}const lines=new T.LineSegments(e,edgeMaterial);lines.raycast=()=>{};mesh.add(lines)}return mesh
  }
  const box=(p:T.Object3D,pos:P,size:P,m:T.Material=exterior)=>add(p,cube,m,pos,size)
  const rod=(p:T.Object3D,a:P,b:P,r:number,m:T.Material=exterior)=>{
    const v=new T.Vector3(...a),w=new T.Vector3(...b),mesh=add(p,cylinder,m,v.clone().add(w).multiplyScalar(.5).toArray() as P,[r,v.distanceTo(w),r]);mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),w.sub(v).normalize());return mesh
  }
  const shell=(id:string)=>{const m=mat(CAD.exterior,{transparent:true});housings[id]??=[];housings[id].push(m);return m}
  const ring=(p:T.Object3D,pos:P,r:number,tube:number,m:T.Material=dark,axis='z')=>{const mesh=add(p,geometry(new T.TorusGeometry(r,tube,8,40)),m,pos,[1,1,1],false);if(axis==='y')mesh.rotation.x=Math.PI/2;return mesh}
  const repeat=(p:T.Object3D,g:T.BufferGeometry,m:T.Material,transforms:{p:P;s:P;q?:T.Quaternion}[])=>{
    const instance=new T.InstancedMesh(g,m,transforms.length),dummy=new T.Object3D();transforms.forEach((item,i)=>{dummy.position.set(...item.p);dummy.scale.set(...item.s);dummy.quaternion.copy(item.q??new T.Quaternion());dummy.updateMatrix();instance.setMatrixAt(i,dummy.matrix)});instance.castShadow=true;instance.receiveShadow=true;p.add(instance);return instance
  }
  const flange=(p:T.Object3D,pos:P,axis:P=[0,0,1],radius=.24)=>{
    const g=new T.Group();g.position.set(...pos);g.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),new T.Vector3(...axis));p.add(g)
    add(g,cylinder,inside,[0,0,0],[radius,.09,radius]);repeat(g,cylinder,dark,Array.from({length:8},(_,i)=>({p:[Math.cos(i*Math.PI/4)*radius*.78,.065,Math.sin(i*Math.PI/4)*radius*.78] as P,s:[.025,.055,.025] as P})));return g
  }
  const pipe=(p:T.Object3D,points:P[],radius=.12,m:T.Material=exterior)=>{const curve=roundedPath(points);add(p,geometry(new T.TubeGeometry(curve,Math.max(24,points.length*12),radius,12,false)),m,[0,0,0],[1,1,1],false);return curve}
  const base=(p:T.Object3D,w:number,d:number)=>{box(p,[0,.12,0],[w,.24,d],inside);for(const x of [-w/2+.14,w/2-.14])for(const z of [-d/2+.14,d/2-.14])rod(p,[x,.24,z],[x,.3,z],.055,dark)}
  const motor=(p:T.Object3D,center:P,length:number,radius:number)=>{
    const g=new T.Group();g.position.set(...center);p.add(g);rod(g,[0,0,-length/2],[0,0,length/2],radius,shell(p.name.split('.')[0]));
    repeat(g,cube,inside,Array.from({length:16},(_,i)=>{const a=i*Math.PI/8;return {p:[Math.cos(a)*radius,Math.sin(a)*radius,0] as P,s:[.045,.11,length*.84] as P,q:new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),a-Math.PI/2)}}));
    for(const z of [-length/2,length/2])flange(g,[0,0,z],[0,0,1],radius*1.05)
    box(g,[radius*.75,radius*.7,0],[.32,.25,.3],inside);return g
  }
  const label=(text:string,pos:P)=>{const canvas=document.createElement('canvas');canvas.width=384;canvas.height=80;const ctx=canvas.getContext('2d')!;ctx.fillStyle='#f7f5f1ed';ctx.fillRect(0,0,384,80);ctx.fillStyle='#50555a';ctx.fillRect(0,0,6,80);ctx.font='600 30px sans-serif';ctx.textAlign='center';ctx.fillText(text,194,51);const texture=new T.CanvasTexture(canvas);textures.add(texture);const m=new T.SpriteMaterial({map:texture,depthTest:false});materials.add(m);const sprite=new T.Sprite(m);sprite.position.set(...pos);sprite.scale.set(1.9,.4,1);scene.add(sprite)}
  const structure=new T.Group();structure.name='Structure';scene.add(structure)
  box(structure,[0,-.23,0],[16,.46,16],floorMat)
  // Fine platform grid and drainage edges retain an engineering scale reference.
  for(let i=-7;i<=7;i++){rod(structure,[-7.7,.008,i],[7.7,.008,i],.007,inside);rod(structure,[i,.008,-7.7],[i,.008,7.7],.007,inside)}
  const walls=new T.Group();structure.add(walls);walls.visible=false;const wallMaterial=mat(0xc8cbcd,{transparent:true})
  box(walls,[0,2,-7.95],[16,4,.15],wallMaterial);box(walls,[-7.95,2,0],[.15,4,16],wallMaterial)
  for(const x of [-7.8,0,7.8])box(walls,[x,2,-7.8],[.17,4,.17],inside)
  for(const z of [-4,4]){box(walls,[-7.84,2,z],[.18,1.4,2],dark);repeat(walls,cube,inside,Array.from({length:10},(_,i)=>({p:[-7.72,1.4+i*.12,z] as P,s:[.07,.045,1.8] as P})))}
  box(structure,[0,.52,1.6],[1.3,.12,10.6],inside)
  repeat(structure,cube,dark,Array.from({length:72},(_,i)=>({p:[0,.6,-3.6+i*.146] as P,s:[1.3,.035,.045] as P})))
  for(const x of [-.78,.78]){for(const y of [1.1,1.65])rod(structure,[x,y,-3.6],[x,y,6.8],.025,inside);for(let z=-3.6;z<7;z+=1.3){rod(structure,[x,0,z],[x,1.65,z],.035,inside);box(structure,[x,.1,z],[.22,.2,.22],inside)}}
  box(structure,[0,.18,7.35],[1.3,.36,.35],inside);box(structure,[0,.27,7],[1.3,.54,.35],inside)
  const placements:Record<string,P>={'LFT-01':[-5.25,0,-4.7],'EP-01':[1.25,0,-6.5],'CHL-01':[4.5,0,1.8],'PMP-02':[2.1,0,4.25],'CL-01':[-4.55,0,3.2]}
  for(const id of ASSET_IDS){const g=new T.Group();g.position.set(...placements[id]);g.name=id;g.userData.asset=id;groups[id]=g;scene.add(g);housings[id]=[];rotors[id]=[]}
  // LFT-01: cabin travel is compressed to the illustrative six-metre shaft.
  const lift=groups['LFT-01'];base(lift,3.2,3.3)
  for(const x of [-1.35,1.35])for(const z of [-1.2,1.2])box(lift,[x,3,z],[.14,5.6,.14],inside)
  for(const y of [.35,3,5.7])for(const z of [-1.2,1.2])box(lift,[0,y,z],[2.85,.13,.14],inside)
  for(const x of [-1.13,1.13])box(lift,[x,3,0],[.10,5.45,.13],dark)
  const cabin=part(lift,'LFT-01.car',[0,.35,0]),carHousing=shell('LFT-01')
  box(cabin,[0,.06,0],[2,.12,2],inside);box(cabin,[0,1.92,0],[2,.1,2],inside)
  for(const x of [-.98,.98])box(cabin,[x,1,0],[.06,1.8,2],carHousing)
  box(cabin,[0,1,-.98],[2,1.8,.06],carHousing)
  const door=part(cabin,'LFT-01.door'),leftDoor=new T.Group(),rightDoor=new T.Group();door.add(leftDoor,rightDoor);leftDoor.position.x=-.47;rightDoor.position.x=.47
  box(leftDoor,[0,1,.99],[.92,1.8,.055],exterior);box(rightDoor,[0,1,.99],[.92,1.8,.055],exterior)
  box(door,[0,2,1],[2.2,.12,.13],dark);for(const x of [-.8,.8])rod(door,[x,2.1,.95],[x,2.1,1.05],.09,inside)
  const liftMotor=part(lift,'LFT-01.motor',[0,5.88,0]);box(lift,[0,5.55,0],[2.9,.15,2.6],inside)
  const traction=motor(liftMotor,[-.45,0,0],.65,.3);traction.rotation.y=Math.PI/2
  const sheave=new T.Group();sheave.position.set(.25,0,0);liftMotor.add(sheave);sheave.rotation.y=Math.PI/2;ring(sheave,[0,0,0],.37,.065,inside);rod(sheave,[0,0,-.12],[0,0,.12],.12,dark)
  for(let a=0;a<6;a++){const angle=a*Math.PI/3;rod(sheave,[0,0,0],[Math.cos(angle)*.32,Math.sin(angle)*.32,0],.023,inside)}rotors['LFT-01'].push(sheave)
  const counterweight=new T.Group();lift.add(counterweight);box(counterweight,[0,1.6,-1.4],[.9,1.2,.12],inside)
  const cables:T.Mesh[]=[];for(const x of [.15,.25,.35]){cables.push(rod(lift,[x,2.3,.32],[x,5.88,.32],.012,dark));cables.push(rod(lift,[x,1.6,-1.4],[x,5.88,-1.4],.012,dark));pipe(lift,[[x,5.88,-.32],[x,6.05,-.7],[x,6.05,-1.2],[x,5.88,-1.4]],.012,dark)}
  // EP-01: common busbars, addressable breaker bank and separable cabinet skins.
  const panel=groups['EP-01'];base(panel,7,1.25);const enclosure=part(panel,'EP-01.enclosure'),breakers=part(panel,'EP-01.breaker'),busbars=part(panel,'EP-01.busbar'),breakerLevers:T.Mesh[]=[]
  for(let i=0;i<5;i++){const x=-2.72+i*1.36,m=shell('EP-01');box(enclosure,[x,1.65,-.5],[1.32,2.8,.08],m);box(enclosure,[x,3.05,0],[1.34,.08,1.1],m);for(const dx of [-.65,.65])box(enclosure,[x+dx,1.65,0],[.045,2.8,1.1],m)
    add(enclosure,bevelled,m,[x,1.65,.55],[1.25,2.75,.055]);rod(enclosure,[x+.42,1.4,.60],[x+.42,1.8,.60],.023,dark);box(enclosure,[x,2.55,.59],[.58,.23,.04],dark)
    for(let k=0;k<3;k++){box(breakers,[x,1+k*.52,.08],[.7,.36,.6],dark);breakerLevers.push(box(breakers,[x,1+k*.52,.4],[.12,.21,.06],inside))}
  }
  for(const y of [.7,.9,1.1])box(busbars,[0,y,-.24],[6.6,.055,.13],inside)
  // One coherent packaged air-cooled chiller: upper condenser coils/fans, lower
  // water evaporator and hermetic compressor. Ventilation is schematic.
  const chiller=groups['CHL-01'];base(chiller,3.05,5.1);const compressor=part(chiller,'CHL-01.compressor',[-.72,.9,.6]),evaporator=part(chiller,'CHL-01.evaporator')
  const compressorBody=rod(compressor,[0,-.3,0],[0,.55,0],.4,shell('CHL-01'));ring(compressor,[0,.28,0],.41,.035,inside,'y')
  const compressorRotor=new T.Group();compressor.add(compressorRotor);rod(compressorRotor,[0,-.2,0],[0,.4,0],.15,inside);box(compressorRotor,[.2,.1,0],[.25,.12,.18],dark);rotors['CHL-01'].push(compressorRotor)
  rod(evaporator,[0,.83,-2.6],[0,.83,2.6],.43,shell('CHL-01'));for(const z of [-2.45,2.45])flange(evaporator,[0,.83,z],[0,0,1],.46)
  repeat(evaporator,cylinder,inside,Array.from({length:9},(_,i)=>({p:[Math.cos(i*.698)*.25,.83+Math.sin(i*.698)*.25,0] as P,s:[.035,4.7,.035] as P,q:new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),Math.PI/2)})))
  for(const x of [-1.35,1.35])for(const z of [-2.3,2.3])box(chiller,[x,1.55,z],[.12,2.6,.12],inside)
  box(chiller,[0,1.45,0],[2.8,.08,4.85],inside)
  for(const x of [-1.35,1.35]){const coil=box(chiller,[x,2.02,0],[.12,1.05,4.65],shell('CHL-01'));repeat(coil,cube,dark,Array.from({length:24},(_,i)=>({p:[0,0,-.47+i*.041] as P,s:[1.05,.84,.008] as P})))}
  const fans:T.Group[]=[]
  for(const z of [-1.25,1.25]){box(chiller,[0,2.65,z],[2.85,.07,2.3],shell('CHL-01'));ring(chiller,[0,2.73,z],.95,.035,inside,'y');const fan=new T.Group();fan.position.set(0,2.71,z);chiller.add(fan)
    rod(fan,[0,-.06,0],[0,.1,0],.16,inside);for(let k=0;k<6;k++){const blade=box(fan,[Math.cos(k*Math.PI/3)*.5,0,Math.sin(k*Math.PI/3)*.5],[.7,.035,.19],inside);blade.rotation.y=-k*Math.PI/3;blade.rotation.z=.12}fans.push(fan)
    for(let r=.25;r<1;r+=.18)ring(chiller,[0,2.79,z],r,.009,dark,'y')
  }
  pipe(chiller,[[-.72,1.45,.6],[-.72,1.6,-1.8],[0,1.6,-1.8],[0,.83,-1.8]],.045,inside)
  // PMP-02: all rotating drive components lie on one longitudinal Z axis.
  const pump=groups['PMP-02'];base(pump,1.65,3.05);const pumpMotor=part(pump,'PMP-02.motor',[0,.9,-.65]);motor(pumpMotor,[0,0,0],1.15,.4)
  for(const x of [-.32,.32])box(pumpMotor,[x,-.45,0],[.13,.22,.85],inside)
  const bearing=part(pump,'PMP-02.bearing',[0,.9,.16]);rod(bearing,[0,0,-.18],[0,0,.18],.27,shell('PMP-02'))
  const bearingCore=new T.Group();bearing.add(bearingCore)
  for(const z of [-.1,.1]){ring(bearingCore,[0,0,z],.16,.04,inside);repeat(bearingCore,geometry(new T.SphereGeometry(.027,8,6)),dark,Array.from({length:10},(_,i)=>({p:[Math.cos(i*Math.PI/5)*.16,Math.sin(i*Math.PI/5)*.16,z] as P,s:[1,1,1] as P})))}
  const drive=new T.Group();drive.userData.component='PMP-02.motor';drive.userData.part='shaft-and-coupling';drive.position.set(0,.9,0);pump.add(drive);rod(drive,[0,0,-1.3],[0,0,.88],.065,inside)
  for(const z of [-.2,-.08]){rod(drive,[0,0,z-.035],[0,0,z+.035],.18,dark);box(drive,[.14,0,z],[.09,.11,.09],inside)}
  const impeller=part(pump,'PMP-02.impeller',[0,.9,.75]);const impellerRotor=new T.Group();impeller.add(impellerRotor);rod(impellerRotor,[0,0,-.04],[0,0,.04],.4,inside)
  for(let i=0;i<8;i++){const a=i*Math.PI/4,b=box(impellerRotor,[Math.cos(a)*.22,Math.sin(a)*.22,.08],[.32,.07,.12],dark);b.rotation.z=a+.35}
  rod(impeller,[0,0,-.22],[0,0,.22],.52,shell('PMP-02'));ring(impeller,[0,0,.22],.52,.05,inside)
  pipe(impeller,[[0,0,.22],[0,0,1]],.14);pipe(impeller,[[0,.35,0],[0,.7,0]],.14);flange(impeller,[0,0,.7]);flange(impeller,[0,.65,0],[0,1,0]);rotors['PMP-02'].push(drive,impellerRotor)
  // CL-01: series supply/return circuit, filter body, two valves and gauges.
  const loop=groups['CL-01'],pipework=part(loop,'CL-01.pipework'),valve=part(loop,'CL-01.valve')
  const circuit:P[]=[[1.75,.9,-2.7],[-1.75,.9,-2.7],[-1.75,.9,2.7],[1.75,.9,2.7]]
  pipe(pipework,circuit);for(const x of [-1.75,1.75])for(const z of [-2.4,2.4]){box(loop,[x,.3,z],[.4,.6,.32],inside);ring(loop,[x,.9,z],.16,.025,dark);}
  const valveWheels:T.Group[]=[]
  for(const z of [-1.4,1.7]){const x=-1.75;rod(valve,[x,.9,z-.2],[x,.9,z+.2],.22,inside);flange(valve,[x,.9,z-.23]);flange(valve,[x,.9,z+.23]);rod(valve,[x,1,z],[x,1.6,z],.045,inside);const wheel=new T.Group();wheel.position.set(x,1.6,z);valve.add(wheel);ring(wheel,[0,0,0],.25,.025,dark,'y');for(let k=0;k<4;k++)rod(wheel,[0,0,0],[Math.cos(k*Math.PI/2)*.25,0,Math.sin(k*Math.PI/2)*.25],.015,dark);valveWheels.push(wheel)}
  const filter=new T.Group();filter.position.set(-1.75,.9,.1);pipework.add(filter);rod(filter,[0,0,-.35],[0,0,.35],.25,shell('CL-01'));const filterCore=new T.Group();filter.add(filterCore);repeat(filterCore,cube,dark,Array.from({length:7},(_,i)=>({p:[0,0,-.27+i*.09] as P,s:[.31,.31,.018] as P})));flange(filter,[0,0,-.4]);flange(filter,[0,0,.4])
  const gaugeNeedles:T.Group[]=[];for(const z of [-2,2.3]){rod(loop,[-1.75,.9,z],[-1.75,1.4,z],.025,inside);const gauge=new T.Group();gauge.position.set(-1.75,1.5,z);loop.add(gauge);rod(gauge,[0,0,-.04],[0,0,.04],.18,white);ring(gauge,[0,0,.05],.18,.018,dark);const needle=new T.Group();gauge.add(needle);rod(needle,[0,0,.07],[0,.14,.07],.01,dark);gaugeNeedles.push(needle)}
  box(pipework,[1.75,.9,2.2],[.32,.33,.45],inside);box(pipework,[1.75,1.13,2.2],[.2,.12,.2],dark)
  const flows:FlowPath[]=[]
  const circuitWorld=circuit.map(p=>new T.Vector3(...p).add(loop.position).toArray() as P)
  // Ports are shared endpoints; every directional marker follows rendered pipe centreline.
  const waterPaths:{p:P[];asset:string}[]=[
    {p:[[4.5,.83,4.4],[4.5,.83,6.7],[3.2,.83,6.7],[3.2,.25,6.7],[-1.6,.25,6.7],[-1.6,.9,6.7],[-1.6,.9,.5],[-2.8,.9,.5]],asset:'CHL-01'},
    {p:circuitWorld,asset:'CL-01'},
    {p:[[-2.8,.9,5.9],[-1.2,.9,5.9],[-1.2,.25,5.9],[1.2,.25,5.9],[1.2,.9,5.9],[2.1,.9,5.9],[2.1,.9,6]],asset:'CL-01'},
    {p:[[2.1,1.6,5],[1.4,1.6,5],[1.4,1.6,-1.6],[4.5,1.6,-1.6],[4.5,.83,-1.6],[4.5,.83,-.8]],asset:'PMP-02'},
    {p:[[4.5,.83,-.8],[4.5,.83,4.4]],asset:'CHL-01'},
    {p:[[2.1,.9,6],[2.1,.9,5],[2.1,1.6,5]],asset:'PMP-02'},
  ]
  for(const item of waterPaths){const curve=item.p===circuitWorld?roundedPath(item.p):pipe(scene,item.p);flows.push({curve,asset:item.asset,electrical:false})}
  for(const x of [-1.6,4.5])for(const z of [.5,6.7]){box(structure,[x,.25,z],[.3,.5,.3],inside)}
  const supply=new T.Group();scene.add(supply);const supplyNode=box(supply,[1,3.5,-7.6],[.6,.65,.35],inside);label('SUPPLY-01',[1,4.1,-7.6])
  const branches:{id:string;p:P[]}[]=[
    {id:'EP-01',p:[[1,3.5,-7.6],[1.25,3.5,-7.6],[1.25,3.05,-6.5]]},
    {id:'LFT-01',p:[[1,3.5,-7.6],[-5.25,3.5,-7.6],[-5.25,5.88,-7.6],[-5.25,5.88,-4.7]]},
    {id:'CHL-01',p:[[1,3.5,-7.6],[7.2,3.5,-7.6],[7.2,.3,-7.6],[7.2,.3,2.4],[3.78,.3,2.4],[3.78,.9,2.4]]},
    {id:'PMP-02',p:[[1,3.5,-7.6],[1,.3,-7.6],[1,.3,3.6],[2.1,.3,3.6],[2.1,.9,3.6]]},
  ]
  for(const item of branches){const curve=pipe(supply,item.p,.045,dark);flows.push({curve,asset:item.id,electrical:true})}
  for(const id of ASSET_IDS){const p=placements[id];label(id,[p[0],id==='LFT-01'?6.55:id==='EP-01'?3.55:id==='CHL-01'?3.25:2.05,p[2]])}
  const bounds=new T.Box3(new T.Vector3(-8,-.46,-8),new T.Vector3(8,6.9,8))
  const count={meshes:0,instances:0};scene.traverse(o=>{if(o instanceof T.Mesh)count.meshes++;if(o instanceof T.InstancedMesh)count.instances+=o.count})
  return {groups,components,housings,rotors,flows,walls,wallMaterial,bounds,cabin,leftDoor,rightDoor,counterweight,cables,sheave,fans,compressorBody,compressorRotor,drive,impellerRotor,bearing,bearingCore,filter,filterCore,valveWheels,gaugeNeedles,breakerLevers,supplyNode,count,
    dispose:()=>{geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());scene.traverse(o=>{if(o instanceof T.InstancedMesh)o.dispose()})}}
}
