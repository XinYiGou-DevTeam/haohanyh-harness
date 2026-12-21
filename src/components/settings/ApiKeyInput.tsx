import type { InputHTMLAttributes } from 'react'

type Props = Pick<
  InputHTMLAttributes<HTMLInputElement>,
  'placeholder' | 'autoFocus' | 'onKeyDown' | 'onBlur'
> & {
  value: string
  onValueChange: (value: string) => void
  visible?: boolean
}

// 密钥不是登录密码。隐藏时只把圆点交给文本框，避免浏览器把连接名称和密钥当成登录凭据。
export function ApiKeyInput({ value, onValueChange, visible = false, ...props }: Props) {
  return (
    <input
      {...props}
      type="text"
      autoComplete="off"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      data-1p-ignore="true"
      data-lpignore="true"
      value={visible ? value : '•'.repeat(value.length)}
      onChange={({ currentTarget: input }) => {
        const text = input.value
        if (visible) {
          onValueChange(text)
          return
        }
        // 光标前新增的字符替换所选区间。删除时没有新增字符，两侧圆点对应原密钥的前后缀。
        const end = input.selectionStart ?? text.length
        const inserted = text.slice(0, end).replace(/^•+/, '')
        const prefix = value.slice(0, end - inserted.length)
        const suffix = value.slice(value.length - (text.length - end))
        input.value = '•'.repeat(text.length)
        input.setSelectionRange(end, end)
        onValueChange(prefix + inserted + suffix)
      }}
    />
  )
}
