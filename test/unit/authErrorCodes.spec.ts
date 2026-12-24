import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { Hono } from 'hono'

vi.hoisted(() => { process.env.JWT_SECRET = 'test-secret-'.repeat(4) })

import jwt from 'jsonwebtoken'
import authRoute from '../../api/src/routes/auth.route.js'
import { authService } from '../../api/src/services/auth.service.js'
import { rateLimit } from '../../api/src/middleware/rateLimit.middleware.js'

let ip = 0
const post = (path: string, body: object, auth = false) =>
    authRoute.request(path, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            'cf-connecting-ip': `10.9.0.${++ip}`,
            ...(auth ? { Authorization: `Bearer ${jwt.sign({ userId: 'u1', sid: 's1' }, process.env.JWT_SECRET!, { expiresIn: '15m' })}` } : {})
        },
        body: JSON.stringify(body)
    })

const REGISTER = { username: 'u', email: 'u@x.com', password: 'Passw0rdx' }
const LOGIN = { identifier: 'u', password: 'Passw0rdx' }
const RESET = { identifier: 'u', code: '123456', newPassword: 'abc' }

// [service method, thrown message, request, expected status, expected code]
const CASES: [keyof typeof authService, string, () => Promise<Response>, number, string][] = [
    ['register', 'DUPLICATE_NAME', () => post('/register', REGISTER), 400, 'DUPLICATE_NAME'],
    ['register', 'WEAK_PASSWORD', () => post('/register', REGISTER), 400, 'WEAK_PASSWORD'],
    ['login', 'INVALID_CREDENTIALS', () => post('/login', LOGIN), 401, 'INVALID_CREDENTIALS'],
    ['login', 'ACCOUNT_LOCKED', () => post('/login', LOGIN), 423, 'ACCOUNT_LOCKED'],
    ['login', 'CODE_SEND_FAILED', () => post('/login', LOGIN), 503, 'CODE_SEND_FAILED'],
    ['verifyEmail', 'INVALID_CODE', () => post('/verify-email', { code: '123456' }, true), 400, 'INVALID_CODE'],
    ['verifyEmail', 'CODE_EXPIRED', () => post('/verify-email', { code: '123456' }, true), 400, 'CODE_EXPIRED'],
    ['verifyEmail', 'TOO_MANY_ATTEMPTS', () => post('/verify-email', { code: '123456' }, true), 429, 'TOO_MANY_ATTEMPTS'],
    ['resetPassword', 'WEAK_PASSWORD', () => post('/reset-password', RESET), 400, 'WEAK_PASSWORD']
]

describe('auth error codes (STO-156)', () => {
    afterEach(() => vi.restoreAllMocks())

    it.each(CASES)('%s %s → code', async (method, thrown, request, status, code) => {
        vi.spyOn(authService, method).mockRejectedValueOnce(new Error(thrown))
        const res = await request()
        expect(res.status).toBe(status)
        expect((await res.json()).code).toBe(code)
    })

    it('rate-limited responses carry RATE_LIMITED', async () => {
        const app = new Hono().use('*', rateLimit({ windowMs: 60_000, max: 1, prefix: 'sto156' })).get('/', (c) => c.text('ok'))
        const hit = () => app.request('/', { headers: { 'cf-connecting-ip': '10.9.9.9' } })
        await hit()
        const res = await hit()
        expect(res.status).toBe(429)
        expect((await res.json()).code).toBe('RATE_LIMITED')
    })

    it('every code the auth screens can get has en and fr text', () => {
        const codes = [...new Set([...CASES.map((c) => c[4]), 'RATE_LIMITED', 'COOLDOWN_ACTIVE', 'OFFLINE'])]
        // Read as text: importing mobile TS needs the generated .svelte-kit tsconfig (absent in CI).
        const src = readFileSync(new URL('../../mobile/src/lib/i18n/translations.ts', import.meta.url), 'utf8')
        const [en, fr] = src.split('\n\tfr: {')
        for (const [locale, block] of [['en', en], ['fr', fr]]) {
            expect(codes.filter((code) => !block.includes(`'errors.${code}':`)), locale).toEqual([])
        }
    })
})
