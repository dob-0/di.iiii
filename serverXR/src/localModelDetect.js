// Find a model on this machine without anyone editing a file.
//
// An artist who installed LM Studio, Ollama or Jan — or ran `di keeper get` —
// should not have to know what LLM_BASE_URL is. When it is unset, this asks
// each app's usual loopback address for its model list (OpenAI's GET
// /v1/models, which all four answer) and takes the first one that has a chat
// model. LLM_BASE_URL, when set, always wins: a person who named a server
// meant it.
//
// Loopback only, short timeouts, and the answer is cached, so a machine with
// nothing installed pays at most four refused connections every half minute.
// Only ever asked on behalf of the local operator (aiChatRoutes gates it).

const http = require('node:http')
const { describeLocalModel } = require('./localModelClient')

// Order is preference: the keeper is di's own and pinned; the others are the
// apps an artist is most likely to have installed by hand.
const CANDIDATES = [
  { source: 'keeper', label: 'the di keeper', port: 8099 },
  { source: 'lmstudio', label: 'LM Studio', port: 1234 },
  { source: 'ollama', label: 'Ollama', port: 11434 },
  { source: 'jan', label: 'Jan', port: 1337 }
]

const PROBE_TIMEOUT_MS = 700
const FOUND_TTL_MS = 30_000
const MISSING_TTL_MS = 10_000

// Embedding and reranking models are listed beside chat models by Ollama and
// LM Studio, and answer a chat request with an error.
const NOT_FOR_CHAT = /(embed|rerank|bge-|nomic-|clip|whisper)/i

const pickChatModel = (ids) => ids.find((id) => typeof id === 'string' && id && !NOT_FOR_CHAT.test(id)) || null

function getModels(port, { timeoutMs = PROBE_TIMEOUT_MS, host = '127.0.0.1' } = {}) {
  return new Promise((resolve) => {
    const req = http.get({ host, port, path: '/v1/models', timeout: timeoutMs }, (res) => {
      if (res.statusCode !== 200) { res.resume(); resolve(null); return }
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c) => { if (body.length < 512_000) body += c })
      res.on('end', () => {
        try {
          const data = JSON.parse(body)?.data
          resolve(Array.isArray(data) ? data.map((m) => m?.id) : null)
        } catch { resolve(null) }
      })
      res.on('error', () => resolve(null))
    })
    req.on('timeout', () => { req.destroy(); resolve(null) })
    req.on('error', () => resolve(null))
  })
}

function createLocalModelResolver({
  candidates = CANDIDATES,
  probe = getModels,
  describe = describeLocalModel,
  now = () => Date.now(),
  env = process.env
} = {}) {
  let cache = null // { value, until }
  let pending = null

  async function detect() {
    for (const c of candidates) {
      const ids = await probe(c.port)
      if (!ids) continue
      const model = pickChatModel(ids)
      // An app that is running with no model downloaded is not an answer yet;
      // the next app might be.
      if (!model) continue
      return { baseUrl: `http://127.0.0.1:${c.port}`, model, source: c.source, label: c.label }
    }
    return null
  }

  return async function resolveLocalModel() {
    const named = describe()
    if (named) return { ...named, source: 'configured', label: 'the server named in di.env' }
    if (String(env.DI_LOCAL_MODEL_DETECT || '') === '0') return null
    if (cache && cache.until > now()) return cache.value
    if (!pending) {
      pending = detect()
        .catch(() => null)
        .then((value) => {
          cache = { value, until: now() + (value ? FOUND_TTL_MS : MISSING_TTL_MS) }
          pending = null
          return value
        })
    }
    return pending
  }
}

const resolveLocalModel = createLocalModelResolver()

module.exports = { resolveLocalModel, createLocalModelResolver, pickChatModel, getModels, CANDIDATES }
