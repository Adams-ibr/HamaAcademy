import React, { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { fetchProducts, initConnection, purchaseErrorListener, purchaseUpdatedListener, requestPurchase } from 'expo-iap'
import { type Client } from './api'
import { language } from './i18n'
import { Button, s } from './ui'
import { redeem, sku } from './playRestore.android'

export const paymentKey = (userId: string) => `hama.payment.${userId}`
type Offer = { id: string; title: string; displayPrice: string }

export function Checkout({ api, ids, paid, back }: {
  api: Client; ids: string[]; userId: string; go: unknown; back: () => void; paid: (ids: string[]) => void
}) {
  const ha = language() === 'ha'
  const [offers, setOffers] = useState<Offer[]>([])
  const [account, setAccount] = useState('')
  const [busy, setBusy] = useState(true)
  const [message, setMessage] = useState('')
  const unavailable = ha ? 'Ba a samun sayayya a yanzu.' : 'Purchases are currently unavailable.'
  const retry = ha ? 'Sake buɗe manhajar don tabbatar da sayayya.' : 'Reopen the app to retry verification. Do not pay again.'
  useEffect(() => {
    let active = true
    const errors = purchaseErrorListener(() => {
      if (active) { setBusy(false); setMessage(ha ? 'Ba a kammala ba.' : 'Purchase did not complete.') }
    })
    const updates = purchaseUpdatedListener(async item => {
      const id = ids.find(value => sku(value) === item.productId)
      if (!active || !id) return
      if (item.purchaseState === 'pending') {
        setMessage(ha ? 'Ana jiran biyan kuɗi.' : 'Payment pending. Access starts after approval.')
        return
      }
      try {
        if (await redeem(api, item) && active) paid([id])
      } catch { if (active) setMessage(retry) }
    })
    async function load() {
      const result = await api<{ account: string; products: string[] }>('checkout/play/account', { ids })
      if (!active || !result.products.length || !await initConnection()) throw Error()
      const list = await fetchProducts({ skus: result.products, type: 'in-app' })
      if (!active) return
      const valid = (list || []).filter(product => result.products.includes(product.id))
      if (!valid.length) throw Error()
      setAccount(result.account)
      setOffers(valid)
      setBusy(false)
    }
    void load().catch(() => { if (active) setMessage(unavailable) })
    return () => { active = false; updates.remove(); errors.remove() }
  }, [api, ids, ha, retry, unavailable])
  async function buy(id: string) {
    if (!account || busy) return
    setBusy(true)
    setMessage('')
    try {
      await requestPurchase({ type: 'in-app', request: { google: { skus: [id], obfuscatedAccountId: account } } })
    } catch { setBusy(false); setMessage(unavailable) }
  }
  return <View style={s.card}>
    <Text style={s.hero}>Google Play</Text>
    <Text style={s.text}>{ha ? 'Zaɓi kwas ɗaya. Biyan kuɗi sau ɗaya ne.' : 'Choose one course. Each purchase is a one-time payment.'}</Text>
    {offers.map(item => <Button key={item.id} disabled={busy} label={item.title + ' · ' + item.displayPrice} onPress={() => void buy(item.id)} />)}
    {!!message && <Text accessibilityLiveRegion="polite" style={s.text}>{message}</Text>}
    <Button secondary label={ha ? 'Komawa' : 'Back'} onPress={back} />
  </View>
}
