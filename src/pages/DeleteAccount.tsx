import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { LogIn, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { Button, FormError, PasswordInput } from '../components/ui'

export default function DeleteAccount() {
  const { currentUser, deleteAccount, toast } = useApp()
  const { t } = useTranslation()
  const nav = useNavigate()
  const [busy, setBusy] = useState(false)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  const remove = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!password) {
      setError(t('legal.deletePasswordRequired'))
      return
    }
    if (!window.confirm(t('settings.deleteConfirm'))) return
    setBusy(true)
    setError('')
    const res = await deleteAccount(password)
    setBusy(false)
    if (res.ok) {
      setPassword('')
      toast(t('settings.accountDeleted'))
      nav('/')
    } else {
      setError(res.error ?? t('settings.deleteFailed'))
    }
  }

  return (
    <section className="container-page max-w-2xl py-16">
      <div className="flex items-start gap-4">
        <div className="rounded-card bg-danger/10 p-3 text-danger"><Trash2 className="h-6 w-6" /></div>
        <div>
          <h1 className="font-display text-3xl font-bold text-ink">{t('legal.deleteTitle')}</h1>
          <p className="mt-3 text-muted">{t('legal.deleteIntro')}</p>
        </div>
      </div>

      <div className="card mt-8 space-y-4 p-6">
        <p className="text-sm leading-relaxed text-muted">{t('legal.deleteData')}</p>
        <p className="rounded-card border border-warning/30 bg-warning/5 p-3 text-sm text-ink">{t('legal.deleteCourses')}</p>
      </div>

      <div className="card mt-6 p-6">
        {currentUser ? (
          <>
            <p className="text-sm text-muted">{t('legal.deleteSignedIn', { email: currentUser.email })}</p>
            <form onSubmit={remove} className="mt-4 space-y-4">
              <PasswordInput
                label={t('settings.currentPassword')}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
              <FormError>{error}</FormError>
              <Button type="submit" variant="outline" disabled={busy} className="text-danger">
                <Trash2 className="h-4 w-4" /> {busy ? t('common.loading') : t('settings.deleteAccount')}
              </Button>
            </form>
          </>
        ) : (
          <>
            <p className="text-sm text-muted">{t('legal.deleteSignIn')}</p>
            <Link to={`/login?next=${encodeURIComponent('/delete-account')}`} className="btn-primary mt-4">
              <LogIn className="h-4 w-4" /> {t('auth.login.submit')}
            </Link>
            <p className="mt-4 text-sm">
              <Link to="/support" className="font-medium text-brand-700 hover:underline">{t('mktg.contactSupport')}</Link>
            </p>
          </>
        )}
      </div>
    </section>
  )
}
