import { useEffect, useState } from 'react'

let unsaved = false
export const clearUnsaved = () => { unsaved = false }
/** While `dirty`, leaving the page (link, back button, closing the tab) asks first. */
export function useUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return
    unsaved = true
    const stop = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener('beforeunload', stop)
    return () => { unsaved = false; removeEventListener('beforeunload', stop) }
  }, [dirty])
}

export function useRoute() {
  const read = () => location.hash.replace(/^#/, '') || '/'
  const [route, setRoute] = useState(read)
  useEffect(() => {
    let current = read()
    const on = () => {
      if (read() === current) return
      if (unsaved && !confirm('Leave this page? What you changed has not been saved.')) return history.replaceState(null, '', `#${current}`)
      unsaved = false
      current = read(); setRoute(current); window.scrollTo(0, 0)
    }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return route
}
export const go = (path: string) => { location.hash = `#${path}` }
