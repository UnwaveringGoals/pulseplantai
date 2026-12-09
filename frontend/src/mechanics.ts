// Visual kinematics only. These functions do not diagnose equipment.
export const ROTATION_SCALE = 1 / 120
export const PIPE_RADIUS_M = .12
export const rpmToRadians = (rpm:number) => rpm * 2 * Math.PI / 60
export const flowVelocity = (m3h:number, radius=PIPE_RADIUS_M) => Math.max(0,m3h) / 3600 / (Math.PI * radius * radius)
export const damp = (current:number, target:number, dt:number, response=3) => {
  const next=current+(target-current)*(1-Math.exp(-response*Math.max(0,dt)))
  return Math.abs(next-target)<1e-7?target:next
}
export const smooth = (t:number) => {const u=Math.max(0,Math.min(1,t));return Math.max(0,Math.min(1,u*u*u*(10+u*(-15+6*u))))}
export function liftPose(seconds:number,speed:number,travelSeconds:number,openSeconds:number,closeSeconds:number) {
  const trip=Math.max(travelSeconds,1.875*2.6/Math.max(speed,.01)),open=Math.max(.5,openSeconds),close=Math.max(.5,closeSeconds)
  const dwell=open+close+1,half=trip+dwell,phase=((seconds%(2*half))+2*half)%(2*half),up=phase<half,p=phase%half
  const door=p<open?smooth(p/open):p<open+1?1:p<dwell?1-smooth((p-open-1)/close):0
  const progress=p<dwell?0:smooth((p-dwell)/trip)
  return {height:.35+2.6*(up?progress:1-progress),door,travelDirection:p>dwell?(up?1:-1):0}
}
export function vibrationAmplitude(observed:number|undefined,expected:number|undefined,band:number|undefined) {
  if(observed==null||expected==null||!band||!Number.isFinite(observed))return 0
  return Math.min(.045,Math.max(0,(observed-expected)/band-1)*.006)
}
