import type { ChatProtocol } from '../settings.js'
import type { ToolDefinition } from './types.js'

// Share the wire representation with the input budget. Messages uses messageTools.
export function functionTools(protocol: ChatProtocol, tools?: ToolDefinition[]) {
  if (!tools?.length || protocol === 'anthropic') {
    return undefined
  }
  const functions = tools.map(({ name, description, inputSchema }) => ({
    name,
    description,
    parameters: inputSchema,
  }))
  switch (protocol) {
    case 'gemini':
      return [{ functionDeclarations: functions }]
    case 'responses':
      return functions.map((fn) => ({ type: 'function', ...fn, strict: false }))
    case 'openai':
      return functions.map((fn) => ({ type: 'function', function: fn }))
  }
}
