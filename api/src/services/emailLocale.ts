// STO-172: which language an auth email goes out in.
export type EmailLocale = "en" | "fr";

// Highest-q supported language (primary subtag); English otherwise.
export function emailLocale(acceptLanguage?: string | null): EmailLocale {
    let best: EmailLocale = "en";
    let bestQ = -1;
    for (const part of (acceptLanguage ?? "").split(",")) {
        const [range, ...params] = part.split(";");
        const tag = range.trim().toLowerCase().split("-")[0];
        if (tag !== "fr" && tag !== "en") continue;
        const qParam = params.find((p) => p.trim().startsWith("q="));
        const q = qParam ? Number(qParam.trim().slice(2)) : 1;
        if (Number.isFinite(q) && q > bestQ) {
            best = tag;
            bestQ = q;
        }
    }
    return bestQ > 0 ? best : "en";
}
