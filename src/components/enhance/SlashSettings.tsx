import { useTranslate } from '../../i18n/index.js'
import { pageCommands, slashDefaults, type SlashPreferences } from '../../services/enhance/slash.js'
import { canNavigate, change, useEnhance } from '../../services/enhance/state.js'
import { Button } from '../base/Button.js'
import manager from '../plugins/PluginManager.module.css'
import { useText } from './common.js'
import css from './Enhance.module.css'

export function SlashSettings() {
  const t = useTranslate()
  const l = useText()
  const slash = useEnhance((s) => s.slash)
  const keys = Object.keys(slashDefaults) as (keyof SlashPreferences)[]
  const unchanged = keys.every((key) => slash[key] === slashDefaults[key])

  function toggle(key: keyof SlashPreferences, label: string, description?: string) {
    const checked = slash[key]
    return (
      <button
        key={key}
        type="button"
        className={css.preference}
        role="switch"
        aria-checked={checked}
        aria-labelledby={'slash-' + key}
        aria-describedby={description ? 'hint-' + key : undefined}
        disabled={key !== 'enabled' && !slash.enabled}
        onClick={() => void change({ slash: { ...slash, [key]: !checked } })}
      >
        <span>
          <span id={'slash-' + key} className={css.preferenceName}>
            {!description && <kbd>/{key}</kbd>}
            {label}
          </span>
          {description && (
            <span id={'hint-' + key} className={css.hint}>
              {description}
            </span>
          )}
        </span>
        <span className={manager.switch} data-on={checked} aria-hidden="true" />
      </button>
    )
  }

  return (
    <>
      <div className={css.bar}>
        <h2>{t('slashCommands')}</h2>
        <Button
          size="s"
          variant="outlined"
          disabled={unchanged}
          onClick={() => void change({ slash: { ...slashDefaults } })}
        >
          {l('恢复默认', 'Reset to defaults')}
        </Button>
      </div>
      <div className={css.preferences}>
        {toggle(
          'enabled',
          l('启用斜杠命令', 'Enable slash commands'),
          l(
            '在对话或进阶模式输入 / 打开菜单。关闭后，/ 只作为普通文字，已选技能暂停使用。',
            'Type / in Chat or Advanced to open the menu. Turning this off pauses selected skills and treats / as plain text.'
          )
        )}
        {toggle(
          'invokeSkills',
          l('调用技能', 'Invoke skills'),
          l(
            '输入 /技能名 选择已启用的技能。关闭后暂停使用已选技能，保留每个会话的选择。',
            'Type / followed by a skill name to select it. Turning this off pauses skills and keeps your selections.'
          )
        )}
      </div>
      <h3>{t('slashPages')}</h3>
      <p>
        {l(
          '选择快捷入口会打开对应页面，保留草稿，不会发送消息。',
          'Shortcuts open the selected page and keep your draft without sending a message.'
        )}
      </p>
      <div className={css.preferences}>
        {pageCommands
          .filter((x) => canNavigate(x.name))
          .map(({ name, label }) => toggle(name, t(label)))}
      </div>
    </>
  )
}
