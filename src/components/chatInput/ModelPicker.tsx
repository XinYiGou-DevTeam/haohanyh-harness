import clsx from 'clsx'
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { choices, sortedModelIds, type Kind } from '../../services/connections.js'
import { selectSessionModel } from '../../services/chat/store.js'
import { modelMatcher } from '../../services/models/registry.js'
import { setThinkingLevel, type Settings, type ThinkingLevel } from '../../services/settings.js'
import { useAnchoredPosition, useDismiss } from '../base/anchored.js'
import {
  IconCheckOutline16,
  IconChevronDownOutline14,
  IconChevronRightOutline14,
  IconCloseFill14,
  IconSearchOutline16,
} from '../base/icons.js'
import { ModelLabel } from '../base/ModelLabel.js'
import { efforts, useCopy } from '../settings/providerCopy.js'
import { openKeyDialog, openSettings } from '../settings/settingsDialogState.js'
import s from './ModelPicker.module.css'

type Pane = 'root' | 'model' | 'effort'
const effortName = (level: ThinkingLevel) => (level === 'auto' ? 'Default' : efforts[level][1])

type ModelPickerProps = {
  kind: Kind
  sessionId: string | null
  settings: Settings
  levels?: ThinkingLevel[]
}

export function ModelPicker({ kind, sessionId, settings, levels = [] }: ModelPickerProps) {
  const tr = useCopy()
  const { chatModel, imageModel, thinkingLevel } = settings
  const chat = kind === 'chat'
  const selected = chat ? chatModel : imageModel
  const selectedId = chat ? settings.chatId : settings.imageId
  const connection = settings.connections.find((item) => item.id === selectedId)
  const metadata = connection?.catalog?.find((item) => item.id === selected)
  const locked = settings.lockedKeyIds
  const needsKey = !!locked?.size && !connection?.managed && (!selectedId || locked.has(selectedId))
  const model = !needsKey && (chat ? settings.apiKey : settings.imageKey) ? selected : ''
  const effort = chat && model && levels.length > 1 ? effortName(thinkingLevel) : undefined
  const label = chat ? tr('对话模型', 'Chat model') : tr('生图模型', 'Image model')
  const mask = needsKey && selected ? '***/***' : ''
  const placeholder = needsKey
    ? tr('解锁密钥', 'Unlock keys') + (mask ? ' · ' + mask : '')
    : selected
      ? tr('模型不可用，请重选', 'Model unavailable, choose again') + ' · ' + selected
      : chat
        ? tr('请选择模型', 'Select model')
        : tr('选择生图模型', 'Select image model')
  const hint = needsKey ? label + ' · ' + placeholder : placeholder
  const effortLabel = tr('推理等级', 'Effort')
  const menuId = useId()
  const [pane, setPane] = useState<Pane | null>(null)
  const open = pane !== null
  const returnTo = useRef<Pane | null>(null)
  const { anchorRef, floatingRef, position } = useAnchoredPosition<
    HTMLButtonElement,
    HTMLDivElement
  >(open, {
    side: 'top',
    align: 'end',
    offset: 8,
    maxHeight: 360,
    minSpace: 180,
    measureKey: pane,
  })
  const close = () => {
    setPane(null)
    anchorRef.current?.focus({ preventScroll: true })
  }
  useDismiss(open, [anchorRef, floatingRef], () => setPane(null))
  const positioned = open && position !== null
  useLayoutEffect(() => {
    const menu = floatingRef.current
    if (!positioned || !menu) {
      return
    }
    if (pane === 'root') {
      // 初次展开时保留触发器焦点。从列表返回时还原到原来的行。
      if (returnTo.current) {
        menu.querySelector<HTMLButtonElement>('[data-pane="' + returnTo.current + '"]')?.focus()
        returnTo.current = null
      }
      return
    }
    const search = menu.querySelector<HTMLInputElement>('input')
    const checked = menu.querySelector<HTMLButtonElement>('[aria-checked="true"]')
    const initial =
      search && !window.matchMedia('(pointer: coarse)').matches
        ? search
        : (checked ?? menu.querySelector<HTMLButtonElement>('button[role]'))
    initial?.focus()
  }, [pane, positioned, floatingRef])

  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) {
      // 让输入法先处理候选词的退出，不触发文档级菜单关闭。
      event.stopPropagation()
      return
    }
    const { key } = event
    const arrow = key === 'ArrowDown' || key === 'ArrowUp'
    if (!open) {
      if (arrow) {
        event.preventDefault()
        setPane(model ? 'root' : 'model')
      }
      return
    }
    const inSearch = event.target instanceof HTMLInputElement
    if (
      key === 'Escape' ||
      (key === 'Tab' && event.shiftKey) ||
      (key === 'ArrowLeft' && !inSearch)
    ) {
      event.preventDefault()
      event.stopPropagation()
      if (pane !== 'root' && model) {
        returnTo.current = pane
        setPane('root')
      } else {
        close()
      }
      return
    }
    if (inSearch || event.defaultPrevented) {
      return
    }
    const rows = Array.from(
      floatingRef.current?.querySelectorAll<HTMLButtonElement>('button[role]') ?? []
    )
    const index = rows.findIndex((row) => row === event.target)
    if (key === 'Tab' || (key === 'ArrowRight' && pane === 'root')) {
      event.preventDefault()
      if (index < 0) {
        rows[0]?.focus()
      } else {
        rows[index].click()
      }
    } else if (rows.length && (arrow || key === 'Home' || key === 'End')) {
      event.preventDefault()
      const n = rows.length
      const next = {
        Home: 0,
        End: n - 1,
        ArrowDown: (index + 1) % n,
        ArrowUp: (Math.max(0, index) + n - 1) % n,
      }[key]
      if (next !== undefined) {
        rows[next].focus()
      }
    }
  }
  const cell = (next: 'model' | 'effort', title: string, value: string) => (
    <button
      type="button"
      role="menuitem"
      className={s.cell}
      tabIndex={-1}
      data-pane={next}
      onClick={() => setPane(next)}
    >
      <span>{title}</span>
      <span className={s.value} title={value}>
        {value}
      </span>
      <IconChevronRightOutline14 />
    </button>
  )
  const triggerLabel = chat
    ? tr('选择模型，当前 ', 'Select model, current ')
    : tr('选择生图模型，当前 ', 'Select image model, current ')
  return (
    <>
      <button
        type="button"
        ref={anchorRef}
        className={clsx(s.modelPicker, needsKey && s.locked)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={
          model
            ? triggerLabel +
              model +
              (effort ? tr('，推理等级 ', ', reasoning effort ') + effort : '')
            : hint
        }
        title={effort ? model + ' · ' + effort : model || hint}
        onClick={() => setPane(open ? null : model ? 'root' : 'model')}
        onKeyDown={onKeyDown}
      >
        {model ? (
          <ModelLabel
            id={model}
            title={model}
            name={metadata?.name}
            provider={metadata?.ownedBy ?? connection?.name}
          />
        ) : mask ? (
          <>
            <span className={s.full}>{placeholder}</span>
            <span className={s.compact}>{tr('解锁', 'Unlock') + ' ' + mask}</span>
          </>
        ) : (
          <span>{placeholder}</span>
        )}
        {effort && <span className={s.effort}>{effort}</span>}
        <IconChevronDownOutline14 />
      </button>
      {open &&
        createPortal(
          <div
            ref={floatingRef}
            id={menuId}
            role="menu"
            style={position ?? undefined}
            onKeyDown={onKeyDown}
            aria-label={
              pane === 'root' && effort
                ? tr('模型与推理等级', 'Model and reasoning effort')
                : pane === 'effort'
                  ? effortLabel
                  : label
            }
            className={clsx(s.menu, pane === 'root' && s.root)}
          >
            {pane === 'root' && (
              <>
                {cell('model', tr('模型', 'Model'), model)}
                {effort && cell('effort', effortLabel, effort)}
              </>
            )}
            {pane === 'effort' && (
              <div className={s.list}>
                {levels.map((level) => (
                  <button
                    key={level}
                    type="button"
                    role="menuitemradio"
                    tabIndex={-1}
                    aria-checked={level === thinkingLevel}
                    className={s.option}
                    onClick={() => {
                      if (level !== thinkingLevel) {
                        setThinkingLevel(level, settings)
                      }
                      close()
                    }}
                  >
                    {effortName(level)}
                    {level === thinkingLevel && <IconCheckOutline16 />}
                  </button>
                ))}
              </div>
            )}
            {pane === 'model' && (
              <ModelList
                kind={kind}
                sessionId={sessionId}
                settings={settings}
                label={label}
                close={close}
              />
            )}
          </div>,
          document.body
        )}
    </>
  )
}

function ModelList({
  kind,
  sessionId,
  settings,
  label,
  close,
}: ModelPickerProps & { label: string; close: () => void }) {
  const tr = useCopy()
  const { connections, chatId, imageId, chatModel, imageModel, lockedKeyIds } = settings
  const selectedId = kind === 'chat' ? chatId : imageId
  const model = kind === 'chat' ? chatModel : imageModel
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState<number | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listId = useId()
  const models = useMemo(
    () =>
      connections.flatMap((connection) => {
        if (!connection.managed && lockedKeyIds?.has(connection.id)) {
          return []
        }
        const catalog = new Map(connection.catalog?.map((item) => [item.id, item]))
        return sortedModelIds(choices(connection, kind)).map((id) => ({
          connection,
          id,
          name: catalog.get(id)?.name,
          provider: catalog.get(id)?.ownedBy ?? connection.name,
        }))
      }),
    [connections, kind, lockedKeyIds]
  )
  const searchable = models.length > 4
  const matches = modelMatcher(query)
  const visible = query
    ? models.filter((item) => matches(item.id) || matches(item.name ?? ''))
    : models
  const selected = visible.findIndex(
    (item) => item.connection.id === selectedId && item.id === model
  )
  const active = Math.min(highlight ?? Math.max(0, selected), visible.length - 1)
  const activeId = active >= 0 ? listId + '-' + active : undefined
  useLayoutEffect(() => {
    if (searchable && activeId) {
      document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' })
    }
  }, [searchable, activeId, query])
  const choose = (index: number) => {
    const choice = visible[index]
    if (!choice) {
      return
    }
    if (index !== selected) {
      selectSessionModel(sessionId, kind, choice.connection.id, choice.id)
    }
    close()
  }
  const search = tr('搜索模型…', 'Search models…')
  const unlock = settings.lockedKeyIds?.size ? (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={s.option}
      onClick={() => {
        close()
        openKeyDialog()
      }}
    >
      {tr('使用 Passkey 解锁', 'Unlock with passkey')}
    </button>
  ) : null
  if (!models.length) {
    if (unlock) {
      return unlock
    }
    return (
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        className={s.option}
        onClick={() => {
          close()
          openSettings('models')
        }}
      >
        {connections.length
          ? tr('在设置中勾选' + label, 'Enable models in settings')
          : tr('在设置中添加连接', 'Add a provider in settings')}
      </button>
    )
  }
  return (
    <>
      {searchable && (
        <div className={s.search}>
          <IconSearchOutline16 />
          <input
            ref={searchRef}
            role="searchbox"
            placeholder={search}
            aria-label={search}
            value={query}
            aria-controls={listId}
            aria-activedescendant={activeId}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) {
                return
              }
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                const n = visible.length
                if (n) {
                  setHighlight((active + (event.key === 'ArrowDown' ? 1 : -1) + n) % n)
                }
              } else if (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)) {
                event.preventDefault()
                choose(active)
              }
            }}
            onChange={(event) => {
              setQuery(event.target.value)
              setHighlight(0)
            }}
          />
          {query && (
            <button
              type="button"
              aria-label={tr('清除搜索', 'Clear search')}
              tabIndex={-1}
              onClick={() => {
                setQuery('')
                setHighlight(null)
                searchRef.current?.focus()
              }}
            >
              <IconCloseFill14 />
            </button>
          )}
        </div>
      )}
      <div className={s.list} id={listId}>
        {unlock}
        {!visible.length && (
          <div className={s.empty} role="status">
            {tr('没有匹配的模型。', 'No matching models.')}
          </div>
        )}
        {visible.map(({ id, connection, name, provider }, index) => (
          <div key={JSON.stringify([connection.id, id])}>
            {connection !== visible[index - 1]?.connection && (
              <div className={s.provider}>{connection.name}</div>
            )}
            <button
              type="button"
              id={listId + '-' + index}
              role="menuitemradio"
              tabIndex={-1}
              aria-checked={index === selected}
              className={clsx(
                s.option,
                searchable && s.searchable,
                searchable && active === index && s.active
              )}
              onMouseMove={() => {
                if (searchable && index !== active) {
                  setHighlight(index)
                }
              }}
              onClick={() => choose(index)}
            >
              <ModelLabel id={id} title={id} name={name} provider={provider} />
              {index === selected && <IconCheckOutline16 />}
            </button>
          </div>
        ))}
      </div>
    </>
  )
}
