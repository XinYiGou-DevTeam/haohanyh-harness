import { managers } from '../../../services/enhance/scripts/library.js'
import { saveBrowser, useEnhance } from '../../../services/enhance/state.js'
import { useText } from '../common.js'
import s from '../Browser.module.css'
export function Managers() {
  const l = useText(),
    current = useEnhance((x) => x.browser.manager)
  return (
    <>
      <p>
        {l(
          '基础接入 · 为所选管理器生成脚本，复制或导出后手动安装。无法读取外部管理器的私有脚本和启用状态。',
          'Basic access · Generate compatible code, copy or export, then install manually. External libraries and status are unknown.'
        )}
      </p>
      <p>
        {l(
          '协作接入 · 在自动化任务中保存为用户脚本，经管理器授权安装后点击网页上的 Harness 按钮，确认运行并下载结果 JSON，在自动化任务中手动导入。需支持标准脚本与下载。',
          'Companion workflow · Save a task as a userscript and install it via your manager. Click Harness on the site, confirm, download the result JSON and import it in Automation. Requires standard userscripts and downloads.'
        )}
      </p>
      {managers.map(([name, platform, url, zh, en]) => (
        <div className={s.line} key={name}>
          <div className={s.row}>
            <div className={s.grow}>
              <strong>{name}</strong>
              <p>
                {platform} · {l(zh, en)}
              </p>
            </div>
            <a rel="noreferrer" target="_blank" href={url}>
              {l('官方入口', 'Official site')}
            </a>
            <button
              aria-pressed={current === name}
              onClick={() => void saveBrowser({ manager: name })}
            >
              {current === name ? l('默认管理器', 'Default') : l('设为默认', 'Make default')}
            </button>
          </div>
          <details>
            <summary>{l('使用说明', 'Instructions')}</summary>
            <p>
              {l(
                '在「我的脚本」选择目标管理器，审核匹配范围与权限。将导出的 .user.js 导入管理器，或在其新建脚本页粘贴源码，确认安装并刷新目标网页。',
                'Select the manager in My scripts. Review site matches and grants, import the .user.js file or paste into a new script. Confirm installation and reload the target page.'
              )}
            </p>
            {name.startsWith('ScriptCat') && (
              <a href="https://docs.scriptcat.org/docs/use/sctl/" target="_blank" rel="noreferrer">
                {l(
                  '官方 sctl 需单独配对，本页未连接',
                  'Official sctl requires separate pairing. Not connected here.'
                )}
              </a>
            )}
          </details>
        </div>
      ))}
    </>
  )
}
