import { useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import {
  removeSession,
  renameSession,
  selectSession,
  useChatStore,
} from '../../services/chat/store.js'
import { exportHistory } from '../../services/chat/backup.js'
import { sessionImageModels } from '../../services/chat/sessionGroups.js'
import { useImageStore } from '../../services/images/store.js'
import { allowed, change, useEnhance, type Preferences } from '../../services/enhance/state.js'
import { dayKey } from '../../services/enhance/usage.js'
import { Confirm, download, Empty, Select, dates, usePage, useText } from './common.js'
import css from './Enhance.module.css'
import styles from '../plugins/Plugins.module.css'

export function Sessions({ close }: { close: () => void }) {
  const l = useText(),
    t = useTranslate()
  const sessions = useChatStore((s) => s.sessions),
    streaming = useChatStore((s) => s.streaming),
    ready = useChatStore((s) => s.ready && !s.importingHistory)
  const tasks = useImageStore((s) => s.tasks)
  const filter = useEnhance((s) => s.filter)
  const access = useEnhance((s) => s.access)
  const [ids, setIds] = useState<string[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [edit, setEdit] = useState<{ id: string; title: string }>(),
    [remove, setRemove] = useState<string[]>([])
  const patch = (data: Partial<Preferences>) => {
    setIds([])
    void change({ filter: { ...filter, ...data } })
  }
  const all = useMemo(() => {
    const images = sessionImageModels(tasks)
    return sessions.map((s) => ({
      ...s,
      title: s.title || t('untitledChat'),
      models: [...new Set([...(s.usedModels ?? []), ...(images.get(s.id) ?? [])])],
    }))
  }, [sessions, tasks, t])
  const matches = all
    .filter((s) => {
      const day = dayKey(new Date(s[filter.sort]))
      return (
        (!filter.from || day >= filter.from) &&
        (!filter.to || day <= filter.to) &&
        (!filter.model || s.models.includes(filter.model)) &&
        (!filter.mode || s.sessionMode === filter.mode) &&
        s.title.toLowerCase().includes(filter.search.trim().toLowerCase())
      )
    })
    .sort((a, b) => (a[filter.sort] - b[filter.sort]) * (filter.ascending ? 1 : -1))
  const picked = new Set(ids),
    selected = matches.filter((s) => picked.has(s.id)).map((s) => s.id)
  const { page, pager } = usePage(matches, JSON.stringify(filter))
  async function archive() {
    setBusy(true)
    setError('')
    try {
      const { blob, name } = await exportHistory(new Set(selected))
      if (access && allowed(access)) {
        download(name, blob)
      }
    } catch {
      setError(l('导出失败，请检查本地存储', 'Export failed. Check browser storage.'))
    } finally {
      setBusy(false)
    }
  }
  if (!ready) {
    return <Empty>{l('正在加载会话…', 'Loading sessions…')}</Empty>
  }
  return (
    <>
      <div className={css.bar}>
        <h2>
          {l('会话管理', 'Sessions')} · {matches.length}
        </h2>
        <Button size="s" variant="outlined" disabled={!selected.length || busy} onClick={archive}>
          {busy ? l('导出中…', 'Exporting…') : l('导出选中', 'Export selected')}
        </Button>
        <Button
          size="s"
          variant="dangerOutlined"
          disabled={!selected.length || busy}
          onClick={() => setRemove(selected)}
        >
          {l('批量删除', 'Delete selected')}
        </Button>
      </div>
      <div className={css.filters}>
        <input
          type="search"
          placeholder={l('搜索会话标题', 'Search chat titles')}
          value={filter.search}
          onChange={(e) => patch({ search: e.target.value })}
        />
        <Select
          label={l('全部模型', 'All models')}
          values={[...new Set(all.flatMap((s) => s.models).concat(filter.model || []))].sort()}
          value={filter.model}
          set={(model) => patch({ model })}
        />
        <Select
          label={l('全部模式', 'All modes')}
          values={(['chat', 'advanced', 'image'] as const).map((k) => [k, t(k)])}
          value={filter.mode}
          set={(mode) => patch({ mode })}
        />
      </div>
      <div className={css.filters}>
        <Select
          label={l('时间依据', 'Date field')}
          all={false}
          values={[
            ['updatedAt', l('更新时间', 'Updated')],
            ['createdAt', l('创建时间', 'Created')],
          ]}
          value={filter.sort}
          set={(v) => patch({ sort: v as Preferences['sort'] })}
        />
        {dates(
          filter.from,
          filter.to,
          (from) => patch({ from }),
          (to) => patch({ to }),
          l('起始日期', 'Start date'),
          l('截止日期', 'End date')
        )}
        <Button size="s" variant="outlined" onClick={() => patch({ ascending: !filter.ascending })}>
          {filter.ascending ? l('↑ 升序', '↑ Oldest') : l('↓ 降序', '↓ Newest')}
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
      {matches.length ? (
        <div className={css.bar}>
          <label>
            <input
              type="checkbox"
              checked={selected.length === matches.length}
              onChange={(e) => setIds(e.target.checked ? matches.map((s) => s.id) : [])}
            />
            {l('全选匹配项', 'Select all matches')} · {selected.length}
          </label>
        </div>
      ) : (
        <Empty>
          {all.length ? l('没有匹配的会话', 'No matches') : l('暂无会话', 'No chats yet')}
        </Empty>
      )}
      {page.map((s) => (
        <article className={css.card} key={s.id}>
          <div className={css.bar}>
            <input
              type="checkbox"
              aria-label={s.title}
              checked={picked.has(s.id)}
              onChange={(e) =>
                setIds(e.target.checked ? [...ids, s.id] : ids.filter((id) => id !== s.id))
              }
            />
            <h3>
              <button
                className={css.link}
                onClick={() => {
                  close()
                  selectSession(s.id)
                }}
              >
                {s.title}
              </button>
            </h3>
            {streaming[s.id] && <small>{l('生成中', 'Generating')}</small>}
            <Button
              variant="outlined"
              size="s"
              onClick={() => setEdit({ id: s.id, title: s.title })}
            >
              {l('重命名', 'Rename')}
            </Button>
            <Button
              variant="dangerOutlined"
              size="s"
              disabled={busy}
              onClick={() => setRemove([s.id])}
            >
              {l('删除', 'Delete')}
            </Button>
          </div>
          <p>
            {[
              s.sessionMode && t(s.sessionMode),
              s.models.join(', ') || l('模型未知', 'Unknown model'),
              s.workspaceName,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <small>
            {l('创建于 ', 'Created ') + new Date(s.createdAt).toLocaleString()} ·{' '}
            {l('更新于 ', 'Updated ') + new Date(s.updatedAt).toLocaleString()}
          </small>
        </article>
      ))}
      {pager}
      {edit && (
        <Modal
          className={styles.review}
          closable
          title={l('重命名会话', 'Rename chat')}
          onClose={() => setEdit(undefined)}
          footer={
            <Button
              size="m"
              disabled={!edit.title.trim()}
              onClick={() => {
                renameSession(edit.id, edit.title.trim())
                setEdit(undefined)
              }}
            >
              {l('保存', 'Save')}
            </Button>
          }
        >
          <label>
            {l('会话标题', 'Chat title')}
            <input
              value={edit.title}
              onChange={(e) => setEdit({ ...edit, title: e.target.value })}
            />
          </label>
        </Modal>
      )}
      {!!remove.length && (
        <Confirm
          title={l('删除会话', 'Delete chats') + ' · ' + remove.length}
          close={() => setRemove([])}
          run={async () => {
            setError('')
            for (const id of remove) {
              if (!access || !allowed(access)) {
                break
              }
              if (!(await removeSession(id))) {
                setError(l('部分会话未能删除', 'Some chats could not be deleted'))
              }
            }
            setIds([])
          }}
        >
          {l(
            '删除后无法恢复，将停止相关生成并清理未被引用的附件。确认删除？',
            'This stops generation and removes unused attachments. Permanently delete these chats?'
          )}
          <p>
            {all
              .filter((s) => remove.includes(s.id))
              .slice(0, 5)
              .map((s) => s.title)
              .join(' · ')}
            {remove.length > 5 ? '…' : ''}
          </p>
        </Confirm>
      )}
    </>
  )
}
