import { Plugin } from 'vite'

import { normalizePagesDirs } from '@generouted/core'

import { generate } from './generate'
import { createSourceGlobs, defaultOptions, Options } from './options'

export default function Generouted(options?: Partial<Options>): Plugin {
  const pages = options?.pages ?? defaultOptions.pages
  const sourceDefaults = createSourceGlobs(pages)
  const resolvedOptions: Options = {
    ...defaultOptions,
    ...options,
    pages,
    source: {
      routes: options?.source?.routes ?? sourceDefaults.routes,
      modals: options?.source?.modals ?? sourceDefaults.modals,
    },
  }
  const normalizedDirs = normalizePagesDirs(resolvedOptions.pages)
  const watchDirs = normalizedDirs.map((dir) => dir.replace(/\\/g, '/'))
  const primaryDir = normalizedDirs[0]

  if (normalizedDirs.length > 1) {
    console.warn(
      '[generouted] multiple `pages` directories are not fully supported at runtime yet; using the first match',
    )
  }

  const matchFile = (file: string) => {
    const normalized = file.replace(/\\/g, '/')
    return watchDirs.some((dir) => normalized.includes(`${dir}/`) || normalized.endsWith(dir))
  }

  return {
    name: 'generouted/solid-router',
    enforce: 'pre',
    configureServer(server) {
      const listener = (file = '') => (matchFile(file) ? generate(resolvedOptions) : null)
      server.watcher.on('add', listener)
      server.watcher.on('change', listener)
      server.watcher.on('unlink', listener)
    },
    transform(code, id) {
      if (!primaryDir || !id.includes('generouted')) return null

      let transformed = code
      let modified = false

      if (id.includes('generouted/src/core.ts')) {
        const pagesArray = JSON.stringify(normalizedDirs)
        const replaced = transformed.replace(
          /\/\*GENEROUTED_PAGES\*\/\s*\['src\/pages'\]/,
          `/*GENEROUTED_PAGES*/ ${pagesArray}`,
        )
        if (replaced !== transformed) {
          transformed = replaced
          modified = true
        }
      }

      if (id.includes('generouted/src/solid-router') || id.includes('generouted/src/solid-router-lazy')) {
        const normalized = primaryDir.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/g, '')
        const segment = `/${normalized}/`
        const replaced = transformed.replace(/\/src\/pages\//g, segment)
        if (replaced !== transformed) {
          transformed = replaced
          modified = true
        }
      }

      if (!modified) return null
      return { code: transformed, map: null }
    },
    buildStart(): Promise<void> {
      return generate(resolvedOptions)
    },
  }
}
