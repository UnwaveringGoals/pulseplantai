export function telemetryState({now,lastMeasurement,lastSuccess,interval=15,error=false,replayAt}:{now:number;lastMeasurement?:string|null;lastSuccess?:number;interval?:number;error?:boolean;replayAt?:string}) {
  if(!lastMeasurement||!Number.isFinite(Date.parse(lastMeasurement)))return {label:'Disconnected',stale:true}
  const cadence=Number.isFinite(interval)&&interval>0?interval:15
  const measurementAge=((replayAt?Date.parse(replayAt):now)-Date.parse(lastMeasurement))/1000
  const requestAge=lastSuccess?(now-lastSuccess)/1000:Infinity
  if(error||requestAge>45||measurementAge>3*cadence)return {label:'Stale / disconnected',stale:true}
  if(measurementAge>1.5*cadence||requestAge>30)return {label:'Delayed',stale:false}
  return {label:replayAt?'Synthetic replay':'Receiving telemetry',stale:false}
}
