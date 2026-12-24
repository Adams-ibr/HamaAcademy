import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff, LogIn } from 'lucide-react'
import { AuthShell } from '../components/AuthShell'
import { authApi } from '../lib/api/auth'
import { useApp } from '../lib/store'
import { Button, Input } from '../components/ui'
import { homePath } from '../lib/utils'

export default function Login() {
  const { login, toast } = useApp()
  const { t } = useTranslation()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const next = params.get('next')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [remember, setRemember] = useState(true)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    const res = await login(email, password)
    setLoading(false)
    if (!res.ok || !res.user) {
      setError(res.error ?? t('auth.login.invalid'))
      return
    }
    toast(t('auth.login.welcomeBack'), t('auth.login.welcomeBody', { name: res.user.name.split(' ')[0] }))
    const target = next && next.startsWith('/') ? next : homePath(res.user.role)
    nav(target)
  }

  const resend = async () => {
    setError('')
    setLoading(true)
    try {
      const result = await authApi.resendConfirmation(email.trim(), password)
      toast(result.message)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.login.invalid'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell
      title={t('auth.login.title')}
      subtitle={t('auth.login.subtitle')}
      footer={<>{t('auth.login.newHere')} <Link to="/register" className="font-medium text-brand-700 hover:underline">{t('auth.login.createAccount')}</Link></>}
    >
      <form onSubmit={submit} className="space-y-4">
        <Input label={t('auth.login.email')} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('common.emailPlaceholder')} />
        <div>
          <label className="label-base">{t('auth.login.password')}</label>
          <div className="relative">
            <input type={show ? 'text' : 'password'} required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" className="input-base pr-10" />
            <button type="button" onClick={() => setShow(!show)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-ink" aria-label={t('auth.login.password')}>
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between text-sm">
          <label className="flex items-center gap-2 text-muted">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-4 w-4 rounded border-line accent-brand-500" />
            {t('auth.login.remember')}
          </label>
          <Link to="/forgot-password" className="font-medium text-brand-700 hover:underline">{t('auth.login.forgot')}</Link>
        </div>
        {error && <p className="rounded-card border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{error}</p>}
        <Button type="submit" disabled={loading} className="w-full">
          {loading ? t('auth.login.submitting') : <><LogIn className="h-4 w-4" /> {t('auth.login.submit')}</>}
        </Button>
      </form>

      <Button type="button" variant="outline" className="mt-4 w-full" disabled={loading || !email || !password} onClick={resend}>
        Resend confirmation email
      </Button>
    </AuthShell>
  )
}