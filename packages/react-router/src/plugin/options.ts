import { normalizePagesDirs } from '@generouted/core'

type SourceGlobs = { routes: string | string[]; modals: string | string[] }

const toGlobBase = (dir: string) => {
  const normalized = dir.replace(/\\/g, '/').replace(/\/+$/g, '')
  if (!normalized) return './src/pages'
  if (/^(?:[A-Za-z]:|\/)/.test(normalized)) return normalized
  return normalized.startsWith('./') || normalized.startsWith('../') ? normalized : `./${normalized}`
}

export const createSourceGlobs = (pages: string | string[]): SourceGlobs => {
  const dirs = normalizePagesDirs(pages)
  const routes = dirs.map((dir) => `${toGlobBase(dir)}/**/[\\w[-]*.{jsx,tsx,mdx}`)
  const modals = dirs.map((dir) => `${toGlobBase(dir)}/**/[+]*.{jsx,tsx,mdx}`)
  return {
    routes: routes.length === 1 ? routes[0] : routes,
    modals: modals.length === 1 ? modals[0] : modals,
  }
}

export type Options = {
  pages: string | string[]
  source: SourceGlobs
  output: string
  format: boolean
}

const DEFAULT_PAGES = 'src/pages'

export const defaultOptions: Options = {
  pages: DEFAULT_PAGES,
  source: createSourceGlobs(DEFAULT_PAGES),
  output: './src/router.ts',
  format: true,
}
