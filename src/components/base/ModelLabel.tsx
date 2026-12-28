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
import { familyIconFor, modelIconFor } from '../../services/models/modelIcons.js'
import { NovelAI } from './NovelAI.js'
import s from './ModelLabel.module.css'

// 只加载所需的 SVG。重复出现的渐变图标使用纯色版本，避免相同的 SVG 渐变 ID。
const icons: Record<string, typeof OpenAI> = {
  Baidu,
  Baichuan,
  Alibaba,
  AI21: Ai21,
  AionLabs,
  Amazon: Aws,
  Claude,
  Cohere,
  GPT: OpenAI,
  'OpenAI o': OpenAI,
  Router: OpenRouter,
  'GPT Image': OpenAI,
  DALL·E: Dalle,
  DeepSeek,
  Fireworks,
  HuggingFace,
  InternLM,
  LiquidAI: Liquid,
  Microsoft,
  Meta,
  Kimi,
  GLM: Zhipu,
  MiniMax: Minimax,
  Qwen,
  Gemini,
  Gemma,
  Grok,
  Hunyuan,
  Ideogram,
  Kling,
  Mistral,
  NVIDIA: Nvidia,
  Perplexity,
  SambaNova,
  TII,
  Together,
  Upstage,
  Midjourney,
  Spark,
  Suno,
  Tencent,
  Udio,
  Vidu,
  Volcengine,
  Yi,
  Seed: ByteDance,
  Seedream: ByteDance,
  Doubao,
  'Z-Image': Alibaba,
  NovelAI,
  FLUX: Flux,
  'Stable Diffusion': Stability,
}

const colors: Record<string, string> = {
  Qwen: '#7367ee',
  MiniMax: '#f23f5d',
  Gemini: '#4285f4',
  'Stable Diffusion': '#a380ff',
}

function modelBrand(id: string, name = '', provider = '') {
  if (isNovelAI(id)) {
    return 'NovelAI'
  }
  const { family } = identify(id, name, provider)
  return family === 'Images' && /qwen/i.test(id) ? 'Qwen' : family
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
  ) : preview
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
  const brand = modelBrand(id, name, provider)
  const Icon = icons[brand]
  // 侧栏优先用透明矢量标志，单色标志继承主题文字色。保留 Gemini 的彩色渐变。
  if (!bare || !Icon || brand === 'Gemini') {
    const src = modelIconFor(id, name, provider) || familyIconFor(brand)
    if (src) {
      return <img className={s.image} src={src} alt="" aria-hidden="true" />
    }
  }
  return Icon ? (
    <Icon size="1.25em" color={colors[brand]} aria-hidden="true" />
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
