// In di's page: a browser saves files into Downloads and lets a page copy text; Android's built-in page view does
// neither. So every "download" link is read here and handed to the app in pieces, and copied text too (Phone.kt).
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
})
