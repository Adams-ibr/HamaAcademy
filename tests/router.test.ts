// Exercise the real handler without binding a port or granting network access.
Deno.env.set('SUPABASE_URL', 'https://example.invalid')
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'test-only')
Deno.env.set('ALLOWED_ORIGINS', 'https://academy.test')
const { handleRequest } = await import('../supabase/functions/auth/router.ts')

Deno.test('protected routes reject anonymous requests across proxy prefixes', async () => {
  for (const path of [
    '/functions/v1/auth/me/messages',
    '/api/auth/admin/users',
    '/auth/me/enrollments/',
    '/me/assessments/example',
    '/admin/payments',
    '/me/teaching/report'
  ]) {
    const response = await handleRequest(new Request(`https://example.invalid${path}`))
    if (response.status !== 401 || response.headers.get('Cache-Control') !== 'private, no-store') {
      throw new Error(`${path}: expected an uncached 401, got ${response.status}`)
    }
  }
})

Deno.test('CORS preflight accepts only configured origins', async () => {
  for (const origin of ['https://academy.test', 'https://untrusted.test']) {
    const response = await handleRequest(new Request('https://example.invalid/auth/login', {
      method: 'OPTIONS', headers: { Origin: origin }
    }))
    const expected = origin === 'https://academy.test' ? origin : null
    if (response.status !== 204 || response.headers.get('Access-Control-Allow-Origin') !== expected) {
      throw new Error(`Unexpected preflight response for ${origin}`)
    }
  }
})
