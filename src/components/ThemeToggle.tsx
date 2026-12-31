import { Moon, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../lib/theme'
import { cn } from '../lib/utils'

export function ThemeToggle({ compact, className }: { compact?: boolean; className?: string }) {
  const { dark, toggle } = useTheme()
  const { t } = useTranslation()
  const label = t(dark ? 'theme.switchToDay' : 'theme.switchToNight')
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className={cn(
        'group inline-flex h-10 items-center justify-center gap-2 rounded-full border border-line bg-surface/80 px-3 text-xs font-semibold text-muted shadow-sm backdrop-blur transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-300 hover:text-ink hover:shadow-[0_0_24px_-10px_rgb(var(--brand-500)/0.8)]',
        className
      )}
    >
      {dark ? <Sun className="h-4 w-4 text-warning transition-transform duration-300 group-hover:rotate-45" /> : <Moon className="h-4 w-4 text-brand-700 transition-transform duration-300 group-hover:-rotate-12" />}
      {!compact && <span className="hidden md:inline">{t(dark ? 'theme.day' : 'theme.night')}</span>}
    </button>
  )
}
