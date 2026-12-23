import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

// STO-162: Svelte reads `{6}` in a quoted attribute as an expression, so
// pattern="[0-9]{6}" renders as "[0-9]6". Regex quantifiers must go in pattern={'...'}.
const root = join(import.meta.dirname, '../../mobile/src')

function svelteFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = join(dir, e.name)
        if (e.isDirectory()) return svelteFiles(p)
        return e.name.endsWith('.svelte') ? [p] : []
    })
}

function quotedPatternsWithBraces(source: string): string[] {
    return [...source.matchAll(/\bpattern\s*=\s*("[^"]*"|'[^']*')/g)]
        .map((m) => m[1])
        .filter((v) => v.includes('{'))
}

describe('pattern attributes in mobile .svelte files', () => {
    it('flags a quoted pattern with braces', () => {
        expect(quotedPatternsWithBraces('<input pattern="[0-9]{6}" />')).toEqual(['"[0-9]{6}"'])
        expect(quotedPatternsWithBraces("<input pattern={'[0-9]{6}'} />")).toEqual([])
    })

    it('never puts braces inside a quoted pattern', () => {
        const files = svelteFiles(root)
        expect(files.length).toBeGreaterThan(0)
        const bad = files.flatMap((f) =>
            quotedPatternsWithBraces(readFileSync(f, 'utf8')).map((v) => `${relative(root, f)}: pattern=${v}`)
        )
        expect(bad).toEqual([])
    })
})
