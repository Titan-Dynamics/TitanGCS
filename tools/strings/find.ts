/**
 * The English texts the interface shows, out of its source: what stands between tags, what is given to a prop or a field that
 * is shown, and any other sentence, such as an error's. `{0}` is where a value goes.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'

/** props and fields whose text is shown */
const shown = new Set(['title', 'label', 'tip', 'placeholder', 'text', 'action', 'cancel', 'hint', 'about', 'aria-label', 'heads', 'description', 'alt', 'said', 'message', 'subtitle', 'heading', 'detail', 'warning', 'unit', 'caption', 'short', 'button'])
/** what is never read by a person: names of styles, keys, commands */
const hidden = new Set(['className', 'id', 'key', 'style', 'd', 'viewBox', 'type', 'variant', 'icon', 'href', 'src', 'keywords', 'words', 'transform', 'points', 'data-part', 'role', 'columns', 'command', 'group', 'kind', 'name', 'value'])
const quiet = new Set(['cx', 'warn', 'log', 'error', 'debug', 'info', 'querySelector', 'querySelectorAll', 'closest', 'matches', 'useSetting', 'readSetting', 'writeSetting', 'css', 'token', 'track', 'RegExp', 'test', 'import', 'getContext', 'matchMedia', 'addEventListener', 'setAttribute', 'describe'])

export interface Found { text: string; file: string }
const clean = (s: string) => s.replace(/\s+/g, ' ').trim()
const names: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }
/** What stands between tags as it is shown: `&apos;` is an apostrophe there. */
export const shownAs = (s: string): string => s.replace(/&(?:#(\d+)|(\w+));/g, (all, n?: string, name?: string) => (n ? String.fromCodePoint(Number(n)) : names[name!] ?? all))
/** Words, and not a name, a unit, a path or a piece of code. */
function isText(s: string, sure: boolean): boolean {
  const own = s.replace(/\{\d+\}/g, ' ').trim()
  if (!/\p{L}{2}/u.test(own) || /https?:|^\/|var\(--|^\.\w|\\[nrt]|=\{|^#|\$\{|;\s*\w+=/.test(s)) return false
  if (/^[A-Z0-9_ ./&+:-]+$/.test(own) && !/ [A-Z]{4,} /.test(` ${own} `)) return false
  if (/^[\w.*-]*[_\d*][\w.*-]*$|^[a-z][\w-]*\.[\w.]+$|^[a-z][a-zA-Z]*[A-Z]\w*$|^(M|m)?[-\d. ]+[LlHhVvCcSsQqAaZzMm]/.test(own)) return false
  if (/^(dB|mAh|mW|kPa|inHg|psi|px|km|kn|ft|mi|min|ms|yl|hdop|krpm)$/.test(own)) return false
  // a sentence, wherever it stands: a capital, and words after it
  return sure || (/^[A-Z][\p{L}’'-]*[ ,:]/u.test(s) && / [\p{Ll}’']{2,}/u.test(s) && !/[<>{}=;]\s|^[A-Z][a-z]+\//.test(s.replace(/\{\d+\}/g, '')))
}

export function find(file: string, source = readFileSync(file, 'utf8')): Found[] {
  const src = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS), all: Found[] = []
  const add = (text: string, sure: boolean) => { const t = clean(text); if (isText(t, sure)) all.push({ text: t, file }) }
  /** where a text goes: shown for certain, hidden for certain, or neither */
  const place = (n: ts.Node): boolean | undefined => {
    let p = n.parent, from = n
    while (ts.isConditionalExpression(p) || ts.isParenthesizedExpression(p) || ts.isBinaryExpression(p) || ts.isArrayLiteralExpression(p) || ts.isAsExpression(p) || ts.isNonNullExpression(p)) {
      if (ts.isConditionalExpression(p) && p.condition === from) return false
      if (ts.isBinaryExpression(p) && !['??', '||', '&&', '+'].includes(p.operatorToken.getText())) return false
      from = p
      p = p.parent
    }
    if (ts.isJsxExpression(p)) p = ts.isJsxAttribute(p.parent) ? p.parent : p
    if (ts.isJsxExpression(p)) return true
    const named = ts.isJsxAttribute(p) ? p.name.getText() : ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p) ? p.name.getText().replace(/['"]/g, '') : undefined
    // a row's name is its label, an icon's or a parameter's is none
    if (named === 'name' && ts.isJsxAttribute(p)) return !/^(Icon|input|Param\w*|Vehicle\w*)$/.test((p.parent.parent as ts.JsxOpeningLikeElement).tagName.getText())
    // a row's value is its reading
    if (named === 'value' && ts.isJsxAttribute(p) && (p.parent.parent as ts.JsxOpeningLikeElement).tagName.getText() === 'KeyValue') return true
    if (named !== undefined) return shown.has(named) ? true : hidden.has(named) ? false : undefined
    if (ts.isCallExpression(p) || ts.isNewExpression(p)) return quiet.has((p.expression.getText().split('.').pop() ?? '').replace(/\W/g, '')) ? false : undefined
    return ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isLiteralTypeNode(p) || ts.isElementAccessExpression(p) || ts.isCaseClause(p) || ts.isTemplateSpan(p) ? false : undefined
  }
  /** What a value in a text can be, where that is a word or two: "photo" and "photos" are two texts. */
  const words = (e: ts.Expression): string[] | undefined => {
    if (ts.isParenthesizedExpression(e)) return words(e.expression)
    if (ts.isStringLiteralLike(e)) return [e.text]
    if (!ts.isConditionalExpression(e)) return undefined
    const a = words(e.whenTrue), b = words(e.whenFalse)
    return a && b && [...a, ...b]
  }
  const visit = (n: ts.Node): void => {
    if (ts.isJsxText(n)) add(shownAs(n.text), true)
    else if (ts.isStringLiteralLike(n)) { const at = place(n); if (at !== false) add(n.text, at === true) }
    else if (ts.isTemplateExpression(n)) {
      const at = place(n)
      let texts = [n.head.text], values = 0
      for (const s of n.templateSpans) {
        const of = words(s.expression) ?? [`{${values++}}`]
        texts = texts.flatMap((t) => of.map((w) => t + w + s.literal.text)).slice(0, 12)
      }
      if (at !== false) for (const t of texts) add(t, at === true)
    }
    ts.forEachChild(n, visit)
  }
  visit(src)
  return all
}
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (/^(node_modules|generated|\.tsbuild|gallery)$/.test(e.name) ? [] : walk(join(dir, e.name))) : /\.tsx?$/.test(e.name) && !/\.d\.ts$|fake[\w-]*\.ts$/.test(e.name) ? [join(dir, e.name)] : []))
/** Each text once, with the first file it is in. */
export function findAll(root: string, folders = ['packages/ui/src', 'packages/core/src', 'packages/services/src', 'packages/transports/src', 'packages/outputs/src', 'packages/plugins/src']): Map<string, string> {
  const all = new Map<string, string>()
  for (const f of folders.flatMap((d) => walk(join(root, d)))) for (const t of find(f)) if (!all.has(t.text)) all.set(t.text, relative(root, f).replaceAll('\\', '/'))
  return all
}
