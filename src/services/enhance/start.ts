import { subscribeOwnership, isPageCurrent } from '../pageOwnership.js'
import { active, lease, usePlugins, verifiedSource } from '../plugins/manager.js'
import { openPage } from './pageArtifact.js'
import { enhanceId } from './release.js'
import { watchServers } from './mcp.js'
import {
  activate,
  revokeEnhance,
  state,
  storageError,
  trackActivation,
  type Access,
} from './state.js'

let started = false
export function startEnhance() {
  if (started) {
    return
  }
  started = true
  watchServers()
  let loading: Access | undefined
  const sync = () => {
    const item = usePlugins
      .getState()
      .items.find((i) => i.manifest.permissions.enhance && active(i))
    if (loading && !loading.current()) {
      loading.controller.abort()
      loading = undefined
    }
    if (!item || !isPageCurrent()) {
      if (state().access) {
        revokeEnhance(enhanceId)
      }
      return
    }
    if (state().access?.current() || loading) {
      return
    }
    const access: Access = { item, current: lease(item), controller: new AbortController() }
    loading = access
    const task = verifiedSource(item, access.current, access.controller.signal)
      .then(() => openPage(item, access.controller.signal))
      .then(({ version }) => {
        access.pageVersion = version
        return activate(access)
      })
      .catch((error) => {
        if (!access.controller.signal.aborted && access.current()) {
          storageError(error)
        }
      })
      .finally(() => {
        if (loading === access) {
          loading = undefined
        }
      })
    trackActivation(task)
  }
  subscribeOwnership(sync)
  usePlugins.subscribe((next, prev) => {
    if (next.items !== prev.items) {
      sync()
    }
  })
  sync()
}
