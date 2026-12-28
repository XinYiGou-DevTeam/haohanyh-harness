import Alibaba from '@lobehub/icons/es/Alibaba/components/Color'
import Ai21 from '@lobehub/icons/es/Ai21/components/BrandColor'
import AionLabs from '@lobehub/icons/es/AionLabs/components/Color'
import Aws from '@lobehub/icons/es/Aws/components/Color'
import Baidu from '@lobehub/icons/es/Baidu/components/Color'
import Baichuan from '@lobehub/icons/es/Baichuan/components/Color'
import ByteDance from '@lobehub/icons/es/ByteDance/components/Color'
import Claude from '@lobehub/icons/es/Claude/components/Color'
import Cohere from '@lobehub/icons/es/Cohere/components/Color'
import Dalle from '@lobehub/icons/es/Dalle/components/Color'
import DeepSeek from '@lobehub/icons/es/DeepSeek/components/Color'
import Doubao from '@lobehub/icons/es/Doubao/components/Color'
import Flux from '@lobehub/icons/es/Flux/components/Mono'
import Fireworks from '@lobehub/icons/es/Fireworks/components/Color'
import Gemini from '@lobehub/icons/es/Gemini/components/Mono'
import Gemma from '@lobehub/icons/es/Gemma/components/Color'
import Grok from '@lobehub/icons/es/Grok/components/Mono'
import Hunyuan from '@lobehub/icons/es/Hunyuan/components/Color'
import HuggingFace from '@lobehub/icons/es/HuggingFace/components/Color'
import Ideogram from '@lobehub/icons/es/Ideogram/components/Mono'
import Kling from '@lobehub/icons/es/Kling/components/Color'
import Kimi from '@lobehub/icons/es/Kimi/components/Color'
import InternLM from '@lobehub/icons/es/InternLM/components/Color'
import Liquid from '@lobehub/icons/es/Liquid/components/Mono'
import Midjourney from '@lobehub/icons/es/Midjourney/components/Mono'
import Mistral from '@lobehub/icons/es/Mistral/components/Color'
import Meta from '@lobehub/icons/es/Meta/components/Color'
import Minimax from '@lobehub/icons/es/Minimax/components/Mono'
import Nvidia from '@lobehub/icons/es/Nvidia/components/Color'
import OpenAI from '@lobehub/icons/es/OpenAI/components/Mono'
import OpenRouter from '@lobehub/icons/es/OpenRouter/components/Mono'
import Perplexity from '@lobehub/icons/es/Perplexity/components/Color'
import Microsoft from '@lobehub/icons/es/Microsoft/components/Color'
import SambaNova from '@lobehub/icons/es/SambaNova/components/Color'
import TII from '@lobehub/icons/es/TII/components/Color'
import Together from '@lobehub/icons/es/Together/components/Color'
import Upstage from '@lobehub/icons/es/Upstage/components/Color'
import Qwen from '@lobehub/icons/es/Qwen/components/Mono'
import Stability from '@lobehub/icons/es/Stability/components/Mono'
import Spark from '@lobehub/icons/es/Spark/components/Color'
import Suno from '@lobehub/icons/es/Suno/components/Mono'
import Tencent from '@lobehub/icons/es/Tencent/components/Color'
import Udio from '@lobehub/icons/es/Udio/components/Color'
import Vidu from '@lobehub/icons/es/Vidu/components/Mono'
import Volcengine from '@lobehub/icons/es/Volcengine/components/Color'
import Yi from '@lobehub/icons/es/Yi/components/Color'
import Zhipu from '@lobehub/icons/es/Zhipu/components/Color'
import { memo, useLayoutEffect, useRef, useState } from 'react'
import { identify, isNovelAI } from '../../services/models/registry.js'
import { familyIconFor, imagePrimaryColor, modelIconFor } from '../../services/models/modelIcons.js'
import type { Connection } from '../../services/settings.js'
import { NovelAI } from './NovelAI.js'
import s from './ModelLabel.module.css'

// primary 取自彩色 SVG 的主色，只用于状态提示。单色 SVG 共用 tint，未指定时跟随主题。
const icons: Record<string, { Icon: typeof OpenAI; primary?: string; tint?: string }> = {
  Baidu: { Icon: Baidu, primary: '#2932E1' },
  Baichuan: { Icon: Baichuan, primary: '#FF6933' },
  Alibaba: { Icon: Alibaba, primary: '#FF6003' },
  AI21: { Icon: Ai21, primary: '#E91E63' },
  AionLabs: { Icon: AionLabs, primary: '#798B98' },
  Amazon: { Icon: Aws, primary: '#FF9900' },
  Claude: { Icon: Claude, primary: '#D97757' },
  Cohere: { Icon: Cohere, primary: '#39594D' },
  GPT: { Icon: OpenAI },
  'OpenAI o': { Icon: OpenAI },
  Router: { Icon: OpenRouter },
  'GPT Image': { Icon: OpenAI },
  DALL·E: { Icon: Dalle, primary: '#3C46FF' },
  DeepSeek: { Icon: DeepSeek, primary: '#4D6BFE' },
  Fireworks: { Icon: Fireworks, primary: '#5019C5' },
  HuggingFace: { Icon: HuggingFace, primary: '#FF9D0B' },
  InternLM: { Icon: InternLM, primary: '#858599' },
  LiquidAI: { Icon: Liquid },
  Microsoft: { Icon: Microsoft, primary: '#00A4EF' },
  Meta: { Icon: Meta, primary: '#0867DF' },
  Kimi: { Icon: Kimi, primary: '#027AFF' },
  GLM: { Icon: Zhipu, primary: '#3859FF' },
  MiniMax: { Icon: Minimax, tint: '#f23f5d' },
  Qwen: { Icon: Qwen, tint: '#7367ee' },
  Gemini: { Icon: Gemini, tint: '#4285f4' },
  Gemma: { Icon: Gemma, primary: '#2E96FF' },
  Grok: { Icon: Grok },
  Hunyuan: { Icon: Hunyuan, primary: '#0055E9' },
  Ideogram: { Icon: Ideogram },
  Kling: { Icon: Kling, primary: '#04A6F0' },
  Mistral: { Icon: Mistral, primary: '#FA500F' },
  NVIDIA: { Icon: Nvidia, primary: '#74B71B' },
  Perplexity: { Icon: Perplexity, primary: '#22B8CD' },
  SambaNova: { Icon: SambaNova, primary: '#EE7624' },
  TII: { Icon: TII, primary: '#6400FF' },
  Together: { Icon: Together, primary: '#0F6FFF' },
  Upstage: { Icon: Upstage, primary: '#805DFA' },
  Midjourney: { Icon: Midjourney },
  Spark: { Icon: Spark, primary: '#3DC8F9' },
  Suno: { Icon: Suno },
  Tencent: { Icon: Tencent, primary: '#0052D9' },
  Udio: { Icon: Udio, primary: '#E30A5D' },
  Vidu: { Icon: Vidu },
  Volcengine: { Icon: Volcengine, primary: '#006EFF' },
  Yi: { Icon: Yi, primary: '#00FF25' },
  Seed: { Icon: ByteDance, primary: '#3C8CFF' },
  Seedream: { Icon: ByteDance, primary: '#3C8CFF' },
  Doubao: { Icon: Doubao, primary: '#1E37FC' },
  'Z-Image': { Icon: Alibaba, primary: '#FF6003' },
  NovelAI: { Icon: NovelAI },
  FLUX: { Icon: Flux },
  'Stable Diffusion': { Icon: Stability, tint: '#a380ff' },
}

function modelBrand(id: string, name = '', provider = '') {
  if (isNovelAI(id)) {
    return 'NovelAI'
  }
  const { family } = identify(id, name, provider)
  return family === 'Images' && /qwen/i.test(id) ? 'Qwen' : family
}

// 与侧栏 Logo 共用解析顺序，避免中转服务的名称盖过具体模型。
function resolveIcon(id: string, name?: string, provider?: string, bare = false) {
  const brand = modelBrand(id, name, provider)
  const icon = icons[brand]
  // 侧栏优先用透明矢量标志，保留 Gemini 的彩色渐变。
  const src =
    !bare || !icon || brand === 'Gemini'
      ? modelIconFor(id, name, provider) || familyIconFor(brand)
      : undefined
  return { icon, src }
}

// 侧栏和思考步骤共用同一主色。历史回复优先使用请求时保存的模型名称。
export function modelActivityColor(
  id: string | null | undefined,
  connection?: Connection,
  savedName?: string
) {
  if (!id) {
    return undefined
  }
  const metadata = connection?.catalog?.find((item) => item.id === id)
  const { icon, src } = resolveIcon(
    id,
    savedName ?? metadata?.name,
    metadata?.ownedBy ?? connection?.name,
    true
  )
  if (src) {
    return imagePrimaryColor(src)
  }
  return icon && (icon.primary ?? icon.tint ?? 'var(--dsw-alias-label-primary)')
}

const GenericModelIcon = () => (
  <svg width="1.25em" height="1.25em" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path
      d="M10 1.6 12.1 7.9 18.4 10l-6.3 2.1L10 18.4l-2.1-6.3L1.6 10l6.3-2.1L10 1.6Z"
      fill="currentColor"
    />
    <circle cx="10" cy="10" r="2.2" fill="white" fillOpacity=".82" />
  </svg>
)

// Reserve at most half the available width for a version or route suffix.
function visibleSuffix(text: Text, width: number) {
  const range = document.createRange()
  range.selectNodeContents(text)
  let start = text.length
  const chars = text.data.match(/.\p{M}*/gu) ?? []
  for (const char of chars.slice(-12).reverse()) {
    range.setStart(text, start - char.length)
    if (range.getBoundingClientRect().width > width / 2) {
      break
    }
    start -= char.length
  }
  return text.data.slice(start)
}

function CompactName({ id }: { id: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [suffix, setSuffix] = useState<string>()
  const [expanded, setExpanded] = useState(false)
  const clipped = suffix !== undefined

  useLayoutEffect(() => {
    const el = ref.current
    const name = el?.firstElementChild
    const text = name?.firstChild
    if (!el || !name || !(text instanceof Text)) {
      return
    }
    const measure = () => {
      const width = el.clientWidth
      setSuffix(name.scrollWidth > width ? visibleSuffix(text, width) : undefined)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [clipped, expanded])

  // The CSS suffix is visual only. Selection still copies the exact, unsplit ID.
  const preview = (
    <span className={s.preview} ref={ref} data-suffix={suffix} aria-hidden={clipped}>
      <span className={s.name}>{id}</span>
    </span>
  )
  return clipped ? (
    <button
      type="button"
      className={s.toggle}
      title={expanded ? undefined : id}
      aria-label={id}
      aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}
    >
      {expanded ? id : preview}
    </button>
  ) : (
    preview
  )
}

export type ModelLabelProps = {
  id: string
  title?: string
  name?: string
  provider?: string
  compact?: boolean
}

export const ModelIcon = memo(function ModelIcon({
  id,
  name,
  provider,
  bare,
}: Pick<ModelLabelProps, 'id' | 'name' | 'provider'> & { bare?: boolean }) {
  const { icon, src } = resolveIcon(id, name, provider, bare)
  if (src) {
    return <img className={s.image} src={src} alt="" aria-hidden="true" />
  }
  return icon ? (
    <icon.Icon size="1.25em" color={icon.tint} aria-hidden="true" />
  ) : (
    <GenericModelIcon />
  )
})

export const ModelLabel = memo(function ModelLabel({
  id,
  title,
  name,
  provider,
  compact,
}: ModelLabelProps) {
  const hint =
    isNovelAI(id) && !/novel[ _-]?ai/i.test(title ?? id) ? (title ?? id) + ' · NovelAI' : title
  return (
    <span className={compact ? s.compact : s.label} title={hint}>
      <ModelIcon id={id} name={name} provider={provider} />
      {compact ? <CompactName key={id} id={id} /> : <span className={s.name}>{id}</span>}
    </span>
  )
})
