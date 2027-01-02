import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { MailCheck, UserPlus } from 'lucide-react'
import { AuthShell } from '../components/AuthShell'
import { useApp } from '../lib/store'
import { Button, FormError, Input, PasswordInput } from '../components/ui'
import { homePath, safeNext, withNext } from '../lib/utils'

export default function Register() {
  const { register, toast } = useApp()
  const { t } = useTranslation()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const [age, setAge] = useState<'adult' | 'child'>()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [pending, setPending] = useState('')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!age || (age === 'child' && !/^[a-f0-9]{32}$/.test(code))) return
    setError('')
    if (password.length < 8) { setError(t('auth.register.passwordTooShort')); return }
    if (password !== confirm) { setError(t('auth.register.passwordMismatch')); return }
    setLoading(true)
    const res = await register(name, email, password, age, age === 'child' ? code : undefined)
    setLoading(false)
    if (!res.ok) { setError(res.error ?? t('auth.register.failed')); return }
    if (res.pendingConfirmation) { setPending(email); return }
    toast(t('auth.register.created'), t('auth.register.welcomeBody', { name: res.user?.name ? res.user.name.split(' ')[0] : 'there' }))
    nav(next ?? homePath(res.user?.role ?? 'student'))
  }

  if (pending) {
    return (
      <AuthShell
        title={t('auth.register.checkEmailTitle')}
        subtitle={t('auth.register.checkEmailBody', { email: pending })}
        footer={<><Link to={withNext('/login', next)} className="font-medium text-brand-700 hover:underline">{t('auth.register.logIn')}</Link></>}
      >
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-success/10 text-success"><MailCheck className="h-8 w-8" /></div>
          <p className="text-sm text-muted">{t('auth.register.checkEmailHint')}</p>
          <Button variant="outline" className="w-full" onClick={() => setPending('')}>{t('auth.register.backToForm')}</Button>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title={t('auth.register.title')}
      subtitle={t('auth.register.subtitle')}
      footer={<>{t('auth.register.haveAccount')} <Link to={withNext('/login', next)} className="font-medium text-brand-700 hover:underline">{t('auth.register.logIn')}</Link></>}
    >
      {!age && <div className="space-y-4">
        <h2>How old is the learner? / Shekarun ɗalibi</h2>
        <Button className="w-full" variant="outline" onClick={() => setAge('child')}>Under 18 / Ƙasa da 18</Button>
        <Button className="w-full" variant="outline" onClick={() => setAge('adult')}>18 or older / 18 ko fiye</Button>
      </div>}
      {age === 'child' && <div className="mb-5 space-y-3">
        <p>Ask a parent or guardian to contact info@hamaacademy.com for a live verification appointment. Do not send identity documents or child details by email.</p>
        <p>Iyaye ko waliyyi su tuntuɓi info@hamaacademy.com domin tabbatar da izini.</p>
        <Link className="underline" to="/privacy">Privacy and parental consent</Link>
        <Input label="Parent approval code" autoComplete="off" value={code} onChange={e => setCode(e.target.value.trim().toLowerCase())} />
      </div>}
      {age && (age === 'adult' || /^[a-f0-9]{32}$/.test(code)) && <form onSubmit={submit} className="space-y-4">
        <Input label={age === 'child' ? 'Learner nickname' : t('auth.register.name')} autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} placeholder={t('auth.register.namePlaceholder')} />
        <Input label={age === 'child' ? 'Verified parent email' : t('auth.register.email')} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('common.emailPlaceholder')} />
        <PasswordInput label={t('auth.register.password')} autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder={t('auth.register.passwordHint')} />
        <PasswordInput label={t('auth.register.confirm')} autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={t('auth.register.confirmHint')} />
        <FormError>{error}</FormError>
        <Button variant="primary" type="submit" disabled={loading} className="w-full">
          {loading ? t('auth.register.submitting') : <><UserPlus className="h-4 w-4" /> {t('auth.register.submit')}</>}
        </Button>
        <p className="text-xs text-muted">
          {t('auth.register.terms')}{' '}
          <Link to="/terms" className="underline hover:text-ink">{t('footer.terms')}</Link> · <Link to="/privacy" className="underline hover:text-ink">{t('footer.privacy')}</Link>
        </p>
        <p className="text-sm text-muted">{t('auth.register.teach')} <Link to="/support" className="font-medium text-brand-700 hover:underline">{t('mktg.contactSupport')}</Link></p>
      </form>}
    </AuthShell>
  )
}