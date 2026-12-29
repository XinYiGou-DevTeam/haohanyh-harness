import { useState } from 'react'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { change, state, useEnhance } from '../../services/enhance/state.js'
import { connect, disconnect, useLinks, type Server } from '../../services/enhance/mcp.js'
import {
  exportServers,
  importServers,
  serverConfig,
  type RemoteTool,
} from '../../services/enhance/protocol.js'
import { Confirm, download, Empty, ImportFile, usePage, useText } from './common.js'
import styles from '../plugins/Plugins.module.css'
import css from './Enhance.module.css'

function store(server: Server) {
  const servers = state().servers
  if (servers.some((s) => s.id !== server.id && s.name === server.name)) {
    throw Error('duplicate')
  }
  return change({
    servers: servers.some((s) => s.id === server.id)
      ? servers.map((s) => (s.id === server.id ? server : s))
      : [...servers, server],
  })
}
function Edit({ prev, close }: { prev?: Server; close: () => void }) {
  const l = useText()
  const [name, setName] = useState(prev?.name ?? ''),
    [url, setUrl] = useState(prev?.url ?? ''),
    [token, setToken] = useState(''),
    [clear, setClear] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    try {
      const s = serverConfig(
        {
          name,
          url: url.trim(),
          token: token || (!clear && url === prev?.url ? prev?.token : undefined),
          enabled: prev?.enabled ?? true,
          disabled: prev?.disabled,
        },
        prev
      )
      if (await store(s)) {
        close()
      } else {
        setError(l('无法保存配置', 'Unable to save settings'))
      }
    } catch (e) {
      setError(
        e instanceof Error && e.message === 'duplicate'
          ? l('名称重复', 'Duplicate name')
          : l(
              '请检查名称、公开 HTTPS 地址和 Bearer Token。地址不允许查询参数。',
              'Check the name, public HTTPS URL (no query) and Bearer token.'
            )
      )
    }
  }
  return (
    <Modal
      title={prev ? l('编辑服务器', 'Edit server') : l('添加服务器', 'Add server')}
      className={styles.review}
      closable
      onClose={close}
      footer={
        <Button size="m" onClick={save}>
          {l('保存', 'Save')}
        </Button>
      }
    >
      <label>
        {l('名称', 'Name')}
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        {l('地址', 'Endpoint')}
        <input
          type="url"
          placeholder="https://example.com/mcp"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value)
            setToken('')
          }}
        />
      </label>
      <label>
        Bearer Token
        <input
          type="password"
          value={token}
          autoComplete="new-password"
          onChange={(e) => setToken(e.target.value)}
          placeholder={
            prev?.token && url === prev.url
              ? l('留空保留原凭据', 'Leave blank to keep')
              : l('可选', 'Optional')
          }
        />
      </label>
      {prev?.token && (
        <label>
          {l('移除原凭据', 'Remove saved token')}
          <input type="checkbox" checked={clear} onChange={(e) => setClear(e.target.checked)} />
        </label>
      )}
      <p>
        {l(
          '凭据保存在本机浏览器，修改地址不会沿用原凭据。启用后会连接此地址获取工具，调用前逐次确认。',
          'Tokens are stored in this browser. Changing the URL clears the token. Enabled servers connect for discovery. Each call requires confirmation.'
        )}
      </p>
      {error && <p role="alert">{error}</p>}
    </Modal>
  )
}
function Tools({ server, tools }: { server: Server; tools: RemoteTool[] }) {
  const l = useText(),
    { page, pager } = usePage(tools)
  return (
    <details>
      <summary>
        {l('查看工具', 'Inspect tools')} · {tools.length}
      </summary>
      {page.map((tool) => {
        const checked = !!tool.definition && !server.disabled.includes(tool.name)
        return (
          <div className={css.tool} key={tool.name}>
            <label>
              <strong>{tool.name}</strong>
              <input
                type="checkbox"
                aria-label={tool.name}
                disabled={!tool.definition}
                checked={checked}
                onChange={() =>
                  void store({
                    ...server,
                    disabled: checked
                      ? [...server.disabled, tool.name]
                      : server.disabled.filter((n) => n !== tool.name),
                  })
                }
              />
            </label>
            <p>{tool.description}</p>
            <small>
              {tool.definition?.name ??
                l('宿主不支持此参数结构，无法启用', 'Unsupported input schema. Tool disabled.')}
            </small>
            <details>
              <summary>{l('参数', 'Parameters')}</summary>
              <pre>{JSON.stringify(tool.inputSchema, null, 2)}</pre>
            </details>
          </div>
        )
      })}
      {pager}
    </details>
  )
}
export function Servers() {
  const l = useText(),
    servers = useEnhance((s) => s.servers),
    links = useLinks((s) => s.links)
  const [edit, setEdit] = useState<Server | null>(),
    [remove, setRemove] = useState<Server>(),
    [error, setError] = useState('')
  const { page, pager } = usePage(servers)
  return (
    <>
      <div className={css.bar}>
        <h2>{l('MCP 服务器', 'MCP servers')}</h2>
        <ImportFile
          accept=".json"
          onRead={(text) => {
            try {
              void change({ servers: importServers(text, servers) })
              setError('')
            } catch {
              setError(
                l(
                  '导入失败，请检查 JSON 格式、地址、重复名称和服务数量。',
                  'Import failed. Check JSON, URLs, duplicate names and server count.'
                )
              )
            }
          }}
        >
          {l('导入 JSON', 'Import JSON')}
        </ImportFile>
        <Button
          size="s"
          variant="outlined"
          disabled={!servers.length}
          onClick={() =>
            download('mcp.json', new Blob([exportServers(servers)], { type: 'application/json' }))
          }
        >
          {l('导出配置', 'Export')}
        </Button>
        <Button size="s" disabled={servers.length >= 32} onClick={() => setEdit(null)}>
          {l('添加服务器', 'Add server')}
        </Button>
      </div>
      <p>
        {l(
          '浏览器直连 HTTPS Streamable HTTP，服务需支持跨域访问（CORS）。网页无法启动 stdio 进程。导入后默认停用，导出不含凭据。',
          'Direct HTTPS Streamable HTTP requires CORS. Browsers cannot launch stdio processes. Imported servers start disabled. Exports omit tokens.'
        )}
      </p>
      {error && <p role="alert">{error}</p>}
      {!servers.length && (
        <Empty>
          {l(
            '尚未连接服务器。添加可信的服务以在聊天中使用远程工具。',
            'Add a trusted server to make remote tools available in chat.'
          )}
        </Empty>
      )}
      {page.map((s) => {
        const link = links[s.id],
          ready = link && !link.pending && !link.error
        return (
          <article key={s.id} className={css.card}>
            <div className={css.bar}>
              <h3>{s.name}</h3>
              <label>
                {s.enabled ? l('已启用', 'Enabled') : l('已停用', 'Disabled')}
                <input
                  type="checkbox"
                  aria-label={s.name}
                  checked={s.enabled}
                  onChange={() => void store({ ...s, enabled: !s.enabled })}
                />
              </label>
            </div>
            <small>
              {s.url}
              {s.token ? ' · Bearer' : ''}
            </small>
            <div role="status" className={ready ? css.active : undefined}>
              {link?.pending ? (
                l('正在连接…', 'Connecting…')
              ) : ready ? (
                (s.enabled ? l('已连接', 'Connected') : l('测试成功', 'Test succeeded')) +
                ' · ' +
                link.tools.filter((t) => t.definition && !s.disabled.includes(t.name)).length +
                ' / ' +
                link.tools.length +
                l(' 个工具可用', ' tools available')
              ) : link?.error ? (
                <span role="alert">{link.error}</span>
              ) : (
                l('未连接', 'Disconnected')
              )}
            </div>
            <div className={styles.actions}>
              {link?.pending ? (
                <Button variant="outlined" size="s" onClick={() => disconnect(s.id)}>
                  {l('取消', 'Cancel')}
                </Button>
              ) : (
                <Button variant="outlined" size="s" onClick={() => void connect(s)}>
                  {ready && s.enabled
                    ? l('重新连接', 'Reconnect')
                    : l('测试连接', 'Test connection')}
                </Button>
              )}
              {ready && (
                <Button variant="outlined" size="s" onClick={() => void connect(s, true)}>
                  {l('刷新工具', 'Refresh tools')}
                </Button>
              )}
              <Button size="s" variant="outlined" onClick={() => setEdit(s)}>
                {l('编辑', 'Edit')}
              </Button>
              <Button size="s" variant="dangerOutlined" onClick={() => setRemove(s)}>
                {l('删除', 'Delete')}
              </Button>
            </div>
            {ready && !!link.tools.length && <Tools tools={link.tools} server={s} />}
          </article>
        )
      })}
      {pager}
      {edit !== undefined && <Edit prev={edit ?? undefined} close={() => setEdit(undefined)} />}
      {remove && (
        <Confirm
          title={l('删除服务器', 'Delete server')}
          close={() => setRemove(undefined)}
          run={async () => {
            await change({ servers: servers.filter((s) => s.id !== remove.id) })
          }}
        >
          {l(
            '确认断开并删除此服务及其本地凭据？',
            'Disconnect and remove this server and its local credentials?'
          )}{' '}
          {remove.name}
        </Confirm>
      )}
    </>
  )
}
