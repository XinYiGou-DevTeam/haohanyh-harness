import { ScriptSource } from './ProjectPrompt.js'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useText, download, Empty } from './common.js'
import { ModelIcon } from '../base/ModelLabel.js'
import {
  IconSearchOutline16,
  IconFolderCloseOutline16,
  IconDownloadOutline16,
  IconCloseOutline16,
  IconRightUpOutline14,
  IconCopyOutline16,
} from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import { copyText } from '../../utils/clipboard.js'
import { Markdown } from '../markdown/Markdown.js'
import { MessageFile } from '../messages/MessageFile.js'
import { useImageStore } from '../../services/images/store.js'
import { useSettings } from '../../services/settings.js'
import {
  sessionTurns,
  editLines,
  matchesStep,
  matchesTurn,
  conversationMarkdown,
  containsText,
  type SessionRow,
  type Turn,
  type TimelineStep,
  type ReaderMode,
} from './sessionView.js'
import { useSessionDetail, useSessionUsage } from './sessionData.js'
import { Action, Arrow, DownIcon, OutlineIcon, Segments } from './SessionControls.js'
import { money, tokens } from './usageFormat.js'
import s from './Sessions.module.css'

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) {
    return <>{text}</>
  }
  const lower = text.toLowerCase(),
    parts = []
  let end = 0
  for (
    let i = lower.indexOf(query);
    i !== -1 && parts.length < 400;
    i = lower.indexOf(query, end)
  ) {
    parts.push(text.slice(end, i), <mark key={i}>{text.slice(i, i + query.length)}</mark>)
    end = i + query.length
  }
  return (
    <>
      {parts}
      {text.slice(end)}
    </>
  )
}

function StepRow({ step, query }: { step: TimelineStep; query: string }) {
  const l = useText(),
    { change, status } = step
  const [open, setOpen] = useState(() => matchesStep(step, query))
  const lines = useMemo(() => change && editLines(change), [change])
  const labels: Record<string, string> = {
    done: l('完成', 'Done'),
    failed: l('失败', 'Failed'),
    rejected: l('已拒绝', 'Rejected'),
    stopped: l('已停止', 'Stopped'),
    unknown: l('无结果', 'No result'),
    wip: l('进行中', 'Running'),
  }
  const content = !!(step.args || step.body || change)
  const description = (
    <>
      <span>
        <Highlight text={step.label} query={query} />
      </span>
      {lines?.exact && (
        <span className={s.counts}>
          <b>+{lines.added}</b> <i>−{lines.removed}</i>
        </span>
      )}
      {status && status !== 'done' && <span className={s.issue}>{labels[status]}</span>}
    </>
  )
  if (!content) {
    return <div className={s.note}>{description}</div>
  }
  return (
    <details className={s.step} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{description}</summary>
      {open && (
        <>
          {step.args && (
            <>
              <small>{l('参数', 'Arguments')}</small>
              <pre>
                <Highlight text={step.args} query={query} />
              </pre>
            </>
          )}
          {change &&
            (lines ? (
              <pre className={s.diff}>
                {lines.groups.map((group, i) => (
                  <span key={i} data-side={group.side}>
                    <Highlight text={group.lines.join('\n')} query={query} />
                  </span>
                ))}
              </pre>
            ) : (
              <>
                <small>{l('写入内容', 'Written content')}</small>
                <pre>
                  <Highlight text={change.after} query={query} />
                </pre>
              </>
            ))}
          {step.body && (
            <>
              {(step.args || change) && <small>{l('结果', 'Result')}</small>}
              <pre>
                <Highlight text={step.body} query={query} />
              </pre>
            </>
          )}
        </>
      )}
    </details>
  )
}

function Process({
  steps,
  expanded,
  query,
}: {
  steps: TimelineStep[]
  expanded: boolean
  query: string
}) {
  const l = useText()
  const changed = new Set(steps.flatMap((step) => (step.change ? [step.change.path] : []))).size
  const failures = steps.filter(
    (step) => step.status === 'failed' || step.status === 'rejected'
  ).length
  const [open, setOpen] = useState(() => expanded || steps.some((step) => matchesStep(step, query)))
  return (
    <details className={s.process} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {l('执行过程', 'Activity')} · {steps.length}
        {l(' 步', ' steps')}
        {!!changed && ' · ' + changed + l(' 个文件改动', ' files changed')}
        {!!failures && (
          <span className={s.issue}>
            {' '}
            · {failures}
            {l(' 次失败或拒绝', ' failed or rejected')}
          </span>
        )}
      </summary>
      {open && steps.map((step, i) => <StepRow key={i} step={step} query={query} />)}
    </details>
  )
}

function Transcript({
  turn,
  mode,
  expanded,
  query,
  format,
  sessionId,
}: {
  turn: Turn
  mode: ReaderMode
  expanded: boolean
  query: string
  format: (time: number) => string
  sessionId: string
}) {
  const l = useText(),
    { question, answers } = turn
  const assets = useImageStore((s) => s.assets)
  return (
    <>
      {question && (
        <div className={s.question}>
          <time>{format(question.createdAt)}</time>
          <div className={s.bubble}>
            <Highlight text={question.content} query={query} />
            {!!question.files.length && (
              <div className={s.files}>
                {question.files.map((f) => (
                  <MessageFile key={f.id} file={f} onRetry={null} />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {answers.map((a) => {
        const changes = a.steps.filter((step) => step.change)
        if (mode === 'changes' && !changes.length) {
          return null
        }
        return (
          <div key={a.id} className={s.answer}>
            <div className={s.byline}>
              <span className={s.avatar}>
                <ModelIcon id={a.model} bare />
              </span>
              <strong>{a.model}</strong>
              <time>{format(a.time)}</time>
              {a.status !== 'done' && (
                <span>
                  {a.status === 'error'
                    ? l('生成失败', 'Failed')
                    : a.status === 'stopped'
                      ? l('已停止', 'Stopped')
                      : l('生成中', 'Generating')}
                </span>
              )}
            </div>
            <div className={s.message}>
              {mode === 'all' && !!a.steps.length && (
                <Process
                  key={String(expanded) + query}
                  steps={a.steps}
                  expanded={expanded}
                  query={query}
                />
              )}
              {mode === 'changes' ? (
                changes.map((step, i) => (
                  <StepRow key={query + ':' + i} step={step} query={query} />
                ))
              ) : (
                <>
                  {a.text &&
                    (containsText(a.text, query) ? (
                      <div className={s.raw}>
                        <Highlight text={a.text} query={query} />
                      </div>
                    ) : (
                      <Markdown
                        cacheKey={a.id}
                        content={a.text}
                        loading={a.status === 'streaming'}
                        disableLink={false}
                        className={s.markdown}
                      />
                    ))}
                  {assets
                    .filter(
                      (asset) =>
                        asset.sessionId === sessionId &&
                        asset.messageId === a.id &&
                        asset.dataUrl.startsWith('data:image/')
                    )
                    .map((asset) => (
                      <a
                        key={asset.id}
                        href={asset.dataUrl}
                        download={asset.id + '.' + asset.parameters.outputFormat}
                      >
                        <img
                          loading="lazy"
                          className={s.generated}
                          src={asset.dataUrl}
                          alt={asset.prompt}
                        />
                      </a>
                    ))}
                </>
              )}
            </div>
          </div>
        )
      })}
    </>
  )
}

function OutlineRow({ turn, format }: { turn: Turn; format: (time: number) => string }) {
  const l = useText(),
    { question, answers } = turn
  const steps = answers.flatMap((a) => a.steps)
  const last = answers.at(-1)
  return (
    <>
      {question && (
        <>
          <time>
            {l('你', 'You')} · {format(question.createdAt)}
          </time>
          <span className={s.extract}>
            {question.content.slice(0, 140) || question.files[0]?.name}
          </span>
        </>
      )}
      {last && (
        <div className={s.abstract}>
          <ModelIcon id={last.model} bare />
          <div>
            {!!steps.length && (
              <span>
                {steps.length}
                {l(' 步', ' steps')}
                {steps.some((step) => step.status === 'failed' || step.status === 'rejected') && (
                  <span className={s.issue}> ●</span>
                )}
              </span>
            )}
            <span>{last.text.slice(0, 140) || last.model}</span>
          </div>
        </div>
      )}
    </>
  )
}

export function SessionReader({
  item,
  back,
  resume,
  previous,
  next,
}: {
  item: SessionRow
  back: () => void
  resume: () => void
  previous?: () => void
  next?: () => void
}) {
  const l = useText(),
    locale = useSettings((s) => s.locale)
  const session = useSessionDetail(item.id),
    usage = useSessionUsage(item.id, item.createdAt)
  const [mode, setMode] = useState<ReaderMode>('all'),
    [expanded, expand] = useState(false)
  const [outline, toggle] = useState(true),
    [drawer, showDrawer] = useState(false)
  const [find, setFind] = useState(false),
    [search, setSearch] = useState('')
  const [active, select] = useState(0),
    [bottom, setBottom] = useState(false)
  const body = useRef<HTMLDivElement>(null),
    toc = useRef<HTMLElement>(null),
    root = useRef<HTMLDivElement>(null)
  const query = search.trim().toLowerCase()
  const turns = useMemo(
    () => (session ? sessionTurns(session, (zh, en) => (locale === 'en-US' ? en : zh)) : []),
    [session, locale]
  )
  const visible = useMemo(
    () =>
      turns.filter(
        (turn) =>
          (mode !== 'changes' || turn.answers.some((a) => a.steps.some((step) => step.change))) &&
          (!query || matchesTurn(turn, mode, query))
      ),
    [turns, mode, query]
  )
  const tools = turns.reduce((n, turn) => n + turn.answers.reduce((sum, a) => sum + a.tools, 0), 0)
  const questions = turns.filter((turn) => turn.question).length
  const formatDate = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }),
    [locale]
  )
  const format = (time: number) =>
    Number.isFinite(new Date(time).getTime()) ? formatDate.format(time) : '—'
  const go = (index: number) => {
    const panel = body.current,
      el = panel?.children[index] as HTMLElement | undefined
    if (!panel || !el) {
      return
    }
    panel.scrollTop = el.offsetTop
    showDrawer(false)
    select(index)
  }
  const track = () => {
    const panel = body.current
    if (!panel) {
      return
    }
    const atEnd = panel.scrollHeight - panel.clientHeight - panel.scrollTop < 6
    setBottom(atEnd)
    let n = 0
    if (atEnd && panel.scrollTop > 0) {
      n = Math.max(0, panel.children.length - 1)
    } else {
      while (
        n + 1 < panel.children.length &&
        (panel.children[n + 1] as HTMLElement).offsetTop <= panel.scrollTop + 60
      ) {
        n++
      }
    }
    select(n)
  }
  useLayoutEffect(() => {
    root.current?.focus({ preventScroll: true })
  }, [])
  useLayoutEffect(() => {
    body.current?.scrollTo(0, 0)
    select(0)
  }, [mode, query])
  useLayoutEffect(() => {
    const panel = body.current
    if (!panel) {
      return
    }
    const observer = new ResizeObserver(track)
    observer.observe(panel)
    for (const child of panel.children) {
      observer.observe(child)
    }
    track()
    return () => observer.disconnect()
  }, [visible])
  useEffect(() => {
    const panel = toc.current,
      target = panel?.querySelector<HTMLElement>('[aria-current=true]')
    if (panel && target) {
      if (target.offsetTop < panel.scrollTop + 35) {
        panel.scrollTop = target.offsetTop - 35
      } else if (target.offsetTop + target.offsetHeight > panel.scrollTop + panel.clientHeight) {
        panel.scrollTop = target.offsetTop + target.offsetHeight - panel.clientHeight
      }
    }
  }, [active, outline, drawer])
  const hideFind = () => {
    setSearch('')
    setFind(false)
  }
  const copy = async () =>
    showToast(
      (await copyText(item.id))
        ? l('会话 ID 已复制', 'Session ID copied')
        : l('复制失败', 'Copy failed')
    )
  const save = () =>
    download(
      item.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 90) + '.md',
      new Blob([conversationMarkdown(item.title, turns, l)], {
        type: 'text/markdown;charset=utf-8',
      })
    )
  const end = Math.max(item.updatedAt, usage?.lastRequest ?? 0)
  const seconds = Math.max(0, Math.floor((end - item.createdAt) / 1000))
  const duration = [
    seconds >= 3600 && Math.floor(seconds / 3600) + l('小时', 'h'),
    seconds >= 60 && Math.floor((seconds % 3600) / 60) + l('分', 'm'),
    seconds < 3600 && (seconds % 60) + l('秒', 's'),
  ]
    .filter(Boolean)
    .join('')

  return (
    <div
      className={s.reader}
      tabIndex={-1}
      ref={root}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !document.querySelector('[role=dialog]')) {
          e.stopPropagation()
          if (drawer) {
            showDrawer(false)
          } else if (find) {
            hideFind()
          } else {
            back()
          }
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
          e.preventDefault()
          setFind(true)
          root.current?.querySelector('input')?.focus()
        }
      }}
    >
      <div className={s.readerHeading}>
        <Action label={l('返回会话列表', 'Back to sessions')} onClick={back}>
          <Arrow left />
        </Action>
        <span className={s.logo}>
          <ModelIcon id={item.modelIds[0] ?? ''} bare />
        </span>
        <h2 title={item.title}>{item.title}</h2>
        <Action label={l('上一个会话', 'Previous session')} disabled={!previous} onClick={previous}>
          <Arrow left />
        </Action>
        <Action label={l('下一个会话', 'Next session')} disabled={!next} onClick={next}>
          <Arrow />
        </Action>
        <button className={s.resume} onClick={resume}>
          <IconRightUpOutline14 />
          {l('继续对话', 'Resume chat')}
        </button>
      </div>
      <div className={s.options}>
        <div className={s.projectTag} title={item.project}>
          <IconFolderCloseOutline16 />
          <span>{item.project}</span>
        </div>
        <Action label={l('复制会话 ID', 'Copy session ID')} onClick={copy}>
          <IconCopyOutline16 />
        </Action>
        <div className={s.tools}>
          <Action
            className={s.desktop}
            label={l('对话目录', 'Outline')}
            aria-pressed={outline}
            onClick={() => toggle(!outline)}
          >
            <OutlineIcon />
          </Action>
          <Action
            className={s.mobile}
            label={l('对话目录', 'Outline')}
            aria-pressed={drawer}
            onClick={() => showDrawer(!drawer)}
          >
            <OutlineIcon />
          </Action>
          <Segments
            choices={[
              ['all', l('全部', 'All')],
              ['chat', l('对话', 'Chat')],
              ['changes', l('改动', 'Changes')],
            ]}
            value={mode}
            set={setMode}
          />
          {mode === 'all' && (
            <Action
              label={
                expanded
                  ? l('收起执行过程', 'Collapse activity')
                  : l('展开执行过程', 'Expand activity')
              }
              aria-pressed={expanded}
              onClick={() => expand(!expanded)}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <path d="M2 8h12m-9-4 3-3 3 3m-6 8 3 3 3-3" />
              </svg>
            </Action>
          )}
          <Action
            label={l('导出对话 Markdown', 'Export chat as Markdown')}
            disabled={!session}
            onClick={save}
          >
            <IconDownloadOutline16 />
          </Action>
          <Action
            label={l('搜索会话内容', 'Find in session')}
            aria-pressed={find}
            onClick={() => (find ? hideFind() : setFind(true))}
          >
            <IconSearchOutline16 />
          </Action>
        </div>
      </div>
      <div className={s.stats}>
        <span>
          {format(item.createdAt)}
          {end > item.createdAt && ' → ' + format(end)} {seconds > 0 && '(' + duration + ')'}
        </span>
        <span>
          {questions}
          {l(' 次提问', ' prompts')}
        </span>
        <span>
          {tools}
          {l(' 次工具调用', ' tool calls')}
        </span>
        {!!item.modelIds.length && (
          <span title={item.modelIds.join(', ')}>{item.modelIds.join(', ')}</span>
        )}
        <span
          title={l(
            '本会话所有分支已记录的请求及估算费用',
            'Logged requests and estimated cost across all branches'
          )}
        >
          {tokens(usage?.reported ? usage.total : undefined)} Tokens · {money(usage?.estimatedCny)}
        </span>
      </div>
      {find && (
        <div className={s.find}>
          <div className={s.search}>
            <IconSearchOutline16 />
            <input
              type="search"
              autoFocus
              aria-label={l('搜索会话内容', 'Find in session')}
              placeholder={l('搜索当前视图中的对话和步骤', 'Search this view')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <small>
            {visible.length}
            {l(' 轮', ' turns')}
          </small>
          <Action label={l('关闭搜索', 'Close search')} onClick={hideFind}>
            <IconCloseOutline16 />
          </Action>
        </div>
      )}
      <div className={s.split}>
        <div className={s.readPane}>
          <div
            ref={body}
            className={s.transcript}
            onScroll={track}
            role="region"
            aria-label={l('会话内容', 'Transcript')}
            tabIndex={0}
          >
            {!session ? (
              <Empty>
                {session === null
                  ? l('未能加载会话', 'Could not load session')
                  : l('正在读取会话…', 'Reading session…')}
              </Empty>
            ) : !visible.length ? (
              <Empty>
                {query
                  ? l('没有匹配的对话', 'No matching turns')
                  : mode === 'changes'
                    ? l('当前分支没有成功的文件改动', 'No completed file changes on this branch')
                    : l('暂无消息', 'No messages')}
              </Empty>
            ) : (
              visible.map((turn) => (
                <article className={s.turn} key={turn.id}>
                  <ScriptSource.Provider value={item.id}>
                    <Transcript
                      turn={turn}
                      mode={mode}
                      expanded={expanded}
                      query={query}
                      format={format}
                      sessionId={item.id}
                    />
                  </ScriptSource.Provider>
                </article>
              ))
            )}
          </div>
          {!bottom && !!visible.length && (
            <button
              className={s.latest}
              onClick={() => body.current?.scrollTo(0, body.current.scrollHeight)}
            >
              <DownIcon />
              {l('最新', 'Latest')}
            </button>
          )}
        </div>
        {drawer && (
          <button
            className={s.shade}
            aria-label={l('关闭目录', 'Close outline')}
            onClick={() => showDrawer(false)}
          />
        )}
        <aside
          className={s.toc}
          ref={toc}
          data-open={outline}
          data-drawer={drawer}
          aria-label={l('对话目录', 'Outline')}
        >
          <div>
            {l('对话目录', 'Outline')} <small>{visible.length}</small>
          </div>
          {visible.map((turn, i) => (
            <button key={turn.id} aria-current={active === i} onClick={() => go(i)}>
              <OutlineRow turn={turn} format={format} />
            </button>
          ))}
        </aside>
      </div>
    </div>
  )
}
