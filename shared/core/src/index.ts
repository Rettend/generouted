import { readFileSync } from 'fs'

const DEFAULT_PAGES_DIR = 'src/pages'
const DEFAULT_EXTENSIONS = '(jsx|tsx|mdx)'

type PatternTuple = [RegExp, string]
type PatternKeys = 'route' | 'splat' | 'param' | 'slash' | 'optional'
export type Patterns = Record<PatternKeys, PatternTuple>

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const toArray = <T>(value: T | T[]) => (Array.isArray(value) ? value : [value])
const isAbsolute = (value: string) => /^([A-Za-z]:|\/)/.test(value)

const normalizeDir = (dir: string) => {
  const normalized = dir.replace(/\\/g, '/').replace(/\/+$/g, '')
  if (!normalized) return ''
  if (isAbsolute(normalized)) return normalized
  return normalized.replace(/^\.\//, '').replace(/^\/+/g, '')
}

export const normalizePagesDirs = (pages: string | string[]) => {
  const dirs = toArray(pages)
    .map(normalizeDir)
    .filter((dir): dir is string => Boolean(dir))

  return dirs.length ? dirs : [DEFAULT_PAGES_DIR]
}

const createRoutePattern = (dirs: string[]) => {
  const prefix = dirs.map(escapeRegExp).join('|') || escapeRegExp(DEFAULT_PAGES_DIR)
  return new RegExp(`^.*(?:${prefix})\\/|^(?:${prefix})\\/|\\.${DEFAULT_EXTENSIONS}$`, 'g')
}

export const createPatterns = (pages: string | string[] = DEFAULT_PAGES_DIR): Patterns => {
  const dirs = normalizePagesDirs(pages)
  return {
    route: [createRoutePattern(dirs), ''],
    splat: [/\[\.{3}\w+\]/g, '*'],
    param: [/\[([^\]]+)\]/g, ':$1'],
    slash: [/^index$|\./g, '/'],
    optional: [/^-(:?[\w-]+|\*)/, '$1?'],
  }
}

export const patterns = createPatterns()

const getRouteId = (path: string, patterns: Patterns) => path.replace(...patterns.route).replace(/\W/g, '')

const getRouteExports = (content: string) => ({
  default: /^export\s+default\s/gm.test(content),
  loader: /^export\s+(const|function|async function|let)\s+Loader\W/gm.test(content),
  action: /^export\s+(const|function|async function|let)\s+Action\W/gm.test(content),
  pending: /^export\s+(const|function|async function|let)\s+Pending\W/gm.test(content),
  catch_: /^export\s+(const|function|let)\s+Catch\W/gm.test(content),
})

type BaseRoute = { id?: string; path?: string; children?: BaseRoute[] } & Record<string, any>
type Exports = Record<string, ReturnType<typeof getRouteExports>>

export const getRoutes = <T extends BaseRoute>(
  files: string[],
  buildRoute: (key: string, exports: Exports[string], id?: string) => T,
  providedPatterns: Patterns = patterns,
) => {
  const currentPatterns = providedPatterns
  const filteredRoutes = files
    .filter((key) => !key.includes('/_') || /(_app|_layout)\.(jsx|tsx)$/.test(key))
    .sort((a, b) => a.localeCompare(b))

  const ids = filteredRoutes.map((route) => getRouteId(route, currentPatterns))
  const exports: Record<string, ReturnType<typeof getRouteExports>> = {}

  const routes = filteredRoutes.reduce<T[]>((routes, key) => {
    const content = readFileSync(key, { encoding: 'utf-8' })
    const id = getRouteId(key, currentPatterns)

    exports[id] = getRouteExports(content)

    if (!exports[id].default) return routes
    if (['_app', '404'].includes(id) || ids.includes(id + '_layout')) return routes

    const route = buildRoute(key, exports[id], id)
    const segments = key
      .replace(...currentPatterns.route)
      .replace(...currentPatterns.splat)
      .replace(...currentPatterns.param)
      .split('/')
      .filter(Boolean)

    segments.reduce((parent, segment, index) => {
      const path = segment.replace(...currentPatterns.slash).replace(...currentPatterns.optional)
      const root = index === 0
      const leaf = index === segments.length - 1 && segments.length > 1
      const node = !root && !leaf
      const layout = segment === '_layout'
      const group = /\([\w-]+\)/.test(path)
      const insert = /^\w|\//.test(path) ? 'unshift' : 'push'

      if (root) {
        const last = segments.length === 1
        if (last) {
          routes.push({ id, pid: 'root', path, ...route })
          return parent
        }
      }

      if (root || node) {
        const current = root ? routes : parent.children
        const _id = getRouteId(segments.slice(0, index + 1).join(''), currentPatterns)
        const found = current?.find((route) => route.path === path || route.id === _id)
        const pid = parent?.id || 'root'
        const props = group ? {} : { path }

        if (found) found.children ??= []
        else current?.[insert]({ ...props, id: _id, pid, children: [] })
        return found || (current?.[insert === 'unshift' ? 0 : current.length - 1] as BaseRoute)
      }

      if (layout) {
        const pid = segments.slice(0, index - 1).join('') || 'root'
        return Object.assign(parent, { id: parent.id || parent.path, pid, ...route })
      }

      if (leaf) {
        parent?.children?.[insert]({ id, pid: parent?.id || 'root', path, ...route })
      }

      return parent
    }, {} as BaseRoute)

    return routes
  }, [])

  const preserved = { _app: ids.includes('_app'), _404: ids.includes('404') }
  const count = ids.length - Object.values(preserved).filter(Boolean).length

  return { routes, preserved, exports, count }
}
