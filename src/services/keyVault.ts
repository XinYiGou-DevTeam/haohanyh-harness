import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import {
  getStorageArea,
  readStorage,
  removeStorageKey,
  storageKey,
  writeStorage,
} from './storage.js'
import { translateMessageFor } from '../i18n/messages.js'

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

type StoredVaultSession = { salt: string; ticket: string; unlockedAt: number; key: CryptoKey }
interface VaultSessionDB extends DBSchema {
  sessions: { key: string; value: StoredVaultSession }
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
let pendingVaultSetup:
  | { salt: Uint8Array; vaultKey: Uint8Array; registration: { id: string; prf?: ArrayBuffer }; keys: Record<string, string> }
  | undefined
let lockVersion = 0
let channel: BroadcastChannel | undefined
let recordWriteQueue: Promise<void> = Promise.resolve()
let sessionDbPromise: Promise<IDBPDatabase<VaultSessionDB>> | undefined
let sessionStoreQueue: Promise<void> = Promise.resolve()

const sessionTicketKey = (salt: string) => storageKey(`vault-session-ticket:${salt}`)
const getSessionDB = () =>
  (sessionDbPromise ??= openDB<VaultSessionDB>('haohanyh-key-vault-session', 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('sessions')) {
        db.createObjectStore('sessions', { keyPath: 'ticket' })
      }
    },
  }).catch((error: unknown) => {
    sessionDbPromise = undefined
    throw error
  }))

function enqueueSessionStore(operation: () => Promise<void>) {
  const result = sessionStoreQueue.then(operation)
  sessionStoreQueue = result.catch(() => {})
  return result
}

function readSessionTicket(salt: string) {
  try {
    return getStorageArea('session')?.getItem(sessionTicketKey(salt)) ?? undefined
  } catch {
    return undefined
  }
}

function writeSessionTicket(salt: string, ticket: string) {
  try {
    const area = getStorageArea('session')
    if (!area) {
      return false
    }
    area.setItem(sessionTicketKey(salt), ticket)
    return area.getItem(sessionTicketKey(salt)) === ticket
  } catch {
    return false
  }
}

function removeSessionTicket(salt: string, ticket?: string) {
  try {
    const area = getStorageArea('session')
    const key = sessionTicketKey(salt)
    if (area && (!ticket || area.getItem(key) === ticket)) {
      area.removeItem(key)
    }
  } catch {
    // Session storage is optional.
  }
}

async function persistSession() {
  const current = session
  const version = lockVersion
  if (!current || readVaultPolicy().scope !== 'browser' || !isKeyVaultUnlocked()) {
    return
  }
  const ticket =
    readSessionTicket(current.salt) ?? encodeBase64Url(crypto.getRandomValues(new Uint8Array(24)))
  try {
    await enqueueSessionStore(async () => {
      const db = await getSessionDB()
      await db.put('sessions', {
        salt: current.salt,
        ticket,
        unlockedAt: current.unlockedAt,
        key: current.key,
      })
      if (version !== lockVersion || session !== current || readVaultPolicy().scope !== 'browser') {
        await db.delete('sessions', ticket)
        removeSessionTicket(current.salt, ticket)
        return
      }
      if (!writeSessionTicket(current.salt, ticket)) {
        await db.delete('sessions', ticket)
        return
      }
    }).catch(() => {})
  } catch {
    // Persistence is optional. The in-memory session remains usable.
  }
}

function clearSavedSession(salt: string, allTabs = false) {
  const ticket = readSessionTicket(salt)
  removeSessionTicket(salt, ticket)
  return enqueueSessionStore(async () => {
    const db = await getSessionDB()
    if (ticket) {
      const saved = await db.get('sessions', ticket)
      if (saved?.salt === salt) {
        await db.delete('sessions', ticket)
      }
    }
    if (allTabs) {
      const saved = await db.getAll('sessions')
      await Promise.all(
        saved
          .filter((entry) => entry.salt === salt)
          .map((entry) => db.delete('sessions', entry.ticket))
      )
    }
  }).catch(() => {})
}

async function restoreSavedSession(
  salt: string,
  hydrate: (records: Record<string, string>) => void
) {
  if (readVaultPolicy().scope !== 'browser' || session) {
    return
  }
  const ticket = readSessionTicket(salt)
  if (!ticket) {
    return
  }
  const version = lockVersion
  try {
    const saved = await (await getSessionDB()).get('sessions', ticket)
    const vault = readVault()
    if (
      !saved ||
      saved.ticket !== ticket ||
      saved.salt !== salt ||
      !isValidVaultKey(saved.key) ||
      !Number.isSafeInteger(saved.unlockedAt) ||
      remainingTime(saved.unlockedAt, readVaultPolicy()) === 0 ||
      !vault ||
      vault.salt !== salt ||
      vault.rpId !== currentRpId()
    ) {
      removeSessionTicket(salt, ticket)
      if (saved) {
        await (await getSessionDB()).delete('sessions', ticket)
      }
      return
    }
    const records = await decryptRecords(vault, saved.key)
    assertCurrent(vault, version)
    if (session || readSessionTicket(salt) !== ticket || readVaultPolicy().scope !== 'browser') {
      return
    }
    session = { salt, key: saved.key, unlockedAt: saved.unlockedAt }
    hydrate(records)
    sendSession()
  } catch {
    removeSessionTicket(salt, ticket)
    void clearSavedSession(salt)
  }
}

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()
const bufferSource = (bytes: Uint8Array) => bytes.slice().buffer as ArrayBuffer

function isValidVaultKey(value: unknown): value is CryptoKey {
  return (
    typeof CryptoKey !== 'undefined' &&
    value instanceof CryptoKey &&
    !value.extractable &&
    value.algorithm.name === 'AES-GCM' &&
    value.usages.includes('encrypt') &&
    value.usages.includes('decrypt')
  )
}

type WebAuthnOperation =
  | 'registration'
  | 'registration-fallback'
  | 'registration-minimal'
  | 'registration-rsa'
  | 'verification'
type NormalizedWebAuthnError = Error & { operation?: WebAuthnOperation }

function withWebAuthnOperation(error: Error, operation: WebAuthnOperation) {
  return Object.assign(error, { operation }) as NormalizedWebAuthnError
}

function normalizeWebAuthnError(error: unknown, operation: WebAuthnOperation) {
  if (!(error instanceof Error)) {
    return error
  }
  if (error.name === 'SecurityError') {
    return error
  }
  // WebAuthn uses NotAllowedError for user cancellation and policy denial.
  // Android Credential Manager provider failures are reported as NotReadableError.
  if (error.name === 'NotAllowedError') {
    return /cancel|abort|tim(?:e|ed? out)|deadline/i.test(error.message)
      ? withWebAuthnOperation(new Error('passkey-cancelled', { cause: error }), operation)
      : withWebAuthnOperation(new Error('passkey-browser-denied', { cause: error }), operation)
  }
  if (error.name === 'NotReadableError') {
    return withWebAuthnOperation(
      new Error('passkey-provider-unavailable', { cause: error }),
      operation
    )
  }
  return withWebAuthnOperation(new Error('passkey-browser-error', { cause: error }), operation)
}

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
  let credential: PublicKeyCredential | null
  try {
    credential = (await navigator.credentials.get(options)) as PublicKeyCredential | null
  } catch (error) {
    throw normalizeWebAuthnError(error, 'verification')
  }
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
  const user = {
    id: crypto.getRandomValues(new Uint8Array(16)),
    name: 'haohanyh-harness-api-key-vault',
    displayName: 'Haohanyh Harness API key vault',
  }
  const create = (variant: 'prf' | 'standard' | 'minimal' | 'rsa') => {
    const publicKey = {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp:
        variant === 'minimal' || variant === 'rsa'
          ? { name: 'Haohanyh AI' }
          : { id: currentRpId(), name: 'Haohanyh AI' },
      user,
      pubKeyCredParams:
        variant === 'minimal'
          ? [{ type: 'public-key' as const, alg: -7 }]
          : variant === 'rsa'
            ? [{ type: 'public-key' as const, alg: -257 }]
            : [
              { type: 'public-key' as const, alg: -7 },
              { type: 'public-key' as const, alg: -257 },
            ],
      ...(variant === 'minimal' || variant === 'rsa' ? {} : { timeout: 120000 }),
      ...(variant === 'minimal' || variant === 'rsa'
        ? {}
        : {
            authenticatorSelection: {
              residentKey: 'preferred' as const,
              userVerification: 'required' as const,
            },
          }),
      ...(variant === 'prf'
        ? { extensions: { prf: { eval: { first: bufferSource(salt) } } } }
        : {}),
    }
    return navigator.credentials.create({ publicKey } as unknown as CredentialCreationOptions) as
      Promise<PublicKeyCredential | null>
  }
  let credential: PublicKeyCredential | null
  try {
    credential = await create('prf')
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'NotSupportedError') {
      throw normalizeWebAuthnError(error, 'registration')
    }
    // Some mobile browsers reject PRF during registration but support PRF
    // evaluation during a later assertion. Register first, then require the
    // separate assertion before storing any vault data.
    try {
      credential = await create('standard')
    } catch (fallbackError) {
      if (!(fallbackError instanceof Error) || fallbackError.name !== 'NotSupportedError') {
        throw normalizeWebAuthnError(fallbackError, 'registration-fallback')
      }
      try {
        credential = await create('minimal')
      } catch (minimalError) {
        if (!(minimalError instanceof Error) || minimalError.name !== 'NotSupportedError') {
          throw normalizeWebAuthnError(minimalError, 'registration-minimal')
        }
        try {
          credential = await create('rsa')
        } catch (rsaError) {
          throw normalizeWebAuthnError(rsaError, 'registration-rsa')
        }
      }
    }
  }
  if (!credential) {
    throw new Error('passkey-cancelled')
  }
  const results = credential.getClientExtensionResults() as ClientExtensionResults
  const first = results.prf?.enabled ? results.prf.results?.first : undefined
  return {
    id: encodeBase64Url(new Uint8Array(credential.rawId)),
    ...(first && first.byteLength >= 16 ? { prf: first } : {}),
  }
}

async function makeCredentialRecord(
  credentialId: string,
  salt: Uint8Array,
  vaultKey: Uint8Array,
  registrationPrf?: ArrayBuffer
) {
  const prf = registrationPrf ?? (await requestPrf(credentialId, salt))
  const wrappingKey = await deriveWrappingKey(prf, salt)
  new Uint8Array(prf).fill(0)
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

export function lockKeyVault(preserveSessionResume = false, clearAllTabs = false) {
  const previous = session
  lockVersion++
  session = undefined
  if (
    previous &&
    (!preserveSessionResume || readVaultPolicy().scope !== 'browser' || clearAllTabs)
  ) {
    void clearSavedSession(previous.salt, clearAllTabs)
  }
}

export async function completePendingVaultSetup() {
  const pending = pendingVaultSetup
  if (!pending) {
    throw new Error('passkey-registration-pending')
  }
  const credential = await makeCredentialRecord(
    pending.registration.id,
    pending.salt,
    pending.vaultKey
  )
  const key = await importVaultKey(pending.vaultKey)
  const encodedSalt = encodeBase64(pending.salt)
  const vault: Vault = {
    version: vaultVersion,
    rpId: currentRpId(),
    salt: encodedSalt,
    credentials: [credential],
    ...(await encryptRecords(pending.keys, key)),
  }
  if (pendingVaultSetup !== pending || hasKeyVault()) {
    throw new Error('passkey-locked')
  }
  writeVault(vault)
  pending.vaultKey.fill(0)
  pending.salt.fill(0)
  if (pending.registration.prf) {
    new Uint8Array(pending.registration.prf).fill(0)
  }
  pendingVaultSetup = undefined
  session = { salt: vault.salt, key, unlockedAt: Date.now() }
  await persistSession()
}

export function hasPendingVaultSetup() {
  return pendingVaultSetup !== undefined
}

export function clearKeyVaultSessionResumeFor(salt: string) {
  void clearSavedSession(salt, true)
}

export async function clearAllKeyVaultSessionResumes() {
  lockKeyVault(false, true)
  try {
    await enqueueSessionStore(async () => {
      const db = await getSessionDB()
      await db.clear('sessions')
    })
  } catch {
    // Session storage is optional.
  }
  try {
    const area = getStorageArea('session')
    if (!area) {
      return
    }
    const keys = Array.from({ length: area.length }, (_, index) => area.key(index))
    for (const key of keys) {
      if (key?.startsWith(storageKey('vault-session-ticket:'))) {
        area.removeItem(key)
      }
    }
  } catch {
    // Session storage is optional.
  }
}

// Broadcast only non-extractable session keys, never the page-scoped resume
// ticket, PRF bytes, or decrypted connection records.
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
  if (readVaultPolicy().scope === 'page') {
    void clearSavedSession(salt, true)
    return
  }
  if (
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
        void persistSession()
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
    void restoreSavedSession(salt, hydrate)
  }
  return () => {
    peer.close()
    if (channel === peer) {
      channel = undefined
    }
  }
}

export async function enableKeyVault(keys: Record<string, string>) {
  if (pendingVaultSetup) {
    throw new Error('passkey-registration-pending')
  }
  if (hasKeyVault()) {
    await unlockKeyVault()
    await saveKeyVaultRecords(keys)
    return
  }
  const salt = crypto.getRandomValues(new Uint8Array(32))
  const vaultKey = crypto.getRandomValues(new Uint8Array(32))
  const registration = await registerPasskey(salt)
  if (!registration.prf) {
    pendingVaultSetup = { salt, vaultKey, registration, keys: { ...keys } }
    throw new Error('passkey-registration-pending')
  }
  const credential = await makeCredentialRecord(registration.id, salt, vaultKey, registration.prf)
  const key = await importVaultKey(vaultKey)
  const encodedSalt = encodeBase64(salt)
  vaultKey.fill(0)
  salt.fill(0)
  if (registration.prf) {
    new Uint8Array(registration.prf).fill(0)
  }
  const vault: Vault = {
    version: vaultVersion,
    rpId: currentRpId(),
    salt: encodedSalt,
    credentials: [credential],
    ...(await encryptRecords(keys, key)),
  }
  if (hasKeyVault()) {
    throw new Error('passkey-locked')
  }
  writeVault(vault)
  session = { salt: vault.salt, key, unlockedAt: Date.now() }
  await persistSession()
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
      new Uint8Array(prf).fill(0)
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
        await persistSession()
        sendSession()
        return records
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('passkey-provider-unavailable')) {
        throw error
      }
      if (error instanceof Error && error.message === 'passkey-browser-error') {
        throw error
      }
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
    [
      'passkey-prf-unsupported',
      'passkey-cancelled',
      'passkey-provider-unavailable',
      'passkey-browser-denied',
      'passkey-browser-error',
    ].includes(lastFailure.message)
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
  if (pendingVaultSetup) {
    pendingVaultSetup.vaultKey.fill(0)
    pendingVaultSetup.salt.fill(0)
    pendingVaultSetup = undefined
  }
  const salt = readVault()?.salt
  lockKeyVault()
  if (salt) {
    void clearSavedSession(salt, true)
  }
  removeStorageKey(vaultStorageKey)
}

export function keyVaultErrorMessage(error: unknown, language: 'zh-CN' | 'en-US') {
  const t = (
    key: Parameters<typeof translateMessageFor>[1],
    params?: Record<string, string | number>
  ) => translateMessageFor(language, key, params)
  if (
    error instanceof Error &&
    error.name === 'SecurityError' &&
    ['127.0.0.1', '[::1]'].includes(location.hostname)
  ) {
    const host = location.port ? 'localhost:' + location.port : 'localhost'
    return t('uiErrorPasskeyLoopback', { host })
  }
  const code = error instanceof Error ? error.message : ''
  const nativeError =
    error instanceof Error && error.cause instanceof Error ? error.cause : error
  const nativeName = nativeError instanceof Error ? nativeError.name : 'Error'
  const nativeMessage = nativeError instanceof Error ? nativeError.message : String(nativeError)
  const operation = (error as NormalizedWebAuthnError | null)?.operation
  const stage =
    operation === 'registration'
      ? t('uiPasskeyStageRegistration')
      : operation === 'registration-fallback'
        ? t('uiPasskeyStageRegistrationFallback')
        : operation === 'registration-minimal'
          ? t('uiPasskeyStageRegistrationMinimal')
          : operation === 'registration-rsa'
            ? t('uiPasskeyStageRegistrationRsa')
            : operation === 'verification'
              ? t('uiPasskeyStageVerification')
              : ''
  if (
    code === 'passkey-provider-unavailable' ||
    code === 'passkey-browser-denied'
  ) {
    return t('uiErrorPasskeyProviderUnavailable', {
      stage,
      name: nativeName,
      message: nativeMessage,
    })
  }
  if (code === 'passkey-browser-error') {
    return t('uiErrorPasskeyBrowser', { stage, name: nativeName, message: nativeMessage })
  }
  return code === 'passkey-secure-context'
    ? t('uiErrorPasskeySecureContext')
    : code === 'passkey-origin-changed'
      ? t('uiErrorPasskeyOriginChanged')
      : code === 'passkey-unsupported'
        ? t('uiErrorPasskeyUnsupported')
        : code === 'passkey-prf-unsupported'
          ? t('uiErrorPasskeyPrfUnsupported')
          : code === 'passkey-cancelled'
            ? t('uiErrorPasskeyCancelled')
            : code === 'passkey-registration-pending'
              ? t('uiErrorPasskeyRegistrationPending')
            : code === 'passkey-locked'
              ? t('uiErrorPasskeyLocked')
              : t('uiErrorPasskeyFailed')
}
