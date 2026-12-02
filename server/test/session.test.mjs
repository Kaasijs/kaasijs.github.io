import assert from 'node:assert/strict'
import test from 'node:test'
import { safeReturn } from '../auth/discord.mjs'
import { cookie, parseCookies, seal, unseal } from '../auth/session.mjs'

const secret = 'x'.repeat(40)
const later = () => Math.floor(Date.now() / 1000) + 60

test('session: a sealed value comes back, anything else does not', () => {
  const token = seal(secret, { id: '1', exp: later() })
  assert.equal(unseal(secret, token).id, '1')
  assert.equal(unseal('y'.repeat(40), token), null, 'another secret')
  assert.equal(unseal(secret, seal(secret, { id: '1', exp: Math.floor(Date.now() / 1000) - 1 })), null, 'expired')
  const [body, mac] = token.split('.')
  const forged = `${Buffer.from(JSON.stringify({ id: '2', exp: later() })).toString('base64url')}.${mac}`
  assert.equal(unseal(secret, forged), null, 'changed body, old mac')
  assert.equal(unseal(secret, `${body}.${mac.slice(0, -2)}`), null, 'short mac')
  for (const junk of [undefined, null, '', '.', 'a.b.c', 'only-body', `${body}.`, `.${mac}`, 42, {}]) assert.equal(unseal(secret, junk), null, String(junk))
})

test('session: cookies are HttpOnly, SameSite=Lax, host-only, and Secure only over https', () => {
  const plain = cookie({ secure: false }, 'session', 'v', 60)
  const secure = cookie({ secure: true }, 'session', 'v', 60)
  assert.match(plain, /^session=v; Path=\/; HttpOnly; SameSite=Lax; Max-Age=60$/)
  assert.match(secure, /; Secure$/)
  assert.doesNotMatch(plain + secure, /Domain=/i, 'no Domain: GitHub Pages must never receive it')
})

test('session: parseCookies reads a header', () => {
  const jar = parseCookies('a=1; session=abc.def; empty=; =bad')
  assert.equal(jar.get('a'), '1')
  assert.equal(jar.get('session'), 'abc.def')
  assert.equal(jar.has('=bad'), false)
})

test('login: only the website itself is a valid place to send people back to', () => {
  const origins = ['https://example.com', 'http://localhost:8080']
  assert.equal(safeReturn('https://example.com/gallery?person=Luna#photo-1', origins), 'https://example.com/gallery?person=Luna#photo-1')
  assert.equal(safeReturn('http://localhost:8080/', origins), 'http://localhost:8080/')
  assert.equal(safeReturn('https://user:pw@example.com/x', origins), 'https://example.com/x', 'credentials are stripped')
  for (const bad of [
    'https://evil.example/', 'https://example.com.evil.example/', 'https://example.com@evil.example/', 'http://example.com/', // wrong scheme for that origin
    '//evil.example', '/gallery', 'javascript:alert(1)', 'data:text/html,hi', 'https://EXAMPLE.com.evil.example', 'ftp://example.com/', '', null, undefined,
  ]) assert.equal(safeReturn(bad, origins), null, String(bad))
})
