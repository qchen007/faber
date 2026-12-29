import { useEffect, useState } from 'react'

export function useChatSearch() {
  const [searching, setSearching] = useState(false)
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat) return
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return
      // Includes imperative Ant Design confirmations rendered in a portal.
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      event.preventDefault()
      setSearching(true)
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [])
  return { searching, openSearch: () => setSearching(true), closeSearch: () => setSearching(false) }
}
