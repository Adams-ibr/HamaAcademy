import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { LogIn } from 'lucide-react'
import { AuthShell } from '../components/AuthShell'
import { authApi } from '../lib/api/auth'
import { useApp } from '../lib/store'
import { Button, FormError, Input, PasswordInput } from '../components/ui'
import { errorMessage } from '../lib/errorMessage'
import { homePath, safeNext, withNext } from '../lib/utils'

export default function Login() {
  const { login, toast } = useApp()
  const { t } = useTranslation()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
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
    nav(next ?? homePath(res.user.role))
  }

  const resend = async () => {
    setError('')
    setLoading(true)
    try {
      const result = await authApi.resendConfirmation(email.trim(), password)
      toast(result.message)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell
      title={t('auth.login.title')}
      subtitle={t('auth.login.subtitle')}
      footer={<>{t('auth.login.newHere')} <Link to={withNext('/register', next)} className="font-medium text-brand-700 hover:underline">{t('auth.login.createAccount')}</Link></>}
    >
      <form onSubmit={submit} className="space-y-4">
        <Input label={t('auth.login.email')} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('common.emailPlaceholder')} />
        <PasswordInput label={t('auth.login.password')} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
        <div className="flex items-center justify-between text-sm">
          <label className="flex items-center gap-2 text-muted">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-4 w-4 rounded border-line accent-brand-500" />
            {t('auth.login.remember')}
          </label>
          <Link to="/forgot-password" className="font-medium text-brand-700 hover:underline">{t('auth.login.forgot')}</Link>
        </div>
        <FormError>{error}</FormError>
        <Button variant="primary" type="submit" disabled={loading} className="w-full">
          {loading ? t('auth.login.submitting') : <><LogIn className="h-4 w-4" /> {t('auth.login.submit')}</>}
        </Button>
      </form>

      <Button type="button" variant="outline" className="mt-4 w-full" disabled={loading || !email || !password} onClick={resend}>
        {t('auth.login.resend')}
      </Button>
    </AuthShell>
  )
}