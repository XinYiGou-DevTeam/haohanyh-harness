import { useEffect, useRef, useState } from 'react'
import {
  addModelAlias,
  customBase,
  defaultModel,
  discover,
  enabledModels,
  sortedModelIds,
  updateConnections,
} from '../../services/connections.js'
import { presets, protocols } from '../../services/models/registry.js'
import { useSettings, type ChatProtocol, type Connection } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { ModelLabel } from '../base/ModelLabel.js'
import { ModelSelection } from './ModelSelection.js'
import { useCopy, statuses } from './providerCopy.js'
import s from './Providers.module.css'

export function ProviderEditor({ item, close }: { item: Connection; close: () => void }) {
  const tr = useCopy(),
    customProxy = useSettings((state) => state.customProxy),
    existing = useSettings((state) => state.connections.some((c) => c.id === item.id))
  const [draft, set] = useState(item),
    [key, setKey] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [preview, setPreview] = useState<Connection>()
  const [picking, setPicking] = useState<Connection>()
  const active = useRef(true)
  const probeVersion = useRef(0)
  const probeTimer = useRef<ReturnType<typeof setTimeout>>()
  const autoProbeSignature = useRef('')
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  useEffect(() => {
    if (item.managed) {
      return
    }
    let baseUrl: string
    try {
      baseUrl = customBase(draft.baseUrl)
    } catch {
      return
    }
    const token = key.trim() || (baseUrl === item.baseUrl ? item.key : '')
    if (
      !token ||
      (baseUrl === item.baseUrl && token === item.key && draft.protocol === item.protocol)
    ) {
      return
    }
    const signature = `${baseUrl}\0${token}\0${draft.protocol}`
    if (signature === autoProbeSignature.current) {
      return
    }
    const timer = setTimeout(() => {
      probeTimer.current = undefined
      autoProbeSignature.current = signature
      const fillingKey =
        existing && !item.key && baseUrl === item.baseUrl && draft.protocol === item.protocol
      const changed =
        !fillingKey &&
        (token !== item.key || baseUrl !== item.baseUrl || draft.protocol !== item.protocol)
      const candidate: Connection = {
        ...(preview ??
          (changed
            ? {
                id: item.managed ? item.id : crypto.randomUUID(),
                models: [],
                providerId: draft.providerId,
                managed: item.managed,
                upstreamBaseUrl: item.upstreamBaseUrl,
                visionModels: item.visionModels,
                revision: item.revision,
              }
            : item)),
        baseUrl,
        name: draft.name.trim(),
        key: token,
        protocol: draft.protocol,
        // A manually entered key may differ from the one that was tested.
        ...(fillingKey && !preview ? { checks: undefined } : {}),
      }
      const version = ++probeVersion.current
      setBusy(true)
      void discover(candidate)
        .then((result) => {
          if (active.current && version === probeVersion.current) {
            setPreview(result)
          }
        })
        .finally(() => {
          if (active.current && version === probeVersion.current) {
            setBusy(false)
          }
        })
    }, 500)
    probeTimer.current = timer
    return () => {
      clearTimeout(timer)
      if (probeTimer.current === timer) {
        probeTimer.current = undefined
      }
    }
  }, [draft.baseUrl, draft.name, draft.providerId, draft.protocol, key, item, existing, preview])
  const [alias, setAlias] = useState('')
  function change(patch: Partial<Connection>) {
    set({ ...draft, ...patch })
    if ('baseUrl' in patch || 'protocol' in patch) {
      setPreview(undefined)
    }
    setError('')
  }
  async function submit(action: 'test' | 'select' | 'save') {
    if (probeTimer.current) {
      clearTimeout(probeTimer.current)
      probeTimer.current = undefined
    }
    probeVersion.current++
    setError('')
    try {
      const baseUrl = item.managed ? item.baseUrl : customBase(draft.baseUrl)
      const token = key.trim() || (baseUrl === item.baseUrl ? item.key : '')
      autoProbeSignature.current = `${baseUrl}\0${token}\0${draft.protocol}`
      if (
        (action === 'save' && !draft.name.trim()) ||
        !token ||
        (!item.managed && token === '@local')
      ) {
        throw new Error(
          tr(
            '请填写名称和密钥。更换地址需重新输入密钥。',
            'Enter a name and key. Re-enter the key for a new URL.'
          )
        )
      }
      const fillingKey =
        existing && !item.key && baseUrl === item.baseUrl && draft.protocol === item.protocol
      const changed =
        !fillingKey &&
        (token !== item.key || baseUrl !== item.baseUrl || draft.protocol !== item.protocol)
      setBusy(true)
      // 修改名称、记住密钥或重新检测时，沿用本次编辑中已勾选的列表。
      const candidate: Connection = {
        ...(preview ??
          (changed
            ? {
                id: item.managed ? item.id : crypto.randomUUID(),
                models: [],
                providerId: draft.providerId,
                managed: item.managed,
                upstreamBaseUrl: item.upstreamBaseUrl,
                visionModels: item.visionModels,
                revision: item.revision,
              }
            : item)),
        baseUrl,
        name: draft.name.trim(),
        key: token,
        protocol: draft.protocol,
        ...(fillingKey && !preview ? { checks: undefined } : {}),
      }
      const connection =
        action === 'save' && preview
          ? { ...candidate, status: preview?.status, error: preview?.error }
          : await discover(candidate)
      if (!active.current) {
        return
      }
      if (action === 'select' && connection.status === 'ok') {
        setPicking(connection)
        return
      }
      setPreview(connection)
      if (
        action !== 'save' ||
        (existing && changed && connection.status !== 'ok' && !alias.trim())
      ) {
        return
      }
      const id = alias.trim()
      const next = id ? addModelAlias(connection, id) : connection
      const { connections, chatId, imageId } = useSettings.getState()
      const list = existing
        ? connections.map((c) => (c.id === item.id ? next : c))
        : [...connections, next]
      updateConnections(list, {
        ...(chatId === item.id && changed
          ? { chatId: next.id, chatModel: defaultModel(next, 'chat') }
          : {}),
        ...(imageId === item.id && changed
          ? { imageId: next.id, imageModel: defaultModel(next, 'image') }
          : {}),
      })
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : tr('连接失败', 'Connection failed'))
    } finally {
      setBusy(false)
    }
  }
  const listed =
    preview ??
    (!key.trim() && draft.baseUrl === item.baseUrl && draft.protocol === item.protocol
      ? item
      : undefined)
  const models = listed && sortedModelIds(enabledModels(listed))
  return (
    <>
      {picking && (
        <ModelSelection
          connection={picking}
          onClose={() => setPicking(undefined)}
          onUpdate={(next) => {
            setPreview(next)
            setPicking(undefined)
          }}
        />
      )}
      <form
        className={s.panel}
        onSubmit={(e) => {
          e.preventDefault()
          void submit('save')
        }}
      >
        <h3>
          {existing
            ? tr('编辑连接', 'Edit connection')
            : tr('添加模型提供商', 'Add model provider')}
        </h3>
        <fieldset disabled={busy} className={s.stack}>
          {!existing && (
            <label>
              {tr('提供商', 'Provider')}
              <select
                value={draft.providerId ?? ''}
                onChange={(e) => {
                  const preset = presets.find((p) => p[0] === e.target.value)
                  setKey('')
                  change({
                    name: preset?.[0] ?? '',
                    providerId: preset?.[0],
                    baseUrl: preset?.[1] ?? '',
                    protocol: preset?.[2] ?? 'openai',
                  })
                }}
              >
                <option value="">{tr('自定义模型 API', 'Custom model API')}</option>
                {presets.map(([name]) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
          )}
          <div className={s.grid}>
            <label>
              {tr('连接名称', 'Connection name')}
              <input
                required
                disabled={item.managed}
                value={draft.name}
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>
            <label>
              {tr('默认 API 协议', 'Default protocol')}
              <select
                disabled={item.managed && item.protocol === 'gemini'}
                value={draft.protocol}
                onChange={(e) => change({ protocol: e.target.value as ChatProtocol })}
              >
                {Object.entries(protocols)
                  .filter(([p]) => !item.managed || p !== 'gemini' || item.protocol === 'gemini')
                  .map(([p, name]) => (
                    <option key={p} value={p}>
                      {name}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          {item.managed && (
            <small>{tr('本机托管。名称、地址和密钥来自本机配置，修改 .env 后请重启服务。', 'Managed locally. Edit the name, URL or key in .env and restart the server.')}</small>
          )}
          {!item.managed && (
            <>
              <label>
                Base URL
                <input
                  required
                  type="url"
                  value={draft.baseUrl}
                  placeholder="https://api.example.com/v1"
                  onChange={(e) => change({ baseUrl: e.target.value })}
                />
              </label>
              <small>
                {tr(
                  '仅填域名会补上 /v1。自定义路径按原样使用，请省略 /chat/completions 等接口名。',
                  'A host alone defaults to /v1. Explicit paths are kept. Omit endpoints such as /chat/completions.'
                )}
              </small>
              <small>
                {customProxy
                  ? tr(
                      '本机 Node.js 会将请求和密钥转发到此地址，无需提供商开启 CORS。请只填写可信地址。',
                      'The local Node.js server forwards requests and your key without requiring CORS. Use a trusted provider.'
                    )
                  : tr(
                      '浏览器直连需要提供商允许跨域访问。使用本机版可自动转发请求。',
                      'Direct browser access requires CORS support. Run the local server to forward requests.'
                    )}
              </small>
              <label>
                API Key
                <input
                  name="apiKey"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={key}
                  placeholder={
                    item.key
                      ? tr('留空保留已有密钥', 'Leave blank to keep the saved key')
                      : tr('填写你的密钥', 'Enter your key')
                  }
                  onChange={(e) => {
                    setKey(e.target.value)
                    setPreview(undefined)
                    setError('')
                  }}
                />
              </label>
              <small>
                {tr(
                  '填写 API 地址和密钥后会自动读取模型目录并更新连接状态。',
                  'The model catalog and connection status update automatically once the API URL and key are entered.'
                )}
              </small>
            </>
          )}
          <div className={s.head}>
            <span className={s.identity}>
              {tr('模型目录', 'Model catalog')}
              {listed && !!listed.models.length && (
                <small>
                  {tr('已选', 'Selected')} {models?.length} / {listed.models.length}
                </small>
              )}
            </span>
            <Button size="s" variant="outlined" onClick={() => void submit('select')}>
              {tr('获取可用模型', 'Fetch available models')}
            </Button>
          </div>
          {!!models?.length && (
            <div className={s.preview}>
              {models.map((id) => (
                <ModelLabel
                  key={id}
                  id={id}
                  title={id}
                  name={listed?.catalog?.find((item) => item.id === id)?.name}
                  provider={listed?.catalog?.find((item) => item.id === id)?.ownedBy ?? listed?.name}
                />
              ))}
            </div>
          )}
          <details>
            <summary>{tr('手动添加别名', 'Add alias manually')}</summary>
            <label>
              {tr('模型别名 / ID', 'Model alias / ID')}
              <input
                value={alias}
                placeholder="Model ID"
                onChange={(e) => setAlias(e.target.value)}
              />
            </label>
          </details>
        </fieldset>
        {preview && (
          <small role="status">
            {tr(...statuses[preview.status ?? 'unconfigured'])} · {preview.models.length}{' '}
            {tr('个模型', 'models')} {preview.error}
          </small>
        )}
        {preview?.error && existing && !alias.trim() && (
          <small>
            {tr(
              '更换连接失败时保留旧配置。可重试或填写有效别名后保存。',
              'Previous settings retained on failed changes. Retry or provide an alias.'
            )}
          </small>
        )}
        {error && <small role="alert">{error}</small>}
        <div className={s.actions}>
          <Button size="s" variant="outlined" disabled={busy} onClick={() => void submit('test')}>
            {busy ? tr('检测中…', 'Checking…') : tr('测试连接', 'Test connection')}
          </Button>
          <Button
            size="s"
            variant="outlined"
            onClick={() => {
              active.current = false
              close()
            }}
          >
            {tr('取消', 'Cancel')}
          </Button>
          <Button size="s" type="submit" disabled={busy}>
            {tr('保存', 'Save')}
          </Button>
        </div>
      </form>
    </>
  )
}
