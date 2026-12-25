import React, { useRef, useState } from 'react'
import { Keyboard, Text, TextInput, View } from 'react-native'
import { client, RequestError, type Session } from './api'
import { Button, Field, s } from './ui'

const modes = ['Sign in', 'Register', 'Reset password', 'Resend confirmation'] as const
type Mode = typeof modes[number]
// The same rules as the server: isEmail in identity.ts and handleRegister in account.ts.
const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const shortest = 8

export function Login({ success }: { success: (session: Session) => Promise<void> }) {
  const [mode, setMode] = useState<Mode>('Sign in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [failed, setFailed] = useState(false)
  const [unconfirmed, setUnconfirmed] = useState(false)
  const [checked, setChecked] = useState(false)
  const nameRef = useRef<TextInput>(null)
  const emailRef = useRef<TextInput>(null)
  const passwordRef = useRef<TextInput>(null)

  const errors = {
    name: mode === 'Register' && !name.trim() ? 'Enter your full name.' : '',
    email: !email.trim() ? 'Enter your email address.' : !validEmail.test(email.trim()) ? 'Enter a full email address, such as amina@example.com.' : '',
    password: mode === 'Reset password' ? '' : !password ? 'Enter your password.' :
      mode === 'Register' && password.length < shortest ? `Use at least ${shortest} characters. You have ${password.length}.` : ''
  }
  const change = (next: Mode, text = '', problem = false) => {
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
      if (mode === 'Sign in') return await success(await api<Session>('login', details))
      if (mode === 'Register') await api('register', { ...details, name: name.trim(), role: 'student' })
      else if (mode === 'Resend confirmation') await api('resend-confirmation', details)
      else await api('forgot-password', { email: details.email })
      if (mode === 'Reset password') setPassword('')
      change('Sign in', mode === 'Reset password' ? `If ${details.email} has an account, a reset link is on its way. Check your inbox and spam folder.` :
        `Open the link we sent to ${details.email}, then sign in here.`)
    } catch (error) {
      const { status, message } = error as RequestError
      // The account exists but its email was not sent. Registering again would only be refused.
      if (mode === 'Register' && status === 503 && /account created/i.test(message)) {
        change('Resend confirmation', 'Your account was created, but the confirmation email was not sent. Send it again below.', true)
      } else {
        setNotice(message)
        setFailed(true)
        // 409: an earlier attempt may have created the account without the app hearing back.
        setUnconfirmed((mode === 'Sign in' && status === 403 && /confirm/i.test(message)) || (mode === 'Register' && status === 409))
      }
    } finally { setBusy(false) }
  }
  return <View style={s.card}>
    <Text accessibilityRole="header" style={s.hero}>{mode}</Text>
    {mode === 'Resend confirmation' && <Text style={s.text}>Enter the email and password you registered with. You can ask for a new link once a minute.</Text>}
    {mode === 'Reset password' && <Text style={s.text}>We will email you a link to choose a new password.</Text>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={failed ? s.error : s.text}>{notice}</Text>}
    {unconfirmed && <Button secondary disabled={busy} label="Resend confirmation email" onPress={() => change('Resend confirmation')} />}
    {mode === 'Register' && <Field ref={nameRef} label="Full name" placeholder="Amina Yusuf" value={name} onChangeText={setName}
      error={checked ? errors.name : ''} autoComplete="name" textContentType="name" autoCapitalize="words"
      returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => emailRef.current?.focus()} />}
    <Field ref={emailRef} label="Email address" placeholder="amina@example.com" value={email} onChangeText={setEmail}
      error={checked ? errors.email : ''} autoComplete="email" textContentType={mode === 'Sign in' ? 'username' : 'emailAddress'}
      keyboardType="email-address" autoCapitalize="none" autoCorrect={false}
      returnKeyType={mode === 'Reset password' ? 'send' : 'next'} submitBehavior="submit"
      onSubmitEditing={() => mode === 'Reset password' ? submit() : passwordRef.current?.focus()} />
    {mode !== 'Reset password' && <Field ref={passwordRef} password label="Password"
      placeholder={mode === 'Register' ? 'Choose a password' : 'Your password'} value={password} onChangeText={setPassword}
      error={checked ? errors.password : ''} hint={mode === 'Register' ? `At least ${shortest} characters.` : undefined}
      autoComplete={mode === 'Register' ? 'new-password' : 'current-password'} textContentType={mode === 'Register' ? 'newPassword' : 'password'}
      autoCapitalize="none" autoCorrect={false} returnKeyType="done" submitBehavior="submit" onSubmitEditing={submit} />}
    <Button label={busy ? 'Please wait…' : mode} disabled={busy} onPress={submit} />
    {modes.filter(m => m !== mode).map(m => <Button key={m} label={m} disabled={busy} secondary onPress={() => change(m)} />)}
  </View>
}
