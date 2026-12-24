import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ObjectId } from 'mongodb'
import { Hono } from 'hono'

vi.hoisted(() => { process.env.JWT_SECRET = 'test-secret-'.repeat(4) })

vi.mock('../../api/src/models/user.model.js', () => ({
    userModel: { findById: vi.fn(), update: vi.fn(async () => ({})) },
    stripPassword: ({ password, verificationCode, verificationCodeExpiresAt, ...rest }: any) => rest
}))
vi.mock('../../api/src/services/email.service.js', () => ({ emailService: { sendVerificationEmail: vi.fn(async () => {}) } }))

import jwt from 'jsonwebtoken'
import authRoute from '../../api/src/routes/auth.route.js'
import { authService } from '../../api/src/services/auth.service.js'
import { userModel } from '../../api/src/models/user.model.js'
import { rateLimit } from '../../api/src/middleware/rateLimit.middleware.js'

const TTL = 10 * 60 * 1000
// A code sent `agoMs` ago: its expiry is TTL after that.
const user = (agoMs: number, over: object = {}) =>
    ({ _id: new ObjectId(), email: 'u@x.com', emailVerified: false, verificationCodeExpiresAt: new Date(Date.now() - agoMs + TTL), ...over }) as any
const secondsUntil = (d: Date | string) => Math.round((new Date(d).getTime() - Date.now()) / 1000)

let ip = 0
const resend = async () => {
    const token = jwt.sign({ userId: 'u1', sid: 's1' }, process.env.JWT_SECRET!, { expiresIn: '15m' })
    const res = await authRoute.request('/resend-code', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'cf-connecting-ip': `10.2.0.${++ip}` }
    })
    return { status: res.status, body: await res.json() }
}

describe('resend cooldown reaches the client (STO-158)', () => {
    beforeEach(() => vi.clearAllMocks())

    it('tells an unverified user when resend opens up, and only inside the cooldown', async () => {
        vi.mocked(userModel.findById).mockResolvedValueOnce(user(10_000))
        expect(secondsUntil((await authService.getCurrentUser('u1') as any).resendAvailableAt)).toBe(50)

        vi.mocked(userModel.findById).mockResolvedValueOnce(user(70_000))
        expect(await authService.getCurrentUser('u1')).not.toHaveProperty('resendAvailableAt')

        vi.mocked(userModel.findById).mockResolvedValueOnce(user(10_000, { emailVerified: true }))
        expect(await authService.getCurrentUser('u1')).not.toHaveProperty('resendAvailableAt')
    })

    it('answers a resend inside the cooldown with the seconds left', async () => {
        vi.mocked(userModel.findById).mockResolvedValueOnce(user(15_000))
        expect(await resend()).toEqual({
            status: 429,
            body: { error: 'Please wait a bit before requesting another code', code: 'COOLDOWN_ACTIVE', retryAfterSeconds: 45 }
        })
    })

    it('returns the next resend time after sending', async () => {
        vi.mocked(userModel.findById).mockResolvedValueOnce(user(70_000))
        const { status, body } = await resend()
        expect(status).toBe(200)
        expect(secondsUntil(body.resendAvailableAt)).toBe(60)
    })

    it('puts the rate limiter wait in the body', async () => {
        const app = new Hono().use('*', rateLimit({ windowMs: 90_000, max: 1, prefix: 'sto158' })).get('/', (c) => c.text('ok'))
        const hit = () => app.request('/', { headers: { 'cf-connecting-ip': '10.3.0.1' } })
        await hit()
        const res = await hit()
        expect(res.status).toBe(429)
        expect((await res.json()).retryAfterSeconds).toBe(90)
    })
})
