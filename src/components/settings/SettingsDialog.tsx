import clsx from 'clsx'
import { useRef, useState, type ReactNode } from 'react'
import { keyVaultErrorMessage, vaultMinutes, type VaultPolicy } from '../../services/keyVault.js'
import { DisableBrowserKeysPrompt, unlockWithNotice } from './BrowserKeyDialog.js'
import {
  IconChevronDownOutline14,
  IconLinkOutline16,
  IconDarkOutline16,
  IconDataOutline16,
  IconDownloadOutline16,
  IconFollowsystemOutline16,
  IconLightOutline16,
  IconLoadingOutline16,
  IconSettingsOutline16,
  IconUploadOutline14,
} from '../base/icons.js'
import {
  BackupError,
  clearHistory,
  exportHistory,
  importHistory,
} from '../../services/chat/backup.js'
import { useCopy } from './providerCopy.js'
import { Connections } from './Connections.js'
import { ModelAssetActions } from './ModelAssetActions.js'
import { useChatStore } from '../../services/chat/store.js'
import { regionCodes, getRegionName, provinces } from '../../services/location.js'
import {
  CODE_FONT_SIZE,
  CHAT_FONT_SIZE,
  TERMINAL_FONT_SIZE,
  isChineseBrowser,
  clearLocalSettings,
  setChatFontFamily,
  setChatFontSize,
  setCodeFontFamily,
  setCodeFontSize,
  setLocale,
  setLocation,
  setTerminalFontFamily,
  setTerminalFontSize,
  setThemePreference,
  setTranscriptView,
  setCollapseTiming,
  setFoldedReplies,
  setVaultPolicy,
  useSettings,
  type ThemePreference,
} from '../../services/settings.js'
import { setBrowserKeyStorage } from '../../services/connections.js'
import {
  exportImageAssets,
  importImageAssets,
  clearImageAssets,
} from '../../services/images/store.js'
import { useTranslate, type TranslationKey, type TranslationMessage } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { showToast } from '../base/toastState.js'
import { closeSettings, useSettingsDialog, type SettingsSection } from './settingsDialogState.js'
import styles from './Settings.module.css'

/**
 * 设置弹窗：分「通用设置」（主题、语言、字号、位置）、「模型与 API」与「数据管理」（导入、导出、删除）。
 * 桌面端为居中弹窗、左侧导航；移动端为底部弹层、导航横排在内容上方
 */
export const SettingsDialog = () => {
  const open = useSettingsDialog((state) => state.open)
  const historyImport = useHistoryImport()
  return open ? <SettingsContent historyImport={historyImport} /> : null
}

const sections: { value: SettingsSection; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'general',
    label: 'settingDialogAsideGeneralOptionLabel',
    icon: <IconSettingsOutline16 />,
  },
  { value: 'models', label: 'modelsAndApi', icon: <IconLinkOutline16 /> },
  { value: 'data', label: 'settingDialogAsideDataOptionLabel', icon: <IconDataOutline16 /> },
]

const SettingsContent = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  // 打开时按调用方指定的分组选中，之后在弹窗内切换
  const [section, setSection] = useState(() => useSettingsDialog.getState().section)
  const historyDelete = useHistoryDelete()
  const tr = useCopy()
  const replacingHistory = useChatStore((state) => state.importingHistory)
  const historyBusy = historyImport.busy || historyDelete.busy || replacingHistory
  return (
    <>
      <Modal
        title={t('settings')}
        closable
        className={styles.dialog}
        mainClassName={styles.dialogMain}
        onClose={() => {
          if (!historyDelete.busy) {
            historyImport.dismiss()
            closeSettings()
          }
        }}
      >
        <div role="tablist" className={styles.navigation}>
          {sections.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={section === item.value}
              className={clsx(styles.navItem, section === item.value && styles.navItemActive)}
              onClick={() => setSection(item.value)}
            >
              {item.icon}
              {t(item.label)}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          key={section}
          className={clsx(
            styles.content,
            section === 'models' && styles.models,
            section === 'data' && styles.data
          )}
        >
          {section === 'general' ? (
            <>
              <PermissionSetting />
              <LocaleSetting />
              <ThemeSetting />
              <ChatFontSizeSetting />
              <WorkDetailsSettings />
              <LocationSetting />
            </>
          ) : section === 'models' ? (
            <>
              <Connections />
            </>
          ) : (
            <>
              <BrowserKeyStorageSetting />
              <ImportHistory historyImport={historyImport} disabled={historyBusy} />
              <ExportHistory disabled={historyBusy} />
              <SettingCell
                label={tr('模型与 API 资产', 'Model & API assets')}
                description={tr(
                  '迁移提供商、模型目录和密钥，支持本站 JSON、CC Switch SQL 和 Magpie 备份。',
                  'Transfer providers, models and API keys using native JSON, CC Switch SQL or a Magpie backup.'
                )}
                status={null}
                action={<ModelAssetActions disabled={historyBusy} />}
              />
              <ImageDataActions disabled={historyBusy} />
              <ClearLocalData disabled={historyBusy} />
              <SettingCell
                label={t('deleteAllSessions')}
                status={null}
                action={
                  <Button
                    variant="dangerOutlined"
                    size="m"
                    className={styles.cellButton}
                    disabled={historyBusy}
                    onClick={historyDelete.open}
                  >
                    {t('delete')}
                  </Button>
                }
              />
            </>
          )}
        </div>
      </Modal>
      {historyImport.file ? <ImportConfirm historyImport={historyImport} /> : null}
      {historyDelete.opened ? <DeleteAllConfirm historyDelete={historyDelete} /> : null}
    </>
  )
}

const BrowserKeyStorageSetting = () => {
  const tr = useCopy()
  const locale = useSettings((state) => state.locale)
  const enabled = useSettings((state) => state.saveKeysInBrowser)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useSettings((state) => !!state.lockedKeyIds)
  const change = async (next: boolean) => {
    setConfirming(false)
    setBusy(true)
    setError('')
    try {
      await setBrowserKeyStorage(next)
    } catch (reason) {
      setError(keyVaultErrorMessage(reason, locale))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <SettingCell
        label={tr('浏览器密钥保存', 'Save keys in this browser')}
        description={
          error ||
          tr(
            enabled
              ? 'API Key 加密保存在此浏览器，导出时需再次验证。请妥善保管 Passkey，丢失后将无法解锁。关闭此开关会删除已保存的密钥。'
              : '关闭时只在当前标签页使用 API Key。打开后会使用 Passkey 加密保存，浏览器不会保存明文密钥。',
            enabled
              ? 'API keys are encrypted in this browser. Export requires another verification. Keep your passkey to retain access. Turning this off deletes the saved keys.'
              : 'When disabled, API keys stay in the current tab. When enabled, a passkey protects encrypted browser storage and plaintext keys are not saved.'
          )
        }
        status={null}
        action={
          <div className={styles.actionGroup}>
            {locked ? (
              <Button
                variant="outlined"
                size="m"
                disabled={busy}
                onClick={() => {
                  setBusy(true)
                  setError('')
                  void unlockWithNotice()
                    .catch((reason) => setError(keyVaultErrorMessage(reason, locale)))
                    .finally(() => setBusy(false))
                }}
              >
                {busy
                  ? tr('验证中…', 'Verifying…')
                  : tr('使用 Passkey 解锁', 'Unlock with passkey')}
              </Button>
            ) : null}
            <label className={styles.switch}>
              <input
                type="checkbox"
                role="switch"
                aria-label={tr('是否密钥保存在浏览器内', 'Save keys in this browser')}
                checked={enabled}
                disabled={busy}
                onChange={(event) => {
                  if (event.target.checked) {
                    void change(true)
                  } else {
                    setConfirming(true)
                  }
                }}
              />
              <span aria-hidden="true" />
              <span className={styles.switchText}>
                {enabled ? tr('已开启', 'On') : tr('已关闭', 'Off')}
              </span>
            </label>
          </div>
        }
      />
      {enabled && <VaultPolicySettings />}
      {enabled && confirming && (
        <DisableBrowserKeysPrompt
          cancel={() => setConfirming(false)}
          confirm={() => void change(false)}
        />
      )}
    </>
  )
}

const VaultPolicySettings = () => {
  const tr = useCopy()
  const { minutes, scope } = useSettings((state) => state.vaultPolicy)
  const durationLabel = tr('Passkey 解锁时长', 'Passkey unlock duration')
  const scopeLabel = tr('重新解锁 Passkey 的条件', 'Require passkey again after')
  const change = (patch: Partial<VaultPolicy>) => {
    if (!setVaultPolicy(patch)) {
      showToast(
        tr(
          '浏览器存储不可用，设置未保存。',
          'Browser storage unavailable. Settings were not saved.'
        )
      )
    }
  }
  return (
    <>
      <SettingCell
        label={durationLabel}
        description={tr(
          '从上次验证成功时开始计时，到期自动锁定。更改立即生效，无需验证。',
          'Locks automatically after this time from the last verification. Changes take effect immediately without verification.'
        )}
        status={null}
        action={
          <Select
            ariaLabel={durationLabel}
            className={styles.vaultSelect}
            value={minutes}
            options={vaultMinutes.map((value) => ({
              value,
              label:
                value === '0'
                  ? tr('不限时', 'No time limit')
                  : Number(value) < 60
                    ? value + tr(' 分钟', ' minutes')
                    : Number(value) / 60 + tr(' 小时', value === '60' ? ' hour' : ' hours'),
            }))}
            onChange={(minutes) => change({ minutes })}
          />
        }
      />
      <SettingCell
        label={scopeLabel}
        description={
          scope === 'page'
            ? tr(
                '各标签页独立解锁。刷新或重新打开此页面时需再次验证。',
                'Each tab unlocks separately. Reloading or reopening this page requires verification.'
              )
            : tr(
                '同一浏览器的本站标签页共享解锁。关闭最后一个本站标签页后也会锁定。',
                'Tabs on this site share access in this browser. Closing the last tab for this site also locks the vault.'
              )
        }
        status={null}
        action={
          <Select<VaultPolicy['scope']>
            ariaLabel={scopeLabel}
            className={styles.vaultSelect}
            value={scope}
            options={[
              { value: 'browser', label: tr('关闭浏览器或关机', 'Browser exit or shutdown') },
              { value: 'page', label: tr('关闭当前页面', 'Closing this page') },
            ]}
            onChange={(scope) => change({ scope })}
          />
        }
      />
    </>
  )
}

const ClearLocalData = ({ disabled }: { disabled: boolean }) => {
  const tr = useCopy()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <SettingCell
      label={tr('清空全部本地数据', 'Clear all local data')}
      description={
        error ||
        tr(
          '删除本应用的会话、图片、API Key 和设置。此操作无法撤销。',
          'Permanently remove chats, images, keys and settings from this browser.'
        )
      }
      status={null}
      action={
        <div className={styles.actionGroup}>
          {confirming ? (
            <>
              <Button
                variant="outlined"
                size="m"
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                {tr('取消', 'Cancel')}
              </Button>
              <Button
                variant="dangerOutlined"
                size="m"
                disabled={busy || disabled}
                onClick={() => {
                  setBusy(true)
                  void clearHistory()
                    .then(() => {
                      clearLocalSettings()
                      location.reload()
                    })
                    .catch((reason) => {
                      setError(reason instanceof Error ? reason.message : String(reason))
                      setBusy(false)
                    })
                }}
              >
                {tr('确认清空全部', 'Confirm removal')}
              </Button>
            </>
          ) : (
            <Button
              variant="dangerOutlined"
              size="m"
              disabled={disabled}
              onClick={() => setConfirming(true)}
            >
              {tr('清空全部', 'Clear all')}
            </Button>
          )}
        </div>
      }
    />
  )
}

const ImageDataActions = ({ disabled }: { disabled: boolean }) => {
  const [busy, setBusy] = useState(false)
  const tr = useCopy()
  const [confirming, setConfirming] = useState(false)
  const [message, setMessage] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const onExport = async () => {
    setBusy(true)
    try {
      const blob = await exportImageAssets()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'chat-demo-images.json'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } finally {
      setBusy(false)
    }
  }
  return (
    <SettingCell
      label={tr('图片资产', 'Image assets')}
      description={
        message ||
        tr(
          '生成图和参考图单独保存在 IndexedDB，请单独导出和导入。',
          'Back up generated and reference images separately as JSON.'
        )
      }
      status={null}
      action={
        <div className={styles.actionGroup}>
          <Button
            variant="outlined"
            size="m"
            disabled={disabled || busy}
            onClick={() => void onExport().catch((error) => setMessage(String(error)))}
          >
            {tr('导出图片', 'Export')}
          </Button>
          <Button
            variant="outlined"
            size="m"
            disabled={disabled || busy}
            onClick={() => inputRef.current?.click()}
          >
            {tr('导入图片', 'Import')}
          </Button>
          <input
            ref={inputRef}
            hidden
            type="file"
            accept="application/json"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) {
                setBusy(true)
                void importImageAssets(file)
                  .then((count) =>
                    setMessage(tr('已导入 ' + count + ' 张图片', count + ' images imported'))
                  )
                  .catch((error) => setMessage(String(error)))
                  .finally(() => setBusy(false))
              }
            }}
          />
          {confirming ? (
            <>
              <Button
                variant="outlined"
                size="m"
                disabled={disabled || busy}
                onClick={() => setConfirming(false)}
              >
                {tr('取消', 'Cancel')}
              </Button>
              <Button
                variant="dangerOutlined"
                size="m"
                disabled={disabled || busy}
                onClick={() => {
                  setBusy(true)
                  void clearImageAssets()
                    .catch((error) => setMessage(String(error)))
                    .finally(() => setBusy(false))
                  setConfirming(false)
                }}
              >
                {tr('确认清空', 'Confirm')}
              </Button>
            </>
          ) : (
            <Button
              variant="dangerOutlined"
              size="m"
              disabled={disabled || busy}
              onClick={() => setConfirming(true)}
            >
              {tr('清空图片', 'Clear images')}
            </Button>
          )}
        </div>
      }
    />
  )
}

/** 删除确认保留在设置之上；失败可重试，成功只关闭确认弹窗。 */
const DeleteAllConfirm = ({
  historyDelete,
}: {
  historyDelete: ReturnType<typeof useHistoryDelete>
}) => {
  const t = useTranslate()
  return (
    <Modal
      title={t('deleteAllSessionsModalTitle')}
      className={styles.deleteConfirm}
      onClose={historyDelete.cancel}
      footer={
        <div className={styles.deleteActions} aria-busy={historyDelete.busy}>
          <Button
            variant="outlined"
            autoFocus
            disabled={historyDelete.busy}
            onClick={historyDelete.cancel}
          >
            {t('cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={historyDelete.busy}
            onClick={() => void historyDelete.confirm()}
          >
            {t(historyDelete.busy ? 'historyDeleting' : 'deleteAllSessions')}
          </Button>
        </div>
      }
    >
      {t('deleteAllSessionsModalDescription')}
    </Modal>
  )
}

const useHistoryDelete = () => {
  const [opened, setOpened] = useState(false)
  const [busy, setBusy] = useState(false)
  const deleting = useRef(false)

  const confirm = async () => {
    if (deleting.current) {
      return
    }
    deleting.current = true
    setBusy(true)
    try {
      await clearHistory()
      setOpened(false)
      showToast({ key: 'historyDeleted' })
    } catch {
      showToast({ key: 'historyDeleteFailed', type: 'error' })
    } finally {
      deleting.current = false
      setBusy(false)
    }
  }

  return {
    opened,
    busy,
    open: () => setOpened(true),
    cancel: () => {
      if (!deleting.current) {
        setOpened(false)
      }
    },
    confirm,
  }
}

const LocationSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const location = useSettings((state) => state.location)
  const province =
    location?.region === 'CN'
      ? provinces.find((item) => item.code === location.province)
      : undefined

  return (
    <SettingCell
      label={t('settingsLocation')}
      status={null}
      className={styles.locationCell}
      action={
        <div className={styles.locationSelectors}>
          {isChineseBrowser() ? (
            <>
              <Select
                ariaLabel={t('settingsLocationProvince')}
                className={styles.provinceSelect}
                value={province?.code ?? ''}
                placeholder={t('settingsLocationProvince')}
                options={provinces.map((item) => ({ value: item.code, label: item.name }))}
                onChange={(value) => {
                  if (value !== province?.code) {
                    setLocation({ region: 'CN', province: value })
                  }
                }}
              />
              <Select
                ariaLabel={t('settingsLocationCity')}
                className={styles.citySelect}
                value={province ? (location?.city ?? '') : ''}
                disabled={!province?.cities.length}
                placeholder={t('settingsLocationCity')}
                options={
                  province?.cities.map((item) => ({ value: item.code, label: item.name })) ?? []
                }
                onChange={(value) => {
                  if (province) {
                    setLocation({ region: 'CN', province: province.code, city: value })
                  }
                }}
              />
            </>
          ) : (
            <Select
              ariaLabel={t('settingsLocationRegion')}
              className={styles.regionSelect}
              value={location?.region ?? ''}
              placeholder={t('settingsLocationRegion')}
              options={regionCodes
                .map((code) => ({ value: code, label: getRegionName(code, locale) }))
                .sort((a, b) => a.label.localeCompare(b.label, locale))}
              onChange={(value) => setLocation({ region: value })}
            />
          )}
        </div>
      }
    />
  )
}

const WorkDetailsSettings = () => {
  const t = useTranslate()
  const mode = useSettings((state) => state.transcriptView)
  const timing = useSettings((state) => state.collapseTiming)
  const replies = useSettings((state) => state.foldedReplies)
  return (
    <>
      <SettingCell
        label={t('settingsTranscriptView')}
        description={t('settingsTranscriptViewDescription')}
        status={null}
        action={
          <Select
            ariaLabel={t('settingsTranscriptView')}
            value={mode}
            options={[
              { value: 'compact', label: t('settingsTranscriptCompact') },
              { value: 'standard', label: t('settingsTranscriptStandard') },
              { value: 'detailed', label: t('settingsTranscriptDetailed') },
              { value: 'verbose', label: t('settingsTranscriptVerbose') },
            ]}
            onChange={setTranscriptView}
          />
        }
      />
      <SettingCell
        label={t('settingsCollapseTiming')}
        description={t('settingsCollapseTimingDescription')}
        status={null}
        action={
          <Select
            ariaLabel={t('settingsCollapseTiming')}
            value={timing}
            options={[
              { value: 'completion', label: t('settingsCollapseCompletion') },
              { value: 'next-input', label: t('settingsCollapseNextInput') },
            ]}
            onChange={setCollapseTiming}
          />
        }
      />
      {mode !== 'verbose' ? (
        <SettingCell
          label={t('settingsFoldedReplies')}
          description={t('settingsFoldedRepliesDescription')}
          status={null}
          action={
            <Select
              ariaLabel={t('settingsFoldedReplies')}
              value={replies}
              options={[
                { value: 'all', label: t('settingsFoldedRepliesAll') },
                { value: 'final', label: t('settingsFoldedRepliesFinal') },
              ]}
              onChange={setFoldedReplies}
            />
          }
        />
      ) : null}
    </>
  )
}

const LocaleSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  return (
    <SettingCell
      label={t('settingsLocalePreference')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsLocalePreference')}
          value={locale}
          options={[
            { value: 'zh-CN', label: t('settingsLocaleZhCN'), lang: 'zh-CN' },
            { value: 'en-US', label: t('settingsLocaleEnUS'), lang: 'en' },
          ]}
          onChange={setLocale}
        />
      }
    />
  )
}

/** 权限选项暂作不可交互的占位，默认显示完全权限。 */
const PermissionSetting = () => {
  const t = useTranslate()
  return (
    <SettingCell
      label={t('settingsPermission')}
      description={t('settingsPermissionDescription')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsPermission')}
          className={styles.permissionSelect}
          value="full-access"
          options={[
            { value: 'read-only', label: t('settingsPermissionReadOnly') },
            { value: 'workspace-edit', label: t('settingsPermissionWorkspaceEdit') },
            { value: 'full-access', label: t('settingsPermissionFullAccess') },
          ]}
          onChange={() => {}}
          disabled
        />
      }
    />
  )
}

const ChatFontSizeSetting = () => {
  const t = useTranslate()
  const size = useSettings((state) => state.chatFontSize)
  const chatFontFamily = useSettings((state) => state.chatFontFamily)
  const codeFontFamily = useSettings((state) => state.codeFontFamily)
  const codeFontSize = useSettings((state) => state.codeFontSize)
  const terminalFontFamily = useSettings((state) => state.terminalFontFamily)
  const terminalFontSize = useSettings((state) => state.terminalFontSize)
  const [expanded, setExpanded] = useState(false)
  const label = t('settingsChatFontSize')
  return (
    <div className={styles.fontSettings}>
      <SettingCell
        className={styles.fontSettingsHeader}
        label={label}
        description={t('settingsChatFontSizeDescription')}
        status={null}
        action={
          <div className={styles.fontSizeControl}>
            <FontSizeInput
              value={size}
              min={CHAT_FONT_SIZE.min}
              max={CHAT_FONT_SIZE.max}
              ariaLabel={label}
              onCommit={setChatFontSize}
            />
            <span className={styles.fontSizeUnit}>{t('settingsFontSizeUnit')}</span>
            <button
              type="button"
              className={styles.fontSizeExpand}
              aria-expanded={expanded}
              aria-label={t(expanded ? 'settingsChatFontCollapse' : 'settingsChatFontExpand')}
              onClick={() => setExpanded((open) => !open)}
            >
              <IconChevronDownOutline14 />
            </button>
          </div>
        }
      />
      {expanded ? (
        <div className={styles.fontSettingsDetails}>
          <FontFamilySetting
            label={t('settingsBodyFont')}
            description={t('settingsBodyFontDescription')}
            value={chatFontFamily}
            onCommit={setChatFontFamily}
          />
          <FontFamilySetting
            label={t('settingsCodeFont')}
            description={t('settingsCodeFontDescription')}
            value={codeFontFamily}
            onCommit={setCodeFontFamily}
          />
          <FontSizeSetting
            label={t('settingsCodeFontSize')}
            description={t('settingsCodeFontSizeDescription')}
            value={codeFontSize}
            range={CODE_FONT_SIZE}
            onCommit={setCodeFontSize}
          />
          <FontFamilySetting
            label={t('settingsTerminalFont')}
            description={t('settingsTerminalFontDescription')}
            value={terminalFontFamily}
            onCommit={setTerminalFontFamily}
          />
          <FontSizeSetting
            label={t('settingsTerminalFontSize')}
            description={t('settingsTerminalFontSizeDescription')}
            value={terminalFontSize}
            range={TERMINAL_FONT_SIZE}
            onCommit={setTerminalFontSize}
          />
        </div>
      ) : null}
    </div>
  )
}

const FontSizeInput = ({
  value,
  min,
  max,
  ariaLabel,
  onCommit,
}: {
  value: number
  min: number
  max: number
  ariaLabel: string
  onCommit: (value: number) => void
}) => {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      aria-label={ariaLabel}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={draft ?? value}
      onFocus={(event) => event.currentTarget.select()}
      onChange={({ currentTarget }) => setDraft(currentTarget.value)}
      onBlur={({ currentTarget }) => {
        const parsed = Number(currentTarget.value)
        onCommit(Number.isFinite(parsed) ? parsed : value)
        setDraft(null)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.currentTarget.blur()
        }
      }}
    />
  )
}

const FontSizeSetting = ({
  label,
  description,
  value,
  range,
  onCommit,
}: {
  label: string
  description: string
  value: number
  range: { min: number; max: number }
  onCommit: (value: number) => void
}) => {
  const t = useTranslate()
  return (
    <SettingCell
      label={label}
      description={description}
      status={null}
      action={
        <div className={styles.fontSizeControl}>
          <FontSizeInput
            value={value}
            min={range.min}
            max={range.max}
            ariaLabel={label}
            onCommit={onCommit}
          />
          <span className={styles.fontSizeUnit}>{t('settingsFontSizeUnit')}</span>
        </div>
      }
    />
  )
}

const FontFamilySetting = ({
  label,
  description,
  value,
  onCommit,
}: {
  label: string
  description: string
  value: string
  onCommit: (value: string) => void
}) => {
  const t = useTranslate()
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <SettingCell
      label={label}
      description={description}
      status={null}
      action={
        <input
          className={styles.fontFamilyInput}
          aria-label={label}
          type="text"
          placeholder={t('settingsFontFamilyPlaceholder')}
          value={draft ?? value}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={(event) => {
            onCommit(event.currentTarget.value)
            setDraft(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.currentTarget.blur()
            }
          }}
        />
      }
    />
  )
}

/** 覆盖导入的二次确认，叠在设置弹窗上 */
const ImportConfirm = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  return (
    <Modal
      title={t('historyImportConfirmTitle')}
      className={styles.importConfirm}
      onClose={historyImport.cancel}
      footer={
        <>
          <Button variant="outlined" size="m" autoFocus onClick={historyImport.cancel}>
            {t('cancel')}
          </Button>
          <Button variant="dangerOutlined" size="m" onClick={() => void historyImport.confirm()}>
            {t('historyImportConfirm')}
          </Button>
        </>
      }
    >
      <div className={styles.importConfirmText}>{t('historyImportConfirmDescription')}</div>
    </Modal>
  )
}

const themeOptions: { value: ThemePreference; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'light',
    label: 'avatarMenuSettingsDialogThemeSelectLightOption',
    icon: <IconLightOutline16 />,
  },
  {
    value: 'dark',
    label: 'avatarMenuSettingsDialogThemeSelectDarkOption',
    icon: <IconDarkOutline16 />,
  },
  {
    value: 'system',
    label: 'avatarMenuSettingsDialogThemeSelectSystemOption',
    icon: <IconFollowsystemOutline16 />,
  },
]

/**
 * 主题项：标题下方浅色 / 深色 / 跟随系统三个选块。
 * 与下方语言选项连续排列。
 */
const ThemeSetting = () => {
  const t = useTranslate()
  const themePreference = useSettings((state) => state.themePreference)
  const label = t('avatarMenuSettingsDialogThemeItemLabel')
  return (
    <div className={styles.theme}>
      {label}
      <div role="radiogroup" aria-label={label} className={styles.themeOptions}>
        {themeOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={themePreference === option.value}
            className={clsx(
              styles.themeOption,
              themePreference === option.value && styles.themeOptionSelected
            )}
            onClick={() => setThemePreference(option.value)}
          >
            {option.icon}
            {t(option.label)}
          </button>
        ))}
      </div>
    </div>
  )
}

/** `reason` 为失败原因的文案 key，展示时按当前语言翻译后填入 `message` 参数。 */
type Status = (TranslationMessage & { error?: boolean; reason?: TranslationKey }) | null

/** 导出失败附带原因：预期的错误用对应文案作原因，其他错误用错误信息。 */
const errorStatus = (key: TranslationKey, error: unknown): Status => ({
  key,
  ...(error instanceof BackupError
    ? { reason: error.key }
    : { params: { message: error instanceof Error ? error.message : String(error) } }),
  error: true,
})

const SettingCell = ({
  label,
  description,
  status,
  action,
  className,
}: {
  label: string
  description?: string
  status: Status
  action: ReactNode
  className?: string
}) => {
  const t = useTranslate()
  return (
    <div className={clsx(styles.cell, styles.row, className)}>
      <div className={styles.text}>
        <div className={styles.label}>{label}</div>
        {status || description ? (
          <div className={clsx(styles.description, status?.error && styles.error)}>
            {status
              ? t(status.key, status.reason ? { message: t(status.reason) } : status.params)
              : description}
          </div>
        ) : null}
      </div>
      <div className={styles.actions}>{action}</div>
    </div>
  )
}

/** 选文件后先提示覆盖；确认后才检查文件并执行导入，任何错误都提示导入失败。 */
const useHistoryImport = () => {
  const [file, setFile] = useState<File | null>(null)
  const [progress, setProgress] = useState<{ processed: number; total?: number } | null>(null)
  const [status, setStatus] = useState<Status>(null)
  const importing = useRef(false)

  const confirm = async () => {
    if (!file || importing.current) {
      return
    }
    importing.current = true
    setFile(null)
    setProgress({ processed: 0 })
    setStatus(null)
    try {
      const count = await importHistory(file, (processed, total) =>
        setProgress({ processed, total })
      )
      setStatus({ key: count === 1 ? 'historyImportedOne' : 'historyImported', params: { count } })
    } catch {
      setStatus({ key: 'historyImportFailed', error: true })
    } finally {
      importing.current = false
      setProgress(null)
    }
  }

  return {
    file,
    busy: progress !== null,
    progress,
    status,
    select: setFile,
    cancel: () => setFile(null),
    dismiss: () => {
      setFile(null)
      setStatus(null)
    },
    confirm,
  }
}

/** 导入 = 覆盖：用选中文件替换本地全部会话与附件。 */
const ImportHistory = ({
  historyImport,
  disabled,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
  disabled: boolean
}) => {
  const t = useTranslate()
  const inputRef = useRef<HTMLInputElement>(null)
  const { progress } = historyImport

  return (
    <SettingCell
      className={progress ? styles.importing : undefined}
      label={t('historyImport')}
      description={t('historyImportDescription')}
      status={historyImport.status}
      action={
        <>
          <Button
            variant="outlined"
            size="m"
            className={clsx(styles.cellButton, styles.uploadButton)}
            aria-busy={historyImport.busy}
            aria-label={historyImport.busy ? t('historyImport') : undefined}
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            {progress ? (
              <IconLoadingOutline16 />
            ) : (
              <>
                <IconUploadOutline14 />
                {t('upload')}
              </>
            )}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) {
                historyImport.select(file)
              }
            }}
          />
          {progress?.total !== undefined && (
            <div className={styles.importProgress}>
              <div
                className={styles.importTrack}
                role="progressbar"
                aria-label={t('historyImport')}
                aria-valuemin={0}
                aria-valuemax={progress.total}
                aria-valuenow={progress.processed}
              >
                <span
                  style={{
                    width: `${progress.total ? (progress.processed / progress.total) * 100 : 0}%`,
                  }}
                />
              </div>
              <span>
                {progress.processed} / {progress.total}
              </span>
            </div>
          )}
        </>
      }
    />
  )
}

/** 将全部会话及图片导出为 ZIP 文件并下载 */
const ExportHistory = ({ disabled }: { disabled: boolean }) => {
  const t = useTranslate()
  const empty = useChatStore((state) => state.sessions.length === 0)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)

  const onExport = async () => {
    setBusy(true)
    setStatus(null)
    try {
      const { name, blob } = await exportHistory()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = name
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (error) {
      setStatus(errorStatus('historyExportFailed', error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCell
      label={t('exportAllLabel')}
      description={t('historyExportDescription')}
      status={status}
      action={
        <Button
          variant="outlined"
          size="m"
          className={styles.cellButton}
          disabled={disabled || busy || empty}
          onClick={() => void onExport()}
        >
          <IconDownloadOutline16 />
          {t('exportAllDownload')}
        </Button>
      }
    />
  )
}
