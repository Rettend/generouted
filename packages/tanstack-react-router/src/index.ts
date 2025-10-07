import { Plugin } from 'vite'

import { normalizePagesDirs } from '@generouted/core'

import { generate } from './generate'
import { defaultOptions, Options } from './options'

export default function Generouted(options?: Partial<Options>): Plugin {
  const pages = options?.pages ?? defaultOptions.pages
  const resolvedOptions: Options = { ...defaultOptions, ...options, pages }
  const watchDirs = normalizePagesDirs(resolvedOptions.pages).map((dir) => dir.replace(/\\/g, '/'))
  const matchFile = (file: string) => {
    const normalized = file.replace(/\\/g, '/')
    return watchDirs.some((dir) => normalized.includes(`${dir}/`) || normalized.endsWith(dir))
  }

  return {
    name: 'generouted/tanstack-react-router',
    enforce: 'pre',
    configureServer(server) {
      const listener = (file = '') => (matchFile(file) ? generate(resolvedOptions) : null)
      server.watcher.on('add', listener)
      server.watcher.on('change', listener)
      server.watcher.on('unlink', listener)
    },
    buildStart(): Promise<void> {
      return generate(resolvedOptions)
    },
  }
}
