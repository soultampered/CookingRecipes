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
    fr: {
        verify: (code) => ["Votre code de vérification Stokpot", `Votre code de vérification est ${code}. Il expire dans 10 minutes.`],
        login: (code) => [
            "Votre code de connexion Stokpot",
            `Votre code de connexion est ${code}. Il expire dans 10 minutes. Si vous n'avez pas tenté de vous connecter, changez votre mot de passe.`
        ],
        reset: (code) => [
            "Votre code de réinitialisation du mot de passe Stokpot",
            `Votre code de réinitialisation est ${code}. Il expire dans 10 minutes. Rien ne change dans votre compte tant que ce code n'est pas utilisé — mais si vous n'avez pas fait cette demande, nous vous conseillons de changer votre mot de passe bientôt, par précaution.`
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
