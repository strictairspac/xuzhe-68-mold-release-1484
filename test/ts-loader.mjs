// 仅用于 node:test：让 Node 的 ESM 解析器把无扩展名的相对导入补成 .ts。
// 生产构建走 Vite，源码保持无扩展名的项目约定。
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export async function resolve(specifier, context, nextResolve) {
  if (context.parentURL && (specifier.startsWith('./') || specifier.startsWith('../')) && !/\.[cm]?[jt]s$/.test(specifier)) {
    const candidate = new URL(specifier + '.ts', context.parentURL)
    if (existsSync(fileURLToPath(candidate))) {
      return nextResolve(specifier + '.ts', context)
    }
  }
  return nextResolve(specifier, context)
}
