import { fileTimestamp } from '../../utils/format.js'
import { imageType } from '../../utils/imageType.js'
import type { WorkspaceFileSystem } from '../workspace/fileSystem.js'
import type { ImageAsset } from './store.js'

export type ImageWorkspace = () => WorkspaceFileSystem | undefined

const imageFilename = (asset: ImageAsset, mime: string) =>
  `${fileTimestamp(new Date(asset.createdAt))}_${asset.id}.${mime.slice(6)}`

/** 只写入本轮生成的图片原件。工作区不可写时仍保留图片库和下载功能。 */
export async function saveWorkspaceImage(
  asset: ImageAsset,
  workspace: ImageWorkspace,
  signal: AbortSignal,
  savePrompt = false
): Promise<string | null> {
  try {
    // 临时链接若已下载失败，不重复请求，也不把 URL 当作图片写入。
    if (!asset.dataUrl.startsWith('data:') || !workspace()) {
      return null
    }
    const blob = await (await fetch(asset.dataUrl, { signal })).blob()
    const mime = imageType(new Uint8Array(await blob.slice(0, 12).arrayBuffer()))
    const fs = workspace()
    if (!fs || !mime || signal.aborted) {
      return null
    }
    const filename = imageFilename(asset, mime)
    const path = ['out', 'image', filename]
    await fs.write(path, blob, signal)
    if (savePrompt) {
      await fs.write(['out', 'image', filename.replace(/\.[^.]+$/, '.txt')], asset.prompt, signal)
    }
    return path.join('/')
  } catch {
    return null
  }
}

/** 通过浏览器下载生成的图片，可选下载同名提示词 TXT。 */
export async function downloadGeneratedImage(
  asset: ImageAsset,
  savePrompt: boolean,
  signal: AbortSignal
): Promise<boolean> {
  if (typeof document === 'undefined' || signal.aborted) {
    return false
  }
  let objectUrl: string | undefined
  try {
    const blob = await (await fetch(asset.dataUrl, { signal })).blob()
    const mime = imageType(new Uint8Array(await blob.slice(0, 12).arrayBuffer()))
    if (!mime || signal.aborted) {
      return false
    }
    const filename = imageFilename(asset, mime)
    objectUrl = URL.createObjectURL(blob)
    const download = (href: string, name: string) => {
      const link = document.createElement('a')
      link.href = href
      link.download = name
      link.style.display = 'none'
      document.body.append(link)
      link.click()
      link.remove()
    }
    download(objectUrl, filename)
    if (savePrompt && !signal.aborted) {
      const promptUrl = URL.createObjectURL(
        new Blob([asset.prompt], { type: 'text/plain;charset=utf-8' })
      )
      download(promptUrl, filename.replace(/\.[^.]+$/, '.txt'))
      setTimeout(() => URL.revokeObjectURL(promptUrl), 30_000)
    }
    setTimeout(() => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl)
      }
    }, 30_000)
    return true
  } catch {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl)
    }
    return false
  }
}
