import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ObjectId } from 'mongodb'

vi.hoisted(() => { process.env.JWT_SECRET = 'test-secret-'.repeat(4) })

vi.mock('../../api/src/models/user.model.js', () => ({
    userModel: {
        claimLoginCodeAttempt: vi.fn(),
        findByLoginChallenge: vi.fn(),
        update: vi.fn(async () => ({})),
        addRefreshToken: vi.fn(async () => {})
    },
    stripPassword: (u: unknown) => u
}))
vi.mock('../../api/src/services/securityEvent.service.js', () => ({ securityEventService: { record: vi.fn(async () => {}) } }))

import authRoute from '../../api/src/routes/auth.route.js'
import { userModel } from '../../api/src/models/user.model.js'

let ip = 0
const verify = async (code = '123456') => {
    const res = await authRoute.request('/login/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': `10.1.0.${++ip}` },
        body: JSON.stringify({ challengeId: 'c'.repeat(48), code })
    })
    return { status: res.status, body: await res.json() }
}
const challenged = (over: object) => ({ _id: new ObjectId(), loginCode: '123456', loginCodeExpiresAt: new Date(Date.now() + 60_000), ...over })

describe('POST /auth/login/verify failures (STO-163)', () => {
    beforeEach(() => vi.clearAllMocks())

    it('says "sign in again" with CHALLENGE_GONE for an unknown or burned challenge', async () => {
        vi.mocked(userModel.claimLoginCodeAttempt).mockResolvedValueOnce(null)
        vi.mocked(userModel.findByLoginChallenge).mockResolvedValueOnce(null)
        expect(await verify()).toEqual({
            status: 400,
            body: { error: 'This sign-in attempt has ended, sign in again', code: 'CHALLENGE_GONE' }
        })
    })

    it('tags the other failures with their codes', async () => {
        vi.mocked(userModel.claimLoginCodeAttempt).mockResolvedValueOnce(null)
        vi.mocked(userModel.findByLoginChallenge).mockResolvedValueOnce(challenged({}) as any)
        expect(await verify()).toMatchObject({ status: 429, body: { code: 'TOO_MANY_ATTEMPTS' } })

        vi.mocked(userModel.claimLoginCodeAttempt).mockResolvedValueOnce(challenged({ loginCodeExpiresAt: new Date(0) }) as any)
        expect(await verify()).toMatchObject({ status: 400, body: { code: 'CODE_EXPIRED' } })

        vi.mocked(userModel.claimLoginCodeAttempt).mockResolvedValueOnce(challenged({}) as any)
        expect(await verify('654321')).toMatchObject({ status: 400, body: { error: 'Incorrect code', code: 'INVALID_CODE' } })
    })
})
