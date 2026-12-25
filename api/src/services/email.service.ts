import type { EmailLocale } from "./emailLocale.js";

async function send(to: string, subject: string, text: string): Promise<void> {
    // Local dev only (explicit opt-in): print instead of calling Resend.
    if (process.env.EMAIL_DEV_LOG === "1") {
        console.log(`[email:dev] to=${to} subject="${subject}"\n${text}`);
        return;
    }
    const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ from: "Stokpot <noreply@stokpot.ca>", to, subject, text })
    });

    if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Failed to send email: ${res.status} ${body}`);
    }
}

// STO-172: emails follow the app language (en / fr-CA copy).
const COPY: Record<EmailLocale, Record<"verify" | "login" | "reset", (code: string) => [string, string]>> = {
    en: {
        verify: (code) => ["Your Stokpot verification code", `Your verification code is ${code}. It expires in 10 minutes.`],
        login: (code) => [
            "Your Stokpot sign-in code",
            `Your sign-in code is ${code}. It expires in 10 minutes. If you didn't just try to sign in, change your password.`
        ],
        reset: (code) => [
            "Your Stokpot password reset code",
            `Your password reset code is ${code}. It expires in 10 minutes. Nothing changes on your account unless this code is used — but if you didn't request this, you may want to change your password soon just in case.`
        ]
    },
    // Canadian French, written natively; \u00a0 = non-breaking space before ":".
    fr: {
        verify: (code) => [
            "Votre code de vérification Stokpot",
            `Voici votre code de vérification\u00a0: ${code}. Ce code est valide pendant 10 minutes.`
        ],
        login: (code) => [
            "Votre code de connexion Stokpot",
            `Voici votre code de connexion\u00a0: ${code}. Ce code est valide pendant 10 minutes. Si ce n'est pas vous qui avez tenté de vous connecter, changez votre mot de passe.`
        ],
        reset: (code) => [
            "Réinitialisation de votre mot de passe Stokpot",
            `Voici votre code pour réinitialiser votre mot de passe\u00a0: ${code}. Ce code est valide pendant 10 minutes. Votre compte ne sera pas modifié tant que ce code n'aura pas été utilisé. Si vous n'avez pas fait cette demande, il serait toutefois prudent de changer votre mot de passe.`
        ]
    }
};

export const emailService = {
    async sendVerificationEmail(to: string, code: string, locale: EmailLocale = "en"): Promise<void> {
        await send(to, ...COPY[locale].verify(code));
    },

    async sendLoginCode(to: string, code: string, locale: EmailLocale = "en"): Promise<void> {
        await send(to, ...COPY[locale].login(code));
    },

    async sendPasswordResetEmail(to: string, code: string, locale: EmailLocale = "en"): Promise<void> {
        await send(to, ...COPY[locale].reset(code));
    }
};
