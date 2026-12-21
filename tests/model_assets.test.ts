import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createDecipheriv, pbkdf2Sync } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import type { Connection, ModelCapabilityOverride } from '../src/services/settings.ts'

const storage = new Map<string, string>()
const session = new Map<string, string>()
Object.assign(globalThis, {
  __API_ORIGIN__: 'https://example.test',
  location: { protocol: 'file:' },
  sessionStorage: {
    getItem: (key: string) => session.get(key) ?? null,
    setItem: (key: string, value: string) => session.set(key, value),
  },
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  },
})
const { parseAssets, exportAssets, importAssets } =
  await import('../src/services/modelAssets/index.ts')
const { useSettings, scopedKey, saveProfile } = await import('../src/services/settings.ts')
const { initConnections, choices, updateConnections, portableBase } =
  await import('../src/services/connections.ts')
const initial = useSettings.getState()
beforeEach(() => {
  storage.clear()
  session.clear()
  useSettings.setState(initial, true)
})
const json = (body: unknown) => new Blob([JSON.stringify(body)])
const conn: Connection = {
  id: 'source',
  providerId: 'Demo',
  name: "O'Brien; 北",
  protocol: 'openai',
  baseUrl: 'https://api.example.test/proxy/v1',
  key: "fixture-'only",
  models: ['gpt-5', 'gpt-5-mini', 'custom-image'],
  enabledModels: ['gpt-5', 'custom-image'],
  defaults: { chat: 'gpt-5', image: 'custom-image' },
  modelProtocols: { 'gpt-5': 'responses' },
  aliases: ['custom-image'],
  catalog: [
    {
      id: 'gpt-5',
      name: 'Name',
      protocols: ['openai', 'responses'],
      capabilities: { supportsVision: true, contextWindow: 40000 },
    },
  ],
}
const connections: Connection[] = [
  conn,
  { ...conn, id: 'b', protocol: 'responses', models: ['gpt-5'] },
  {
    ...conn,
    id: 'c',
    protocol: 'anthropic',
    baseUrl: 'https://claude.test/api/v1',
    models: ['claude-fast', 'claude-pro'],
    enabledModels: undefined,
    aliases: undefined,
  },
  {
    ...conn,
    id: 'd',
    protocol: 'gemini',
    baseUrl: 'https://gemini.test/v1beta',
    models: ['gemini-fast', 'gemini-pro'],
    enabledModels: undefined,
    aliases: undefined,
  },
]

test('native backup re-scopes profiles, restores catalog and selections without test results or managed secrets', async () => {
  const managed = {
    ...conn,
    id: 'managed_fixture',
    upstreamBaseUrl: 'https://upstream.test/api/v1',
    managed: true,
    key: '@local',
    baseUrl: '/_hm/managed_fixture/v1',
    revision: 'local-revision',
  }
  updateConnections([conn, managed])
  saveProfile(
    scopedKey(conn, 'gpt-5'),
    {
      supportsTools: true,
      thinkingProtocol: 'openai-effort',
      reasoningEffortMap: { ultra: 'xhigh' },
    },
    { contextBudget: 12345, thinkingLevel: 'high' }
  )
  saveProfile(scopedKey(conn, 'custom-image'), { kind: 'image' }, {})
  const { blob } = await exportAssets(
    'native',
    [
      { ...conn, error: 'private-error', checks: [{ id: 'gpt-5', status: 'ok', time: 1 }] },
      managed,
    ],
    true
  )
  assert.doesNotMatch(await blob.text(), /@local|local-revision|private-error|checks|\/_hm\//)
  storage.clear()
  useSettings.setState(initial, true)
  const { assets } = await parseAssets(blob)
  assert.equal(assets[1].key, '')
  assert.equal(assets[1].baseUrl, managed.upstreamBaseUrl)
  assert.equal(useSettings.getState().connections.length, 0)
  assert.deepEqual(importAssets(assets), { added: 2, merged: 0, saved: true })
  // The settings store reads both profile maps on module load, before initConnections runs.
  useSettings.setState(
    {
      ...initial,
      modelParameters: JSON.parse(storage.get('haohanyh-harness:model-parameters-v1') ?? '{}'),
      modelOverrides: JSON.parse(storage.get('haohanyh-harness:model-overrides') ?? '{}'),
    },
    true
  )
  await initConnections()
  const state = useSettings.getState(),
    c = state.connections[0]
  assert.notEqual(c.id, conn.id)
  for (const key of [
    'key',
    'baseUrl',
    'catalog',
    'protocol',
    'modelProtocols',
    'providerId',
    'models',
    'aliases',
    'enabledModels',
    'defaults',
  ] as const)
    assert.deepEqual(c[key], key === 'key' ? '' : conn[key])
  assert.equal(state.modelParameters[scopedKey(c, 'gpt-5')].contextBudget, 12345)
  assert.equal(state.modelOverrides[scopedKey(c, 'gpt-5')].reasoningEffortMap?.ultra, 'xhigh')
  assert.deepEqual(c.enabledModels, conn.enabledModels)
  assert.deepEqual(c.modelProtocols, conn.modelProtocols)
  assert.deepEqual(choices(c, 'image'), [])
  assert.deepEqual(choices(state.connections[1], 'chat'), [])
})

test('native backup preserves distinct advanced OpenAI effort levels', async () => {
  const manual: ModelCapabilityOverride = {
    thinkingProtocol: 'openai-effort',
    reasoningEffortValues: ['xhigh', 'max', 'ultra'],
    reasoningEffortMap: { xhigh: 'xhigh', max: 'max', ultra: 'ultra' },
  }
  const params = { thinkingLevel: 'xhigh' as const }
  saveProfile(scopedKey(conn, 'gpt-5'), manual, params)
  const { blob } = await exportAssets('native', [conn])
  const { assets } = await parseAssets(blob)
  assert.deepEqual(assets[0].profiles, [{ id: 'gpt-5', manual, params }])
})

test('keys are opt-in for export and stay in the current tab on import', async () => {
  for (const format of ['native', 'cc-switch', 'magpie'] as const) {
    const { blob } = await exportAssets(format, [conn], false, 'password')
    assert.equal((await parseAssets(blob, 'password')).assets[0].key, '')
  }
  importAssets([conn])
  assert.equal(useSettings.getState().apiKey, conn.key)
  assert.ok(![...storage.values()].some((v) => v.includes(conn.key)))
  session.clear()
  // A fresh app instance has no in-memory key when browser-key storage is off.
  useSettings.setState(initial, true)
  await initConnections()
  assert.equal(useSettings.getState().connections[0].key, '')
  assert.deepEqual(useSettings.getState().connections[0].models, conn.models)
})

test('both desktop formats round-trip all four protocols, including nested API paths and quotes', async () => {
  for (const format of ['cc-switch', 'magpie'] as const) {
    const { blob } = await exportAssets(format, connections, true, '🪶 Pass ')
    const out = await parseAssets(blob, '🪶 Pass ')
    assert.equal(out.skipped, 0)
    assert.equal(out.assets.length, 4)
    for (const [i, asset] of out.assets.entries()) {
      const original = connections[i]
      for (const k of ['name', 'baseUrl', 'key', 'protocol'] as const)
        assert.equal(asset[k], original[k])
      const enabled = asset.enabledModels ?? asset.models
      assert.deepEqual(enabled, original.enabledModels ?? original.models)
    }
    if (format === 'cc-switch') {
      const sql = await blob.text()
      assert.ok(sql.startsWith('-- CC Switch SQLite 导出\n'))
      const db = new DatabaseSync(':memory:')
      try {
        db.exec(sql)
        for (const table of [
          'providers',
          'provider_endpoints',
          'settings',
          'prompts',
          'skills',
          'skill_repos',
          'mcp_servers',
        ])
          db.prepare('SELECT * FROM ' + table).all()
        const rows = db.prepare('SELECT * FROM providers ORDER BY sort_index').all()
        assert.deepEqual(
          rows.map((r) => r.app_type),
          ['codex', 'codex', 'claude', 'gemini']
        )
        assert.equal(JSON.parse(String(rows[0].meta)).apiFormat, 'openai_chat')
        assert.equal(JSON.parse(String(rows[0].settings_config)).auth.OPENAI_API_KEY, conn.key)
        assert.ok(rows.every((r) => r.is_current === 0))
      } finally {
        db.close()
      }
    }
  }
})

test('reads CC Switch batches and legacy columns, ignores unrelated SQL and resolves active TOML only', async () => {
  const quote = (v: unknown) => "'" + JSON.stringify(v).replaceAll("'", "''") + "'"
  const claude = quote({
    env: {
      ANTHROPIC_AUTH_TOKEN: 'fixture',
      ANTHROPIC_BASE_URL: 'https://example.test/anthropic',
      ANTHROPIC_MODEL: 'foo[1m]',
      ANTHROPIC_DEFAULT_OPUS_MODEL: 'opus',
    },
  })
  const toml =
    'model_provider = "right"\nmodel = "chat;one"\n[model_providers.unused]\nbase_url="https://unused.invalid"\n[model_providers.right]\nbase_url="https://right.test/v1"\nwire_api="chat"'
  const codex = quote({
    auth: { OPENAI_API_KEY: 'fixture2' },
    config: toml,
    modelCatalog: [{ model: 'chat;one', contextWindow: 8192 }, { model: 'extra' }],
  })
  const unrelated = quote({
    config: '[model_providers.unused]\nbase_url="https://unused.invalid"',
    auth: { OPENAI_API_KEY: 'not-active' },
  })
  const opencode = quote({
    npm: '@ai-sdk/openai-compatible',
    options: { baseURL: 'https://open.test', apiKey: '{env:TEST}' },
    models: { foo: { name: 'Foo' } },
  })
  const sql = [
    '\uFEFF-- CC Switch SQLite 导出',
    'BEGIN TRANSACTION;',
    "INSERT INTO prompts (content) VALUES ('note;\nINSERT INTO providers (dummy) VALUES (1);');",
    'INSERT INTO "providers" ("name", "app_type", "settings_config", "meta") VALUES',
    "('O''Brien; 中国','claude'," +
      claude +
      ",NULL),('Codex','codex'," +
      codex +
      ",'{}'),('skip','codex'," +
      unrelated +
      ',NULL);',
    "INSERT INTO providers (app_type,name,settings_config) VALUES ('opencode','Open'," +
      opencode +
      ');',
    'COMMIT;',
  ].join('\n')
  const { assets, skipped } = await parseAssets(new Blob([sql]))
  assert.equal(skipped, 1)
  assert.equal(assets[0].name, "O'Brien; 中国")
  assert.deepEqual(assets[0].models, ['foo', 'opus'])
  assert.equal(assets[0].baseUrl, 'https://example.test/anthropic/v1')
  assert.equal(assets[1].baseUrl, 'https://right.test/v1')
  assert.deepEqual(assets[1].models, ['chat;one', 'extra'])
  assert.equal(assets[1].catalog?.[0].capabilities?.contextWindow, 8192)
  assert.equal(assets[2].key, '')
  assert.deepEqual(assets[2].models, ['foo'])
  await assert.rejects(parseAssets(new Blob([sql.replace('COMMIT;', '')])))
  await assert.rejects(parseAssets(new Blob([sql.replace(claude, 'some_function()')])))
  assert.equal(storage.size, 0)
})

test('Magpie seals with the Go backup AAD, AES-GCM and PBKDF2 and rejects altered inputs', async () => {
  const pass = ' test 鸟 '
  const { blob } = await exportAssets('magpie', [conn], true, pass)
  const e = JSON.parse(await blob.text())
  assert.equal(e.format, 'magpie-backup')
  assert.equal(e.iterations, 600000)
  assert.equal(e.kdf, 'pbkdf2-sha256')
  assert.equal(e.version, 1)
  const salt = Buffer.from(e.salt, 'base64'),
    data = Buffer.from(e.data, 'base64')
  const key = pbkdf2Sync(pass, salt, 600000, 32, 'sha256')
  const reader = createDecipheriv('aes-256-gcm', key, Buffer.from(e.nonce, 'base64'))
  reader.setAAD(Buffer.from('magpie-backup/1/pbkdf2-sha256/600000/' + salt.toString('hex')))
  reader.setAuthTag(data.subarray(-16))
  const bundle = JSON.parse(
    Buffer.concat([reader.update(data.subarray(0, -16)), reader.final()]).toString()
  )
  assert.equal(bundle.version, 1)
  assert.equal(bundle.providers[0].chat, conn.baseUrl)
  assert.equal(bundle.providers[0].key, conn.key)
  assert.equal(bundle.settings, undefined)
  await assert.rejects(parseAssets(blob), /password/)
  await assert.rejects(parseAssets(blob, 'wrong'))
  await assert.rejects(parseAssets(json({ ...e, version: 2 }), pass))
  await assert.rejects(parseAssets(json({ ...e, iterations: 10_000_001 }), pass))
  assert.equal(storage.size, 0)
})

test('SQL import handles long unrelated statements and provider strings without executing input', async () => {
  const quote = (text: string) => "'" + text.replaceAll("'", "''") + "'"
  const config = JSON.stringify({
    env: { ANTHROPIC_BASE_URL: 'https://sql.test/api', ANTHROPIC_API_KEY: 'sql-fixture' },
    notes: "text; 'INSERT INTO providers'\n".repeat(100000),
  })
  const sql = [
    '-- CC Switch SQLite 导出',
    'BEGIN TRANSACTION;',
    'INSERT INTO prompts (content) VALUES (' + quote('irrelevant;\n'.repeat(500000)) + ');',
    '/* ignore; INSERT INTO providers (wrong) VALUES (1); */',
    'INSERT INTO [providers] (`app_type`, "name", settings_config) VALUES',
    "('claude', 'Large ''provider''', " + quote(config) + ');',
    "INSERT INTO providers (app_type,name,settings_config) VALUES ('claude', CAST(X'486578' AS TEXT), " +
      quote(config) +
      ');',
    'COMMIT;',
  ].join('\n')
  const { assets, skipped } = await parseAssets(new Blob([sql]))
  assert.equal(skipped, 0)
  assert.deepEqual(
    assets.map((a) => a.name),
    ["Large 'provider'", 'Hex']
  )
  assert.equal(assets[0].baseUrl, 'https://sql.test/api/v1')
  assert.equal(assets[0].key, 'sql-fixture')
  assert.equal(storage.size, 0)
  assert.equal(session.size, 0)
  await assert.rejects(parseAssets(new Blob([sql.replace("X'486578'", "X'48657'")])))
  await assert.rejects(parseAssets(new Blob([sql + '/* unfinished'])))
})

test('managed exports require a public URL and preserve protocol and declared catalog capabilities', async () => {
  const missing = { ...conn, managed: true, key: '@local', baseUrl: '/_hm/private/v1' }
  assert.equal(portableBase(missing), '')
  assert.equal(portableBase({ ...missing, upstreamBaseUrl: 'https://upstream.test/?key=x' }), '')
  await assert.rejects(exportAssets('native', [missing], true))
  const managed = {
    ...missing,
    upstreamBaseUrl: 'https://upstream.test/v1',
    visionModels: ['gpt-5-mini'],
  }
  const { blob } = await exportAssets('native', [managed], true)
  const { assets } = await parseAssets(blob)
  assert.equal(
    assets[0].catalog?.find((m) => m.id === 'gpt-5-mini')?.capabilities?.supportsVision,
    true
  )
  assert.equal(assets[0].key, '')
  for (const protocol of ['anthropic', 'responses', 'gemini'] as const) {
    const { blob } = await exportAssets('native', [{ ...managed, protocol }], true)
    const { assets } = await parseAssets(blob)
    assert.equal(assets[0].protocol, protocol)
    assert.equal(
      assets[0].catalog?.find((m) => m.id === 'gpt-5-mini'),
      undefined
    )
  }
})

test('import reports unavailable connection storage and retains the connection in memory', () => {
  const write = localStorage.setItem
  localStorage.setItem = () => {
    throw new Error('quota')
  }
  try {
    assert.deepEqual(importAssets([conn]), { added: 1, merged: 0, saved: false })
    assert.equal(useSettings.getState().connections[0].key, conn.key)
    assert.equal(useSettings.getState().connectionStorageError, 'local')
    assert.ok(![...storage.values()].some((v) => v.includes(conn.key)))
  } finally {
    localStorage.setItem = write
  }
})

test('Magpie accounts honor protocol, key scope, disabled keys, and model filters', async () => {
  const id = createHash('sha256').update('onlychat').digest('hex').slice(0, 10)
  const { assets, skipped } = await parseAssets(
    json({
      providers: [
        {
          name: 'One',
          id: 'one',
          key: 'onlychat',
          keyProtocol: 'chat',
          keys: [
            { key: 'onlygoogle', protocol: 'gemini' },
            { key: 'off', off: true },
          ],
          chat: 'https://example.test/v1',
          gemini: 'https://google.test/v1beta',
          models: ['a', 'b'],
          pickedFrom: ['a', 'b', 'c'],
          contexts: { a: 999 },
          accountModels: { [id]: ['b'] },
        },
      ],
      settings: { modelNames: { 'one/b': 'Custom label' } },
    })
  )
  assert.equal(skipped, 1)
  assert.deepEqual(
    assets.map((a) => [a.protocol, a.key, a.enabledModels]),
    [
      ['openai', 'onlychat', ['b']],
      ['gemini', 'onlygoogle', ['a', 'b']],
    ]
  )
  assert.equal(assets[0].catalog?.[0].capabilities?.contextWindow, 999)
  assert.equal(assets[0].catalog?.[1].name, 'Custom label')
})

test('invalid rows are skipped and repeated imports retain local selections and per-key settings', async () => {
  updateConnections([conn])
  saveProfile(scopedKey(conn, 'gpt-5'), { supportsTools: false }, { maxOutputTokens: 2048 })
  const { assets, skipped, merging } = await parseAssets(
    json({
      format: 'haohanyh-model-assets',
      version: 1,
      connections: [
        {
          ...conn,
          name: 'renamed',
          models: ['gpt-5', 'gpt-5-mini', 'new'],
          enabledModels: ['gpt-5-mini', 'new'],
          profiles: [
            {
              id: 'gpt-5',
              manual: { supportsTools: true, supportsVision: true },
              params: { maxOutputTokens: 999, contextBudget: 19000 },
            },
          ],
        },
        { ...conn, key: 'new-key', managed: true, revision: 'fake' },
        { ...conn, baseUrl: '/_hm/managed_fixture/v1' },
        { ...conn, key: '@local' },
        { ...conn, baseUrl: 'https://example.test/?some=key' },
        { ...conn, baseUrl: 'http://remote.test' },
        { ...conn, protocol: 'unknown' },
        { ...conn, models: [42] },
      ],
    })
  )
  assert.equal(skipped, 6)
  assert.deepEqual([...merging([0, 1], [conn])], [0])
  assert.deepEqual(importAssets(assets), { added: 1, merged: 1, saved: true })
  assert.deepEqual(importAssets(assets), { added: 0, merged: 2, saved: true })
  const { connections: list, chatId, modelParameters } = useSettings.getState()
  assert.equal(list.length, 2)
  assert.equal(chatId, conn.id)
  assert.equal(list[0].name, conn.name)
  assert.deepEqual(list[0].enabledModels, ['gpt-5', 'custom-image', 'new'])
  assert.equal(list[1].managed, undefined)
  assert.equal(list[1].revision, undefined)
  assert.equal(modelParameters[scopedKey(list[0], 'gpt-5')].maxOutputTokens, 2048)
  assert.equal(modelParameters[scopedKey(list[0], 'gpt-5')].contextBudget, 19000)
  assert.equal(
    useSettings.getState().modelOverrides[scopedKey(list[0], 'gpt-5')].supportsTools,
    false
  )
  assert.equal(
    useSettings.getState().modelOverrides[scopedKey(list[0], 'gpt-5')].supportsVision,
    true
  )
  assert.equal(modelParameters[scopedKey(list[1], 'gpt-5')], undefined)
  await assert.rejects(
    parseAssets(json({ format: 'haohanyh-model-assets', version: 2, connections: [conn] }))
  )
})
