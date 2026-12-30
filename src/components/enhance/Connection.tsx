import { useEffect } from 'react'
import { command, connect, refresh, useBrowser } from '../../services/enhance/browser/client.js'
import { useText } from './common.js'
import s from './Browser.module.css'
export function Connection() {
  const l = useText(),
    { status, items, checking, message } = useBrowser()
  useEffect(connect, [])
  return (
    <section className={s.box}>
      <div className={s.row}>
        <small className={s.grow}>
          {checking
            ? l('检查连接中…', 'Checking…')
            : status
              ? 'Harness Browser ' +
                status.version +
                ' · ' +
                (status.read
                  ? items.length +
                    l(' 个扩展', ' extensions') +
                    ' · ' +
                    (status.manage ? l('可管理', 'Manage') : l('只读', 'Read only'))
                  : l('未授权读取扩展', 'Extension list not granted'))
              : l('浏览器助手未连接', 'Browser assistant disconnected')}
        </small>
        <button className={s.chip} disabled={checking} onClick={() => void refresh()}>
          {status ? l('刷新', 'Refresh') : l('检查连接', 'Reconnect')}
        </button>
        {status && (
          <>
            <button className={s.chip} onClick={() => void command('settings')}>
              {l('助手设置', 'Assistant settings')}
            </button>
            <button onClick={() => void command('disconnect')}>
              {l('断开并撤权', 'Disconnect and revoke')}
            </button>
          </>
        )}
      </div>
      {!status && !checking && (
        <div className={s.intro}>
          <svg
            width="30"
            height="30"
            viewBox="0 0 24 24"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.6"
          >
            <rect x="2" y="4" width="20" height="16" rx="3" />
            <path d="M2 9h20M6 6.5h1m2 0h1m-1 8h6m-3-3v6" />
          </svg>
          <div>
            <h3>{l('连接浩瀚银河浏览器助手', 'Connect Haohanyh Harness Browser')}</h3>
            <p>
              {l(
                '连接后可按需授权。未连接时仍可管理本地场景和脚本。',
                'Grant capabilities separately. Local scenes and scripts remain available offline.'
              )}
            </p>
            <p>
              {l(
                '支持桌面 Chrome、Edge 等兼容 Manifest V3 的 Chromium 浏览器。Firefox、Safari 和不支持扩展的移动端可使用离线脚本库。',
                'For desktop Chrome, Edge and compatible Chromium browsers with Manifest V3. The local script library also works without the assistant.'
              )}
            </p>
            <div className={s.row}>
              <a download href="/static/harness-browser.zip">
                {l('下载助手 ZIP', 'Download ZIP')}
              </a>
            </div>
            <p>
              {l(
                '解压后打开 chrome://extensions 或 edge://extensions，开启开发者模式，加载包含 manifest.json 的文件夹。刷新本页，在助手设置中授权。',
                'Extract the ZIP. In chrome://extensions or edge://extensions enable Developer mode and load the folder with manifest.json. Reload Harness and grant access in Assistant settings.'
              )}
            </p>
          </div>
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  )
}
