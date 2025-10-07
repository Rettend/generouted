const DEFAULT_PAGES_DIR = 'src/pages'
const DEFAULT_EXTENSIONS = '(jsx|tsx|mdx)'

type PatternTuple = [RegExp, string]
type PatternKeys = 'route' | 'splat' | 'param' | 'slash' | 'optional'
type Patterns = Record<PatternKeys, PatternTuple>

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const toArray = <T>(value: T | T[]) => (Array.isArray(value) ? value : [value])
const isAbsolute = (value: string) => /^([A-Za-z]:|\/)/.test(value)

const normalizeDir = (dir: string) => {
  const normalized = dir.replace(/\\/g, '/').replace(/\/+$/g, '')
  if (!normalized) return ''
  if (isAbsolute(normalized)) return normalized
  return normalized.replace(/^\.\//, '').replace(/^\/+/g, '')
}

const normalizePages = (pages: string | string[]) => {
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
  const dirs = normalizePages(pages)
  return {
    route: [createRoutePattern(dirs), ''],
    splat: [/\[\.{3}\w+\]/g, '*'],
    param: [/\[([^\]]+)\]/g, ':$1'],
    slash: [/^index$|\./g, '/'],
    optional: [/^-(:?[\w-]+|\*)/, '$1?'],
  }
}

const runtimePages = /*GENEROUTED_PAGES*/ ['src/pages'] as readonly string[]
const pagesConfig: string | string[] = runtimePages.length === 1 ? runtimePages[0] : Array.from(runtimePages)

export const patterns = createPatterns(pagesConfig)

type PreservedKey = '_app' | '404'
type BaseRoute = { id?: string; path?: string; children?: BaseRoute[] } & Record<string, any>

export const generatePreservedRoutes = <T>(
  files: Record<string, T | any>,
  patternMap: Patterns = patterns,
): Partial<Record<PreservedKey, T>> => {
  return Object.keys(files).reduce((routes, key) => {
    const path = key.replace(...patternMap.route)
    return { ...routes, [path]: files[key] }
  }, {})
}

export const generateRegularRoutes = <T extends BaseRoute, M>(
  files: Record<string, any>,
  buildRoute: (module: M, key: string) => T,
  patternMap: Patterns = patterns,
) => {
  const filteredRoutes = Object.keys(files).filter((key) => !key.includes('/_') || /_layout\.(jsx|tsx)$/.test(key))
  return filteredRoutes.reduce<T[]>((routes, key) => {
    const module = files[key]
    const route = { id: key.replace(...patternMap.route), ...buildRoute(module, key) }

    const segments = key
      .replace(...patternMap.route)
      .replace(...patternMap.splat)
      .replace(...patternMap.param)
      .split('/')
      .filter(Boolean)

    segments.reduce((parent, segment, index) => {
      const path = segment.replace(...patternMap.slash).replace(...patternMap.optional)
      const root = index === 0
      const leaf = index === segments.length - 1 && segments.length > 1
      const node = !root && !leaf
      const layout = segment === '_layout'
      const group = /\([\w-]+\)/.test(path)
      const insert = /^\w|\//.test(path) ? 'unshift' : 'push'

      if (root) {
        const last = segments.length === 1
        if (last) {
          routes.push({ path, ...route })
          return parent
        }
      }

      if (root || node) {
        const current = root ? routes : parent.children
        const found = current?.find((r) => r.path === path || r.id?.replace('/_layout', '').split('/').pop() === path)
        const props = group ? (route?.component ? { id: path, path: '/' } : { id: path }) : { path }
        if (found) found.children ??= []
        else current?.[insert]({ ...props, children: [] })
        return found || (current?.[insert === 'unshift' ? 0 : current.length - 1] as BaseRoute)
      }

      if (layout) {
        return Object.assign(parent, route)
      }

      if (leaf) {
        parent?.children?.[insert](route?.index ? route : { path, ...route })
      }

      return parent
    }, {} as BaseRoute)

    return routes
  }, [])
}

export const generateModalRoutes = <T>(
  files: Record<string, T | any>,
  patternMap: Patterns = patterns,
): Record<string, T> => {
  return Object.keys(files).reduce((modals, key) => {
    const path = key
      .replace(...patternMap.route)
      .replace(/\+|\([\w-]+\)\//g, '')
      .replace(/(\/)?index/g, '')
      .replace(/\./g, '/')

    return { ...modals, [`/${path}`]: files[key]?.default }
  }, {})
}
