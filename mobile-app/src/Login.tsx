import React, { useRef, useState } from 'react'
import { Keyboard, Text, TextInput, View } from 'react-native'
import { client, RequestError, type Session } from './api'
import { t, worded, type Wording } from './i18n'
import { Button, Field, s } from './ui'

const modes = ['signIn', 'register', 'reset', 'resend'] as const
type Mode = typeof modes[number]
// The same rules as the server: isEmail in identity.ts and handleRegister in account.ts.
const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const shortest = 8

export function Login({ success }: { success: (session: Session) => Promise<void> }) {
  const [mode, setMode] = useState<Mode>('signIn')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Wording>('')
  const [failed, setFailed] = useState(false)
  const [unconfirmed, setUnconfirmed] = useState(false)
  const [checked, setChecked] = useState(false)
  const nameRef = useRef<TextInput>(null)
  const emailRef = useRef<TextInput>(null)
  const passwordRef = useRef<TextInput>(null)

  const errors = {
    name: mode === 'register' && !name.trim() ? t('login.nameMissing') : '',
    email: !email.trim() ? t('login.emailMissing') : !validEmail.test(email.trim()) ? t('login.emailInvalid') : '',
    password: mode === 'reset' ? '' : !password ? t('login.passwordMissing') :
      mode === 'register' && password.length < shortest ? t('login.passwordShort', { min: shortest, count: password.length }) : ''
  }
  const change = (next: Mode, text: Wording = '', problem = false) => {
    setMode(next); setNotice(text); setFailed(problem); setUnconfirmed(false); setChecked(false)
  }
  const submit = async () => {
    if (busy) return
    setChecked(true)
    setNotice('')
    setUnconfirmed(false)
    const wrong = errors.name ? nameRef : errors.email ? emailRef : errors.password ? passwordRef : null
    if (wrong) return wrong.current?.focus()
    Keyboard.dismiss()
    setBusy(true)
    try {
      const api = client()
      const details = { email: email.trim(), password }
      if (mode === 'signIn') return await success(await api<Session>('login', details))
      if (mode === 'register') await api('register', { ...details, name: name.trim() })
      else if (mode === 'resend') await api('resend-confirmation', details)
      else await api('forgot-password', { email: details.email })
      if (mode === 'reset') setPassword('')
      change('signIn', mode === 'reset' ? { key: 'login.resetSent', params: { email: details.email } } :
        { key: 'login.confirmSent', params: { email: details.email } })
    } catch (error) {
      const { status, message, wording } = error as RequestError
      // The account exists but its email was not sent. Registering again would only be refused.
      if (mode === 'register' && status === 503 && /account created/i.test(message)) {
        change('resend', { key: 'login.notSent' }, true)
      } else {
        setNotice(wording ?? message)
        setFailed(true)
        // 409: an earlier attempt may have created the account without the app hearing back.
        setUnconfirmed((mode === 'signIn' && status === 403 && /confirm/i.test(message)) || (mode === 'register' && status === 409))
      }
    } finally { setBusy(false) }
  }
  return <View style={s.card}>
    <Text accessibilityRole="header" style={s.hero}>{t(`login.${mode}`)}</Text>
    {mode === 'resend' && <Text style={s.text}>{t('login.resendHelp')}</Text>}
    {mode === 'reset' && <Text style={s.text}>{t('login.resetHelp')}</Text>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={failed ? s.error : s.text}>{worded(notice)}</Text>}
    {unconfirmed && <Button secondary disabled={busy} label={t('login.resend')} onPress={() => change('resend')} />}
    {mode === 'register' && <Field ref={nameRef} label={t('login.name')} placeholder={t('login.namePlaceholder')} value={name} onChangeText={setName}
      error={checked ? errors.name : ''} autoComplete="name" textContentType="name" autoCapitalize="words"
      returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => emailRef.current?.focus()} />}
    <Field ref={emailRef} label={t('login.email')} placeholder="amina@example.com" value={email} onChangeText={setEmail}
      error={checked ? errors.email : ''} autoComplete="email" textContentType={mode === 'signIn' ? 'username' : 'emailAddress'}
      keyboardType="email-address" autoCapitalize="none" autoCorrect={false}
      returnKeyType={mode === 'reset' ? 'send' : 'next'} submitBehavior="submit"
      onSubmitEditing={() => mode === 'reset' ? submit() : passwordRef.current?.focus()} />
    {mode !== 'reset' && <Field ref={passwordRef} password label={t('login.password')}
      placeholder={t(mode === 'register' ? 'login.choosePassword' : 'login.yourPassword')} value={password} onChangeText={setPassword}
      error={checked ? errors.password : ''} hint={mode === 'register' ? t('login.passwordHint', { min: shortest }) : undefined}
      autoComplete={mode === 'register' ? 'new-password' : 'current-password'} textContentType={mode === 'register' ? 'newPassword' : 'password'}
      autoCapitalize="none" autoCorrect={false} returnKeyType="done" submitBehavior="submit" onSubmitEditing={submit} />}
    <Button label={t(busy ? 'common.wait' : `login.${mode}`)} disabled={busy} onPress={submit} />
    {modes.filter(m => m !== mode).map(m => <Button key={m} label={t(`login.${m}`)} disabled={busy} secondary onPress={() => change(m)} />)}
  </View>
}
