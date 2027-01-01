import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Check, Eye, EyeOff, Minus, Plus, Search, Star, X } from 'lucide-react'
import { cn, initials } from '../lib/utils'
import { EASE } from '../lib/motion'

export function Button({ className, variant, type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'outline' | 'ghost' }) {
  return <button type={type} className={cn(variant === 'primary' ? 'btn-primary' : variant === 'outline' ? 'btn-outline' : 'btn-ghost', 'active:scale-[0.98]', className)} {...props} />
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { label?: string; error?: string; trailing?: ReactNode }

export function Input({ className, label, error, trailing, id, 'aria-describedby': helpId, 'aria-invalid': invalid, ...props }: InputProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const errorId = `${inputId}-error`
  const input = (
    <input
      id={inputId}
      aria-invalid={error ? true : invalid}
      aria-describedby={[helpId, error && errorId].filter(Boolean).join(' ') || undefined}
      className={cn('input-base', error && 'border-danger focus:border-danger focus:ring-danger/20', trailing && 'pr-12', className)}
      {...props}
    />
  )
  return (
    <div>
      {label && <label htmlFor={inputId} className="label-base">{label}</label>}
      {trailing ? <div className="relative">{input}{trailing}</div> : input}
      {error && <p id={errorId} role="alert" className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  )
}

/** Password field with a show/hide toggle. */
export function PasswordInput(props: Omit<InputProps, 'type' | 'trailing'>) {
  const { t } = useTranslation()
  const [show, setShow] = useState(false)
  const autoId = useId()
  const id = props.id ?? autoId
  return (
    <Input
      {...props}
      id={id}
      type={show ? 'text' : 'password'}
      trailing={
        <button
          type="button"
          onClick={() => setShow(!show)}
          className="absolute right-0 top-0 flex h-full w-11 items-center justify-center rounded-control text-muted hover:text-ink"
          aria-label={t(show ? 'common.hidePassword' : 'common.showPassword')}
          aria-controls={id}
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      }
    />
  )
}

export function FormError({ children }: { children?: ReactNode }) {
  if (!children) return null
  return <p role="alert" className="rounded-card border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{children}</p>
}

/** Shown when data could not be loaded, so a failed request is never mistaken for an empty list. */
export function LoadError({ message, onRetry, className, compact }: { message?: string; onRetry: () => void; className?: string; compact?: boolean }) {
  const { t } = useTranslation()
  return (
    <div role="alert" className={cn('card flex flex-col items-center text-center', compact ? 'gap-2 p-4' : 'gap-3 p-10', className)}>
      <AlertCircle className={cn('text-danger', compact ? 'h-5 w-5' : 'h-8 w-8')} />
      <p className="text-sm text-ink">{message ?? t('common.loadFailed')}</p>
      <Button variant="outline" onClick={onRetry}>{t('common.retry')}</Button>
    </div>
  )
}

export function Loading() {
  const { t } = useTranslation()
  return <p role="status" className="py-16 text-center text-sm text-muted">{t('common.loading')}</p>
}

const AVATAR_COLORS = ['bg-brand-500 text-white', 'bg-success text-white', 'bg-warning text-white', 'bg-brand-600 text-white', 'bg-muted text-white', 'bg-brand-300 text-brand-900']

export function Avatar({ name, src, size = 'md', className }: { name?: string; src?: string; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'; className?: string }) {
  const safeName = name || ''
  const [failedSrc, setFailedSrc] = useState<string>()
  const sizes = { xs: 'h-6 w-6 text-[10px]', sm: 'h-8 w-8 text-xs', md: 'h-10 w-10 text-sm', lg: 'h-14 w-14 text-lg', xl: 'h-20 w-20 text-2xl' }
  const color = AVATAR_COLORS[safeName.length % AVATAR_COLORS.length]
  return (
    <div className={cn('flex shrink-0 items-center justify-center rounded-full font-semibold', sizes[size], color, className)}>
      {src && failedSrc !== src ? <img src={src} alt={safeName} onError={() => setFailedSrc(src)} className="h-full w-full rounded-full object-cover" /> : initials(safeName)}
    </div>
  )
}

export function Rating({ value, count, className, size = 'sm' }: { value?: number; count?: number; className?: string; size?: 'xs' | 'sm' }) {
  const safeValue = typeof value === 'number' && !isNaN(value) ? value : 0
  return (
    <div className={cn('flex items-center gap-1', className)}>
      <Star className={cn('fill-[#B7791F] text-[#B7791F]', size === 'xs' ? 'h-3 w-3' : 'h-4 w-4')} />
      <span className={cn('font-semibold text-ink', size === 'xs' ? 'text-xs' : 'text-sm')}>{safeValue.toFixed(1)}</span>
      {typeof count === 'number' && <span className="text-xs text-muted">({count.toLocaleString()})</span>}
    </div>
  )
}

export function Badge({ children, color = 'line', className }: { children: ReactNode; color?: 'line' | 'brand' | 'success' | 'warning' | 'danger' | 'ink'; className?: string }) {
  const colors = {
    line: 'border-line bg-surface text-muted',
    brand: 'border-brand-200 bg-brand-50 text-brand-700',
    success: 'border-success/30 bg-success/10 text-success',
    warning: 'border-warning/30 bg-warning/10 text-warning',
    danger: 'border-danger/30 bg-danger/10 text-danger',
    ink: 'border-white/10 bg-black/70 text-white'
  }
  return <span className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium', colors[color], className)}>{children}</span>
}

export function ProgressBar({ value, className, barClassName }: { value: number; className?: string; barClassName?: string }) {
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-line', className)}>
      <motion.div
        className={cn('h-full rounded-full bg-brand-500', barClassName)}
        initial={{ width: 0 }}
        animate={{ width: `${Math.min(100, value)}%` }}
        transition={{ duration: 0.8, ease: EASE }}
      />
    </div>
  )
}

export function StatCard({ label, value, sub, icon }: { label: string; value: ReactNode; sub?: string; icon?: ReactNode }) {
  return (
    <div className="card min-w-0 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted">{label}</p>
          <p className="mt-1 break-words text-2xl font-semibold text-ink [overflow-wrap:anywhere]">{value}</p>
          {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
        </div>
        {icon && <div className="rounded-card bg-brand-50 p-2.5 text-brand-700">{icon}</div>}
      </div>
    </div>
  )
}

export function Tabs({ tabs, active, onChange }: { tabs: { id: string; label: string }[]; active: string; onChange: (id: string) => void }) {
  const uid = useId()
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-line scrollbar-none">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-pressed={active === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            'relative whitespace-nowrap px-4 py-2.5 text-sm font-medium transition-colors',
            active === t.id ? 'text-brand-700' : 'text-muted hover:text-ink'
          )}
        >
          {t.label}
          {active === t.id && (
            <motion.span layoutId={uid} className="absolute inset-x-0 bottom-0 h-0.5 bg-brand-500" transition={{ duration: 0.25, ease: EASE }} />
          )}
        </button>
      ))}
    </div>
  )
}

export function Accordion({ title, defaultOpen, children, right }: { title: ReactNode; defaultOpen?: boolean; children: ReactNode; right?: ReactNode }) {
  const [open, setOpen] = useState(!!defaultOpen)
  const panelId = useId()
  return (
    <div className="border-b border-line">
      <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-3 py-4 text-left">
        <div className="flex items-center gap-3">
          <div className="flex h-4 w-4 items-center justify-center">
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={open ? 'minus' : 'plus'}
                initial={{ opacity: 0, scale: 0.5 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.5 }}
                transition={{ duration: 0.12 }}
              >
                {open ? <Minus className="h-4 w-4 text-muted" /> : <Plus className="h-4 w-4 text-muted" />}
              </motion.span>
            </AnimatePresence>
          </div>
          <span className="font-medium text-ink">{title}</span>
        </div>
        {right}
      </button>
      <div id={panelId} hidden={!open}>
        {open && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="pb-4 pl-7">{children}</motion.div>}
      </div>
    </div>
  )
}

export function useModalDialog(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!open || !dialog) return
    const opener = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [open])
  return ref
}

export function Modal({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const { t } = useTranslation()
  const titleId = useId()
  const dialog = useModalDialog(open)
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose() }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose() }}
      className="m-auto w-[calc(100%-2rem)] max-w-lg overflow-hidden rounded-card bg-surface p-0 text-ink shadow-panel backdrop:bg-black/50"
    >
      {open && <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-2">
          <h3 id={titleId} className="font-display text-lg font-semibold text-ink">{title}</h3>
          <button type="button" onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-muted hover:bg-line/50 hover:text-ink" aria-label={t('common.close')}>
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {footer && <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>}
    </dialog>
  )
}

export function EmptyState({ icon, title, message, action }: { icon?: ReactNode; title: string; message: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-card border border-dashed border-line bg-surface px-6 py-14 text-center">
      {icon && <div className="mb-4 rounded-full bg-brand-50 p-4 text-brand-700">{icon}</div>}
      <h2 className="font-display text-lg font-semibold text-ink">{title}</h2>
      <p className="mt-1 max-w-sm text-sm text-muted">{message}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-card bg-line/70', className)} />
}

export function SearchInput({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  const { t } = useTranslation()
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder || t('common.search')} className="input-base pl-9" />
    </div>
  )
}

export function CheckRow({ checked, label, sub }: { checked: boolean; label: string; sub?: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-control border', checked ? 'border-brand-500 bg-brand-500 text-white' : 'border-line bg-surface text-transparent')}>
        <Check className="h-3 w-3" />
      </span>
      <span className="text-sm text-ink">{label}</span>
      {sub && <span className="text-xs text-muted">{sub}</span>}
    </div>
  )
}

export function useScrollTop() {
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [])
}

export function Breadcrumb({ items }: { items: { label: string; href?: string }[] }) {
  const { t } = useTranslation()
  return (
    <nav className="flex items-center gap-2 text-sm text-muted" aria-label={t('common.breadcrumb')}>
      {items.map((item, i) => (
        <span key={i} className="flex items-center gap-2">
          {i > 0 && <span className="text-line">/</span>}
          {item.href ? <a href={item.href} className="hover:text-brand-700">{item.label}</a> : <span className="font-medium text-ink">{item.label}</span>}
        </span>
      ))}
    </nav>
  )
}
