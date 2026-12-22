import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { test } from 'node:test'
import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import type { Connection, ModelCheck } from '../src/services/settings.ts'

const storage = new Map<string, string>()
let prfValue = new Uint8Array(32).fill(19)
const credentials = {
  create: async () => ({
    rawId: new Uint8Array([1, 2, 3]).buffer,
    getClientExtensionResults: () => ({
      prf: { enabled: true, results: { first: prfValue.slice().buffer } },
    }),
  }),
  get: async () => ({
    getClientExtensionResults: () => ({
      prf: { results: { first: prfValue.slice().buffer } },
    }),
  }),
}

Object.defineProperties(globalThis, {
  __API_ORIGIN__: { value: 'https://example.test', configurable: true },
  __LOCAL_GATEWAY__: { value: false, configurable: true },
  crypto: { value: webcrypto, configurable: true },
  location: { value: { protocol: 'https:', hostname: 'example.test' }, configurable: true },
  isSecureContext: { value: true, configurable: true },
  navigator: { value: { credentials, language: 'en-US' }, configurable: true },
  localStorage: {
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
    configurable: true,
  },
  sessionStorage: {
    value: {
      getItem: (key: string) => storage.get('session:' + key) ?? null,
      setItem: (key: string, value: string) => storage.set('session:' + key, value),
      removeItem: (key: string) => storage.delete('session:' + key),
    },
    configurable: true,
  },
})

const vault = await import('../src/services/keyVault.ts')
const { enableKeyVault, hasKeyVault, lockKeyVault, readKeyVaultRecords, unlockKeyVault } = vault
const { exportAssets, parseAssets } = await import('../src/services/modelAssets/index.ts')

test('passkey PRF wraps an encrypted vault and its key remains exportable to desktop tools', async () => {
  storage.clear()
  vault.removeKeyVault()
  await enableKeyVault({ demo: 'fixture-key-89d0' })
  assert.equal(hasKeyVault(), true)
  const saved = [...storage.values()].join('\n')
  assert.doesNotMatch(saved, /fixture-key-89d0/)

  lockKeyVault()
  await unlockKeyVault()
  const keys = await readKeyVaultRecords()
  assert.deepEqual(keys, { demo: 'fixture-key-89d0' })

  const connection = {
    id: 'demo',
    name: 'Demo',
    baseUrl: 'https://api.example.test/v1',
    protocol: 'openai' as const,
    key: keys.demo,
    models: ['gpt-5'],
  }
  const { blob } = await exportAssets('cc-switch', [connection], true)
  const { assets } = await parseAssets(blob)
  assert.equal(assets[0].key, 'fixture-key-89d0')

  lockKeyVault()
  prfValue = new Uint8Array(32).fill(20)
  await assert.rejects(unlockKeyVault(), /passkey-unlock-failed/)
  vault.removeKeyVault()
})

test('registration PRF saves the vault when Edge rejects an unnecessary second passkey prompt', async (t) => {
  storage.clear()
  const registrationPrf = new Uint8Array(32).fill(27)
  t.mock.method(credentials, 'create', async () => ({
    rawId: new Uint8Array([4, 5, 6]).buffer,
    getClientExtensionResults: () => ({
      prf: { enabled: true, results: { first: registrationPrf.slice().buffer } },
    }),
  }))
  const get = t.mock.method(credentials, 'get', async () => {
    throw new DOMException('Authentication cancelled', 'NotAllowedError')
  })

  await enableKeyVault({ demo: 'fixture-mobile-edge-key' })

  assert.equal(get.mock.callCount(), 0)
  assert.equal(hasKeyVault(), true)
  assert.deepEqual(await readKeyVaultRecords(), { demo: 'fixture-mobile-edge-key' })
  lockKeyVault()
  get.mock.mockImplementation(async () => ({
    getClientExtensionResults: () => ({
      prf: { results: { first: registrationPrf.slice().buffer } },
    }),
  }))
  await unlockKeyVault()
  assert.equal(get.mock.callCount(), 1)
  assert.deepEqual(await readKeyVaultRecords(), { demo: 'fixture-mobile-edge-key' })
  vault.removeKeyVault()
})

test('Android Credential Manager registration failures retain their native diagnostic', async () => {
  storage.clear()
  vault.removeKeyVault()
  const error = new DOMException(
    'An unknown error occurred while talking to the credential manager.',
    'NotReadableError'
  )
  const create = credentials.create
  credentials.create = async () => {
    throw error
  }
  try {
    await assert.rejects(enableKeyVault({ demo: 'fixture-provider-error-key' }), (reason) => {
      assert.equal(reason instanceof Error, true)
      assert.equal(reason?.message, 'passkey-provider-unavailable')
      const shown = vault.keyVaultErrorMessage(reason, 'en-US')
      assert.match(shown, /NotReadableError/)
      assert.match(shown, /unknown error occurred while talking to the credential manager/i)
      assert.match(shown, /passkey provider/i)
      return true
    })
  } finally {
    credentials.create = create
  }
  assert.equal(hasKeyVault(), false)
})

test('Passkey registration retries without PRF when the browser rejects the registration extension', async (t) => {
  storage.clear()
  vault.removeKeyVault()
  let created: CredentialCreationOptions[] = []
  t.mock.method(credentials, 'create', async (options?: CredentialCreationOptions) => {
    created.push(options as CredentialCreationOptions)
    if (created.length === 1) {
      throw new DOMException('Not implemented', 'NotSupportedError')
    }
    return {
      rawId: new Uint8Array([10, 11, 12]).buffer,
      getClientExtensionResults: () => ({ prf: { enabled: false } }),
    }
  })
  const assertionPrf = new Uint8Array(32).fill(31)
  const get = t.mock.method(credentials, 'get', async () => ({
    getClientExtensionResults: () => ({ prf: { results: { first: assertionPrf.slice().buffer } } }),
  }))

  await assert.rejects(
    enableKeyVault({ demo: 'fixture-prf-registration-fallback-key' }),
    /passkey-registration-pending/
  )

  assert.equal(created.length, 2)
  assert.ok((created[0].publicKey?.extensions as { prf?: unknown }).prf)
  assert.equal(created[1].publicKey?.extensions, undefined)
  assert.equal(vault.hasPendingVaultSetup(), true)
  assert.equal(hasKeyVault(), false)
  await vault.completePendingVaultSetup()
  assert.equal(get.mock.callCount(), 1)
  assert.equal(vault.hasPendingVaultSetup(), false)
  assert.equal(hasKeyVault(), true)
  assert.deepEqual(await readKeyVaultRecords(), { demo: 'fixture-prf-registration-fallback-key' })
  t.after(() => vault.removeKeyVault())
})

test('Passkey registration retries with minimal standard options after a strict NotSupportedError', async (t) => {
  storage.clear()
  vault.removeKeyVault()
  const created: CredentialCreationOptions[] = []
  t.mock.method(credentials, 'create', async (options?: CredentialCreationOptions) => {
    created.push(options as CredentialCreationOptions)
    if (created.length < 3) {
      throw new DOMException('Not implemented', 'NotSupportedError')
    }
    return {
      rawId: new Uint8Array([16, 17, 18]).buffer,
      getClientExtensionResults: () => ({ prf: { enabled: false } }),
    }
  })
  const assertionPrf = new Uint8Array(32).fill(34)
  const get = t.mock.method(credentials, 'get', async () => ({
    getClientExtensionResults: () => ({ prf: { results: { first: assertionPrf.slice().buffer } } }),
  }))

  await assert.rejects(
    enableKeyVault({ demo: 'fixture-minimal-passkey-fallback-key' }),
    /passkey-registration-pending/
  )
  assert.equal(created.length, 3)
  assert.ok((created[0].publicKey?.extensions as { prf?: unknown }).prf)
  assert.equal(created[1].publicKey?.extensions, undefined)
  assert.equal(created[2].publicKey?.extensions, undefined)
  assert.equal(created[2].publicKey?.authenticatorSelection, undefined)
  assert.deepEqual(created[2].publicKey?.pubKeyCredParams, [{ type: 'public-key', alg: -7 }])
  assert.deepEqual(created[2].publicKey?.rp, { name: 'Haohanyh AI' })
  assert.equal(created[2].publicKey?.timeout, undefined)
  await vault.completePendingVaultSetup()
  assert.equal(get.mock.callCount(), 1)
  assert.equal(hasKeyVault(), true)
  assert.deepEqual(await readKeyVaultRecords(), { demo: 'fixture-minimal-passkey-fallback-key' })
  t.after(() => vault.removeKeyVault())
})

test('Passkey registration retries with RSA when the browser rejects ES256-only creation', async (t) => {
  storage.clear()
  vault.removeKeyVault()
  const created: CredentialCreationOptions[] = []
  t.mock.method(credentials, 'create', async (options?: CredentialCreationOptions) => {
    created.push(options as CredentialCreationOptions)
    if (created.length < 4) {
      throw new DOMException('Not implemented', 'NotSupportedError')
    }
    return {
      rawId: new Uint8Array([19, 20, 21]).buffer,
      getClientExtensionResults: () => ({ prf: { enabled: false } }),
    }
  })
  const assertionPrf = new Uint8Array(32).fill(35)
  t.mock.method(credentials, 'get', async () => ({
    getClientExtensionResults: () => ({ prf: { results: { first: assertionPrf.slice().buffer } } }),
  }))

  await assert.rejects(
    enableKeyVault({ demo: 'fixture-rsa-passkey-fallback-key' }),
    /passkey-registration-pending/
  )
  assert.equal(created.length, 4)
  assert.deepEqual(created[3].publicKey?.pubKeyCredParams, [{ type: 'public-key', alg: -257 }])
  assert.deepEqual(created[3].publicKey?.rp, { name: 'Haohanyh AI' })
  await vault.completePendingVaultSetup()
  assert.equal(hasKeyVault(), true)
  assert.deepEqual(await readKeyVaultRecords(), { demo: 'fixture-rsa-passkey-fallback-key' })
  t.after(() => vault.removeKeyVault())
})

test('Passkey registration still reports NotSupportedError if the browser cannot create a credential', async (t) => {
  storage.clear()
  vault.removeKeyVault()
  t.mock.method(credentials, 'create', async () => {
    throw new DOMException('Not implemented', 'NotSupportedError')
  })

  await assert.rejects(
    enableKeyVault({ demo: 'fixture-passkey-unimplemented-key' }),
    (reason) => {
      assert.equal(reason instanceof Error, true)
      assert.equal(reason?.message, 'passkey-browser-error')
      const shown = vault.keyVaultErrorMessage(reason, 'zh-CN')
      assert.match(shown, /RSA 参数的 Passkey 创建阶段NotSupportedError：Not implemented/)
      return true
    }
  )
  assert.equal(hasKeyVault(), false)
})

test('Passkey verification failures identify the PRF assertion stage', async (t) => {
  storage.clear()
  vault.removeKeyVault()
  t.mock.method(credentials, 'create', async () => ({
    rawId: new Uint8Array([13, 14, 15]).buffer,
    getClientExtensionResults: () => ({ prf: { enabled: false } }),
  }))
  t.mock.method(credentials, 'get', async () => {
    throw new DOMException('Not implemented', 'NotSupportedError')
  })

  await assert.rejects(
    enableKeyVault({ demo: 'fixture-prf-assertion-unimplemented-key' }),
    /passkey-registration-pending/
  )
  await assert.rejects(vault.completePendingVaultSetup(), (reason) => {
    assert.equal(reason instanceof Error, true)
    assert.equal(reason?.message, 'passkey-browser-error')
    assert.match(
      vault.keyVaultErrorMessage(reason, 'zh-CN'),
      /Passkey PRF 验证阶段NotSupportedError：Not implemented/
    )
    return true
  })
  assert.equal(vault.hasPendingVaultSetup(), true)
  assert.equal(hasKeyVault(), false)
  t.after(() => vault.removeKeyVault())
})

test('WebAuthn NotAllowedError remains a cancellation instead of a provider failure', async () => {
  storage.clear()
  vault.removeKeyVault()
  const error = new DOMException('The operation was cancelled by the user.', 'NotAllowedError')
  const create = credentials.create
  credentials.create = async () => {
    throw error
  }
  try {
    await assert.rejects(enableKeyVault({ demo: 'fixture-cancelled-passkey-key' }), (reason) => {
      assert.equal(reason instanceof Error, true)
      assert.equal(reason?.message, 'passkey-cancelled')
      assert.match(vault.keyVaultErrorMessage(reason, 'en-US'), /passkey operation was cancelled/i)
      return true
    })
  } finally {
    credentials.create = create
  }
  assert.equal(hasKeyVault(), false)
})

test('WebAuthn NotAllowedError without a cancellation reason retains the browser diagnostic', async () => {
  storage.clear()
  vault.removeKeyVault()
  const error = new DOMException('The request is not allowed.', 'NotAllowedError')
  const create = credentials.create
  credentials.create = async () => {
    throw error
  }
  try {
    await assert.rejects(enableKeyVault({ demo: 'fixture-browser-denied-key' }), (reason) => {
      assert.equal(reason instanceof Error, true)
      assert.equal(reason?.message, 'passkey-browser-denied')
      const shown = vault.keyVaultErrorMessage(reason, 'en-US')
      assert.match(shown, /NotAllowedError/)
      assert.match(shown, /request is not allowed/i)
      return true
    })
  } finally {
    credentials.create = create
  }
  assert.equal(hasKeyVault(), false)
})

test('mobile Edge can finish a passkey setup that requires a separate verification tap', async (t) => {
  storage.clear()
  vault.removeKeyVault()
  t.mock.method(credentials, 'create', async () => ({
    rawId: new Uint8Array([7, 8, 9]).buffer,
    getClientExtensionResults: () => ({ prf: { enabled: true } }),
  }))
  const get = t.mock.method(credentials, 'get', async () => {
    throw new DOMException('Authentication cancelled', 'NotAllowedError')
  })

  await assert.rejects(
    enableKeyVault({ demo: 'fixture-deferred-edge-key' }),
    /passkey-registration-pending/
  )
  assert.equal(vault.hasPendingVaultSetup(), true)
  assert.equal(hasKeyVault(), false)
  assert.equal(get.mock.callCount(), 0)

  await assert.rejects(vault.completePendingVaultSetup(), /passkey-cancelled/)
  assert.equal(vault.hasPendingVaultSetup(), true)
  const unlockPrf = new Uint8Array(prfValue)
  get.mock.mockImplementation(async () => ({
    getClientExtensionResults: () => ({ prf: { results: { first: unlockPrf.slice().buffer } } }),
  }))
  await vault.completePendingVaultSetup()
  assert.equal(vault.hasPendingVaultSetup(), false)
  assert.equal(hasKeyVault(), true)
  assert.deepEqual(await readKeyVaultRecords(), { demo: 'fixture-deferred-edge-key' })
  assert.equal(get.mock.callCount(), 2)
  t.after(() => vault.removeKeyVault())
})

test(
  'browser-scoped vault restores after a reload without another passkey prompt',
  { timeout: 5000 },
  async (t) => {
    storage.clear()
    const { useSettings } = await import('../src/services/settings.ts')
    const initialSettings = useSettings.getState()
    let unbind: (() => void) | undefined
    let sessionDb: Awaited<ReturnType<typeof openDB>> | undefined
    t.after(() => {
      unbind?.()
      sessionDb?.close()
      Reflect.deleteProperty(globalThis, 'window')
      Reflect.deleteProperty(globalThis, 'top')
      vault.removeKeyVault()
      useSettings.setState(initialSettings, true)
      storage.clear()
    })
    storage.set(vault.vaultPolicyKey, JSON.stringify({ minutes: '12', scope: 'browser' }))
    await enableKeyVault({ demo: 'fixture-reload-key' })
    const vaultInfo = vault.keyVaultInfo()
    assert.ok(vaultInfo)
    const salt = vaultInfo.salt
    const { storageKey } = await import('../src/services/storage.ts')
    const ticket = storage.get('session:' + storageKey(`vault-session-ticket:${salt}`))
    assert.ok(ticket)
    const resumeTicket = ticket
    if (!resumeTicket) {
      throw new Error('missing resume ticket')
    }
    sessionDb = await openDB('haohanyh-key-vault-session', 1)
    const savedSession = await sessionDb.get('sessions', resumeTicket)
    assert.ok(savedSession?.key)
    assert.equal(savedSession.key.extractable, false)
    assert.doesNotMatch(JSON.stringify(savedSession), /fixture-reload-key/)
    const { browserKeyPreference } = await import('../src/services/settings.ts')
    storage.set(browserKeyPreference, 'true')
    const { bindBrowserKeySession } = await import('../src/services/connections.ts')
    const events = Object.assign(new EventTarget(), {
      setTimeout,
      clearTimeout,
      isSecureContext: true,
      top: undefined as unknown,
    })
    events.top = events
    Object.defineProperties(globalThis, {
      window: { value: events, configurable: true },
      top: { value: events, configurable: true },
    })
    unbind = bindBrowserKeySession()
    events.dispatchEvent(new Event('pagehide'))
    const verify = t.mock.method(credentials, 'get')
    const reloaded: typeof vault = await import(
      new URL('../src/services/keyVault.ts?reload-resume', import.meta.url).href
    )
    const hydrated = new Promise<Record<string, string>>((resolve) => {
      const close = reloaded.shareKeyVault(salt, resolve)
      if (close) {
        t.after(close)
      }
    })
    assert.deepEqual(await hydrated, { demo: 'fixture-reload-key' })
    assert.equal(verify.mock.callCount(), 0)
    assert.equal(reloaded.isKeyVaultUnlocked(), true)
    assert.deepEqual(await reloaded.readKeyVaultRecords(), { demo: 'fixture-reload-key' })
    await reloaded.clearAllKeyVaultSessionResumes()
    assert.equal(reloaded.isKeyVaultUnlocked(), false)
    assert.equal(
      storage.get('session:' + storageKey(`vault-session-ticket:${salt}`)),
      undefined
    )
    assert.equal(await sessionDb.count('sessions'), 0)
  }
)

test(
  'the same vault unlocks waiting and newly opened tabs with one verification',
  {
    timeout: 5000,
  },
  async (t) => {
    storage.clear()
    const keys = { demo: 'fixture-shared-key' }
    const now = Date.now()
    const clock = t.mock.method(Date, 'now', () => now)
    storage.set(vault.vaultPolicyKey, JSON.stringify({ minutes: '5', scope: 'browser' }))
    await enableKeyVault(keys)
    lockKeyVault()
    const get = t.mock.method(credentials, 'get')
    const salt = vault.keyVaultInfo()!.salt
    Object.defineProperties(globalThis, {
      window: { value: globalThis, configurable: true },
      top: { value: globalThis, configurable: true },
    })
    t.after(() => {
      Reflect.deleteProperty(globalThis, 'window')
      Reflect.deleteProperty(globalThis, 'top')
      vault.removeKeyVault()
    })
    const close = vault.shareKeyVault(salt, () => {})!
    t.after(close)

    // Separate module instances keep independent sessions and share only storage and BroadcastChannel.
    const openTab = async (id: string) => {
      const url = new URL('../src/services/keyVault.ts', import.meta.url)
      url.search = id
      const tab: typeof vault = await import(url.href)
      const hydrated = new Promise<Record<string, string>>((resolve) => {
        t.after(tab.shareKeyVault(salt, resolve)!)
      })
      return { tab, hydrated }
    }
    const waiting = await openTab('waiting')
    assert.equal(waiting.tab.isKeyVaultUnlocked(), false)
    assert.equal(get.mock.callCount(), 0)
    await unlockKeyVault()
    assert.deepEqual(await waiting.hydrated, keys)
    // The verified page can close. An already unlocked peer can still help a new tab.
    close()
    lockKeyVault()
    clock.mock.mockImplementation(() => now + 4 * 60_000)
    const late = await openTab('late')
    assert.deepEqual(await late.hydrated, keys)
    assert.equal(late.tab.keyVaultTimeLeft(), 60_000)
    assert.deepEqual(await late.tab.readKeyVaultRecords(), keys)
    assert.equal(get.mock.callCount(), 1)
    assert.doesNotMatch([...storage.values()].join(''), /fixture-shared-key/)

    clock.mock.mockImplementation(() => now + 5 * 60_000)
    assert.equal(late.tab.isKeyVaultUnlocked(), false)
    await assert.rejects(late.tab.readKeyVaultRecords(), /passkey-locked/)
    await assert.rejects(late.tab.saveKeyVaultRecords(keys), /passkey-locked/)
    storage.set(vault.vaultPolicyKey, JSON.stringify({ minutes: '5', scope: 'page' }))
    assert.equal(
      vault.shareKeyVault(salt, () => {}),
      undefined
    )

    vault.removeKeyVault()
    await enableKeyVault({ demo: 'replacement-key' })
    assert.equal(late.tab.isKeyVaultUnlocked(), false)
    await assert.rejects(late.tab.saveKeyVaultRecords(keys), /passkey-locked/)
    assert.deepEqual(await readKeyVaultRecords(), { demo: 'replacement-key' })
  }
)

test('removing a vault invalidates an in-flight passkey request', async () => {
  storage.clear()
  await enableKeyVault({ demo: 'fixture-key' })
  lockKeyVault()
  const unlock = unlockKeyVault()
  vault.removeKeyVault()
  await assert.rejects(unlock, /passkey-/)
  assert.equal(vault.isKeyVaultUnlocked(), false)
  assert.equal(hasKeyVault(), false)
})

test('vault policy changes apply immediately without verification and expiry clears runtime keys', async (t) => {
  const { useSettings, setVaultPolicy, clearLocalSettings } =
    await import('../src/services/settings.ts')
  const { bindBrowserKeySession, setBrowserKeyStorage, updateConnections, unlockBrowserKeys } =
    await import('../src/services/connections.ts')
  const initial = useSettings.getState()
  storage.clear()
  const now = Date.now()
  const clock = t.mock.method(Date, 'now', () => now)
  const events = Object.assign(new EventTarget(), { setTimeout, clearTimeout })
  Object.defineProperty(globalThis, 'window', { value: events, configurable: true })
  const unbind = bindBrowserKeySession()
  t.after(() => {
    unbind()
    Reflect.deleteProperty(globalThis, 'window')
    vault.removeKeyVault()
    useSettings.setState(initial, true)
    storage.clear()
  })
  const provider: Connection = {
    id: 'custom',
    name: 'Demo',
    baseUrl: 'https://api.example.test/v1',
    key: 'fixture-secret',
    protocol: 'openai',
    models: ['gpt-5', 'gpt-image-1'],
  }
  const managed = { ...provider, id: 'local', managed: true, key: '@local' }
  updateConnections([provider, managed])
  await setBrowserKeyStorage(true)
  const encrypted = storage.get(vault.vaultStorageKey)
  const verify = t.mock.method(credentials, 'get')
  assert.deepEqual(vault.readVaultPolicy(), { minutes: '0', scope: 'browser' })
  setVaultPolicy({ minutes: '30', scope: 'page' })
  clock.mock.mockImplementation(() => now + 10 * 60_000)
  assert.equal(vault.keyVaultTimeLeft(), 20 * 60_000)
  assert.equal(useSettings.getState().apiKey, provider.key)
  assert.equal(useSettings.getState().imageKey, provider.key)
  setVaultPolicy({ minutes: '5' })
  const locked = useSettings.getState()
  assert.deepEqual(locked.lockedKeyIds, new Set(['custom']))
  assert.equal(locked.apiKey, '')
  assert.equal(locked.imageKey, '')
  assert.equal(locked.connections[0].key, '')
  assert.equal(locked.connections[1].key, '@local')
  assert.equal(updateConnections([provider, managed]), false)
  setVaultPolicy({ minutes: '15' })
  assert.equal(vault.isKeyVaultUnlocked(), false)
  assert.deepEqual(vault.readVaultPolicy(), { minutes: '15', scope: 'page' })
  assert.equal(storage.get(vault.vaultStorageKey), encrypted)
  assert.equal(verify.mock.callCount(), 0)
  const { fetchProvider } = await import('../src/services/api/transport.ts')
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: ['gpt-5'] }))
  await unlockBrowserKeys()
  assert.equal(useSettings.getState().apiKey, provider.key)
  clock.mock.mockImplementation(() => now + 25 * 60_000)
  const calls = fetch.mock.callCount()
  await assert.rejects(fetchProvider(provider.baseUrl, '/models', {}), /passkey/)
  assert.equal(fetch.mock.callCount(), calls)
  events.dispatchEvent(new Event('focus'))
  assert.equal(useSettings.getState().apiKey, '')
  assert.ok(useSettings.getState().lockedKeyIds)
  await unlockBrowserKeys()
  events.dispatchEvent(new Event('pagehide'))
  events.dispatchEvent(new Event('pageshow'))
  assert.equal(useSettings.getState().apiKey, '')
  assert.ok(useSettings.getState().lockedKeyIds)
  assert.equal(storage.get(vault.vaultStorageKey), encrypted)
  await clearLocalSettings()
  assert.equal(storage.has(vault.vaultPolicyKey), false)
})

test('unlock checks only restored keys and keeps the saved model tests and selection', async (t) => {
  const { useSettings } = await import('../src/services/settings.ts')
  const { initConnections, unlockBrowserKeys, updateConnections, setBrowserKeyStorage } =
    await import('../src/services/connections.ts')
  const initial = useSettings.getState()
  storage.clear()
  t.after(() => {
    vault.removeKeyVault()
    useSettings.setState(initial, true)
    storage.clear()
  })
  const checks: ModelCheck[] = [
    { id: 'a', protocol: 'openai', status: 'unavailable', httpStatus: 404, time: 10 },
    { id: 'a', protocol: 'responses', status: 'ok', time: 11 },
    { id: 'b', protocol: 'openai', status: 'limited', httpStatus: 429, time: 12 },
  ]
  const provider: Connection = {
    id: 'one',
    name: 'Demo',
    baseUrl: 'https://api.example.test/v1',
    key: 'fixture-one',
    protocol: 'openai',
    models: ['a', 'b'],
    enabledModels: ['a'],
    checks,
  }
  updateConnections([
    provider,
    { ...provider, id: 'two', key: 'fixture-two' },
    { ...provider, id: 'missing', key: '' },
  ])
  await setBrowserKeyStorage(true)
  lockKeyVault()
  useSettings.setState({ ...initial, saveKeysInBrowser: true }, true)
  const calls: string[] = []
  const pending = Promise.withResolvers<Response>()
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url === '/_hm/profiles') {
      return Response.json([])
    }
    const auth = new Headers(init.headers).get('authorization')
    calls.push([init.method ?? 'GET', url, auth].join(' '))
    return auth === 'Bearer fixture-one'
      ? pending.promise
      : Response.json({ error: { message: 'Denied fixture-two' } }, { status: 401 })
  })
  await initConnections()
  assert.equal(useSettings.getState().apiKey, '')
  assert.deepEqual(useSettings.getState().lockedKeyIds, new Set(['one', 'two']))
  assert.deepEqual(calls, [])
  await unlockBrowserKeys()
  assert.equal(useSettings.getState().lockedKeyIds, undefined)
  assert.equal(useSettings.getState().apiKey, 'fixture-one')
  assert.equal(useSettings.getState().chatProtocol, 'responses')
  assert.ok(useSettings.getState().connections[0].unlockProbe)
  assert.deepEqual(useSettings.getState().connections[0].checks, checks)
  pending.resolve(Response.json({ data: ['other-model'] }))
  await new Promise<void>((resolve) => setImmediate(resolve))
  // Re-verifying an already open vault for export must not issue more requests.
  await unlockBrowserKeys()
  assert.deepEqual(calls, [
    'GET https://api.example.test/v1/models Bearer fixture-one',
    'GET https://api.example.test/v1/models Bearer fixture-two',
  ])
  const [one, two, missing] = useSettings.getState().connections
  assert.equal(one.status, 'ok')
  assert.equal(one.unlockProbe, undefined)
  assert.deepEqual(one.models, provider.models)
  assert.deepEqual(one.enabledModels, ['a'])
  assert.deepEqual(one.checks, checks)
  assert.equal(two.status, 'invalid')
  assert.equal(two.error, 'Denied ***')
  assert.deepEqual(two.checks, checks)
  assert.equal(missing.status, 'unconfigured')
  const saved = JSON.parse(storage.get('haohanyh-harness:connections')!)
  assert.deepEqual(saved.custom[0].checks, checks)
  assert.deepEqual(saved.custom[2].checks, checks)
  assert.doesNotMatch([...storage.values()].join(''), /fixture-one|fixture-two|unlockProbe/)
})
