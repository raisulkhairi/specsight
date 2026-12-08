/**
 * The parts of a JSON value a developer can point at (objects and arrays), and reading one back by its path.
 * Path syntax: `data.services.content`, `offers[0].bonus`, `data["odd.key"]`. Arrays are walked through their first item.
 */
export type JsonPart = { path: string; key: string; kind: 'object' | 'array'; size: number; depth: number }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const IDENT = /^[A-Za-z_$][\w$]*$/
const join = (path: string, key: string) => (IDENT.test(key) ? (path ? `${path}.${key}` : key) : `${path}[${JSON.stringify(key)}]`)

export function jsonParts(value: unknown): JsonPart[] {
  const out: JsonPart[] = []
  const walk = (v: unknown, path: string, key: string, depth: number) => {
    if (Array.isArray(v)) {
      out.push({ path, key, kind: 'array', size: v.length, depth })
      if (v.length) walk(v[0], `${path}[0]`, '[0]', depth + 1)
    } else if (isObj(v)) {
      out.push({ path, key, kind: 'object', size: Object.keys(v).length, depth })
      for (const [k, x] of Object.entries(v)) walk(x, join(path, k), k, depth + 1)
    }
  }
  // the root itself is "Whole response", not a part
  if (Array.isArray(value)) { if (value.length) walk(value[0], '[0]', '[0]', 0) }
  else if (isObj(value)) for (const [k, x] of Object.entries(value)) walk(x, join('', k), k, 0)
  return out
}

const TOKEN = /\.?([A-Za-z_$][\w$]*)|\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\]/y

/** The value at `path` ('' = the whole value); undefined when it is not there. */
export function valueAt(value: unknown, path: string): unknown {
  let cur = value
  TOKEN.lastIndex = 0
  while (TOKEN.lastIndex < path.length) {
    const m = TOKEN.exec(path)
    if (!m) return undefined
    const key = m[1] ?? (m[2] !== undefined ? Number(m[2]) : JSON.parse(m[3]) as string)
    if (typeof key === 'number' ? !Array.isArray(cur) : !isObj(cur)) return undefined
    cur = (cur as Record<string | number, unknown>)[key]
    if (cur === undefined) return undefined
  }
  return cur
}
