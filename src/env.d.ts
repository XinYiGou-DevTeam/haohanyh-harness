declare module '*.module.css' {
  const classes: Record<string, string>
  export default classes
}

declare module '*.css' {}

declare module '*.png' {
  const src: string
  export default src
}
declare module '*.jpg' {
  const src: string
  export default src
}
declare module '*.jpeg' {
  const src: string
  export default src
}
declare module '*.svg' {
  const src: string
  export default src
}
declare module '*.ico' {
  const src: string
  export default src
}

// @lobehub/icons 1.x 的单个 SVG 组件使用 ESM 默认导出，但包未标明模块类型。
declare module '@lobehub/icons/es/*/components/Mono' {
  const Icon: import('@lobehub/icons').IconType
  export default Icon
}
declare module '@lobehub/icons/es/*/components/Color' {
  const Icon: import('@lobehub/icons').IconType
  export default Icon
}
declare module '@lobehub/icons/es/*/components/BrandColor' {
  const Icon: import('@lobehub/icons').IconType
  export default Icon
}

/** 公开 API 的地址，见 rspack.config.ts 的 createConfig */
declare const __API_ORIGIN__: string
declare const __LOCAL_GATEWAY__: boolean

interface Window {
  showDirectoryPicker?: (options: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle>
}
interface FileSystemDirectoryHandle {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
  values(): AsyncIterableIterator<FileSystemDirectoryHandle | FileSystemFileHandle>
}

/** Prism 语言包通过副作用注册到全局 Prism */
declare module 'prismjs/components/*' {}

/** KaTeX 化学公式扩展通过副作用注册到 KaTeX */
declare module 'katex/contrib/mhchem' {}

declare module '*.plugin.js' { const text: string; export default text }
declare module '*.sandbox.txt' { const text: string; export default text }
declare const __PLUGIN_SYNC_ORIGIN__: string
