import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ObjectId } from 'mongodb'

vi.hoisted(() => { process.env.JWT_SECRET = 'test-secret-'.repeat(4) })

// In-memory stand-in for the `user` collection. A strength-2 collation compares
// case-insensitively; inserts enforce the unique email/username indexes the same way.
type Doc = Record<string, any>
const users: Doc[] = []
const same = (a: unknown, b: unknown, ci: boolean) =>
    a instanceof ObjectId || b instanceof ObjectId
        ? String(a) === String(b)
        : ci && typeof a === 'string' && typeof b === 'string'
          ? a.toLowerCase() === b.toLowerCase()
          : a === b
const matches = (doc: Doc, filter: Doc, ci: boolean): boolean =>
    Object.entries(filter).every(([k, v]) =>
        k === '$or'
            ? (v as Doc[]).some((f) => matches(doc, f, ci))
            : v && typeof v === 'object' && '$eq' in v
              ? typeof doc[k] === v.$type && same(doc[k], v.$eq, ci)
              : same(doc[k], v, ci)
    )
const collection = {
    find: vi.fn((filter: Doc, opts?: { collation?: { strength: number } }) => {
        const ci = opts?.collation?.strength === 2
        let found = users.filter((d) => matches(d, filter, ci))
        return {
            limit: (n: number) => ((found = found.slice(0, n)), { toArray: async () => found }),
            toArray: async () => found
        }
    }),
    insertOne: vi.fn(async (doc: Doc) => {
        if (users.some((u) => same(u.email, doc.email, true) || same(u.username, doc.username, true))) {
            throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 })
        }
        const _id = new ObjectId()
        users.push({ ...doc, _id })
        return { insertedId: _id }
    }),
    findOneAndUpdate: vi.fn(async (filter: Doc, update: Doc) => {
        const doc = users.find((d) => matches(d, filter, false))
        if (doc) Object.assign(doc, update.$set)
        return doc ?? null
    }),
    updateOne: vi.fn(async (filter: Doc, update: Doc) => {
        const doc = users.find((d) => matches(d, filter, false))
        if (doc) {
            Object.assign(doc, update.$set)
            for (const [k, v] of Object.entries(update.$push ?? {})) (doc[k] ??= []).push(v)
        }
    })
}

vi.mock('../../api/src/mongo.js', () => ({ connectToDatabase: async () => ({ collection: () => collection }) }))
vi.mock('../../api/src/services/email.service.js', () => ({
    emailService: {
        sendVerificationEmail: vi.fn(async () => {}),
        sendPasswordResetEmail: vi.fn(async () => {}),
        sendLoginCode: vi.fn(async () => {})
    }
}))
vi.mock('../../api/src/services/securityEvent.service.js', () => ({ securityEventService: { record: vi.fn(async () => {}) } }))
vi.mock('../../api/src/models/apiToken.model.js', () => ({ apiTokenModel: { deleteAllByUserId: vi.fn(async () => {}) } }))

import { authService } from '../../api/src/services/auth.service.js'
import { emailService } from '../../api/src/services/email.service.js'
import { registerSchema } from '../../api/src/schemas/auth.schema.js'

const PW = 'Passw0rdx'
const register = (username: string, email: string) =>
    authService.register(registerSchema.parse({ username, email, password: PW }))

describe('email and username matching ignores case (STO-168)', () => {
    beforeEach(() => {
        users.length = 0
        vi.clearAllMocks()
    })

    it('stores a new email lowercased and keeps the username as typed', async () => {
        const { user } = await register('Tester', 'Tester@Gmail.com')
        expect(user.email).toBe('tester@gmail.com')
        expect(user.username).toBe('Tester')
    })

    it('signs in with any capitalisation of the email or username', async () => {
        await register('tester', 'tester@gmail.com')
        for (const id of ['Tester@gmail.com', 'TESTER@GMAIL.COM', 'Tester']) {
            expect(await authService.login(id, PW)).toHaveProperty('accessToken')
        }
    })

    it('finds an older account stored with capitals from a lowercase sign-in', async () => {
        users.push({ _id: new ObjectId(), username: 'Old', email: 'Old@Example.com', password: (await import('bcryptjs')).default.hashSync(PW, 4) })
        expect(await authService.login('old@example.com', PW)).toHaveProperty('accessToken')
    })

    it('prefers the exact-case account when older data has two that differ only by case', async () => {
        const bcrypt = (await import('bcryptjs')).default
        users.push({ _id: new ObjectId(), username: 'Bob', email: 'a@x.com', password: bcrypt.hashSync('Other1234', 4) })
        users.push({ _id: new ObjectId(), username: 'bob', email: 'b@x.com', password: bcrypt.hashSync(PW, 4) })
        expect(await authService.login('bob', PW)).toHaveProperty('accessToken')
    })

    it('sends the reset email and accepts the code with any capitalisation', async () => {
        await register('tester', 'tester@gmail.com')
        await authService.requestPasswordReset('Tester@Gmail.com')
        expect(emailService.sendPasswordResetEmail).toHaveBeenCalledWith('tester@gmail.com', expect.any(String), 'en')
        const code = vi.mocked(emailService.sendPasswordResetEmail).mock.calls[0][1]
        await authService.resetPassword('TESTER@gmail.com', code, 'NewPassw0rd')
        expect(await authService.login('tester@gmail.com', 'NewPassw0rd')).toHaveProperty('accessToken')
    })

    it('rejects registering an email or username that differs only by case', async () => {
        await register('tester', 'tester@gmail.com')
        await expect(register('someone', 'Tester@gmail.com')).rejects.toThrow('DUPLICATE_NAME')
        await expect(register('TESTER', 'other@gmail.com')).rejects.toThrow('DUPLICATE_NAME')
    })

    it('maps a duplicate-key error from a racing signup to DUPLICATE_NAME', async () => {
        collection.find.mockReturnValueOnce({ limit: () => ({ toArray: async () => [] }), toArray: async () => [] } as any)
        collection.find.mockReturnValueOnce({ limit: () => ({ toArray: async () => [] }), toArray: async () => [] } as any)
        users.push({ _id: new ObjectId(), username: 'tester', email: 'tester@gmail.com' })
        await expect(register('Tester', 'TESTER@gmail.com')).rejects.toThrow('DUPLICATE_NAME')
    })
})

describe('auth emails follow the request language (STO-172)', () => {
    beforeEach(() => {
        users.length = 0
        vi.clearAllMocks()
    })

    it('register stores the language and sends the verification email in it', async () => {
        await authService.register(registerSchema.parse({ username: 'julie', email: 'julie@x.ca', password: PW }), undefined, 'fr')
        expect(users[0].locale).toBe('fr')
        expect(emailService.sendVerificationEmail).toHaveBeenCalledWith('julie@x.ca', expect.any(String), 'fr')
    })

    it('password reset goes out in the request language', async () => {
        await register('marc', 'marc@x.ca')
        await authService.requestPasswordReset('marc', 'fr')
        expect(emailService.sendPasswordResetEmail).toHaveBeenCalledWith('marc@x.ca', expect.any(String), 'fr')
    })
})
