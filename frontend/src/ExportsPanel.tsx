import { useState, type FormEvent } from 'react'
import { base, query } from './api'
import { Select, Hint } from './ui'

const kinds = ['all','telemetry','ai_findings','incident_timelines','predictions','maintenance_recommendations','schedules','work_orders','recovery','sustainability']
export function ExportsPanel({args}:{args:Record<string,string|undefined>}) {
  const [kind,setKind]=useState('all')
  const [format,setFormat]=useState('json')
  const [tariff,setTariff]=useState('')
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  const download=async(event:FormEvent)=>{
    event.preventDefault();setBusy(true);setMessage('')
    try{
      const response=await fetch(base+'/exports'+query({...args,kind,format,tariff:tariff||undefined}))
      if(!response.ok)throw new Error('Export unavailable. Review the selected scope and try again.')
      const blob=await response.blob(),url=URL.createObjectURL(blob),link=document.createElement('a')
      link.href=url;link.download='pulseplant-'+kind+'.'+format;link.click()
      window.setTimeout(()=>URL.revokeObjectURL(url),10000)
      setMessage('Export downloaded.')
    }catch(error){setMessage((error as Error).message)}finally{setBusy(false)}
  }
  return <form className="dialog-body" onSubmit={download}>
    <label>Records<Select value={kind} onChange={e=>setKind(e.target.value)}>{kinds.map(k=><option key={k} value={k}>{k.replaceAll('_',' ')}</option>)}</Select></label>
    <label>Format<Select value={format} onChange={e=>setFormat(e.target.value)}><option value="json">Structured JSON</option><option value="csv">CSV for spreadsheets</option></Select></label>
    <label>Electricity tariff (RM/kWh, optional)<input type="number" min="0" max="100" step=".001" value={tariff} onChange={e=>setTariff(e.target.value)}/></label>
    <Hint>Exports use the selected source and replay time. Telemetry includes up to 30 days by default. Units, provenance and assumptions are included.</Hint>
    <button type="submit" className="button primary" disabled={busy}>{busy?'Preparing export…':'Download export'}</button>
    {message&&<p role="status">{message}</p>}
  </form>
}
