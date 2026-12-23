import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ObjectId } from 'mongodb'

vi.hoisted(() => { process.env.JWT_SECRET = 'test-secret-'.repeat(4) })

vi.mock('../../api/src/models/user.model.js', () => ({
    userModel: { findByUsernameOrEmail: vi.fn(), update: vi.fn(async () => ({})) },
    stripPassword: (u: unknown) => u
}))
vi.mock('../../api/src/services/securityEvent.service.js', () => ({ securityEventService: { record: vi.fn(async () => {}) } }))
vi.mock('../../api/src/models/apiToken.model.js', () => ({ apiTokenModel: { deleteAllByUserId: vi.fn(async () => {}) } }))

import authRoute from '../../api/src/routes/auth.route.js'
import { userModel } from '../../api/src/models/user.model.js'

const user = (over: object) => ({ _id: new ObjectId(), username: 'u', email: 'u@x.com', resetCodeAttempts: 0, ...over })
const future = () => new Date(Date.now() + 60_000)
let ip = 0
const reset = (code = '123456') =>
    authRoute.request('/reset-password', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': `10.0.0.${++ip}` },
        body: JSON.stringify({ identifier: 'u', code, newPassword: 'NewPassw0rd' })
    })

describe('POST /auth/reset-password failures (STO-159)', () => {
    beforeEach(() => vi.clearAllMocks())

    it('answers wrong, expired, used-up and unknown-account codes identically, with guidance and a code', async () => {
        const cases = [
            null,
            user({ resetCode: '654321', resetCodeExpiresAt: future() }),
            user({ resetCode: '123456', resetCodeExpiresAt: new Date(Date.now() - 1000) }),
            user({ resetCode: '123456', resetCodeExpiresAt: future(), resetCodeAttempts: 5 })
        ]
        const responses = []
        for (const c of cases) {
            vi.mocked(userModel.findByUsernameOrEmail).mockResolvedValueOnce(c as any)
            const res = await reset()
            responses.push({ status: res.status, body: await res.json() })
        }
        expect(responses[0]).toEqual({
            status: 400,
            body: {
                error: "That code didn't work. Codes expire after 10 minutes and stop working after 5 tries. Request a new one below.",
                code: 'INVALID_RESET'
            }
        })
        for (const r of responses.slice(1)) expect(r).toEqual(responses[0])
    })

    it('still resets with the right code', async () => {
        vi.mocked(userModel.findByUsernameOrEmail).mockResolvedValueOnce(
            user({ resetCode: '123456', resetCodeExpiresAt: future() }) as any
        )
        expect((await reset()).status).toBe(200)
    })
})
