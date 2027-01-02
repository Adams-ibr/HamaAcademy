import { useTheme } from '../lib/theme'
import { cn } from '../lib/utils'

export function BrandLogo({ className, alt = 'HamaAcademy' }: { className?: string; alt?: string }) {
  const { dark } = useTheme()
  return <img src={dark ? '/logo-on-dark.webp' : '/logo.webp'} alt={alt} width={532} height={236} decoding="async" style={{ aspectRatio: '532 / 236' }} className={cn(className)} />
}
