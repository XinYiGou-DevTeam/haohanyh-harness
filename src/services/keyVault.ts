import { readStorage, removeStorageKey, storageKey, writeStorage } from './storage.js'

/**
 * Local API-key vault.
 *
 * WebAuthn credentials are not exportable secrets. When the browser supports
 * the WebAuthn PRF extension, the authenticator derives a stable secret for
 * this vault. That secret wraps a random vault key. API keys are encrypted by
 * the vault key and can therefore be decrypted in memory for an explicit
 * export to another application.
 */

export const vaultStorageKey = storageKey('key-vault-v2')
export const vaultPolicyKey = storageKey('key-vault-policy')
export const vaultMinutes = ['5', '15', '30', '60', '240', '720', '0'] as const
export type VaultPolicy = {
  minutes: (typeof vaultMinutes)[number]
  scope: 'page' | 'browser'
}

// Preferences never contain a session, key material or an unlock timestamp.
export function readVaultPolicy(): VaultPolicy {
  try {
    const value = JSON.parse(readStorage(vaultPolicyKey) ?? '{}')
    return {
      minutes: vaultMinutes.find((minutes) => minutes === value.minutes) ?? '0',
      scope: value.scope === 'page' ? 'page' : 'browser',
    }
  } catch {
    return { minutes: '0', scope: 'browser' }
  }
}

const vaultVersion = 2
const keyInfo = new TextEncoder().encode('haohanyh-api-key-vault-v2')

type Ciphertext = {
  iv: string
  data: string
}

type CredentialRecord = {
  id: string
  wrapped: Ciphertext
}

type Vault = {
  version: number
  rpId: string
  salt: string
  credentials: CredentialRecord[]
  records: Record<string, Ciphertext>
  // An empty vault has no API key ciphertext to authenticate a peer key against.
  emptyCheck?: Ciphertext
}

type ClientExtensionResults = {
  prf?: {
    enabled?: boolean
    results?: { first?: ArrayBuffer }
  }
}

let session: { salt: string; key: CryptoKey; unlockedAt: number } | undefined
let lockVersion = 0
let channel: BroadcastChannel | undefined
let recordWriteQueue: Promise<void> = Promise.resolve()

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()
const bufferSource = (bytes: Uint8Array) => bytes.slice().buffer as ArrayBuffer

function encodeBase64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 32768) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
  }
  return btoa(binary)
}

function decodeBase64(value: string) {
  const binary = atob(value)
  const result = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    result[i] = binary.charCodeAt(i)
  }
  return result
}

function encodeBase64Url(bytes: Uint8Array) {
  return encodeBase64(bytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function decodeBase64Url(value: string) {
  const padded =
    value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4)
  return decodeBase64(padded)
}

function currentRpId() {
  if (typeof location === 'undefined' || location.protocol === 'file:') {
    throw new Error('passkey-secure-context')
  }
  const hostname = location.hostname
  if (!hostname) {
    throw new Error('passkey-secure-context')
  }
  if (
    typeof isSecureContext !== 'undefined' &&
    !isSecureContext &&
    hostname !== 'localhost' &&
    hostname !== '127.0.0.1' &&
    hostname !== '[::1]'
  ) {
    throw new Error('passkey-secure-context')
  }
  return hostname
}

function assertWebAuthn() {
  currentRpId()
  if (
    typeof navigator === 'undefined' ||
    !navigator.credentials ||
    typeof navigator.credentials.get !== 'function' ||
    typeof navigator.credentials.create !== 'function' ||
    typeof crypto === 'undefined' ||
    !crypto.subtle
  ) {
    throw new Error('passkey-unsupported')
  }
}

function readVault(): Vault | null {
  try {
    const value = readStorage(vaultStorageKey)
    if (!value) {
      return null
    }
    const parsed = JSON.parse(value) as Partial<Vault>
    if (
      parsed.version !== vaultVersion ||
      typeof parsed.rpId !== 'string' ||
      typeof parsed.salt !== 'string' ||
      !Array.isArray(parsed.credentials) ||
      !parsed.records ||
      typeof parsed.records !== 'object'
    ) {
      return null
    }
    return parsed as Vault
  } catch {
    return null
  }
}

function writeVault(vault: Vault) {
  if (!writeStorage(vaultStorageKey, JSON.stringify(vault))) {
    throw new Error('storage-unavailable')
  }
}

async function deriveWrappingKey(prf: ArrayBuffer, salt: Uint8Array) {
  const material = await crypto.subtle.importKey('raw', prf, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: bufferSource(salt), info: bufferSource(keyInfo) },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

async function importVaultKey(raw: Uint8Array) {
  return crypto.subtle.importKey('raw', bufferSource(raw), { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ])
}

async function seal(value: Uint8Array, key: CryptoKey, context: string): Promise<Ciphertext> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: bufferSource(iv),
      additionalData: bufferSource(textEncoder.encode(context)),
    },
    key,
    bufferSource(value)
  )
  return { iv: encodeBase64(iv), data: encodeBase64(new Uint8Array(data)) }
}

async function open(value: Ciphertext, key: CryptoKey, context: string) {
  try {
    const data = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: bufferSource(decodeBase64(value.iv)),
        additionalData: bufferSource(textEncoder.encode(context)),
      },
      key,
      bufferSource(decodeBase64(value.data))
    )
    return new Uint8Array(data)
  } catch {
    return null
  }
}

async function requestPrf(credentialId: string, salt: Uint8Array): Promise<ArrayBuffer> {
  assertWebAuthn()
  const options = {
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rpId: currentRpId(),
      allowCredentials: [{ id: decodeBase64Url(credentialId), type: 'public-key' }],
      userVerification: 'required',
      extensions: { prf: { eval: { first: bufferSource(salt) } } },
    },
  } as unknown as CredentialRequestOptions
  const credential = (await navigator.credentials.get(options)) as PublicKeyCredential | null
  if (!credential) {
    throw new Error('passkey-cancelled')
  }
  const results = credential.getClientExtensionResults() as ClientExtensionResults
  const first = results.prf?.results?.first
  if (!first || first.byteLength < 16) {
    throw new Error('passkey-prf-unsupported')
  }
  return first
}

async function registerPasskey(salt: Uint8Array) {
  assertWebAuthn()
  const options = {
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { id: currentRpId(), name: 'Haohanyh AI' },
      user: {
        id: crypto.getRandomValues(new Uint8Array(16)),
        name: 'haohanyh-harness-api-key-vault',
        displayName: 'Haohanyh Harness API key vault',
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
      timeout: 120000,
      extensions: { prf: { eval: { first: bufferSource(salt) } } },
    },
  } as unknown as CredentialCreationOptions
  const credential = (await navigator.credentials.create(options)) as PublicKeyCredential | null
  if (!credential) {
    throw new Error('passkey-cancelled')
  }
  return encodeBase64Url(new Uint8Array(credential.rawId))
}

async function makeCredentialRecord(credentialId: string, salt: Uint8Array, vaultKey: Uint8Array) {
  const prf = await requestPrf(credentialId, salt)
  const wrappingKey = await deriveWrappingKey(prf, salt)
  return {
    id: credentialId,
    wrapped: await seal(vaultKey, wrappingKey, `credential:${credentialId}:${currentRpId()}`),
  }
}

function assertCurrent(vault: Vault, version: number) {
  const current = readVault()
  if (version !== lockVersion || current?.salt !== vault.salt || current.rpId !== vault.rpId) {
    throw new Error('passkey-locked')
  }
}

export function keyVaultInfo() {
  const vault = readVault()
  return vault && { salt: vault.salt, ids: new Set(Object.keys(vault.records)) }
}

export function hasKeyVault() {
  return readVault() !== null
}

function remainingTime(unlockedAt: number, { minutes }: VaultPolicy) {
  if (!Number.isSafeInteger(unlockedAt)) {
    return 0
  }
  const elapsed = Date.now() - unlockedAt
  if (elapsed < 0) {
    return 0
  }
  return minutes === '0' ? Infinity : Math.max(0, Number(minutes) * 60_000 - elapsed)
}

export function keyVaultTimeLeft() {
  return session ? remainingTime(session.unlockedAt, readVaultPolicy()) : undefined
}

export function isKeyVaultUnlocked() {
  if (!session || keyVaultTimeLeft() === 0) {
    return false
  }
  const vault = readVault()
  return vault?.salt === session.salt && vault.rpId === location.hostname
}

export function isPasskeyVaultAvailable() {
  try {
    assertWebAuthn()
    return true
  } catch {
    return false
  }
}

export function lockKeyVault() {
  lockVersion++
  session = undefined
}

// Structured cloning preserves the non-extractable CryptoKey. Never put the PRF,
// raw key bytes or decrypted connection records on the channel or in storage.
function sendSession() {
  if (session && readVaultPolicy().scope === 'browser' && isKeyVaultUnlocked()) {
    try {
      channel?.postMessage(session)
    } catch {
      // Some browsers cannot clone CryptoKeys. Each tab can still use WebAuthn.
    }
  }
}

export function shareKeyVault(salt: string, hydrate: (records: Record<string, string>) => void) {
  if (
    readVaultPolicy().scope !== 'browser' ||
    typeof window === 'undefined' ||
    window.top !== window ||
    !window.isSecureContext ||
    typeof BroadcastChannel === 'undefined' ||
    typeof CryptoKey === 'undefined'
  ) {
    return
  }
  let peer: BroadcastChannel
  try {
    peer = new BroadcastChannel(storageKey('vault-session:' + salt))
  } catch {
    return
  }
  channel = peer
  peer.onmessage = async ({ data }) => {
    if (channel !== peer) {
      return
    }
    if (data === 'request') {
      sendSession()
      return
    }
    const key = data?.key
    // A new tab inherits the original verification time, never a fresh lifetime.
    const unlockedAt = data?.unlockedAt
    const canReceive = () => {
      const policy = readVaultPolicy()
      return policy.scope === 'browser' && remainingTime(unlockedAt, policy) > 0
    }
    if (
      session ||
      data?.salt !== salt ||
      !canReceive() ||
      !(key instanceof CryptoKey) ||
      key.extractable ||
      key.algorithm.name !== 'AES-GCM' ||
      !key.usages.includes('decrypt') ||
      !key.usages.includes('encrypt')
    ) {
      return
    }
    const vault = readVault()
    if (
      !vault ||
      vault.salt !== salt ||
      vault.rpId !== location.hostname ||
      (!vault.emptyCheck && !Object.keys(vault.records).length)
    ) {
      return
    }
    const version = lockVersion
    try {
      const records = await decryptRecords(vault, key)
      assertCurrent(vault, version)
      if (channel === peer && !session && canReceive()) {
        session = { salt, key, unlockedAt }
        hydrate(records)
      }
    } catch {
      // Ignore stale or unauthenticated replies. Leave the manual prompt available.
    }
  }
  // Tabs can rejoin in either order when switching back to shared access.
  if (session) {
    sendSession()
  } else {
    peer.postMessage('request')
  }
  return () => {
    peer.close()
    if (channel === peer) {
      channel = undefined
    }
  }
}

export async function enableKeyVault(keys: Record<string, string>) {
  if (hasKeyVault()) {
    await unlockKeyVault()
    await saveKeyVaultRecords(keys)
    return
  }
  const salt = crypto.getRandomValues(new Uint8Array(32))
  const vaultKey = crypto.getRandomValues(new Uint8Array(32))
  const credentialId = await registerPasskey(salt)
  const credential = await makeCredentialRecord(credentialId, salt, vaultKey)
  const key = await importVaultKey(vaultKey)
  vaultKey.fill(0)
  const vault: Vault = {
    version: vaultVersion,
    rpId: currentRpId(),
    salt: encodeBase64(salt),
    credentials: [credential],
    ...(await encryptRecords(keys, key)),
  }
  if (hasKeyVault()) {
    throw new Error('passkey-locked')
  }
  writeVault(vault)
  session = { salt: vault.salt, key, unlockedAt: Date.now() }
}

export async function unlockKeyVault() {
  const vault = readVault()
  const version = lockVersion
  if (!vault) {
    throw new Error('passkey-vault-missing')
  }
  if (vault.rpId !== currentRpId()) {
    throw new Error('passkey-origin-changed')
  }
  const salt = decodeBase64(vault.salt)
  let lastFailure: unknown
  for (const credential of vault.credentials) {
    try {
      const prf = await requestPrf(credential.id, salt)
      const wrappingKey = await deriveWrappingKey(prf, salt)
      const raw = await open(
        credential.wrapped,
        wrappingKey,
        `credential:${credential.id}:${vault.rpId}`
      )
      if (raw && raw.length === 32) {
        const key = await importVaultKey(raw)
        raw.fill(0)
        const records = await decryptRecords(vault, key)
        assertCurrent(vault, version)
        session = { salt: vault.salt, key, unlockedAt: Date.now() }
        sendSession()
        return records
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'SecurityError') {
        throw error
      }
      // Try another registered credential when one is available.
      lastFailure =
        error instanceof Error && error.name === 'NotAllowedError'
          ? new Error('passkey-cancelled')
          : error
    }
  }
  if (
    lastFailure instanceof Error &&
    ['passkey-prf-unsupported', 'passkey-cancelled'].includes(lastFailure.message)
  ) {
    throw lastFailure
  }
  throw new Error('passkey-unlock-failed')
}

async function encryptRecords(keys: Record<string, string>, key: CryptoKey) {
  const records: Record<string, Ciphertext> = {}
  for (const [id, value] of Object.entries(keys)) {
    if (value) {
      records[id] = await seal(textEncoder.encode(value), key, `connection:${id}`)
    }
  }
  const emptyCheck = Object.keys(records).length
    ? undefined
    : await seal(new Uint8Array(), key, 'empty')
  return { records, emptyCheck }
}

async function writeKeyVaultRecords(keys: Record<string, string>, version: number) {
  const vault = readVault()
  if (
    !vault ||
    !session ||
    session.salt !== vault.salt ||
    version !== lockVersion ||
    keyVaultTimeLeft() === 0
  ) {
    throw new Error('passkey-locked')
  }
  const encrypted = await encryptRecords(keys, session.key)
  // A different tab may have deleted or replaced this vault during encryption.
  assertCurrent(vault, version)
  writeVault({ ...vault, ...encrypted })
}

export function saveKeyVaultRecords(keys: Record<string, string>) {
  const version = lockVersion
  const write = recordWriteQueue.then(() => writeKeyVaultRecords(keys, version))
  recordWriteQueue = write.catch(() => {})
  return write
}

async function decryptRecords(vault: Vault, key: CryptoKey) {
  const records: Record<string, string> = {}
  if (vault.emptyCheck && !(await open(vault.emptyCheck, key, 'empty'))) {
    throw new Error('passkey-unlock-failed')
  }
  for (const [id, value] of Object.entries(vault.records)) {
    const plain = await open(value, key, `connection:${id}`)
    if (!plain) {
      throw new Error('passkey-unlock-failed')
    }
    records[id] = textDecoder.decode(plain)
  }
  return records
}

export async function readKeyVaultRecords() {
  const vault = readVault()
  if (!vault) {
    return {}
  }
  if (!session || !isKeyVaultUnlocked()) {
    throw new Error('passkey-locked')
  }
  const version = lockVersion
  const records = await decryptRecords(vault, session.key)
  assertCurrent(vault, version)
  if (keyVaultTimeLeft() === 0) {
    throw new Error('passkey-locked')
  }
  return records
}

export function removeKeyVault() {
  lockKeyVault()
  removeStorageKey(vaultStorageKey)
}

export function keyVaultErrorMessage(error: unknown, language: 'zh-CN' | 'en-US') {
  if (
    error instanceof Error &&
    error.name === 'SecurityError' &&
    ['127.0.0.1', '[::1]'].includes(location.hostname)
  ) {
    const host = location.port ? 'localhost:' + location.port : 'localhost'
    return language === 'zh-CN'
      ? `浏览器拒绝在此 IP 地址使用 Passkey。可在 ${host} 开启密钥保存，两个地址的本地数据相互独立。`
      : `The browser blocked passkeys on this IP address. You can set up key storage at ${host}. Each address has separate local data.`
  }
  const code = error instanceof Error ? error.message : ''
  if (language === 'zh-CN') {
    return code === 'passkey-secure-context'
      ? 'Passkey 需要 HTTPS 或 localhost 页面。当前页面无法启用浏览器密钥保存。'
      : code === 'passkey-origin-changed'
        ? '此 Passkey 保险库属于其他网站地址，无法在当前地址解锁。'
        : code === 'passkey-unsupported'
          ? '此浏览器不支持 Passkey 密钥库。请使用支持 WebAuthn 和 PRF 的浏览器。'
          : code === 'passkey-prf-unsupported'
            ? '当前浏览器或 Passkey 不支持安全密钥派生，请改用支持 PRF 的浏览器。'
            : code === 'passkey-cancelled'
              ? 'Passkey 操作已取消。'
              : code === 'passkey-locked'
                ? '请先使用 Passkey 解锁浏览器密钥库。'
                : 'Passkey 解锁失败，请重试或改用当前标签页临时保存。'
  }
  return code === 'passkey-secure-context'
    ? 'Passkeys require HTTPS or localhost. Browser key storage cannot be enabled on this page.'
    : code === 'passkey-origin-changed'
      ? 'This passkey vault belongs to a different site address and cannot be unlocked here.'
      : code === 'passkey-unsupported'
        ? 'This browser cannot create passkey vaults. Use a browser that supports WebAuthn and PRF.'
        : code === 'passkey-prf-unsupported'
          ? 'This browser or passkey does not support secure PRF derivation. Use a browser with PRF support.'
          : code === 'passkey-cancelled'
            ? 'The passkey operation was cancelled.'
            : code === 'passkey-locked'
              ? 'Unlock the browser key vault with your passkey first.'
              : 'Passkey unlock failed. Retry or keep keys temporary in this tab.'
}
