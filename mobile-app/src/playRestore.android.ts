import { useEffect } from 'react'
import { AppState } from 'react-native'
import { getAvailablePurchases, initConnection, type Purchase } from 'expo-iap'
import type { Client } from './api'

export const sku = (id: string) => 'course_' + id.replace(/-/g, '').toLowerCase()

export async function redeem(api: Client, purchase: Purchase) {
  if (purchase.purchaseState !== 'purchased' || !purchase.purchaseToken ||
      !/^course_[0-9a-f]{32}$/.test(purchase.productId)) return false
  await api('checkout/play/verify', { productId: purchase.productId, token: purchase.purchaseToken })
  return true
}

// The backend checks the obfuscated account binding and acknowledges only after grant.
export function usePlayRestore(api: Client, userId?: string) {
  useEffect(() => {
    if (!userId) return
    let active = true
    const sync = async () => {
      try {
        const { account } = await api<{ account: string }>('checkout/play/account', {})
        if (!active || !await initConnection()) return
        for (const item of await getAvailablePurchases()) {
          if (!active) return
          if ('obfuscatedAccountIdAndroid' in item && item.obfuscatedAccountIdAndroid &&
              item.obfuscatedAccountIdAndroid !== account) continue
          await redeem(api, item).catch(() => false)
        }
      } catch { /* Offline or unavailable. Retry on foreground. */ }
    }
    void sync()
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void sync() })
    return () => { active = false; listener.remove() }
  }, [api, userId])
}
