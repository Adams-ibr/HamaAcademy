import { BookOpen, Briefcase, Cloud, Code2, Database, Palette, ShieldCheck, Sparkles } from 'lucide-react'

export function CategoryIcon({ name, className = 'h-4 w-4' }: { name: string; className?: string }) {
  const label = name.toLowerCase()
  if (/cloud|devops|engineering/.test(label)) return <Cloud className={className} />
  if (/cyber|security|network/.test(label)) return <ShieldCheck className={className} />
  if (/data|ai|machine|analytics/.test(label)) return <Database className={className} />
  if (/program|code|software|web|develop/.test(label)) return <Code2 className={className} />
  if (/design|creative|art|brand/.test(label)) return <Palette className={className} />
  if (/business|finance|marketing|management|sales/.test(label)) return <Briefcase className={className} />
  if (/personal|growth|leadership|career/.test(label)) return <Sparkles className={className} />
  return <BookOpen className={className} />
}
