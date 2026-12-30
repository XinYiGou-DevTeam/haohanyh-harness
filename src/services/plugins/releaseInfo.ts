import { parse } from 'acorn'
import { versionId } from './contract.js'
import { script } from './network.js'

// Read only literals in a single top-level registration. Never run unapproved
// JavaScript during a background check, even in the probe sandbox.
export function releaseInfo(bytes: Uint8Array, id: string) {
  const { body } = parse(script(bytes), { ecmaVersion: 'latest' })
  const fields = new Map<string, string>()
  let found = false
  for (const node of body) {
    if (node.type !== 'ExpressionStatement') {
      continue
    }
    const call = node.expression
    if (
      call.type !== 'CallExpression' ||
      call.callee.type !== 'Identifier' ||
      call.callee.name !== 'definePlugin'
    ) {
      continue
    }
    const [object] = call.arguments
    if (found || object?.type !== 'ObjectExpression') {
      return undefined
    }
    found = true
    for (const prop of object.properties) {
      if (prop.type !== 'Property' || prop.computed) {
        return undefined
      }
      const key =
        prop.key.type === 'Identifier'
          ? prop.key.name
          : prop.key.type === 'Literal'
            ? prop.key.value
            : undefined
      if (key !== 'id' && key !== 'version' && key !== 'minVersion' && key !== 'enhancePage') {
        continue
      }
      if (
        fields.has(key) ||
        prop.value.type !== 'Literal' ||
        typeof prop.value.value !== 'string'
      ) {
        return undefined
      }
      fields.set(key, prop.value.value)
    }
  }
  const version = fields.get('version')
  if (fields.get('id') === id && version && versionId.test(version)) {
    return {
      version,
      minVersion: fields.get('minVersion'),
      ...(fields.has('enhancePage') ? { enhancePage: fields.get('enhancePage') } : {}),
    }
  }
  return undefined
}
