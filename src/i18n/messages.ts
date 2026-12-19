import { en } from './en.js'
import { zh } from './zh.js'

export type TranslationKey = keyof typeof zh
export type TranslationParams = Record<string, string | number>
export type Locale = 'zh-CN' | 'en-US'

export const isTranslationMessageKey = (key: unknown): key is TranslationKey =>
  typeof key === 'string' && Object.hasOwn(zh, key)

const translateMessage =
  (messages: Record<TranslationKey, string>) =>
  (key: TranslationKey, params?: TranslationParams): string =>
    messages[key].replace(/\{(\w+)\}/g, (placeholder, name: string) => {
      const value = params?.[name]
      return typeof value === 'string' || typeof value === 'number' ? String(value) : placeholder
    })

const translators = {
  'zh-CN': translateMessage(zh),
  'en-US': translateMessage(en),
}

export const translateMessageFor = (
  locale: Locale,
  key: TranslationKey,
  params?: TranslationParams
): string => translators[locale](key, params)

export const getMessageTranslator = (locale: Locale) => translators[locale]

let resolveCurrentLocale: (() => Locale) | undefined

export const configureTranslationLocale = (resolve: () => Locale) => {
  resolveCurrentLocale = resolve
}

export const translateCurrentMessage = (
  key: TranslationKey,
  params?: TranslationParams
): string => translators[resolveCurrentLocale?.() ?? 'zh-CN'](key, params)
