import { memo } from 'react'
import {
  IMAGE_QUALITIES,
  setImageCount,
  setImageFormat,
  setImageQuality,
  setImageSize,
  useSettings,
} from '../../services/settings.js'
import { useCopy } from '../settings/providerCopy.js'
import { Picker, PickerOption } from './Picker.js'
import styles from './ChatInput.module.css'

type Option<T> = readonly [value: T, text: string]

const Parameter = <T extends string | number>({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: string
  value: T
  options: Option<T>[]
  onChange: (value: T) => void
  hint?: string
}) => (
  <div className={styles.parameter}>
    <span>{label}</span>
    <Picker label={label} value={options.find(([id]) => id === value)?.[1] ?? String(value)}>
      {(close) => (
        <>
          {options.map(([id, text]) => (
            <PickerOption
              key={id}
              label={text}
              selected={id === value}
              onSelect={() => {
                onChange(id)
                close()
              }}
            />
          ))}
          {hint ? <div className={styles.modelGroupTitle}>{hint}</div> : null}
        </>
      )}
    </Picker>
  </div>
)

// 生成和编辑接口只接收一个 size。16:9 宽屏按横向像素标注分辨率。
const sizes = [
  { size: '1024x1024', resolution: '1K', ratio: '1:1' },
  { size: '1536x1024', resolution: '1K', ratio: '3:2' },
  { size: '1024x1536', resolution: '1K', ratio: '2:3' },
  { size: '2048x2048', resolution: '2K', ratio: '1:1' },
  { size: '3072x2048', resolution: '2K', ratio: '3:2' },
  { size: '2048x3072', resolution: '2K', ratio: '2:3' },
  { size: '2048x1152', resolution: '2K', ratio: '16:9' },
  { size: '2560x1440', resolution: '2.5K', ratio: '16:9' },
  { size: '3840x2160', resolution: '4K', ratio: '16:9' },
]

export const ImageParameters = memo(function ImageParameters() {
  const tr = useCopy()
  const { imageCount, imageSize, imageFormat, imageQuality } = useSettings()
  const current = sizes.find(({ size }) => size === imageSize)
  const ratioSizes = sizes.filter(({ ratio }) => ratio === (current?.ratio ?? '1:1'))
  const auto = tr('uiAuto')
  const qualityLabels: Record<(typeof IMAGE_QUALITIES)[number], string> = {
    none: tr('uiImageQualityNone'),
    low: tr('uiImageQualityLow'),
    medium: tr('uiImageQualityMedium'),
    high: tr('uiImageQualityHigh'),
    max: tr('uiImageQualityMax'),
  }
  const shapes: Record<string, string> = {
    '1:1': tr('uiSquare'),
    '3:2': tr('uiLandscape'),
    '2:3': tr('uiPortrait'),
    '16:9': tr('uiLandscape'),
  }
  // 画幅始终可切换。优先保留当前分辨率，目标画幅没有该档时用通用的 2K。
  const ratioOptions = Object.keys(shapes).map((ratio) => {
    const presets = sizes.filter((preset) => preset.ratio === ratio)
    const match = presets.find((preset) => preset.resolution === (current?.resolution ?? '1K'))
    const fallback = presets.find((preset) => preset.resolution === '2K') ?? presets[0]
    return [(match ?? fallback).size, ratio] as const
  })
  return (
    <div className={styles.parameters} role="group" aria-label={tr('uiImageSettings')}>
      <Parameter
        label={tr('uiCount')}
        value={imageCount}
        options={[1, 2, 3, 4].map((count) => [count, tr('uiImageCountOption', { count })])}
        onChange={setImageCount}
        hint={tr('uiBilledPerImageGenerated')}
      />
      <Parameter
        label={tr('uiSize')}
        value={imageSize}
        options={
          current
            ? ratioSizes.map(({ size, ratio }) => [
                size,
                size.replace('x', '×') + ' ' + shapes[ratio],
              ])
            : [['auto', auto]]
        }
        onChange={setImageSize}
      />
      <Parameter
        label={tr('uiFormat')}
        value={imageFormat}
        options={[
          ['png', 'PNG'],
          ['jpeg', 'JPEG'],
          ['webp', 'WebP'],
        ]}
        onChange={setImageFormat}
      />
      <Parameter
        label={tr('uiQuality')}
        value={imageQuality}
        options={IMAGE_QUALITIES.map((quality) => [quality, qualityLabels[quality]])}
        onChange={setImageQuality}
      />
      <Parameter
        label={tr('uiResolution')}
        value={imageSize}
        options={[
          ...ratioSizes.map(({ size, resolution }) => [size, resolution] as const),
          ['auto', auto],
        ]}
        onChange={setImageSize}
      />
      <Parameter
        label={tr('uiAspectRatio')}
        value={imageSize}
        options={[...ratioOptions, ['auto', auto]]}
        onChange={setImageSize}
      />
    </div>
  )
})
