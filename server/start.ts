import { fork } from 'node:child_process'
import { createServer } from 'node:http'
import { readFile } from 'node:fs'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createGateway } from './gateway.js'

const port = 8091
const address = 'http://127.0.0.1:' + port + '/'
const gateway = createGateway()
const types: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.zip': 'application/zip',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
}
// Bind before compiling so a duplicate launch cannot clean the running app's assets.
let output: string | undefined
const server = createServer((req, res) => {
  const root = output
  if (!root) {
    res
      .writeHead(503, {
        'Cache-Control': 'no-store',
        'Content-Type': 'text/plain; charset=utf-8',
        'Retry-After': '2',
        Refresh: '2',
      })
      .end('正在构建本机应用，请稍候…')
    return
  }
  void gateway(req, res, () => {
    const url = req.url?.split('?')[0]
    const path = url === '/' ? '/index.html' : url
    if (!path || !/^\/(index\.html|static\/[a-zA-Z0-9./_-]+)$/.test(path) || path.includes('..')) {
      res.writeHead(404).end()
      return
    }
    readFile(root + path, (error, data) => {
      if (error) {
        res.writeHead(404).end()
        return
      }
      res.setHeader('Content-Type', types[extname(path)] ?? 'application/octet-stream')
      if (path === '/index.html') {
        res.setHeader('Cache-Control', 'no-store')
      }
      res.end(data)
    })
  })
})

server.on('error', (error: NodeJS.ErrnoException) => {
  process.stderr.write(
    error.code === 'EADDRINUSE'
      ? '端口 ' + port + ' 已占用。如果已启动本项目，直接打开 ' + address + ' 即可。\n'
      : error.message + '\n'
  )
  process.exitCode = 1
})
server.listen(port, '127.0.0.1', () => {
  process.stdout.write('正在构建本机应用…\n')
  const build = fork(fileURLToPath(new URL('./build.ts', import.meta.url)), {
    env: { ...process.env, PORT: String(port) },
  })
  let path: string | undefined
  build.once('message', (message) => {
    if (typeof message === 'string') {
      path = message
    }
  })
  build.once('error', (error) => process.stderr.write(error.message + '\n'))
  build.once('close', (code) => {
    if (code !== 0 || !path) {
      process.stderr.write('本机应用构建失败，服务已停止。\n')
      process.exitCode = 1
      server.close()
      return
    }
    output = path
    process.stdout.write('Node.js 本机服务和 API 转发已启动。请打开 ' + address + '\n')
  })
})
