// CC Switch runs schema migrations after ensuring these seven tables exist.
// Use the v3 layout so older installs can upgrade the same provider-only snapshot.
const header = '-- CC Switch SQLite 导出'
const schema = [
  "CREATE TABLE providers (id TEXT NOT NULL, app_type TEXT NOT NULL, name TEXT NOT NULL, settings_config TEXT NOT NULL, website_url TEXT, category TEXT, created_at INTEGER, sort_index INTEGER, notes TEXT, icon TEXT, icon_color TEXT, meta TEXT NOT NULL DEFAULT '{}', is_current BOOLEAN NOT NULL DEFAULT 0, in_failover_queue BOOLEAN NOT NULL DEFAULT 0, cost_multiplier TEXT NOT NULL DEFAULT '1.0', limit_daily_usd TEXT, limit_monthly_usd TEXT, provider_type TEXT, PRIMARY KEY (id, app_type))",
  'CREATE TABLE provider_endpoints (id INTEGER PRIMARY KEY AUTOINCREMENT, provider_id TEXT NOT NULL, app_type TEXT NOT NULL, url TEXT NOT NULL, added_at INTEGER, FOREIGN KEY (provider_id, app_type) REFERENCES providers(id, app_type) ON DELETE CASCADE)',
  "CREATE TABLE mcp_servers (id TEXT PRIMARY KEY, name TEXT NOT NULL, server_config TEXT NOT NULL, description TEXT, homepage TEXT, docs TEXT, tags TEXT NOT NULL DEFAULT '[]', enabled_claude BOOLEAN NOT NULL DEFAULT 0, enabled_codex BOOLEAN NOT NULL DEFAULT 0, enabled_gemini BOOLEAN NOT NULL DEFAULT 0)",
  'CREATE TABLE prompts (id TEXT NOT NULL, app_type TEXT NOT NULL, name TEXT NOT NULL, content TEXT NOT NULL, description TEXT, enabled BOOLEAN NOT NULL DEFAULT 1, created_at INTEGER, updated_at INTEGER, PRIMARY KEY (id, app_type))',
  "CREATE TABLE skills (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, directory TEXT NOT NULL, repo_owner TEXT, repo_name TEXT, repo_branch TEXT DEFAULT 'main', readme_url TEXT, enabled_claude BOOLEAN NOT NULL DEFAULT 0, enabled_codex BOOLEAN NOT NULL DEFAULT 0, enabled_gemini BOOLEAN NOT NULL DEFAULT 0, installed_at INTEGER NOT NULL DEFAULT 0)",
  "CREATE TABLE skill_repos (owner TEXT NOT NULL, name TEXT NOT NULL, branch TEXT NOT NULL DEFAULT 'main', enabled BOOLEAN NOT NULL DEFAULT 1, PRIMARY KEY (owner, name))",
  'CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)',
]
export function dump(rows: Record<string, string | number>[]) {
  const columns = Object.keys(rows[0])
    .map((k) => '"' + k + '"')
    .join(', ')
  const quote = (value: string | number) =>
    typeof value === 'number' ? value : "'" + value.replaceAll("'", "''") + "'"
  return [
    header,
    '-- 生成时间: ' + new Date().toISOString().slice(0, 19).replace('T', ' '),
    '-- user_version: 3',
    'PRAGMA foreign_keys=OFF;',
    'PRAGMA user_version=3;',
    'BEGIN TRANSACTION;',
    ...schema.map((s) => s + ';'),
    ...rows.map(
      (row) =>
        'INSERT INTO "providers" (' +
        columns +
        ') VALUES (' +
        Object.values(row).map(quote).join(', ') +
        ');'
    ),
    'COMMIT;',
    'PRAGMA foreign_keys=ON;',
    '',
  ].join('\n')
}

// Scan statement boundaries even for unrelated tables: prompts and logs can contain
// literal SQL, semicolons and newlines. Never execute any part of the input.
function* statements(sql: string) {
  let start = 0,
    offset = 0,
    content = false
  while (offset < sql.length) {
    const ch = sql[offset]
    if (sql.startsWith('--', offset) || sql.startsWith('/*', offset)) {
      const line = sql[offset + 1] === '-'
      const end = sql.indexOf(line ? '\n' : '*/', offset + 2)
      if (!line && end < 0) {
        throw new Error('sql')
      }
      offset = end < 0 ? sql.length : end + (line ? 1 : 2)
      if (!content) {
        start = offset
      }
      continue
    }
    if (ch === ';') {
      if (content) {
        yield sql.slice(start, offset).trim()
      }
      start = ++offset
      content = false
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`' || ch === '[') {
      const close = ch === '[' ? ']' : ch
      let end = offset
      do {
        end = sql.indexOf(close, end + 1)
        if (end < 0) {
          throw new Error('sql')
        }
        if (ch !== '[' && sql[end + 1] === close) {
          end++
        } else {
          break
        }
      } while (end < sql.length)
      offset = end + 1
      content = true
      continue
    }
    content ||= !/\s/.test(ch)
    offset++
  }
  if (content) {
    throw new Error('sql')
  }
}

// Accept only the literal VALUES grammar emitted by database/backup.rs, including
// older single-row dumps and current multi-row INSERTs with quoted column names.
export function* providerRows(sql: string) {
  let transaction = false
  for (const statement of statements(sql)) {
    if (/^BEGIN\b/i.test(statement)) {
      transaction = true
    }
    if (/^(?:COMMIT|END)\b/i.test(statement)) {
      transaction = false
    }
    const match = /^INSERT\s+INTO\s+["\x60[]?providers["\x60\]]?\s*\(([^)]+)\)\s*VALUES\s*/i.exec(
      statement
    )
    if (!match) {
      continue
    }
    const columns = match[1].split(',').map((name) =>
      name
        .trim()
        .replace(/["\x60[\]]/g, '')
        .toLowerCase()
    )
    if (!columns.includes('settings_config') || !columns.includes('app_type')) {
      throw new Error('columns')
    }
    let offset = match[0].length
    const open = /\s*\(/y,
      next = /\s*,/y
    do {
      open.lastIndex = offset
      if (!open.test(statement)) {
        throw new Error('row')
      }
      let cursor = open.lastIndex
      const row: Record<string, string> = Object.create(null)
      for (const [i, name] of columns.entries()) {
        const value = readLiteral(statement, cursor)
        if (statement[value.end] !== (i === columns.length - 1 ? ')' : ',')) {
          throw new Error('value')
        }
        row[name] = value.text
        cursor = value.end + 1
      }
      yield row
      if (!statement.slice(cursor).trim()) {
        break
      }
      next.lastIndex = cursor
      if (!next.test(statement)) {
        throw new Error('separator')
      }
      offset = next.lastIndex
    } while (offset <= statement.length)
  }
  if (transaction) {
    throw new Error('truncated')
  }
}

// Long prompt/config strings can exceed a regexp engine's backtracking stack.
// Walk quoted literals with indexOf and join their escaped segments once.
function readLiteral(input: string, offset: number) {
  while (/\s/.test(input[offset] ?? '')) {
    offset++
  }
  let text = ''
  if (input[offset] === "'") {
    const parts: string[] = []
    let start = offset + 1
    for (;;) {
      const end = input.indexOf("'", start)
      if (end < 0) {
        throw new Error('value')
      }
      parts.push(input.slice(start, end))
      offset = end + 1
      if (input[offset] !== "'") {
        break
      }
      parts.push("'")
      start = ++offset
    }
    text = parts.join('')
  } else {
    const value =
      /(?:NULL|[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|CAST\(X'([\da-f]*)' AS TEXT\))/iy
    value.lastIndex = offset
    const match = value.exec(input)
    if (!match || (match[1] !== undefined && match[1].length % 2)) {
      throw new Error('value')
    }
    text =
      match[1] !== undefined
        ? new TextDecoder().decode(
            Uint8Array.from(match[1].match(/../g) ?? [], (s) => parseInt(s, 16))
          )
        : /^NULL$/i.test(match[0])
          ? ''
          : match[0]
    offset = value.lastIndex
  }
  while (/\s/.test(input[offset] ?? '')) {
    offset++
  }
  return { text, end: offset }
}
