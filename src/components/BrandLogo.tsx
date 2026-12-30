import { useTheme } from '../lib/theme'
import { cn } from '../lib/utils'

export function BrandLogo({ className, alt = 'HamaAcademy' }: { className?: string; alt?: string }) {
  const { dark } = useTheme()
  return <img src={dark ? '/logo-on-dark.png' : '/logo.png'} alt={alt} className={cn(className)} />
}
