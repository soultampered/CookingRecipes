import { describe, it, expect, vi, afterEach } from 'vitest'

vi.hoisted(() => { process.env.JWT_SECRET = 'test-secret-'.repeat(4) })

import { emailLocale } from '../../api/src/services/emailLocale.js'
import { emailService } from '../../api/src/services/email.service.js'
import authRoute from '../../api/src/routes/auth.route.js'
import { authService } from '../../api/src/services/auth.service.js'

describe('emailLocale (STO-172)', () => {
    it.each([
        ['fr', 'fr'],
        ['fr-CA', 'fr'],
        ['FR-ca', 'fr'],
        ['en-US', 'en'],
        ['de-DE', 'en'],
        ['garbage;;,', 'en'],
        ['', 'en'],
        [undefined, 'en'],
        ['de, fr-CA;q=0.8', 'fr'],
        ['en;q=0.5, fr;q=0.9', 'fr'],
        ['fr;q=0', 'en']
    ])('%s → %s', (header, expected) => {
        expect(emailLocale(header)).toBe(expected)
    })
})

describe('auth email copy (STO-172)', () => {
    afterEach(() => {
        vi.restoreAllMocks()
        delete process.env.EMAIL_DEV_LOG
    })

    const sent = async (fn: () => Promise<void>) => {
        process.env.EMAIL_DEV_LOG = '1'
        const log = vi.spyOn(console, 'log').mockImplementation(() => {})
        await fn()
        return String(log.mock.calls.at(-1)?.[0])
    }

    it('sends French verification, sign-in and reset emails with the code', async () => {
        const verify = await sent(() => emailService.sendVerificationEmail('a@x.ca', '123456', 'fr'))
        expect(verify).toContain('subject="Votre code de vérification Stokpot"')
        expect(verify).toContain('Voici votre code de vérification\u00a0: 123456. Ce code est valide pendant 10 minutes.')
        const login = await sent(() => emailService.sendLoginCode('a@x.ca', '234567', 'fr'))
        expect(login).toContain('Voici votre code de connexion\u00a0: 234567.')
        const reset = await sent(() => emailService.sendPasswordResetEmail('a@x.ca', '345678', 'fr'))
        expect(reset).toContain('subject="Réinitialisation de votre mot de passe Stokpot"')
        expect(reset).toContain('réinitialiser votre mot de passe\u00a0: 345678.')
    })

    it('keeps the English copy by default', async () => {
        const verify = await sent(() => emailService.sendVerificationEmail('a@x.ca', '123456'))
        expect(verify).toContain('subject="Your Stokpot verification code"')
        expect(verify).toContain('Your verification code is 123456. It expires in 10 minutes.')
    })
})

describe('auth routes pass Accept-Language through (STO-172)', () => {
    afterEach(() => vi.restoreAllMocks())

    it('forgot-password uses the request language', async () => {
        const spy = vi.spyOn(authService, 'requestPasswordReset').mockResolvedValue()
        const res = await authRoute.request('/forgot-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept-Language': 'fr-CA', 'cf-connecting-ip': '10.72.0.1' },
            body: JSON.stringify({ identifier: 'someone' })
        })
        expect(res.status).toBe(200)
        expect(spy).toHaveBeenCalledWith('someone', 'fr')
    })

    it('register passes the language on', async () => {
        const spy = vi.spyOn(authService, 'register').mockResolvedValue({} as never)
        await authRoute.request('/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept-Language': 'fr', 'cf-connecting-ip': '10.72.0.2' },
            body: JSON.stringify({ username: 'nouveau', email: 'n@x.ca', password: 'Passw0rdx' })
        })
        expect(spy).toHaveBeenCalledWith(expect.anything(), undefined, 'fr')
    })
})
