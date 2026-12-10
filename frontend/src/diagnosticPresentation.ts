import type { Event } from './api'

export function deviation(observed: unknown, expected?: number) {
  return typeof observed==='number'&&Number.isFinite(observed)&&expected!=null&&Number.isFinite(expected)
    ? observed-expected : null
}

export function eventTitle(event: Event, label: (value:string)=>string) {
  const symptom=event.signal_id?label(event.signal_id):'Equipment abnormality'
  if(event.event==='abnormality_first_observed')return `${symptom} · first abnormal reading`
  if(event.event==='abnormality_persists')return `${symptom} · sustained abnormal readings`
  if(event.event==='sensor_validation_failed')return `${symptom} · measurement validation failed`
  if(event.event==='telemetry_overdue')return 'Telemetry overdue · current condition unavailable'
  if(event.event==='loss_of_service_observed')return 'Loss of service observed'
  return label(event.event)
}

export function elapsedSince(start: string | undefined, timestamp: string) {
  const minutes=start?(Date.parse(timestamp)-Date.parse(start))/60000:NaN
  if(!Number.isFinite(minutes)||minutes<0)return 'Before initial abnormality or timing unavailable'
  if(minutes===0)return 'At initial abnormality'
  if(minutes<1)return 'Less than 1 minute after initial abnormality'
  const total=Math.floor(minutes),days=Math.floor(total/1440),hours=Math.floor(total%1440/60),mins=total%60
  return `${days?days+'d ':''}${hours?hours+'h ':''}${mins?mins+'m ':''}after initial abnormality`
}
