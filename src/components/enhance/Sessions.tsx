import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import {
  IconSearchOutline16,
  IconFolderCloseOutline16,
  IconEditOutline16,
  IconTrashOutline16,
  IconChevronRightOutline14,
  IconRightUpOutline14,
} from '../base/icons.js'
import { ModelIcon } from '../base/ModelLabel.js'
import {
  removeSession,
  renameSession,
  selectSession,
  useChatStore,
} from '../../services/chat/store.js'
import { exportHistory } from '../../services/chat/backup.js'
import { sessionImageModels, sessionWorkspaceLookup } from '../../services/chat/sessionGroups.js'
import { useWorkspace } from '../../services/workspace/store.js'
import { useImageStore } from '../../services/images/store.js'
import { can, allowed, change, useEnhance, type Preferences } from '../../services/enhance/state.js'
import { dayKey } from '../../services/enhance/usage.js'
import { filterSessions, sessionSections, type SessionRow } from './sessionView.js'
import { relativeTime } from '../../utils/format.js'
import { Confirm, download, Empty, Select, dates, useText } from './common.js'
import { Action, Segments, FilterIcon, HistoryIcon, CheckListIcon } from './SessionControls.js'
import { usePreviews } from './sessionData.js'
import { SessionReader } from './SessionReader.js'
import s from './Sessions.module.css'
import styles from '../plugins/Plugins.module.css'

const modes = ['chat', 'advanced', 'image'] as const
export function Sessions({ close }: { close: () => void }) {
  const ready = useChatStore((s) => s.ready && !s.importingHistory)
  const l = useText()
  return ready ? (
    <SessionBrowser close={close} />
  ) : (
    <Empty>{l('正在加载会话…', 'Loading sessions…')}</Empty>
  )
}

function SessionBrowser({ close }: { close: () => void }) {
  const l = useText(),
    t = useTranslate()
  const sessions = useChatStore((s) => s.sessions),
    streaming = useChatStore((s) => s.streaming)
  const tasks = useImageStore((s) => s.tasks),
    workspaces = useWorkspace((s) => s.workspaces)
  const filter = useEnhance((s) => s.filter),
    access = useEnhance((s) => s.access)
  const [ids, setIds] = useState<string[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [edit, setEdit] = useState<{ id: string; title: string }>(),
    [remove, setRemove] = useState<string[]>([])
  const [detail, open] = useState(''),
    [filters, showFilters] = useState(false),
    [bulk, setBulk] = useState(false)
  const list = useRef<HTMLDivElement>(null),
    opener = useRef<HTMLButtonElement>()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000)
    return () => clearInterval(timer)
  }, [])
  const { index, loading, failed } = usePreviews(sessions)
  const patch = (data: Partial<Preferences>) => {
    if (!data.expandedProjects) {
      setIds([])
      list.current?.scrollTo(0, 0)
    }
    void change({ filter: { ...filter, ...data } })
  }
  const all = useMemo(() => {
    const images = sessionImageModels(tasks),
      workspace = sessionWorkspaceLookup(workspaces)
    return sessions.map((row) => {
      const resolved = workspace(row),
        id = resolved?.id ?? row.workspaceId
      return {
        ...row,
        title: row.title || t('untitledChat'),
        project: resolved?.name || row.workspaceName || t('sessionGroupUngrouped'),
        projectKey: id ? 'id:' + id : row.workspaceName ? 'name:' + row.workspaceName : 'none',
        modelIds: [...new Set([...(row.usedModels ?? []), ...(images.get(row.id) ?? [])])],
      }
    })
  }, [tasks, sessions, workspaces, t])
  const advanced = can('review', access)
  const matches = useMemo(
    () => filterSessions(all, filter, index, advanced),
    [all, filter, index, advanced]
  )
  const groups = useMemo(() => sessionSections(matches, filter), [matches, filter])
  const projects = advanced && filter.groupBy === 'project'
  const expanded = new Set(filter.expandedProjects)
  const picked = new Set(ids),
    selected = matches.filter((s) => picked.has(s.id)).map((s) => s.id)
  const active = all.find((s) => s.id === detail)
  const order = projects ? groups.flatMap((g) => g.items) : matches
  const offset = order.findIndex((s) => s.id === detail)
  const resume = (id: string) => {
    close()
    selectSession(id)
  }
  const back = () => {
    open('')
    requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }))
  }
  useEffect(() => {
    if (detail && !active) {
      open('')
    }
  }, [active, detail])
  const extra = !!(
    filter.from ||
    filter.to ||
    filter.mode ||
    filter.ascending ||
    filter.sort === 'createdAt'
  )
  const today = dayKey(new Date(now)),
    yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  const locale = l('zh-CN', 'en-US')
  const dateLabel = (key: string) =>
    key === today
      ? l('今天', 'Today')
      : key === dayKey(yesterday)
        ? l('昨天', 'Yesterday')
        : new Date(key + 'T12:00:00').toLocaleDateString(locale, {
            month: 'short',
            day: 'numeric',
            year: key.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
          })
  const toggle = (key: string) => {
    if (expanded.has(key)) {
      expanded.delete(key)
    } else {
      expanded.add(key)
    }
    patch({ expandedProjects: [...expanded] })
  }
  const row = (item: SessionRow) => {
    const { id, title, project, modelIds } = item
    const snippet = index.get(id)?.last
    const time = item[filter.sort]
    return (
      <article className={s.row} key={id} data-picked={picked.has(id)}>
        {bulk && (
          <input
            type="checkbox"
            aria-label={title}
            checked={picked.has(id)}
            onChange={(e) =>
              setIds(e.target.checked ? [...ids, id] : ids.filter((key) => key !== id))
            }
          />
        )}
        <button
          className={s.open}
          aria-label={title}
          onClick={(e) => {
            if (!advanced) {
              return resume(id)
            }
            opener.current = e.currentTarget
            open(id)
          }}
        >
          <span className={s.logo} title={modelIds.join(', ') || t(item.sessionMode ?? 'chat')}>
            <ModelIcon id={modelIds[0] ?? ''} bare />
          </span>
          <span className={s.rowText}>
            <span className={s.title} title={title}>
              {title}
            </span>
            <span className={s.sub}>
              {advanced && (
                <>
                  <IconFolderCloseOutline16 />
                  <span>{project}</span>
                </>
              )}
              {snippet && snippet !== title && (
                <span>
                  {' '}
                  · {l('最后', 'Last')} {snippet.slice(0, 240)}
                </span>
              )}
            </span>
          </span>
          <time title={new Date(time).toLocaleString(locale)}>
            {Object.hasOwn(streaming, id)
              ? l('生成中', 'Generating')
              : relativeTime(time, now, locale, t('sessionJustNow'), true)}
          </time>
        </button>
        {!bulk && (
          <div className={s.rowActions}>
            <Action label={l('继续对话', 'Resume chat')} onClick={() => resume(id)}>
              <IconRightUpOutline14 />
            </Action>
            <Action label={l('重命名', 'Rename')} onClick={() => setEdit({ id, title })}>
              <IconEditOutline16 />
            </Action>
            <Action
              label={l('删除', 'Delete')}
              className={s.danger}
              disabled={busy}
              onClick={() => setRemove([id])}
            >
              <IconTrashOutline16 />
            </Action>
          </div>
        )}
      </article>
    )
  }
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

  return (
    <>
      {active && (
        <SessionReader
          key={active.id}
          item={active}
          back={back}
          resume={() => resume(active.id)}
          previous={offset > 0 ? () => open(order[offset - 1].id) : undefined}
          next={
            offset >= 0 && offset + 1 < order.length ? () => open(order[offset + 1].id) : undefined
          }
        />
      )}
      <div className={s.browser} hidden={!!active}>
        <div className={s.heading}>
          <HistoryIcon />
          <h2>
            {l('会话管理', 'Sessions')} <small>{matches.length}</small>
          </h2>
          <button
            className={s.selectButton}
            aria-pressed={bulk}
            onClick={() => {
              setBulk(!bulk)
              setIds([])
            }}
          >
            <CheckListIcon />
            {bulk ? l('完成', 'Done') : l('批量管理', 'Select')}
          </button>
        </div>
        <div className={s.toolbar}>
          <div className={s.models}>
            <Select
              label={l('全部模型', 'All models')}
              all={false}
              values={[
                ['', l('全部模型', 'All models') + '  ' + all.length],
                ...[...new Set(all.flatMap((item) => item.modelIds).concat(filter.model || []))]
                  .filter(Boolean)
                  .sort(),
              ]}
              value={filter.model}
              set={(model) => patch({ model })}
            />
          </div>
          <div className={s.search}>
            <IconSearchOutline16 />
            <input
              type="search"
              aria-label={l('搜索会话', 'Search sessions')}
              placeholder={
                !advanced
                  ? l('搜索标题', 'Search titles')
                  : l(
                      '搜索标题、项目、首末消息或会话 ID',
                      'Search title, project, first or last message, or ID'
                    )
              }
              value={filter.search}
              onChange={(e) => patch({ search: e.target.value })}
            />
          </div>
          <Action
            label={l('筛选', 'Filters')}
            aria-expanded={filters}
            className={extra ? s.applied : undefined}
            onClick={() => showFilters(!filters)}
          >
            <FilterIcon />
          </Action>
          {advanced && (
            <Segments
              choices={[
                ['time', l('按时间', 'By time')],
                ['project', l('按项目', 'By project')],
              ]}
              value={filter.groupBy ?? 'time'}
              set={(groupBy) => patch({ groupBy })}
            />
          )}
        </div>
        {filters && (
          <div className={s.filters}>
            <Select
              label={l('全部模式', 'All modes')}
              values={modes.map((k) => [k, t(k)])}
              value={filter.mode}
              set={(mode) => patch({ mode })}
            />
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
            <button
              className={s.selectButton}
              onClick={() => patch({ ascending: !filter.ascending })}
            >
              {filter.ascending ? l('↑ 升序', '↑ Oldest') : l('↓ 降序', '↓ Newest')}
            </button>
            <button
              className={s.selectButton}
              onClick={() =>
                patch({
                  search: '',
                  model: '',
                  mode: '',
                  from: '',
                  to: '',
                  sort: 'updatedAt',
                  ascending: false,
                })
              }
            >
              {l('重置', 'Reset')}
            </button>
          </div>
        )}
        {bulk && (
          <div className={s.bulk}>
            <label>
              <input
                type="checkbox"
                disabled={!matches.length || loading}
                checked={!!matches.length && selected.length === matches.length}
                onChange={(e) => setIds(e.target.checked ? matches.map((s) => s.id) : [])}
              />
              {l('全选匹配项', 'Select all matches')} · {selected.length}
            </label>
            <Button
              size="s"
              variant="outlined"
              disabled={!selected.length || busy}
              onClick={archive}
            >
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
        )}
        {error && <p role="alert">{error}</p>}
        {failed && (
          <p role="alert">
            {l(
              '部分消息预览加载失败，仍可搜索标题和项目。',
              'Some previews could not load. You can still search titles and projects.'
            )}
          </p>
        )}
        <div
          className={s.list}
          ref={list}
          aria-label={l('会话列表', 'Session list')}
          role="region"
          tabIndex={0}
        >
          {!matches.length && (
            <Empty>
              {loading
                ? l('正在读取会话…', 'Reading sessions…')
                : all.length
                  ? l('没有匹配的会话', 'No matches')
                  : l('暂无会话', 'No chats yet')}
            </Empty>
          )}
          {!advanced
            ? matches.map(row)
            : groups.map(({ key, items }) => {
                const first = items[0]
                const counts = modes
                  .map((mode) => {
                    const count = items.filter(
                      (item) => (item.sessionMode ?? 'chat') === mode
                    ).length
                    return count ? t(mode) + ' ' + count : ''
                  })
                  .filter(Boolean)
                const show = !projects || expanded.has(key)
                return (
                  <div key={key}>
                    {projects ? (
                      <button
                        className={s.project}
                        aria-expanded={show}
                        onClick={() => toggle(key)}
                      >
                        <IconChevronRightOutline14 />
                        <strong>{first.project}</strong>
                        <span>{counts.join(' · ')}</span>
                      </button>
                    ) : (
                      <div className={s.day}>{dateLabel(key)}</div>
                    )}
                    {show && items.map(row)}
                  </div>
                )
              })}
        </div>
      </div>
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
