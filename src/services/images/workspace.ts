import { fileTimestamp } from '../../utils/format.js'
import { imageType } from '../../utils/imageType.js'
import type { WorkspaceFileSystem } from '../workspace/fileSystem.js'
import type { ImageAsset } from './store.js'

export type ImageWorkspace = () => WorkspaceFileSystem | undefined

/** 只写入本轮生成的图片原件。工作区不可写时仍保留图片库和下载功能。 */
export async function saveWorkspaceImage(
  asset: ImageAsset,
  workspace: ImageWorkspace,
  signal: AbortSignal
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
    const timestamp = fileTimestamp(new Date(asset.createdAt))
    const filename = `${timestamp}_${asset.id}.${mime.slice(6)}`
    const path = ['out', 'image', filename]
    await fs.write(path, blob, signal)
    return path.join('/')
  } catch {
    return null
  }
}
