import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ObjectId } from 'mongodb'

vi.hoisted(() => { process.env.JWT_SECRET = 'test-secret-'.repeat(4) })

vi.mock('../../api/src/models/user.model.js', () => ({
    userModel: { findById: vi.fn(), update: vi.fn(async (_id: string, data: object) => data) },
    stripPassword: (u: unknown) => u
}))
vi.mock('../../api/src/services/securityEvent.service.js', () => ({ securityEventService: { record: vi.fn(async () => {}) } }))

import { authService } from '../../api/src/services/auth.service.js'
import { userModel } from '../../api/src/models/user.model.js'

const pending = (expiresAt: Date, attempts = 0) =>
    ({ _id: new ObjectId(), emailVerified: false, verificationCode: '123456', verificationCodeExpiresAt: expiresAt, verificationCodeAttempts: attempts }) as any
const past = () => new Date(Date.now() - 1000)
const future = () => new Date(Date.now() + 60_000)

describe('authService.verifyEmail expiry (STO-157)', () => {
    beforeEach(() => vi.clearAllMocks())

    it.each(['123456', '000000'])('says expired for %s on an expired code, without spending an attempt', async (code) => {
        vi.mocked(userModel.findById).mockResolvedValueOnce(pending(past()))
        await expect(authService.verifyEmail('u1', code)).rejects.toThrow('CODE_EXPIRED')
        expect(userModel.update).not.toHaveBeenCalled()
    })

    it('says expired even once the attempts are used up', async () => {
        vi.mocked(userModel.findById).mockResolvedValueOnce(pending(past(), 5))
        await expect(authService.verifyEmail('u1', '000000')).rejects.toThrow('CODE_EXPIRED')
    })

    it('still counts a wrong code on a live code, and accepts the right one', async () => {
        vi.mocked(userModel.findById).mockResolvedValueOnce(pending(future(), 2))
        await expect(authService.verifyEmail('u1', '000000')).rejects.toThrow('INVALID_CODE')
        expect(userModel.update).toHaveBeenCalledWith('u1', { verificationCodeAttempts: 3 })

        vi.mocked(userModel.findById).mockResolvedValueOnce(pending(future()))
        await expect(authService.verifyEmail('u1', '123456')).resolves.toMatchObject({ emailVerified: true })
    })

    it('stops a live code after 5 wrong tries', async () => {
        vi.mocked(userModel.findById).mockResolvedValueOnce(pending(future(), 5))
        await expect(authService.verifyEmail('u1', '123456')).rejects.toThrow('TOO_MANY_ATTEMPTS')
    })
})
