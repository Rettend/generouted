import path from 'path'
import { writeFileSync } from 'fs'
import fg from 'fast-glob'

import { createPatterns, getRoutes, normalizePagesDirs, Patterns } from '@generouted/core'

import { format } from './format'
import { Options } from './options'
import { template } from './template'

const extensions = '{jsx,tsx}'

const createPatternMap = (pages: string | string[]): Patterns => {
  const base = createPatterns(pages)
  return {
    ...base,
    param: [/\[([^\]]+)\]/g, '$$$1'],
    optional: [/^-(\$?[\w-]+)/, '$1?'],
  }
}

const toGlobBase = (dir: string) => {
  const normalized = dir.replace(/\\/g, '/').replace(/\/+$/g, '')
  if (!normalized) return './src/pages'
  if (/^(?:[A-Za-z]:|\/)/.test(normalized)) return normalized
  return normalized.startsWith('./') || normalized.startsWith('../') ? normalized : `./${normalized}`
}

const resolveSourceGlobs = (dirs: string[]) => {
  return dirs.map((dir) => `${toGlobBase(dir)}/**/[\\w[-]*.${extensions}`)
}

const toImportBase = (relativePath: string) => {
  const normalized = relativePath.replace(/\\/g, '/').replace(/\/+$/g, '')
  if (!normalized || normalized === '.') return '.'
  if (normalized.startsWith('./') || normalized.startsWith('../')) return normalized
  if (normalized.startsWith('/')) return `.${normalized}`
  return `./${normalized}`
}

const generateRoutes = async (options: Options) => {
  const pages = normalizePagesDirs(options.pages)
  const files = await fg(resolveSourceGlobs(pages), { onlyFiles: true })
  const patterns = createPatternMap(options.pages)

  const outputDir = path.posix.join('src', path.posix.dirname(options.output))
  const pageMeta = pages.map((dir) => {
    const normalized = dir.replace(/\\/g, '/').replace(/\/+$/g, '')
    const prefix = `${normalized}/`
    const relative = path.posix.relative(outputDir, normalized) || '.'
    const importBase = toImportBase(relative)
    return { dir: normalized, prefix, importBase }
  })

  const resolveModuleBase = (key: string) => {
    const normalized = key.replace(/\\/g, '/').replace(/\/+$/g, '')
    const match = pageMeta.find(({ prefix, dir }) => normalized.startsWith(prefix) || normalized === dir)
    return match?.importBase ?? pageMeta[0]?.importBase ?? './pages'
  }

  const toRouteId = (filePath: string) => filePath.replace(...patterns.route).replace(/\W/g, '')

  const imports: string[] = []
  const modules: string[] = []

  const { routes, preserved, exports, count } = getRoutes(
    files,
    (key, exports, _id = '') => {
      const { loader, action, pending, catch_ } = exports
      const file = key.replace(...patterns.route)
      const base = resolveModuleBase(key)
      const modulePath = base === '.' ? `./${file}` : `${base}/${file}`
      const module = `import('${modulePath}')`
      const path = file
        .replace(...patterns.splat)
        .replace(...patterns.param)
        .replace(/\(|\)|\/?_layout/g, '')
        .replace(/\/?index|\./g, '/')
        .replace(/(\w)\/$/g, '$1')
        .split('/')
        .map((segment) => segment.replace(...patterns.optional))
        .join('/')

      const ignore = '\n// @ts-ignore\n'
      return {
        _path: path.length > 1 ? `/${path}` : path,
        _module: module,
        _loader: loader ? `${ignore} loader: (...args) => ${module}.then((m) => m.Loader(...args))` : '',
        _action: action ? '' : '',
        _component: 'component: m.default',
        _pendingComponent: pending ? 'pendingComponent: m.Pending' : '',
        _errorComponent: catch_ ? 'errorComponent: m.Catch' : '',
      }
    },
    patterns,
  )

  const preservedFiles = new Map(
    files
      .map((file) => {
        const id = toRouteId(file)
        return ['_app', '404'].includes(id) ? [id, file] : null
      })
      .filter((entry): entry is ['_app' | '404', string] => Boolean(entry)),
  )

  const resolvePreservedImport = (id: '_app' | '404') => {
    const file = preservedFiles.get(id)
    if (!file) return null
    const base = resolveModuleBase(file)
    const name = file.replace(...patterns.route)
    const modulePath = base === '.' ? `./${name}` : `${base}/${name}`
    return modulePath
  }

  if (preserved._app && exports['_app'].default) {
    const modulePath = resolvePreservedImport('_app') ?? `${pageMeta[0]?.importBase ?? './pages'}/_app`
    imports.push(`import App from '${modulePath}'`)
    modules.push(`const root = createRootRoute({ component: App || Outlet })`)
  } else {
    modules.push(`const root = createRootRoute({ component: Outlet })`)
  }

  if (preserved._404 && exports['404'].default) {
    const modulePath = resolvePreservedImport('404') ?? `${pageMeta[0]?.importBase ?? './pages'}/404`
    imports.push(`import NoMatch from '${modulePath}'`)
    modules.push(`const _404 = createRoute({ getParentRoute: () => root, path: '*', component: NoMatch || Fragment })`)
  } else {
    modules.push(`const _404 = createRoute({ getParentRoute: () => root, path: '*', component:  Fragment })`)
  }

  const config = JSON.stringify(routes, function (key, value) {
    if (key === 'id') {
      const { id, pid, path, ...props } = this
      const meta = props as (typeof routes)[number]

      const components = [meta._component, meta._pendingComponent, meta._errorComponent].filter(Boolean)
      const options = [path ? `path: '${path}'` : `id: '${id}'`, meta._loader, meta._action].filter(Boolean)
      const module = `const ${id} = createRoute({ getParentRoute: () => ${pid}, ${options.join(', ')} })`

      modules.push(
        meta._module
          ? `${module}.lazy(() =>\n  ${meta._module}.then((m) => createLazyRoute('${meta._path}')({ ${components.join(', ')} }))\n)`
          : module,
      )
    }

    if (['pid', 'path'].includes(key) || key.startsWith('_')) return undefined
    return value
  })
    .replace(/"id":"([\w-]+)"/g, '$1')
    .replace(/^\[|\]$|{|}/g, '')
    .replace(/\[/g, '([')
    .replace(/\]/g, '])')
    .replace(/,"children":/g, '.addChildren')
    .replace(/\),/g, '),\n  ')

  const content = template
    .replace('// imports', imports.join('\n'))
    .replace('// modules', modules.join('\n'))
    .replace('// config', config)

  return { content, count }
}

let latestContent = ''

export const generate = async (options: Options) => {
  const start = Date.now()
  const { content, count } = await generateRoutes(options)
  console.log(`${new Date().toLocaleTimeString()} [generouted] ${count} routes in ${Date.now() - start} ms`)

  if (latestContent === content) return
  latestContent = content

  writeFileSync(`./src/${options.output}`, content)
  if (options.format) format(`./src/${options.output}`)
}
