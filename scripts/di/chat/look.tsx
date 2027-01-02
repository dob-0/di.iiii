// di's look for OpenCode (`di chat`): one row under the prompt = agent, how full the model's window is, place, branch;
// no empty bands, one left edge, and our marked lines (!! ?? ++ .. -> == --) as coloured words.
// It reaches into OpenCode's own screen, so the version is pinned in ../chat.mjs. If anything here throws, OpenCode's screen stays as it is.
import { Plugin } from "@opencode/plugin/tui"
import { readFileSync } from "node:fs"
import { BoxRenderable, RGBA, TextAttributes, TextRenderable } from "@opentui/core"

const HOME = process.env.HOME ?? ""
const place = (d?: string) => (!d ? "" : d === HOME ? "" : d.startsWith(HOME + "/") ? "~" + d.slice(HOME.length) : d)
function branch(d?: string) {
  try {
    const h = readFileSync(`${d}/.git/HEAD`, "utf8").trim()
    return h.startsWith("ref: refs/heads/") ? h.slice(16) : h.slice(0, 7)
  } catch { return "" }
}

// How much each model can read at once: di wrote it beside this file (chat.mjs, chatConfig).
const WIN = new Map<string, number>()
try {
  const config = JSON.parse(readFileSync(`${process.env.OPENCODE_CONFIG_DIR}/opencode.json`, "utf8"))
  for (const p of Object.values<any>(config.providers ?? {})) for (const [id, m] of Object.entries<any>(p.models ?? {})) WIN.set(id, m.limit?.context ?? 0)
} catch {}
const BADGE: Record<string, [string, string]> = {
  "!!": ["NEEDS YOU", "#e07070"], "??": ["QUESTION", "#e0a860"], "++": ["DONE", "#9fc46e"], "..": ["NOW", "#d08ab8"],
  "->": ["IDEA", "#5aa8e0"], "==": ["SUMMARY", "#a884c8"], "--": ["LIMIT", "#5c6670"],
}
// The mark at the start of a line, drawn as a coloured chip; everything else of the answer stays as it was.
const badges = (chunks: any[], ctx: any) => {
  if (ctx.tableCell) return chunks
  const marks = [...chunks.map((c) => c.text).join("").matchAll(/^(\+\+|\?\?|!!|\.\.|->|==|--) /gm)]
  let from = 0
  return chunks.flatMap((c) => {
    const start = from, out: any[] = []
    let cut = 0
    from += c.text.length
    for (const m of c.code ? [] : marks) {
      const a = Math.max(m.index - start, cut), b = Math.min(m.index + 2 - start, c.text.length)
      if (a >= b) continue
      if (a > cut) out.push({ ...c, text: c.text.slice(cut, a) })
      out.push({ ...c, text: c.text.slice(a, b), fg: RGBA.fromHex("#0a0e12"), bg: RGBA.fromHex(BADGE[m[1]][1]), attributes: TextAttributes.BOLD })
      cut = b
    }
    if (cut < c.text.length) out.push({ ...c, text: c.text.slice(cut) })
    return out
  })
}
const k = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : Math.round(n / 1e3) + "K")

export default Plugin.define({
  id: "di.ui",
  setup(context) {
    try {
      const unregs: any[] = []
      // Tighten the layout: OpenCode has no padding/margin setting, so the renderer tree is trimmed (fail-open, re-applied as messages arrive).
      const tighten = () => { try {
        const R: any = (context as any).renderer
        const findP = (n: any, f: (x: any) => boolean): any => { if (f(n)) return n; for (const c of (n?.getChildren?.() ?? [])) { const r = findP(c, f); if (r) return r } }
        const sb = findP(R.root, (x) => String(x?.id ?? "").startsWith("scrollbox"))
        const ta = findP(R.root, (x) => x?.editBuffer !== undefined)
        let up = ta
        for (let i = 0; i < 4 && up; i++) { if (i > 0) { up.paddingTop = 0; up.paddingBottom = 0 } up = up.parent }
        if (ta) {
          const c23 = ta.parent, c22 = c23?.parent, c21 = c22?.parent, c14 = c21?.parent
          if (c23) c23.paddingLeft = 1
          const sibs = c23?.getChildren?.() ?? []
          const i = sibs.indexOf(ta); const next = sibs[i + 1]; if (next) { next.marginTop = 0; next.paddingTop = 0 }
          for (const x of (c21?.getChildren?.() ?? [])) { if (x !== c22 && x.height === 1 && x.border) { x.height = 0; x.visible = false } }
          const top = c14?.parent?.getChildren?.() ?? []; const j = top.indexOf(c14)
          for (let k = Math.max(0, j - 1); k < j; k++) { const x = top[k]; if (x && !(x.getChildren?.().length)) x.height = 0 }
        }
        // bare marked lines ("++ text"): OpenCode's own hook for answers, added to the one that is there (a search in the talk sets the filter back)
        const every = (n: any, d: number) => { if (!n || d > 24) return
          if ("inlineHook" in n) {
            if (n.inlineHook !== n.__di) { const before = n.inlineHook
              n.inlineHook = n.__di = (chunks: any[], ctx: any) => badges(before?.(chunks, ctx) ?? chunks, ctx)
              if (!before) n.inlineHookFilter = [] }
            if (n.inlineHookFilter && !n.inlineHookFilter.includes("++ ")) n.inlineHookFilter = [...n.inlineHookFilter, ...Object.keys(BADGE).map((mark) => mark + " ")] }
          for (const c of (n.getChildren?.() ?? [])) every(c, d + 1) }
        every(sb?.content ?? sb?.getChildren?.()[0], 0)
        const content = sb?.content ?? sb?.getChildren?.()[0]
        for (const m of (content?.getChildren?.() ?? [])) { const isMsg = String(m.id ?? "").startsWith("msg_"); const user = isMsg && String((m.getChildren?.()[0])?.border ?? "").includes("left"); const want = user ? 1 : 0; if (m.marginTop !== want) m.marginTop = want }
        const trim = (n: any, d: number) => { if (!n || d > 4) return; n.paddingTop = 0; n.paddingBottom = 0; for (const c of (n.getChildren?.() ?? [])) trim(c, d + 1) }
        for (const m of (content?.getChildren?.() ?? [])) { if (String(m.id ?? "").startsWith("msg_")) trim(m, 0) }
        const b12 = sb?.parent
        if (b12) { b12.marginLeft = 0; b12.marginRight = 0; b12.paddingLeft = 0; b12.paddingRight = 0 }
        if (sb) { sb.marginLeft = 0; try { if (sb.verticalScrollBar && sb.verticalScrollBar.width !== 1) sb.verticalScrollBar.width = 1 } catch {} }
        // one clean left edge: every row's text starts at col 2 (was col 4), the user bar at col 0
        const edge = (n: any, d: number) => { if (!n || d > 6) return
          const kids = n.getChildren?.() ?? []
          const first = kids.find((c: any) => c.width > 0 && !String(c.id).startsWith("slot"))
          if (first && first.x - n.x === 3 && !n.border) { n.paddingLeft = 1; first.marginLeft = 0 }
          else if (first && first.x - n.x === 1 && String(n.border ?? "").includes("left")) { first.paddingLeft = 1 }
          for (const c of kids) edge(c, d + 1) }
        for (const m of (content?.getChildren?.() ?? [])) edge(m, 0)
        const b9 = b12?.parent
        if (b9) { b9.paddingLeft = 0; b9.paddingRight = 0 }
      } catch {} }
      const timer = setInterval(tighten, 400)
      unregs.push(() => clearInterval(timer))
      const status = (sessionID: any) => {
            const s: any = context.data.session.get(sessionID)
            const dir = s?.location?.directory ?? context.location?.directory
            let used = 0
            try {
              const ms: any[] = context.data.session.message.list(sessionID) as any
              const a = [...ms].reverse().find((m: any) => m.type === "assistant" && m.tokens)
              if (a) used = (a.tokens.input ?? 0) + (a.tokens.cache?.read ?? 0) + (a.tokens.output ?? 0)
            } catch {}
            const win = WIN.get(s?.model?.id) ?? 0
            const pct = win && used ? Math.min(100, Math.round((used / win) * 100)) : 0
            const warn = pct >= 80 ? "#e07070" : pct >= 60 ? "#e0a860" : "#5aa8e0"
            const parts = [place(dir), branch(dir)].filter(Boolean).join(" · ")
            const bar = 8
            const cells2 = used ? Math.max(1, Math.round((pct / 100) * bar)) : 0
            return (
              <box flexDirection="row" flexShrink={0} paddingLeft={1}>
                <text fg="#5aa8e0">{(s?.agent ?? "") + " "}</text>
                {used ? <text fg={warn}>{"█".repeat(cells2)}</text> : null}
                {used ? <text fg="#3a4a58">{"░".repeat(bar - cells2)}</text> : null}
                {used ? <text fg="#c5cad0">{" " + (win ? pct + "% " : "") + k(used)}</text> : null}
                <text fg="#868d95">{parts ? " · " + parts : ""}</text>
              </box>
            )
      }
      try {
        const un = (context as any).markdown.registerCodeBlockRenderer("di", (token: any, render: any) => {
          const lines = String(token?.text ?? "").split("\n").filter((l) => l.trim())
          if (!lines.length) return render.defaultRender()
          const R = (context as any).renderer
          const col = new BoxRenderable(R, { flexDirection: "column" })
          for (const l of lines) {
            const m = BADGE[l.slice(0, 2)]
            const row = new BoxRenderable(R, { flexDirection: "row" })
            if (m && l[2] === " ") {
              row.add(new TextRenderable(R, { content: " " + m[0] + " ", fg: "#0a0e12", bg: m[1], flexShrink: 0 }))
              row.add(new TextRenderable(R, { content: " " + l.slice(3), fg: "#c5cad0" }))
            } else row.add(new TextRenderable(R, { content: l, fg: "#c5cad0" }))
            col.add(row)
          }
          return col
        })
        if (typeof un === "function") unregs.push(un)
      } catch (e) { console.error("di look: badges not registered:", e) }
      const stops = [
        context.ui.slot({
          append: "app",
          render: () => {
            const cur: any = (context.ui as any).router.current()
            return (
              <box position="absolute" bottom={0} left={0} right={0} height={1} flexDirection="row">
                {cur?.type === "session" ? status(cur.sessionID) : null}
              </box>
            )
          },
        }),
        context.ui.slot({ replace: "prompt.footer", render: () => <box height={0} /> }),
        context.ui.slot({ replace: "session.composer.top", render: () => <box height={0} /> }),
        context.ui.slot({ replace: "prompt.footer.status", render: () => <box height={0} /> }),
        context.ui.slot({ replace: "prompt.footer.file", render: () => <box height={0} /> }),
        context.ui.slot({ replace: "prompt.footer.location", render: () => <box height={0} /> }),
      ]
      return () => [...stops, ...unregs].forEach((s: any) => typeof s === "function" && s())
    } catch (e) {
      console.error("di look: row not registered:", e)
      return
    }
  },
})
