import { createHash } from 'node:crypto'
import {
  assistantVersion,
  enhanceId,
  enhanceVersion,
  pageFile,
  pageDigest,
  reviewed,
} from './src/services/enhance/versions.ts'
import { packBrowser } from './scripts/browser.ts'
import { createGateway } from './server/gateway.ts'
import { legalPages } from './scripts/legalPages.ts'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@rspack/cli'
import { rspack, type Configuration } from '@rspack/core'

packBrowser()
const dev = process.env.NODE_ENV !== 'production'
const localPort = Number(process.env.PORT || (dev ? 8092 : 8091))
const targets = ['chrome >= 105', 'edge >= 105', 'safari >= 16', 'firefox >= 110']
const root = path.dirname(fileURLToPath(import.meta.url))
const { version } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
) as { version: string }

// Copy exactly the bytes checked here. Never execute market build scripts in the host build.
const market = path.resolve(root, process.env.ENHANCE_MARKET || '../haohanyh-community-market')
function approvedAsset(file: string, expected: string | undefined) {
  const bytes = readFileSync(path.join(market, file))
  if (createHash('sha256').update(new Uint8Array(bytes)).digest('hex') !== expected) {
    throw Error('Unreviewed Harness Enhance asset: ' + file)
  }
  return () => bytes
}
const cssLoader = {
  loader: 'builtin:lightningcss-loader',
  options: { targets },
}

type ConfigOptions = {
  /** 本机版必须使用同源 Node.js 网关。静态发布单独构建到 dist。 */
  local?: boolean
  /** 公开 API 的地址，注入为 __API_ORIGIN__ */
  apiOrigin?: string
  /** 开发服务器配置，支持本地接口代理 */
  devServer?: Configuration['devServer']
}

/** 创建构建配置，支持自定义 API 地址和开发服务器选项 */
export const createConfig = ({
  local = dev,
  apiOrigin = '',
  devServer,
}: ConfigOptions = {}): Configuration => ({
  mode: dev ? 'development' : 'production',
  entry: './src/main.tsx',
  output: {
    path: path.resolve(root, local ? 'build/local-' + localPort : 'dist'),
    // 运行时按当前脚本地址推导资源路径，file:// 下异步 chunk、字体都按相对位置加载
    publicPath: 'auto',
    filename: 'static/js/[name].[contenthash:8].js',
    chunkFilename: 'static/js/async/[name].[contenthash:8].js',
    cssFilename: 'static/css/[name].[contenthash:8].css',
    cssChunkFilename: 'static/css/async/[name].[contenthash:8].css',
    assetModuleFilename: 'static/media/[name].[contenthash:8][ext]',
    clean: true,
  },
  devtool: dev ? 'cheap-module-source-map' : false,
  // 开发模式预编译异步模块，保持首次加载代码高亮和公式时的页面状态
  lazyCompilation: false,
  resolve: {
    extensions: ['.tsx', '.ts', '.js'],
    // 将 .js 导入路径解析到同名 .ts、.tsx 或 .js 文件
    extensionAlias: { '.js': ['.ts', '.tsx', '.js'] },
  },
  module: {
    // CSS Modules 使用默认导出：`import styles from './x.module.css'`
    parser: { 'css/module': { namedExports: false } },
    generator: { 'css/module': { localIdentName: '[local]-[hash:6]' } },
    rules: [
      { test: /\.(sandbox\.txt|plugin\.js)$/, type: 'asset/source' },
      { test: /\.module\.css$/, type: 'css/module', use: [cssLoader] },
      { test: /\.css$/, exclude: /\.module\.css$/, type: 'css', use: [cssLoader] },
      {
        test: /\.(j|t)sx?$/,
        exclude: [/[\\/]node_modules[\\/]/, /\.plugin\.js$/],
        loader: 'builtin:swc-loader',
        options: {
          jsc: {
            parser: { syntax: 'typescript', tsx: true },
            transform: { react: { runtime: 'automatic', development: dev } },
            externalHelpers: true,
          },
          env: { targets },
        },
        type: 'javascript/auto',
      },
      { test: /\.(woff2?|ttf)$/, type: 'asset/resource' },
      { test: /\.(png|jpe?g|gif|svg|ico)$/i, type: 'asset/resource' },
    ],
  },
  plugins: [
    // 经典 defer 脚本支持 file:// 页面的资源加载
    new rspack.HtmlRspackPlugin({
      template: './src/index.html',
      scriptLoading: 'defer',
      meta: { 'application-version': version },
    }),
    new rspack.DefinePlugin({
      __TASK_RUNTIME__: JSON.stringify(
        ['plan', 'page']
          .map((file) =>
            readFileSync(path.resolve(root, 'browser-extension', file + '.js'), 'utf8').replace(
              /^export /gm,
              ''
            )
          )
          .join('\n')
      ),
      __API_ORIGIN__: JSON.stringify(apiOrigin),
      __PLUGIN_SYNC_ORIGIN__: JSON.stringify(
        process.env.PLUGIN_SYNC_ORIGIN ?? (local ? 'https://chat.567890123.xyz' : 'self')
      ),
      __LOCAL_GATEWAY__: JSON.stringify(local),
    }),
    ...legalPages(root),
    new rspack.CopyRspackPlugin({
      patterns: [
        {
          from: path.join(market, enhanceId, 'dist', pageFile),
          to: 'static/enhance/' + pageFile,
          transform: approvedAsset(enhanceId + '/dist/' + pageFile, pageDigest),
        },
        ...(local
          ? [
              {
                from: path.join(market, 'plugins', enhanceId + '.plugin.js'),
                to: 'static/market/plugins/' + enhanceId + '.plugin.js',
                // The reviewed fixture must bypass SWC, including comment and LF removal.
                info: { minimized: true },
                transform: approvedAsset(
                  'plugins/' + enhanceId + '.plugin.js',
                  reviewed(enhanceVersion)?.sha256
                ),
              },
            ]
          : []),
        { from: path.resolve(root, 'build/harness-browser.zip'), to: 'static/harness-browser.zip' },
        {
          from: path.resolve(root, 'build/harness-browser-' + assistantVersion + '.zip'),
          to: 'static/[name][ext]',
        },
        { from: path.resolve(root, 'LICENSE'), to: 'LICENSE', toType: 'file' },
        { from: path.resolve(root, 'legal/reader.css'), to: 'static/legal/reader.css' },
      ],
    }),
  ],
  performance: { hints: false },
  devServer: {
    host: '127.0.0.1',
    port: localPort,
    static: false,
    compress: false,
    setupMiddlewares(middlewares) {
      middlewares.unshift({ name: 'haohanyh', middleware: createGateway() })
      return middlewares
    },
    ...devServer,
  },
})

// eslint-disable-next-line import/no-default-export
export default defineConfig(createConfig())
