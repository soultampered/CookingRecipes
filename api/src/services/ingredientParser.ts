import type { Unit } from "../types/unit.js";

// "1 1/2 cups flour, sifted" → { quantity: 1.5, unit: "cup", name: "flour" }
const UNICODE_FRACTIONS: Record<string, number> = { "¼": 0.25, "½": 0.5, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125, "⅕": 0.2 };

const UNIT_WORDS: [RegExp, Unit][] = [
    [/^(tablespoons?|tbsps?|tbs|tbl|T)\.?$/, "tbsp"],
    [/^(teaspoons?|tsps?|t)\.?$/, "tsp"],
    [/^(cups?|c)\.?$/, "cup"],
    [/^(grams?|g|gr)\.?$/, "g"],
    [/^(kilograms?|kgs?)\.?$/, "kg"],
    [/^(ounces?|oz)\.?$/, "oz"],
    [/^(pounds?|lbs?)\.?$/, "lb"],
    [/^(millilitres?|milliliters?|mls?)\.?$/, "ml"],
    [/^(litres?|liters?|l)\.?$/, "l"],
    [/^(pints?|pt)\.?$/, "pint"],
    [/^(quarts?|qt)\.?$/, "quart"],
    [/^(gallons?|gal)\.?$/, "gallon"],
    [/^pinch(es)?$/, "pinch"],
    [/^dash(es)?$/, "dash"],
    [/^(pieces?|pcs?|whole|cloves?|slices?|cans?|eggs?)$/, "pcs"]
];

// STO-154: words describing how an ingredient is prepared, not what it is. Stripped from
// the front of the name into `note`. Product-defining words (ground, dried, smoked, canned,
// frozen, colours) are deliberately absent so "ground beef" / "red onion" stay whole.
const DESCRIPTORS = new Set([
    "finely", "roughly", "thinly", "freshly", "lightly", "coarsely", "very",
    "chopped", "diced", "minced", "sliced", "shredded", "grated", "crushed", "julienned", "cubed",
    "peeled", "seeded", "cored", "halved", "quartered", "trimmed", "softened", "melted", "beaten",
    "packed", "sifted", "toasted", "cooked", "cooled",
    "large", "medium", "small",
    "fresh", "ripe", "room-temperature"
]);

// "1 recipe chipotle chicken", "2 batches pizza dough": another recipe, not something you stock.
const REFERENCE_UNITS = /^(recipes?|batch(es)?|portions?)$/i;
const REFERENCE_HINT = /\b(see recipe|see (above|below)|recipe (follows|above|below))\b/i;

// STO-171: serving/prep tails that belong in the note ("lemon wedges to serve").
const SERVING_TAIL = /,?\s+(plus\b.*|to (serve|garnish)|for (frying|greasing|dusting|brushing|serving|garnish(ing)?))\s*$/i;
// "100g", "1.5kg", "1-2tbsp": a number glued to a measuring unit.
const GLUED = /^(\d+(?:[.,]\d+)?(?:[-–]\d+(?:[.,]\d+)?)?|\d+\/\d+)([a-zA-Z]+\.?)$/;

export type IngredientKind = "item" | "reference" | "header";

export interface ParsedIngredient {
    quantity: number;
    unit: Unit;
    name: string;
    note?: string;
    kind: IngredientKind;
}

function parseNumber(token: string): number | null {
    if (token in UNICODE_FRACTIONS) return UNICODE_FRACTIONS[token];
    const mixedUnicode = token.match(/^(\d+)([¼½¾⅓⅔⅛⅕])$/);
    if (mixedUnicode) return Number(mixedUnicode[1]) + UNICODE_FRACTIONS[mixedUnicode[2]];
    const frac = token.match(/^(\d+)\/(\d+)$/);
    if (frac) return Number(frac[2]) ? Number(frac[1]) / Number(frac[2]) : null;
    const range = token.match(/^(\d+(?:\.\d+)?)[-–](\d+(?:\.\d+)?)$/); // "2-3" → take the larger
    if (range) return Number(range[2]);
    const n = Number(token.replace(",", "."));
    return Number.isFinite(n) ? n : null;
}

// "finely chopped red onion" → { name: "red onion", lead: "finely chopped" }; keeps the
// original if nothing would be left.
function stripDescriptors(name: string): { name: string; lead?: string } {
    const words = name.split(" ");
    let i = 0;
    while (i < words.length - 1) {
        const w = words[i].toLowerCase().replace(/,$/, "");
        if (DESCRIPTORS.has(w)) i++;
        else if (w === "and" && i > 0 && DESCRIPTORS.has(words[i + 1]?.toLowerCase())) i++;
        else break;
    }
    if (i === 0) return { name };
    return { name: words.slice(i).join(" "), lead: words.slice(0, i).join(" ").replace(/,/g, "") };
}

function joinNotes(...notes: (string | undefined)[]): string | undefined {
    const parts = notes.map((n) => n?.trim()).filter((n): n is string => !!n);
    return parts.length ? parts.join(", ").slice(0, 200) : undefined;
}

export function parseIngredient(line: string): ParsedIngredient {
    const raw = line.replace(/\s+/g, " ").trim();
    const isReferenceHint = REFERENCE_HINT.test(raw);
    const optional = /\(\s*optional\s*\)/i.test(raw) ? "optional" : undefined;
    const clean = raw.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
    const tokens = clean.split(" ");

    // "For the dressing:" — a section label, not an ingredient.
    if (parseNumber(tokens[0]) === null && (/:$/.test(clean) || /^for the\b/i.test(clean))) {
        return { quantity: 0, unit: "pcs", name: clean.replace(/:$/, "").slice(0, 200), kind: "header" };
    }

    let quantity = 0;
    let i = 0;
    while (i < tokens.length) {
        const n = parseNumber(tokens[i]);
        if (n === null) {
            const glued = tokens[i].match(GLUED);
            const measure = glued && UNIT_WORDS.find(([re]) => re.test(glued[2]) || re.test(glued[2].toLowerCase()))?.[1];
            // Only as the first number, or a mixed fraction ("1 1/2tsp"), never "1 400g can".
            if (glued && measure && (i === 0 || glued[1].includes("/"))) tokens.splice(i, 1, glued[1], glued[2]);
            else break;
            continue;
        }
        quantity += n;
        i++;
    }
    let unit: Unit = "pcs";
    let kind: IngredientKind = isReferenceHint ? "reference" : "item";
    if (i < tokens.length) {
        const word = tokens[i].replace(/[.,]$/, "");
        const match = UNIT_WORDS.find(([re]) => re.test(word) || re.test(word.toLowerCase()));
        if (match) {
            unit = match[1];
            // "eggs" is the ingredient, not a measure ("2 eggs, beaten", "3 egg yolks"); other
            // pcs words count something only when more follows ("2 cloves garlic").
            if (!(match[1] === "pcs" && (i === tokens.length - 1 || /^eggs?$/i.test(word)))) i++;
        } else if (REFERENCE_UNITS.test(word) && i < tokens.length - 1) {
            kind = "reference";
            i++;
        }
    }
    let rest = tokens.slice(i).join(" ").replace(/^of\s+/i, "");
    let toTaste: string | undefined;
    if (/,?\s*to taste\b/i.test(rest)) {
        toTaste = "to taste";
        rest = rest.replace(/,?\s*to taste\b/i, "").trim();
    }
    let serving: string | undefined;
    const servingMatch = rest.match(SERVING_TAIL);
    if (servingMatch && servingMatch.index! > 0) {
        serving = servingMatch[1].trim();
        rest = rest.slice(0, servingMatch.index).trim();
    }
    const [head, ...tail] = rest.split(/,|;| - /);
    const stripped = stripDescriptors(head.trim() || clean);
    let name = stripped.name;
    if (kind === "reference") name = name.replace(/^homemade\s+/i, "");
    return {
        quantity: quantity || 1,
        unit,
        name: name.slice(0, 200),
        note: joinNotes(stripped.lead, tail.join(",").trim() || undefined, toTaste, serving, optional),
        kind
    };
}

// Water and ice come from the tap, not the pantry.
const UNSTOCKED = /^(?:(?:cold|warm|hot|boiling|lukewarm|ice[- ]cold|tap|filtered)\s+)?(?:water|ice|ice cubes?)$/i;

// STO-155: lines that never get an inventory item (headers, other recipes, water/ice).
// Takes a raw line or an already-clean name.
export function isStockable(text: string): boolean {
    const parsed = parseIngredient(text);
    return parsed.kind === "item" && !UNSTOCKED.test(parsed.name.trim());
}
