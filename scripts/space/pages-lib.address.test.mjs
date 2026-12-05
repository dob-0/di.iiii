// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { moveAddressHtml, moveAddressPortals } from './pages-lib.mjs'

describe('moveAddressHtml', () => {
  it('moves every link into the space, in plain, escaped and srcdoc quotes, and nothing else', () => {
    const h = '<a href="/camp/welcome"><a href=\'/camp#works\'><a href="/camp"><a href=\\"/camp/the-yard\\">'
      + ' srcdoc="&quot;/camp/orange-room&quot;" <a href="/campx/a"><a href="/open/camp"><a href="https://x.y/camp/z">'
    const r = moveAddressHtml(h, 'camp', 'sample-camp')
    expect(r.count).toBe(5)
    expect(r.html).toContain('"/sample-camp/welcome"')
    expect(r.html).toContain("'/sample-camp#works'")
    expect(r.html).toContain('"/sample-camp"')
    expect(r.html).toContain('\\"/sample-camp/the-yard\\"')
    expect(r.html).toContain('&quot;/sample-camp/orange-room&quot;')
    expect(r.html).toContain('"/campx/a"')
    expect(r.html).toContain('"/open/camp"')
    expect(r.html).toContain('"https://x.y/camp/z"')
  })
  it('a second run changes nothing', () => {
    const once = moveAddressHtml('<a href="/camp/welcome">', 'camp', 'sample-camp').html
    expect(moveAddressHtml(once, 'camp', 'sample-camp').count).toBe(0)
  })
  it('refuses an address the platform would refuse', () => {
    expect(() => moveAddressHtml('', 'camp', 'camp_camp')).toThrow()
  })
})

describe('moveAddressPortals', () => {
  it('repoints only doors into the space', () => {
    const r = moveAddressPortals([
      { id: 'a', components: { reference: { spaceId: 'camp', projectId: 'w' } } },
      { id: 'b', components: { reference: { spaceId: 'open', projectId: 'x' } } },
      { id: 'c', components: {} }
    ], 'camp', 'sample-camp')
    expect(r.count).toBe(1)
    expect(r.entities[0].components.reference).toEqual({ spaceId: 'sample-camp', projectId: 'w' })
    expect(r.entities[1].components.reference.spaceId).toBe('open')
  })
})

describe('absolute asset links', async () => {
  const { absoluteAssets, toRelativeAssets } = await import('./pages-lib.mjs')
  const html = '<img src="https://di-studio.xyz/serverXR/api/projects/w/assets/05979b1cb6f2b66d"><img src="https://diiii.xyz/serverXR/api/projects/w/assets/4dbb2f67a7b8cd0a"><img src="/serverXR/api/projects/w/assets/aaaaaaaaaaaaaaaa">'
  it('finds each one once, as its relative path', () => {
    expect(absoluteAssets(html)).toEqual(['/serverXR/api/projects/w/assets/05979b1cb6f2b66d', '/serverXR/api/projects/w/assets/4dbb2f67a7b8cd0a'])
  })
  it('makes relative only the ones this server has', () => {
    const r = toRelativeAssets(html, ['/serverXR/api/projects/w/assets/05979b1cb6f2b66d'])
    expect(r.count).toBe(1)
    expect(r.html).toContain('src="/serverXR/api/projects/w/assets/05979b1cb6f2b66d"')
    expect(r.html).toContain('https://diiii.xyz/serverXR/api/projects/w/assets/4dbb2f67a7b8cd0a')
  })
})

