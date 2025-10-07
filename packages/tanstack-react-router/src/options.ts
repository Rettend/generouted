export type Options = {
  pages: string | string[]
  output: string
  format: boolean
}

export const defaultOptions: Options = {
  pages: 'src/pages',
  output: 'routes.gen.tsx',
  format: true,
}
