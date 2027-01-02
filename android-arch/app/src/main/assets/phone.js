// In di's page: a browser saves files into Downloads and lets a page copy text; Android's built-in page view does
// neither. So every "download" link is read here and handed to the app in pieces, and copied text too (Phone.kt).
// And a page of di with a phone's bar of its own (di.stro is on it) says so: then the app's strip makes room.
((pass) => {
  if (window.iiiiSave) return
  const piece = 768 * 1024
  const base64 = (blob) => new Promise((done, fail) => {
    const reader = new FileReader()
    reader.onload = () => done(reader.result.slice(reader.result.indexOf(',') + 1))
    reader.onerror = () => fail(reader.error)
    reader.readAsDataURL(blob)
  })
  window.iiiiSave = async (url, name) => {
    let id = -1
    try {
      const answer = await fetch(url)
      if (!answer.ok) throw new Error(`di answered ${answer.status}`)
      const file = await answer.blob()
      id = iiiiPhone.begin(pass, name, file.type)
      for (let at = 0; id >= 0 && at < file.size; at += piece) iiiiPhone.part(pass, id, await base64(file.slice(at, at + piece)))
      iiiiPhone.end(pass, id, name, '')
    } catch (e) { iiiiPhone.end(pass, id, name, String(e.message || e)) }
  }
  const take = (link) => {
    if (!link.hasAttribute('download') || !(link.protocol === 'blob:' || link.protocol === 'data:' || link.origin === location.origin)) return false
    iiiiSave(link.href, link.download || decodeURIComponent(link.pathname.split('/').pop()) || 'di')
    return true
  }
  const click = HTMLAnchorElement.prototype.click
  HTMLAnchorElement.prototype.click = function () { if (!take(this)) click.call(this) }
  document.addEventListener('click', (e) => {
    const link = e.target.closest?.('a[download]')
    if (link && take(link)) e.preventDefault()
  }, true)
  if (navigator.clipboard) navigator.clipboard.writeText = async (text) => iiiiPhone.copy(pass, String(text))
  // Android's back closes the list behind More before it leaves the page (MainActivity.kt asks first).
  window.iiiiBack = () => {
    if (!document.querySelector('.pbar-more')) return false
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    return true
  }
  // The app's own strip, under di.stro, has the words of the page's bar (MainActivity.kt): pressed there when it has one.
  window.iiiiGo = (path) => {
    const word = { '/spaces#new': '[aria-label="New space"]', '/spaces#more': '[data-word="more"][aria-expanded="false"]' }[path] || `a[href="${path}"]`
    const own = document.querySelector(`.pbar-items ${word}`)
    if (own) own.click()
    else location.assign(path)
    return true
  }
  const watch = () => {
    const root = document.documentElement
    if (!root) return false
    let later = 0
    const look = () => {
      const own = root.classList.contains('has-phone-bar') && !root.classList.contains('phone-bar-bare')
      clearTimeout(later)
      // From one page of di to the next the bar is gone for a moment; the strip does not jump in for that.
      later = setTimeout(() => iiiiPhone.bar(pass, own), own ? 0 : 1000)
    }
    new MutationObserver(look).observe(root, { attributeFilter: ['class'] })
    look()
    return true
  }
  // This may run before the page has its first element.
  if (!watch()) new MutationObserver((_, first) => { if (watch()) first.disconnect() }).observe(document, { childList: true })
})
