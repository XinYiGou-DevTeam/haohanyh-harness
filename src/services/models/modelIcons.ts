// Model icons mirrored from AiPing's public model icon catalog.
// Keep this table static so model labels render correctly in offline/local builds.
import icon0 from '../../assets/model-icons/1302449063_-630342186_88_88_3d88c86f5cbcaff49b360c176e1087cd.jpg'
import icon1 from '../../assets/model-icons/DeepSeek.svg'
import icon2 from '../../assets/model-icons/ERNIE.svg'
import icon3 from '../../assets/model-icons/GLM.svg'
import icon4 from '../../assets/model-icons/Ling-1T.png'
import icon5 from '../../assets/model-icons/MiMo-V2-Flash.png'
import icon6 from '../../assets/model-icons/Qwen.svg'
import icon7 from '../../assets/model-icons/bge.jpg'
import icon8 from '../../assets/model-icons/claude-color.svg'
import icon9 from '../../assets/model-icons/doubao-color.svg'
import icon10 from '../../assets/model-icons/favicon.png'
import icon11 from '../../assets/model-icons/flux.svg'
import icon12 from '../../assets/model-icons/gemini-color.svg'
import icon13 from '../../assets/model-icons/gemma-color.svg'
import icon14 from '../../assets/model-icons/gpt-OpenAI.svg'
import icon15 from '../../assets/model-icons/grok.svg'
import icon16 from '../../assets/model-icons/hunyuan-color.svg'
import icon17 from '../../assets/model-icons/jimeng-color.svg'
import icon18 from '../../assets/model-icons/kimi-k2.png'
import icon19 from '../../assets/model-icons/kling-color.svg'
import icon20 from '../../assets/model-icons/kolors-color.svg'
import icon21 from '../../assets/model-icons/logo.png'
import icon22 from '../../assets/model-icons/meta-llama.svg'
import icon23 from '../../assets/model-icons/minimax.jpg'
import icon24 from '../../assets/model-icons/platform_moss_cn.ico'
import icon25 from '../../assets/model-icons/spark-color.png'
import icon26 from '../../assets/model-icons/stepfun-color.svg'

const modelIcons: Record<string, string> = {
  "qwen3-32b": icon6,
  "deepseek-r1": icon1,
  "minimax-m1-80k": icon23,
  "kimi-k2-instruct": icon18,
  "glm-4.5": icon3,
  "ernie-4.5-0.3b": icon2,
  "hunyuan-a13b-instruct": icon16,
  "llama": icon22,
  "gpt-openai": icon14,
  "deepseek-v3": icon1,
  "qwen2.5-32b-instruct": icon6,
  "qwen2.5-72b-instruct": icon6,
  "deepseek-v3-0324": icon1,
  "deepseek-r1-0528": icon1,
  "qwq-32b": icon6,
  "qwen2.5-14b-instruct": icon6,
  "qwen2.5-7b-instruct": icon6,
  "qwen2.5-vl-32b-instruct": icon6,
  "qwen2.5-vl-7b-instruct": icon6,
  "qwen2.5-vl-72b-instruct": icon6,
  "qwen3-14b": icon6,
  "qwen3-235b-a22b": icon6,
  "qwen3-30b-a3b": icon6,
  "qwen3-8b": icon6,
  "qwen2.5-coder-32b-instruct": icon6,
  "glm-4.5-air": icon3,
  "ernie-4.5-21b-a3b": icon2,
  "ernie-4.5-vl-28b-a3b": icon2,
  "deepseek-r1-distill-qwen-14b": icon1,
  "deepseek-r1-distill-qwen-32b": icon1,
  "deepseek-r1-distill-llama-70b": icon1,
  "deepseek-r1-distill-qwen-7b": icon1,
  "deepseek-r1-distill-llama-8b": icon1,
  "ernie-4.5-300b-a47b": icon2,
  "glm-z1-9b-0414": icon3,
  "glm-4-32b-0414": icon3,
  "glm-z1-32b-0414": icon3,
  "glm-4-9b-0414": icon3,
  "deepseek-v3.1": icon1,
  "meta-llama-3-70b-instruct": icon22,
  "llama-4-maverick-17b-128e-instruct": icon22,
  "llama-4-scout-17b-16e-instruct": icon22,
  "gemma-2-9b-it": icon13,
  "gemma3-27b": icon13,
  "meta-llama-3-8b-instruct": icon22,
  "llama-3_3-nemotron-super-49b-v1_5": icon22,
  "gpt-oss-120b": icon14,
  "gpt-oss-20b": icon14,
  "qwen3-coder-480b-a35b-instruct": icon6,
  "qwen3-coder-30b-a3b-instruct": icon6,
  "qwen3-next-80b-a3b-instruct": icon6,
  "qwen3-next-80b-a3b-thinking": icon6,
  "deepseek-v3.1-terminus": icon1,
  "kimi-k2-0905": icon18,
  "deepseek-v3.2-exp": icon1,
  "glm-4.6": icon3,
  "ling-1t": icon4,
  "ling-flash-2.0": icon4,
  "ling-mini-2.0": icon4,
  "ring-flash-2.0": icon4,
  "ring-1t": icon4,
  "glm-4.5v": icon3,
  "qwen3-vl-235b-a22b-instruct": icon6,
  "qwen3-vl-235b-a22b-thinking": icon6,
  "qwen3-1.7b": icon6,
  "qwen3-30b-a3b-instruct-2507": icon6,
  "qwen3-30b-a3b-thinking-2507": icon6,
  "qwen3-235b-a22b-instruct-2507": icon6,
  "qwen3-235b-a22b-thinking-2507": icon6,
  "deepseek-ocr": icon1,
  "minimax-m2": icon23,
  "bge-reranker-v2-m3": icon7,
  "qwen3-reranker-0.6b": icon6,
  "qwen3-reranker-8b": icon6,
  "qwen3-embedding-0.6b": icon6,
  "qwen3-embedding-4b": icon6,
  "qwen3-embedding-8b": icon6,
  "qwen3-vl-30b-a3b-instruct": icon6,
  "qwen3-vl-30b-a3b-thinking": icon6,
  "kling-v2.1": icon19,
  "kling-v2-new": icon19,
  "kling-v2": icon19,
  "kling-v1.5": icon19,
  "kling-v1": icon19,
  "即梦文生图 4.0": icon17,
  "deepseek-v3.2": icon1,
  "deepseek-math-v2": icon1,
  "glm-4.6v": icon3,
  "kimi-k2-thinking": icon18,
  "qwen-image": icon6,
  "qwen-image-edit": icon6,
  "qwen-image-plus": icon6,
  "qwen-image-edit-plus": icon6,
  "wan2.5-t2i-preview": icon6,
  "wan2.5-i2i-preview": icon6,
  "doubao-seedream-4.0": icon9,
  "hunyuanimage-3.0": icon16,
  "kolors": icon20,
  "flux.1-schnell": icon11,
  "flux.1-dev": icon11,
  "即梦文生图 3.0": icon17,
  "即梦文生图 3.1": icon17,
  "gte-rerank": icon6,
  "text-embedding-v1": icon6,
  "qwen-max": icon6,
  "qwen3-max": icon6,
  "doubao-seedream-4.5": icon9,
  "即梦图片生成 4.0": icon17,
  "gemini-3-pro-image-preview": icon12,
  "gpt-5": icon14,
  "grok-4-fast": icon15,
  "claude-sonnet-4.5": icon8,
  "claude-sonnet-4": icon8,
  "gpt-5-mini": icon14,
  "gemini-2.5-pro": icon12,
  "gpt-4o-mini": icon14,
  "gemini-2.5-flash": icon12,
  "gemini-3-pro-preview": icon12,
  "mimo-v2-flash": icon5,
  "glm-4.7": icon3,
  "minimax-m2.1": icon23,
  "qwen3-4b": icon6,
  "paddleocr-vl": icon2,
  "doubao-seed-1.8": icon9,
  "glm-image": icon3,
  "wan2.6-i2v": icon6,
  "kling-v1.6": icon19,
  "kling-v2.5-turbo": icon19,
  "kling-v2.6": icon19,
  "kling-video-o1": icon19,
  "minimax-hailuo-02": icon23,
  "minimax-hailuo-2.3": icon23,
  "wan2.6-t2v": icon6,
  "kling-image-o1": icon19,
  "doubao-lite-32k": icon9,
  "wan2.6-r2v": icon6,
  "glm-4.7-flash": icon3,
  "glm-ocr": icon3,
  "即梦视频生成 3.0 pro": icon17,
  "doubao-seed-2.0-lite": icon9,
  "doubao-seed-2.0-mini": icon9,
  "doubao-seed-2.0-code": icon9,
  "qwen3.5-plus": icon6,
  "qwen3.5-397b-a17b": icon6,
  "kling-v3": icon19,
  "qwen-image-2.0": icon6,
  "claude-opus-4.5": icon8,
  "claude-opus-4.6": icon8,
  "claude-sonnet-4.6": icon8,
  "glm-5-turbo": icon3,
  "claude-opus-4.1": icon8,
  "claude-opus-4": icon8,
  "claude-haiku-4.5": icon8,
  "claude-3.7-sonnet": icon8,
  "gemini-2.5-flash-lite": icon12,
  "gemini-3-flash-preview": icon12,
  "gemini-3.1-pro-preview": icon12,
  "gemini-3.1-flash-image-preview": icon12,
  "gpt-5.4-nano": icon14,
  "gpt-5.4-mini": icon14,
  "grok-4.1-fast": icon15,
  "gpt-5.4": icon14,
  "gpt-5.2": icon14,
  "gpt-5.1": icon14,
  "gpt-5-nano": icon14,
  "gemini-3.1-flash-lite-preview": icon12,
  "viduq2-text2video": icon0,
  "viduq2-turbo-img2video": icon0,
  "viduq2-pro-reference2video": icon0,
  "viduq2-pro-start-end2video": icon0,
  "viduq3-pro-text2video": icon0,
  "gpt-5.5@backup": icon14,
  "gpt-5.3-codex": icon14,
  "doubao-seedance-2.0-fast": icon9,
  "minimax-m3": icon23,
  "doubao-seed-2.1-turbo": icon9,
  "qwen3-max-thinking": icon6,
  "step-3.5-flash": icon26,
  "doubao-seed-2.0-pro": icon9,
  "doubao-seedream-5.0-lite": icon9,
  "qwen3.5-122b-a10b": icon6,
  "qwen3.5-27b": icon6,
  "qwen3.5-35b-a3b": icon6,
  "kling-v3-omni": icon19,
  "qwen-image-2.0-pro": icon6,
  "minimax-speech-2.8-hd": icon23,
  "qwen3.5-4b": icon6,
  "qwen3.5-9b": icon6,
  "minimax-m2.7": icon23,
  "doubao-seedance-2.0": icon9,
  "glm-5.1": icon3,
  "viduq3-pro-img2video": icon0,
  "viduq2-turbo-start-end2video": icon0,
  "kimi-k2.6": icon18,
  "claude-opus-4.7": icon8,
  "deepseek-v4-pro": icon1,
  "deepseek-v4-flash": icon1,
  "qwen3.7-max": icon6,
  "qwen3.7-plus": icon6,
  "claude-opus-4.8": icon8,
  "viduq3-pro": icon0,
  "viduq2-turbo": icon0,
  "viduq2-pro": icon0,
  "viduq2": icon0,
  "kimi-k2.7-code": icon18,
  "deepseek-v4-flash-0731": icon1,
  "qwen3.8-max": icon6,
  "minimax-h3": icon23,
  "qwen3.8-27b": icon6,
  "deepseek-test": icon1,
  "hy4-preview": icon16,
  "kimi-k2.5": icon18,
  "deepseek-ocr-2": icon1,
  "glm-5": icon3,
  "minimax-m2.5": icon23,
  "qwen3.5-flash": icon6,
  "minimax-speech-02-hd": icon23,
  "doubao-seedance-1.0-pro-fast": icon9,
  "qwen3.5-5b": icon1,
  "gemini-2.5-flash-image": icon12,
  "viduq2-pro-img2video": icon0,
  "viduq3-turbo-img2video": icon0,
  "viduq3-pro-start-end2video": icon0,
  "viduq3-turbo-text2video": icon0,
  "qwen3.6-plus": icon6,
  "gpt-image-2": icon14,
  "gpt-4.1": icon14,
  "gpt-4.1-mini": icon14,
  "viduq3-turbo": icon0,
  "viduq3-pro-fast": icon0,
  "glm-5.2": icon3,
  "doubao-seed-2.1-pro": icon9,
  "kimi-k3": icon18,
  "doubao-seedance-2.5": icon9,
  "deepseek-v4-pro-0813": icon1,
  "deepseek-v4-flash-vision-exp": icon1,
  "deepseek": icon1,
  "scene2.3-vl-32b-pro": icon1,
  "glm-5.3": icon3,
  "glm-5.3-flash": icon3,
  "deepseek-v4.1-flash": icon1,
  "mimo-v2.6-flash": icon5,
  "deepseek-v4-flash-0731-hs": icon1,
  "seed2.1pro/eolving-hs": icon9,
  "doubao-seed-2.1-pro-hs": icon9,
  "qwen3.6-35b-a3b": icon6,
  "deepseek-v4.1-flash-cy": icon1,
  "doubao": icon9,
  "deepseek-v4.1-flash-1017-cy": icon1,
  "kimi-k3.1-pro": icon18,
  "moss": icon24,
  "moss-image-sft": icon24,
  "hy4": icon16,
  "spark-x2.5-4b": icon25,
  "spark-x2.6": icon25,
  "spark-x2.6-1.7b": icon25,
  "spark-x2.6-4b": icon25,
  "glm-5.4": icon3,
  "mimo-v2.6-pro": icon5,
  "mimo-v2.6-pro-ultraspeed": icon5,
  "deepseek-v4-pro-0813-hs": icon1,
  "deepseek-v4-pro-0813-p": icon1,
  "kimi-k2.5-jxt": icon18,
  "kimi-k3-jxt": icon18,
  "qwen3.7-plus-jxt": icon6,
  "doubao-seed-evolving-hs": icon9,
  "deepseek-v4.1-flash-1017": icon1,
  "kimi-k3.1-pro-highspeed": icon18,
  "v2fun 视频动捕 turbo": icon21,
  "v2fun 视频动捕 pro": icon21,
  "kling-4.0": icon19,
  "kling-4.0-flash": icon19,
  "hy4-flash": icon16,
  "minimax-h3-image-highspeed": icon23,
  "minimax-h3-image": icon23,
  "doubao-seedream-5.5": icon9,
  "tripo p2": icon10,
  "happywan": icon6,
  "deepseek-v4.1-flash-1214": icon1,
  "happywan-prime": icon6,
  "deepseek-v4.1-flash-0910-qc": icon1,
  "deepseek-v4-1-flash-economy-261017-qc": icon1,
  "deepseek-v4.1-flash-hs": icon1,
  "seed2.1turbo-hs": icon9,
  "deepseek-v4-flash-0731-jxt": icon1,
  "deepseek-v4-pro-0813-jxt": icon1,
  "glm-5.2-jxt": icon3,
  "glm-5.3-jxt": icon3,
  "kimi-k2.6-jxt": icon18,
  "kimi-k2.7-code-jxt": icon18,
  "minimax-m2.7-jxt": icon23,
  "glm-5.3-flashx": icon3,
  "doubao-seed-2.1-lite": icon9,
  "v2fun 3d pro": icon21,
  "v2fun 3d flash": icon21,
  "kimi-k3-sdv2": icon18,
  "minimax-m3.1-flash": icon23,
  "qwen4-max": icon6,
  "minimax-m4": icon23,
}

function normalizeModelId(value: string) {
  return value
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
}

function modelCandidates(value: string) {
  const normalized = value.normalize('NFKC').trim()
  const basename = normalized.split('/').at(-1) ?? normalized
  const withoutRouteSuffix = (candidate: string) =>
    candidate
      .replace(/:(?:free|batch|online|nitro|floor|exacto|thinking|highspeed)$/i, '')
      .replace(/@(?:free|batch|online)$/i, '')
      .trim()
  const colonName = normalized.split(':').at(-1)?.trim()
  return [
    normalized,
    basename,
    withoutRouteSuffix(normalized),
    withoutRouteSuffix(basename),
    colonName,
    colonName ? withoutRouteSuffix(colonName) : undefined,
  ].filter((candidate): candidate is string => !!candidate)
}

export function modelIconFor(...values: Array<string | undefined>) {
  const candidates = values
    .filter((value): value is string => !!value)
    .flatMap((value) => [...modelCandidates(value), value.replace(/-n$/i, '')])
  for (const candidate of candidates) {
    const icon = modelIcons[normalizeModelId(candidate)]
    if (icon) {
      return icon
    }
  }
  return undefined
}

// Family fallbacks cover newly added aliases that are not yet in the catalog snapshot.
const familyIcons: Record<string, string> = {
  BGE: icon7,
  ERNIE: icon2,
  Gemma: icon13,
  GLM: icon3,
  Grok: icon15,
  Jimeng: icon17,
  Kimi: icon18,
  Kling: icon19,
  Llama: icon22,
  Ling: icon4,
  MiMo: icon5,
  MiniMax: icon23,
  Qwen: icon6,
  Step: icon26,
  Spark: icon25,
  Tencent: icon16,
  Vidu: icon0,
}

export function familyIconFor(family: string) {
  return familyIcons[family]
}

// 按图片资源取主色，使用同一张图片的别名也能命中。黑白图标沿用主题前景色。
const imageColors: Record<string, string> = {
  [icon1]: '#4D6BFE',
  [icon2]: '#229CF6',
  [icon4]: '#0589FF',
  [icon6]: '#615CED',
  [icon7]: '#4D99ED',
  [icon8]: '#D97757',
  [icon9]: '#1E37FC',
  [icon10]: '#F9CF00',
  [icon12]: '#3186FF',
  [icon13]: '#2E96FF',
  [icon16]: '#0055E9',
  [icon17]: '#27B2F0',
  [icon18]: '#027AFF',
  [icon19]: '#04A6F0',
  [icon20]: '#7EF426',
  [icon22]: '#0081FB',
  [icon23]: '#F23F5D',
  [icon25]: '#3DC8F9',
  [icon26]: '#01A9FF',
}

export const imagePrimaryColor = (src: string) => imageColors[src] ?? 'var(--dsw-alias-label-primary)'




