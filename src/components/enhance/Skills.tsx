import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '../base/Button.js'
import { IconUploadOutline14 } from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { Markdown } from '../markdown/Markdown.js'
import {
  skillSource,
  saveSkill,
  removeSkill,
  setSkillEnabled,
  type Skill,
} from '../../services/harness/skills.js'
import { can, useEnhance } from '../../services/enhance/state.js'
import { skillsEnabled } from '../../services/enhance/slash.js'
import { parseSkill } from '../../services/harness/skillMarkdown.js'
import { useTranslate } from '../../i18n/index.js'
import { Confirm, download, Empty, ImportFile, useImportFile, usePage, useText } from './common.js'
import styles from '../plugins/Plugins.module.css'
import css from './Enhance.module.css'

type Draft = { skill?: Skill; text: string; source: string; preview?: boolean }
const skillName = /^skills?\.md$/i

function canDrop(data: DataTransfer) {
  // Native drags usually hide file names until drop. Only rule out known mismatches here.
  if (data.files.length) {
    return data.files.length === 1 && skillName.test(data.files[0].name)
  }
  const files = Array.from(data.items).filter((item) => item.kind === 'file')
  const type = files[0]?.type
  return (
    files.length <= 1 &&
    (!type ||
      type === 'text/plain' ||
      type === 'application/octet-stream' ||
      type.endsWith('markdown'))
  )
}

function SkillDrop({ onDrop }: { onDrop: (files: FileList) => void }) {
  const l = useText()
  const [target, setTarget] = useState<HTMLElement | null>(null)
  const dropRef = useRef(onDrop)
  dropRef.current = onDrop
  useEffect(() => {
    const view = document.querySelector<HTMLElement>('[data-plugin-view]')
    if (!view) {
      return
    }
    const blocked = () => !!document.querySelector('[role=dialog]')
    const controller = new AbortController()
    const options = { signal: controller.signal }
    let timeout: number | undefined
    const reset = () => {
      window.clearTimeout(timeout)
      setTarget(null)
    }
    const over = (event: DragEvent) => {
      const data = event.dataTransfer
      if (!data?.types.includes('Files')) {
        return
      }
      event.preventDefault()
      if (blocked() || !canDrop(data)) {
        data.dropEffect = 'none'
        reset()
        return
      }
      data.dropEffect = 'copy'
      setTarget(view.parentElement)
      // Cancelling an external drag can stop dragover without sending dragleave or dragend.
      window.clearTimeout(timeout)
      timeout = window.setTimeout(reset, 1500)
    }
    const leave = (event: DragEvent) => {
      if (!(event.relatedTarget instanceof Node) || !view.contains(event.relatedTarget)) {
        reset()
      }
    }
    const drop = (event: DragEvent) => {
      reset()
      const data = event.dataTransfer
      if (!data?.types.includes('Files')) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      if (!blocked()) {
        dropRef.current(data.files)
      }
    }
    view.addEventListener('dragenter', over, options)
    view.addEventListener('dragover', over, options)
    view.addEventListener('dragleave', leave, options)
    view.addEventListener('drop', drop, options)
    window.addEventListener('dragend', reset, options)
    window.addEventListener('blur', reset, options)
    return () => {
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [])

  return (
    target &&
    createPortal(
      <div className={css.skillDrop} role="status">
        <div>
          <span aria-hidden="true">
            <IconUploadOutline14 />
          </span>
          <strong>{l('松开以导入技能', 'Drop to import skill')}</strong>
          {l('SKILL.md 或 Skills.md', 'SKILL.md or Skills.md')} · UTF-8 · ≤ 256 KiB
        </div>
      </div>,
      target
    )
  )
}

function Editor({ draft, close }: { draft: Draft; close: () => void }) {
  const l = useText(),
    [text, setText] = useState(draft.text),
    [preview, toggle] = useState(draft.preview),
    [error, setError] = useState('')
  async function submit(save: boolean) {
    try {
      setError('')
      if (!save) {
        parseSkill(text)
        toggle(true)
        return
      }
      if (await saveSkill(text, draft.source, draft.skill)) {
        close()
      } else {
        setError(l('技能保存失败', 'Unable to save skill'))
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : ''
      setError(
        msg === 'duplicate'
          ? l('已有同名技能，请修改 name。', 'This name is in use. Change the name field.')
          : l('技能格式错误 · ', 'Invalid skill · ') + msg
      )
    }
  }
  return (
    <Modal
      className={styles.review}
      title={draft.skill?.name ?? l('新建技能', 'New skill')}
      closable
      onClose={close}
      footer={
        <>
          <Button
            variant="outlined"
            size="m"
            onClick={() => (preview ? toggle(false) : void submit(false))}
          >
            {preview ? l('编辑', 'Edit') : l('预览', 'Preview')}
          </Button>
          <Button size="m" onClick={() => void submit(true)}>
            {l('保存', 'Save')}
          </Button>
        </>
      }
    >
      {preview ? (
        <Markdown
          cacheKey="skill-preview"
          loading={false}
          content={parseSkill(text).body}
          disableLink
        />
      ) : (
        <textarea
          aria-label="SKILL.md"
          className={css.editor}
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      )}
      <small>
        {l(
          '仅加载所选技能的正文。脚本不会执行，allowed-tools 不授予权限。',
          'Only the selected instructions are loaded. Scripts never run. allowed-tools grants no permissions.'
        )}
      </small>
      {error && <p role="alert">{error}</p>}
    </Modal>
  )
}

export function Skills({ openSettings }: { openSettings: () => void }) {
  const t = useTranslate()
  const enabled = useEnhance((s) => skillsEnabled(s.slash))
  const l = useText(),
    skills = useEnhance((s) => s.skills)
  const [search, setSearch] = useState(''),
    [error, setError] = useState(''),
    [draft, setDraft] = useState<Draft>(),
    [remove, setRemove] = useState<Skill>()
  const importSkill = useImportFile((text, source) => setDraft({ text, source }), setError)
  function drop(files: FileList) {
    if (files.length !== 1 || !skillName.test(files[0].name)) {
      setError(
        l(
          '请一次拖入一个 SKILL.md 或 Skills.md 文件。',
          'Drop one SKILL.md or Skills.md file at a time.'
        )
      )
      return
    }
    void importSkill(files[0])
  }
  const { page, pager } = usePage(
    skills.filter((s) =>
      [s.name, s.description, s.source]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    ),
    search
  )
  async function open(skill: Skill, action: 'preview' | 'edit' | 'export') {
    try {
      setError('')
      const text = await skillSource(skill.id)
      if (action === 'export') {
        download('SKILL.md', new Blob([text], { type: 'text/markdown' }))
      } else {
        if (action === 'preview') {
          parseSkill(text)
        }
        setDraft({ text, skill, source: skill.source, preview: action === 'preview' })
      }
    } catch {
      setError(l('无法读取技能正文', 'Cannot read skill instructions'))
    }
  }
  return (
    <>
      {!draft && !remove && <SkillDrop onDrop={drop} />}
      <div className={css.bar}>
        <h2>{t('skills')}</h2>
        <ImportFile accept=".md" onFile={importSkill}>
          {l('导入 SKILL.md', 'Import SKILL.md')}
        </ImportFile>
        <Button
          size="s"
          onClick={() => setDraft({ source: '', text: '---\nname: \ndescription: \n---\n\n' })}
        >
          {l('新建技能', 'New skill')}
        </Button>
      </div>
      <p>
        {enabled && !can('slash') ? (
          l('在聊天输入框旁选择技能。', 'Select skills beside the chat input.')
        ) : enabled ? (
          l(
            '在对话或进阶模式中输入 / 选择已启用的技能。每个会话单独记住选择。',
            'Type / in Chat or Advanced to choose enabled skills. Each chat remembers its own selection.'
          )
        ) : (
          <>
            {l('技能调用已关闭。', 'Skill invocation is off. ')}
            {can('settings') && (
              <button className={css.link} onClick={openSettings}>
                {l('打开斜杠命令设置', 'Open slash command settings')}
              </button>
            )}
          </>
        )}
      </p>
      <div className={css.filters}>
        <input
          type="search"
          value={search}
          placeholder={l('搜索名称、描述或来源', 'Search names, descriptions or sources')}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {error && <p role="alert">{error}</p>}
      {!page.length && (
        <Empty>
          {skills.length
            ? l('没有匹配的技能', 'No matches')
            : l(
                '拖入 SKILL.md 或 Skills.md 文件，或点击「新建技能」。',
                'Drop SKILL.md or Skills.md here, or click New skill.'
              )}
        </Empty>
      )}
      {page.map((skill) => (
        <article key={skill.id} className={css.card}>
          <div className={css.bar}>
            <h3>{skill.name}</h3>
            <label>
              {skill.enabled ? l('已启用', 'Enabled') : l('已停用', 'Disabled')}
              <input
                type="checkbox"
                aria-label={skill.name}
                checked={skill.enabled}
                onChange={() => void setSkillEnabled(skill.id, !skill.enabled)}
              />
            </label>
          </div>
          <p>{skill.description}</p>
          <small>
            {l('来源', 'Source')} · {skill.source || l('本地创建', 'Created locally')}
          </small>
          <div className={styles.actions}>
            <Button size="s" variant="outlined" onClick={() => void open(skill, 'preview')}>
              {l('预览', 'Preview')}
            </Button>
            <Button size="s" variant="outlined" onClick={() => void open(skill, 'edit')}>
              {l('编辑', 'Edit')}
            </Button>
            <Button size="s" variant="outlined" onClick={() => void open(skill, 'export')}>
              {l('导出', 'Export')}
            </Button>
            <Button size="s" variant="dangerOutlined" onClick={() => setRemove(skill)}>
              {l('删除', 'Delete')}
            </Button>
          </div>
        </article>
      ))}
      {pager}
      {draft && <Editor draft={draft} close={() => setDraft(undefined)} />}
      {remove && (
        <Confirm
          title={l('删除技能', 'Delete skill')}
          close={() => setRemove(undefined)}
          run={async () => {
            await removeSkill(remove.id)
          }}
        >
          {l('永久删除并从所有会话取消选择？', 'Delete permanently and deselect in all chats?')}{' '}
          {remove.name}
        </Confirm>
      )}
    </>
  )
}
