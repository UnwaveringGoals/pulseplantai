import type { ReactNode, SelectHTMLAttributes } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, ChevronDown, CircleHelp, Droplets, Fan, MoveVertical, Zap } from 'lucide-react'
import { human } from './api'

export const equipmentIcon = (id: string) => id === 'LFT-01' ? MoveVertical : id === 'EP-01' ? Zap : id === 'CL-01' ? Droplets : Fan

export function AssetIcon({ id }: { id: string }) {
  const Icon = equipmentIcon(id)
  return <span className={`asset-icon ${id.toLowerCase()}`}><Icon size={19} strokeWidth={1.8} /></span>
}

export function Badge({ severity = 'unknown', children }: { severity?: string; children: ReactNode }) {
  return <span className={`badge tone-${severity}`}><span />{children}</span>
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <span className="select-wrap"><select {...props} /><ChevronDown size={15} aria-hidden="true" /></span>
}

export function Heading({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <header className="page-heading"><div><h1>{title}</h1><p>{description}</p></div>{action}</header>
}

export function Card({ title, subtitle, action, children, className = '' }: {
  title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string
}) {
  return <section className={`card ${className}`}><header className="card-head">
    <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</header>{children}</section>
}

export function Empty({ title, children, error = false }: { title: string; children?: ReactNode; error?: boolean }) {
  const Icon = error ? AlertTriangle : CheckCircle2
  return <div className={`empty ${error ? 'empty-error' : ''}`}><Icon size={23} /><div><strong>{title}</strong>{children && <p>{children}</p>}</div></div>
}

export function Hint({ children, alert = false }: { children: ReactNode; alert?: boolean }) {
  return <div className={`hint ${alert ? 'hint-alert' : ''}`}>{alert ? <AlertCircle size={17} /> : <CircleHelp size={17} />}<div>{children}</div></div>
}

export function Term({ title, children }: { title: string; children: ReactNode }) {
  return <span className="term" tabIndex={0}>{children}<span role="tooltip">{title}</span></span>
}

export function GroupTitle({ group }: { group: string }) {
  return <span className="group-title">{human(group)}</span>
}
