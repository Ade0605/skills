import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'

export function Panel({ children, className = '', title, eyebrow, action }: { children: ReactNode; className?: string; title?: string; eyebrow?: string; action?: ReactNode }) {
  return <section className={`panel ${className}`}>
    {(title || eyebrow || action) && <header className="panel-header">
      <div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}{title && <h2 className="panel-title">{title}</h2>}</div>
      {action}
    </header>}
    {children}
  </section>
}

export function Button({ children, variant = 'primary', size = 'md', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md' }) {
  return <button className={`btn btn-${variant} btn-${size} ${className}`} {...props}>{children}</button>
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'warn' | 'critical' | 'info' | 'acid' }) {
  return <span className={`badge badge-${tone}`}><span className="badge-dot" />{children}</span>
}

export function Metric({ label, value, detail, trend }: { label: string; value: string; detail?: string; trend?: string }) {
  return <div className="metric">
    <div className="metric-label">{label}</div>
    <div className="metric-value">{value}{trend && <span className="metric-trend">{trend}</span>}</div>
    {detail && <div className="metric-detail">{detail}</div>}
  </div>
}

export function ProgressBar({ value, tone = 'acid', label }: { value: number; tone?: 'acid' | 'gold' | 'red'; label?: string }) {
  return <div className="progress-wrap">
    {label && <div className="progress-label"><span>{label}</span><span>{Math.round(value)}%</span></div>}
    <div className="progress-track"><div className={`progress-fill progress-${tone}`} style={{ width: `${Math.max(0, Math.min(value, 100))}%` }} /></div>
  </div>
}

export function SectionHeading({ index, title, description, action }: { index: string; title: string; description: string; action?: ReactNode }) {
  return <div className="section-heading">
    <div><div className="eyebrow">{index}</div><h1>{title}</h1><p>{description}</p></div>
    {action && <div className="section-action">{action}</div>}
  </div>
}

export function DataLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <button className="data-link" onClick={onClick}>{children}<ArrowUpRight size={14} /></button>
}

export function EmptyState({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return <div className="empty-state"><div className="empty-icon">{icon}</div><h3>{title}</h3><p>{text}</p>{action}</div>
}

export function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (checked: boolean) => void; label: string; description?: string }) {
  return <label className="toggle-row"><span><strong>{label}</strong>{description && <small>{description}</small>}</span><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span className="toggle-control" aria-hidden="true"><span /></span></label>
}
