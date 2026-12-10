import { useEffect, useState } from 'react'

export type Source = 'synthetic' | 'reported_unverified'
export type Page = 'overview' | 'equipment' | 'insights' | 'diagnostics' | 'maintenance' | 'impact'
export type Risk = { status: string; earliest_at: string; latest_at: string | null; threshold_bands: number;
  estimated_at?: string; fitted_residual_bands?: number; uncertainty: string }
export type Symptom = { signal_id: string; observed: number | string; expected?: number; residual_bands?: number; direction?: string; first_seen_at?: string; reason?: string }
export type Event = { timestamp: string; event: string; equipment_id: string; signal_id?: string; residual_bands?: number }
export type Diagnostic = {
  equipment_id: string; equipment_name: string; component_id: string | null; stage: string | null; severity: string;
  health_score: number | null; health_explanation: string; explanation: string; fault_category: string; operating_mode: string | null;
  current_symptoms: Symptom[]; predicted_symptoms: { signal_id: string; risk_window: Risk; description: string }[];
  intervention_deadline: string | null; risk_window: Risk | null; operational_consequence: string | null;
  recommended_intervention: string | null; evidence_strength: string; supporting_evidence: Record<string, unknown>[];
  contradictory_evidence: string[]; alternative_causes: string[]; first_abnormal_at: string | null;
  last_observed_at: string | null; originating_equipment_id: string | null; affected_equipment_ids: string[];
  deterioration_rate: { signal_id: string; residual_bands_per_day: number; sample_count: number } | null;
  maintenance: { last_service: string | null; last_action: string | null; planned_at: string | null; planned_duration_minutes: number | null; schedule_unsuitable?: boolean } | null;
  timeline: Event[]; data_quality: Record<string, string[]>;
  last_known_condition?: {health_score:number|null;stage:string|null;explanation:string;last_observed_at:string|null;fault_category:string};
}
export type Connectivity = {
  status:string;last_received_at:string|null;network_status:string;network_type_verified:string|null;
  equipment:{equipment_id:string;status:string;last_received_at:string|null;last_measurement_at:string|null;
    expected_interval_seconds?:number|null;transport_metadata:{synthetic_reported:boolean;simulation_label:string|null;network_type_reported:string}|null}[];
}
export type Link = { source: string; target: string; kind: string; evidence?: { reason?: string } }
export type Incident = { id: string; originating_equipment_id: string | null; affected_equipment_ids: string[];
  equipment_ids: string[]; timeline: Event[]; dependency_evidence: Link[]; severity: string; first_abnormal_at: string | null }
export type Analysis = { as_of: string; equipment: Diagnostic[]; incidents: Incident[];
  dependency_relationships: Link[]; suspected_dependency_effects: Link[]; observation_provenance: Source;
  calibration_note?: string; risk_threshold_bands: number }
export type Asset = { id: string; name: string; group: string; components: { id: string; signals: Record<string, string> }[] }
export type Catalog = { equipment: Asset[]; timezone: string }
export type Run = { id: string; scenario: string; label: string; seed: number; start: string; duration_hours: number }
export type Scenario = { id: string; label: string }
export type Notice = {
  notification_id: number; timestamp: string; incident_id: string; equipment_id: string; equipment_name: string;
  urgency: string; summary: string; reasons: string[]; risk_window: Risk | null; intervention_deadline: string | null;
  previous_urgency?: string | null; previous_risk_window?: Risk | null; previous_deadline?: string | null;
  recommended_action: string | null; symptoms: string[]; unsuitable_plans?: { equipment_id: string; planned_at: string; intervention_deadline: string }[];
}
export type Reading = { id: string; unit: string; observed: string | number | null; expected: number | null; band: number | null; deviation: number | null; observed_reason:string|null;baseline_reason:string|null }
export type Monitoring = { signal: string; unit: string; last_updated: string | null; provenance: Source;interval_seconds?:number|null;
  readings: Reading[]; context: Record<string, string | number>;
  points: { timestamp: string; observed: number | string | null; expected: number | null }[] }
export type MonitoringDetails = Monitoring & {
  gaps:{start_at:string;resumed_at:string;duration_seconds:number}[];
  maintenance_history:{performed_at:string;action:string;provenance:string}[];
  sampling_policy:string;as_of:string;interval_seconds:number|null;
  chart_unit:string;series_basis:string;
}
export type Window = { start: string; end: string; expected_demand_percent: number; load_period: string }
export type Schedule = { windows: Window[]; duration_minutes: number; deadline: string | null; redundancy: string; demand_basis: string }
export type Recovery = { status: string; pair_count: number; observed_hours: number | null; energy_change_kwh: number | null;
  record: { performed_at: string; action: string; provenance: string } | null;
  measurements: { signal_id: string; before: number; after: number; unit: string; pairs: number; after_residual_bands: number | null }[] }

export const base = '/api/v1'
export const severityOrder: Record<string, number> = { unknown: 0, normal: 1, notice: 2, warning: 3, urgent: 4, critical: 5 }
export const groups = ['Lift & Panel', 'Chiller Unit', 'Cooling Loop']
export const names: Record<string, string> = {
  healthy_operation: 'Healthy', normal_operating_variation: 'Normal variation', mechanical_deterioration: 'Mechanical deterioration',
  electrical_fault: 'Electrical fault', hydraulic_fault: 'Hydraulic fault', sensor_error: 'Sensor issue',
  connectivity_interruption: 'Connectivity interruption', insufficient_evidence: 'Insufficient evidence',
  SUPPLY: 'Shared electrical supply',
}
export const human = (value: string | undefined | null) => value ? (names[value] ?? value.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase())) : '—'
export const rounded = (value: number | undefined | null, digits = 1) => value == null ? '—' : new Intl.NumberFormat('en-MY', { maximumFractionDigits: digits }).format(value)
const zone = 'Asia/Kuala_Lumpur'
export const date = (value: string | undefined | null) => value ? new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value)).replace(',', ' ·') : '—'
export const time = (value: string | undefined | null) => value ? new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value)) : '—'
export const riskText = (risk: Risk | null | undefined) => !risk ? 'No supported risk window' : risk.status === 'threshold_reached' ? 'Threshold reached' :
  risk.latest_at ? `${date(risk.earliest_at)} – ${date(risk.latest_at)}` : `From ${date(risk.earliest_at)}`
export const priority = (severity: string) => ({ critical: 'Immediate', urgent: 'Urgent', warning: 'High', notice: 'Watch', normal: 'Routine', unknown: 'Review' }[severity] ?? 'Review')
export const replayTime = (run: Run, hour: number) => new Date(Date.parse(run.start) + hour * 3600000).toISOString()

export function query(params: Record<string, string | number | null | undefined>) {
  const entries = Object.entries(params).filter((entry): entry is [string, string | number] => entry[1] != null)
  const search = new URLSearchParams(entries.map(([key, value]) => [key, String(value)]))
  return search.size ? '?' + search.toString() : ''
}

export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  if (!response.ok) {
    let reason: unknown
    try { reason = (await response.json()).detail } catch { /* No structured error */ }
    throw new Error(typeof reason === 'string' ? reason : `Request failed (${response.status}).`)
  }
  return response.json() as Promise<T>
}

export const send = <T,>(url: string, method: string, body: unknown) =>
  request<T>(url, { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })

export function useApi<T>(url: string, revision = 0, keepPrevious: boolean | string = false) {
  const scope=typeof keepPrevious==='string'?keepPrevious:undefined
  const [value, setValue] = useState<{ url: string; scope?:string; data?: T; error?: string;receivedAt?:number }>({ url: '' })
  useEffect(() => {
    if (!url) return
    const controller = new AbortController()
    request<T>(url, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setValue({ url, scope, data,receivedAt:Date.now() }) })
      .catch(error => {
        if (!controller.signal.aborted) setValue(current => ({
          url, scope, data: current.url === url || (scope!==undefined&&current.scope===scope) ? current.data : undefined, receivedAt:current.receivedAt, error: String(error.message ?? error),
        }))
      })
    return () => controller.abort()
  }, [url, revision, scope])
  const compatible=value.url===url || keepPrevious===true || (scope!==undefined && value.scope===scope)
  return compatible ? {...value,pending:value.url!==url} : {url,pending:true}
}
