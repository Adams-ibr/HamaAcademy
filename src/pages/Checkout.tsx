import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle2, Loader2, Lock, ShieldCheck, ShoppingBag } from 'lucide-react'
import { useApp } from '../lib/store'
import type { CheckoutOutcome } from '../lib/checkoutOutcome'
import { Button, Input, LoadError, Loading } from '../components/ui'
import { formatPrice } from '../lib/localFormat'
import { cn, formatAmount, withNext } from '../lib/utils'

export default function Checkout() {
  const { currentUser, cart, cartCourses, removeFromCart, checkout, verifyCheckout, logout, toast, listsStatus, reloadLists } = useApp()
  const { t } = useTranslation()
  const nav = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [processing, setProcessing] = useState(false)
  const reference = searchParams.get('reference')
  const [verifying, setVerifying] = useState(Boolean(reference))
  const [outcome, setOutcome] = useState<CheckoutOutcome | null>(null)
  const [attempt, setAttempt] = useState(0)
  // A reference that checkout just reported on, which needs no check until asked for.
  const reported = useRef<string>()

  // Coming back from Paystack can restore this page exactly as it was left.
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => { if (event.persisted) setProcessing(false) }
    window.addEventListener('pageshow', restore)
    return () => window.removeEventListener('pageshow', restore)
  }, [])

  const setReference = (value?: string, replace = true) => {
    const params = new URLSearchParams(searchParams)
    params.delete('reference')
    params.delete('trxref')
    if (value) params.set('reference', value)
    setSearchParams(params, { replace })
  }

  const finish = (result: CheckoutOutcome) => {
    setOutcome(result)
    if (result.kind === 'completed') toast(t('checkout.paymentSuccessful'), t('checkout.welcomeAboard'))
    if (result.kind === 'rejected') toast(t('checkout.startFailed'), result.message, 'error')
    if (result.kind === 'failed') toast(t('checkout.paymentFailed'), undefined, 'error')
  }

  useEffect(() => {
    if (!reference || !currentUser) return
    if (reported.current === reference) return
    let cancelled = false
    setVerifying(true)
    void (async () => {
      let result = await verifyCheckout(reference)
      // The payment is confirmed but not saved yet, which normally clears up within seconds.
      for (let i = 0; i < 3 && !cancelled && result.kind === 'pending' && result.retry; i++) {
        await new Promise((resolve) => setTimeout(resolve, 3000))
        if (!cancelled) result = await verifyCheckout(reference)
      }
      if (cancelled) return
      setVerifying(false)
      finish(result)
      // Everything else keeps the reference so the payment can be checked again.
      if (result.kind === 'completed' || result.kind === 'failed' || result.kind === 'refunded') setReference()
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reference, currentUser?.id, attempt])

  const checkAgain = () => {
    reported.current = undefined
    setAttempt((n) => n + 1)
  }

  const startOver = () => {
    reported.current = undefined
    setOutcome(null)
    // The browser's Back button still leads to the payment that was left.
    setReference(undefined, false)
  }

  // Resolve cart items from stored course snapshots (cartCourses),
  // falling back to just the ID if no snapshot is available
  const items = cart.map((id) => cartCourses[id] ?? { id, title: id, price: 0 })
  const subtotal = items.reduce((a, c) => a + c.price, 0)
  const total = items.reduce((a, c) => a + (c.discountPrice ?? c.price), 0)

  if (!currentUser) {
    return (
      <div className="container-page py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-ink">{t('checkout.signInToCheckout')}</h1>
        <Button variant="primary" className="mt-4" onClick={() => nav(withNext('/login', reference ? `/checkout?reference=${encodeURIComponent(reference)}` : '/checkout'))}>{t('checkout.logIn')}</Button>
      </div>
    )
  }

  if (verifying) {
    return (
      <div className="container-page py-20">
        <div className="mx-auto max-w-md text-center">
          <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-brand-50 text-brand-700"><Loader2 className="h-10 w-10 animate-spin" /></div>
          <h1 className="mt-6 font-display text-2xl font-bold text-ink">{t('checkout.verifying')}</h1>
          <p className="mt-2 text-sm text-muted">{t('checkout.verifyingDesc')}</p>
        </div>
      </div>
    )
  }

  if (outcome?.kind === 'pending' || outcome?.kind === 'abandoned' || outcome?.kind === 'mismatch' || outcome?.kind === 'notFound') {
    const continueUrl = 'continueUrl' in outcome ? outcome.continueUrl : undefined
    const canStartOver = outcome.kind === 'abandoned' || outcome.kind === 'notFound'
    const pendingReference = outcome.reference
    const [title, body] = {
      pending: [t('checkout.unconfirmed'), t('checkout.unconfirmedBody')],
      abandoned: [t('checkout.abandoned'), t('checkout.abandonedBody')],
      mismatch: [t('checkout.mismatch'), t('checkout.mismatchBody')],
      notFound: [t('checkout.notFound'), t('checkout.notFoundBody')]
    }[outcome.kind]
    return (
      <div className="container-page py-16">
        <div role="alert" className="mx-auto max-w-md text-center">
          <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-warning/10 text-warning"><AlertCircle className="h-10 w-10" /></div>
          <h1 className="mt-6 font-display text-2xl font-bold text-ink">{title}</h1>
          <p className="mt-2 text-sm text-muted">{body}</p>
          {pendingReference && <p className="mt-3 break-all font-mono text-xs text-muted">{pendingReference}</p>}
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            {continueUrl && <a href={continueUrl} className="btn-primary">{t('checkout.continuePayment')}</a>}
            {outcome.kind === 'pending' && pendingReference && (
              <Button variant={continueUrl ? 'outline' : 'primary'} onClick={checkAgain}>{t('checkout.checkAgain')}</Button>
            )}
            {/* Logging out sends the visitor to login and back here with the same reference. */}
            {outcome.kind === 'notFound' && <Button variant="primary" onClick={() => void logout()}>{t('checkout.switchAccount')}</Button>}
            {canStartOver && <Button variant={continueUrl || outcome.kind === 'notFound' ? 'outline' : 'primary'} onClick={startOver}>{t('checkout.startOver')}</Button>}
            <Button variant="outline" onClick={() => nav('/support')}>{t('mktg.contactSupport')}</Button>
          </div>
          <div className="mt-6 flex justify-center gap-6 text-sm font-medium text-brand-700">
            {!canStartOver && <button className="hover:underline" onClick={startOver}>{t('checkout.backToCart')}</button>}
            <Link to="/discover" className="hover:underline">{t('checkout.browseCourses')}</Link>
          </div>
        </div>
      </div>
    )
  }

  if (outcome?.kind === 'completed') {
    return (
      <div className="container-page py-16">
        <div className="mx-auto max-w-md text-center">
          <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-success/10 text-success"><CheckCircle2 className="h-10 w-10" /></div>
          <h1 className="mt-6 font-display text-2xl font-bold text-ink">{t('checkout.orderComplete')}</h1>
          <p className="mt-2 text-sm text-muted">{t('checkout.orderCompleteDesc')}</p>
          <div className="mt-8 flex justify-center gap-3">
            <Button variant="primary" onClick={() => nav('/my-learning')}>{t('checkout.startLearning')}</Button>
            <Button variant="outline" onClick={() => nav('/discover')}>{t('checkout.keepBrowsing')}</Button>
          </div>
        </div>
      </div>
    )
  }

  const problem = outcome?.kind === 'rejected' ? `${t('checkout.startFailed')}. ${outcome.message ?? t('checkout.startFailedBody')}`
    : outcome?.kind === 'failed' ? `${t('checkout.paymentFailed')} ${t('checkout.paymentFailedDesc')}`
      : outcome?.kind === 'refunded' ? t('checkout.refunded') : null

  const handlePurchase = async () => {
    if (processing) return
    setProcessing(true)
    setOutcome(null)
    const result = await checkout()
    // Keep the button busy while the browser leaves, so a second click cannot start another payment.
    if (result.kind === 'redirect') return
    if ('reference' in result && result.reference) {
      reported.current = result.reference
      setReference(result.reference)
    }
    finish(result)
    setProcessing(false)
  }

  return (
    <div className="container-page py-10">
      <Link to="/discover" className="text-sm text-muted hover:text-brand-700">{t('checkout.continueBrowsing')}</Link>
      <h1 className="mt-2 font-display text-2xl font-bold text-ink">{t('checkout.title')}</h1>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <div className="card p-6">
            <h2 className="mb-4 font-semibold text-ink">{t('checkout.paymentMethod')}</h2>
            <button
              onClick={() => setOutcome(null)}
              className={cn('flex w-full items-center gap-3 rounded-control border p-4 text-left transition-colors', problem ? 'border-danger/40 bg-danger/5 text-danger' : 'border-brand-500 bg-brand-50 text-brand-700')}
            >
              <span className="flex h-9 w-14 items-center justify-center rounded-md bg-[#0ba4db] font-display text-sm font-bold text-brand-900">Paystack</span>
              <span className="text-sm font-medium">{t('checkout.paystack')}</span>
              <ShieldCheck className="ml-auto h-5 w-5" />
            </button>
            {problem && (
              <p role="alert" className="mt-3 rounded-control border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">{problem}</p>
            )}
            <p className="mt-4 text-sm text-muted">{t('checkout.paystackNote')}</p>
            <div className="mt-3 flex items-center gap-2 text-xs text-muted">
              <Lock className="h-3.5 w-3.5" /> {t('checkout.encrypted')}
            </div>
          </div>

          <div className="card p-6">
            <h2 className="mb-4 font-semibold text-ink">{t('checkout.billingInfo')}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label={t('checkout.fullName')} defaultValue={currentUser.name} disabled />
              <Input label={t('checkout.email')} defaultValue={currentUser.email} type="email" disabled />
            </div>
            <p className="mt-3 text-xs text-muted">{t('checkout.billingNote')}</p>
          </div>
        </div>

        <div>
          <div className="card p-6 lg:sticky lg:top-20">
            <h2 className="mb-4 font-semibold text-ink">{t('checkout.orderSummary')}</h2>
            <div className="space-y-4">
              {items.length === 0 && listsStatus === 'loading' ? <Loading /> : items.length === 0 && listsStatus === 'error' ? (
                <LoadError className="border-0 p-4 shadow-none" onRetry={() => void reloadLists()} />
              ) : items.length === 0 ? (
                <div className="flex flex-col items-center gap-3 py-6 text-center">
                  <ShoppingBag className="h-8 w-8 text-muted" />
                  <p className="text-sm text-muted">{t('checkout.cartEmpty')}</p>
                  <Button variant="outline" onClick={() => nav('/discover')}>{t('checkout.browseCourses')}</Button>
                </div>
              ) : items.map((c) => (
                <div key={c.id} className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-control bg-brand-50 text-xs font-semibold text-brand-700">H</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{c.title}</p>
                    <p className="text-xs text-muted">{formatPrice(c.discountPrice ?? c.price)}</p>
                  </div>
                  <button onClick={() => removeFromCart(c.id)} className="text-xs text-muted hover:text-danger">{t('checkout.remove')}</button>
                </div>
              ))}
            </div>
            {items.length > 0 && (
              <>
                <div className="mt-5 space-y-2 border-t border-line pt-4 text-sm">
                  <div className="flex justify-between text-muted"><span>{t('checkout.subtotal')}</span><span>{formatAmount(subtotal)}</span></div>
                  {subtotal > total && <div className="flex justify-between text-muted"><span>{t('checkout.discount')}</span><span className="text-success">-{formatAmount(subtotal - total)}</span></div>}
                  <div className="flex justify-between text-base font-semibold text-ink"><span>{t('checkout.total')}</span><span>{formatAmount(total)}</span></div>
                </div>
                <Button variant="primary" className="mt-5 w-full py-3" disabled={processing} onClick={handlePurchase}>
                  {processing ? (
                    <span className="flex items-center justify-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> {t('checkout.redirecting')}</span>
                  ) : (
                    t('checkout.completePurchase')
                  )}
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
