import { useState } from 'react'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Markdown } from '../markdown/Markdown.js'
import { change, skillSource, useEnhance, type Skill } from '../../services/enhance/state.js'
import { parseSkill, saveSkill, removeSkill } from '../../services/enhance/skills.js'
import { Confirm, download, Empty, ImportFile, usePage, useText } from './common.js'
import styles from '../plugins/Plugins.module.css'
import css from './Enhance.module.css'

type Draft = { skill?: Skill; text: string; source: string; preview?: boolean }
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
export function Skills() {
  const l = useText(),
    skills = useEnhance((s) => s.skills)
  const [search, setSearch] = useState(''),
    [error, setError] = useState(''),
    [draft, setDraft] = useState<Draft>(),
    [remove, setRemove] = useState<Skill>()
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
      <div className={css.bar}>
        <h2>Skills</h2>
        <ImportFile accept=".md" onRead={(text, source) => setDraft({ text, source })}>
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
        {l(
          '启用后，在聊天输入框中选择技能。每个会话单独保存选择。',
          'Choose enabled skills in the chat composer. Each chat remembers its own selection.'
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
            : l('新建或导入一个 SKILL.md 文件。', 'Create or import a SKILL.md file.')}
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
                onChange={() =>
                  void change({
                    skills: skills.map((s) => (s === skill ? { ...s, enabled: !s.enabled } : s)),
                  })
                }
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
