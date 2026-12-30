import { createContext, useContext, useState } from 'react'
export const ScriptSource = createContext<string | undefined>(undefined)
export function createSaveCode(
  useText: () => (zh: string, en: string) => string,
  useSave: () => ((code: string, session: string, label: string) => Promise<boolean>) | undefined
) {
  return function SaveCode({ code, className }: { code: string; className: string }) {
    const l = useText(),
      session = useContext(ScriptSource),
      save = useSave(),
      [saved, set] = useState('')
    if (!session || !save || !code || code.length > 262144) {
      return null
    }
    return (
      <button
        type="button"
        className={className}
        disabled={saved === code}
        onClick={async () => {
          if (await save(code, session, l('会话代码', 'Chat snippet'))) {
            set(code)
          }
        }}
      >
        {saved === code
          ? l('已保存到脚本库', 'Saved in library')
          : l('保存为脚本草稿', 'Save script draft')}
      </button>
    )
  }
}
