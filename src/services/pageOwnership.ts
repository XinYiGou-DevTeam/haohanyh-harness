import { useSyncExternalStore } from 'react'
import { createId } from '../utils/id.js'
import { getStorageArea, storageKey } from './storage.js'

const ownershipKey = storageKey('active-page-id')
const pageId = createId()
const listeners = new Set<() => void>()

let claimed = false
let currentPage = true

const notify = () => listeners.forEach((listener) => listener())

/** The newest page claims this browser's app slot before loading chat history. */
export const claimPageOwnership = () => {
  claimed = true
  const area = getStorageArea('local')
  if (!area) {
    // Keep the app usable when browser storage is disabled. Coordination is
    // unavailable in this case, but the rest of the app handles that already.
    currentPage = true
    notify()
    return
  }

  try {
    area.setItem(ownershipKey, pageId)
    currentPage = area.getItem(ownershipKey) === pageId
  } catch {
    currentPage = true
  }
  notify()
}

export const isPageCurrent = () => currentPage

// A storage event may still be queued when the next tab has already claimed the origin.
export function ownsStorage() {
  if (!currentPage || !claimed) {
    return currentPage
  }
  try {
    const owner = getStorageArea('local')?.getItem(ownershipKey)
    return !owner || owner === pageId
  } catch {
    return false
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (claimed && event.key === ownershipKey && event.newValue !== pageId && currentPage) {
      const area = getStorageArea('local')
      try {
        if (area?.getItem(ownershipKey) !== pageId) {
          // A displaced page stays stale until it is explicitly refreshed.
          currentPage = false
          notify()
        }
      } catch {
        currentPage = false
        notify()
      }
    }
  })
}

export const subscribeOwnership = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const usePageOwnership = () =>
  useSyncExternalStore(
    subscribeOwnership,
    () => currentPage,
    () => true
  )
