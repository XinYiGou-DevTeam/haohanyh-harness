import { useSettings } from '../services/settings.js'
import {
  configureTranslationLocale,
  getMessageTranslator,
  isTranslationMessageKey,
  translateMessageFor,
  type TranslationKey,
  type TranslationParams,
} from './messages.js'

configureTranslationLocale(() => useSettings.getState().locale)

export type { TranslationKey, TranslationParams } from './messages.js'
export type TranslationMessage = { key: TranslationKey; params?: TranslationParams }
/** 带文字链接的提示：link 跟在正文后，在新窗口打开，type 指定状态图标。 */
export type LinkedMessage = TranslationMessage & {
  type?: 'error' | 'success'
  link?: { key: TranslationKey; href: string }
  action?: { key: TranslationKey; onClick: () => void }
}

export const isTranslationKey = isTranslationMessageKey

/** 组件订阅语言变化；普通函数在调用时读取当前语言。 */
export const useTranslate = () =>
  useSettings((state) => getMessageTranslator(state.locale))

export const translate = (key: TranslationKey, params?: TranslationParams): string =>
  translateMessageFor(useSettings.getState().locale, key, params)

export const translateFor = (
  locale: 'zh-CN' | 'en-US',
  key: TranslationKey,
  params?: TranslationParams
): string => translateMessageFor(locale, key, params)
