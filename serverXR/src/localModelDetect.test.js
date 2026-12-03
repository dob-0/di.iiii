// @vitest-environment node

import { createRequire } from 'node:module'
import http from 'node:http'
import { describe, it, expect, afterEach } from 'vitest'

const require = createRequire(import.meta.url)
const { createLocalModelResolver, pickChatModel, getModels } = require('./localModelDetect')

const apps = (answers) => async (port) => (port in answers ? answers[port] : null)
const CANDIDATES = [
  { source: 'keeper', label: 'the di keeper', port: 8099 },
  { source: 'lmstudio', label: 'LM Studio', port: 1234 },
  { source: 'ollama', label: 'Ollama', port: 11434 }
]

describe('localModelDetect — a model found without editing a file', () => {
  it('LLM_BASE_URL wins over anything running', async () => {
    const resolve = createLocalModelResolver({
      candidates: CANDIDATES,
      probe: apps({ 1234: ['qwen3-8b'] }),
      describe: () => ({ baseUrl: 'http://10.0.0.5:8080', model: 'mine' })
    })
    expect(await resolve()).toMatchObject({ baseUrl: 'http://10.0.0.5:8080', model: 'mine', source: 'configured' })
  })

  it('takes the first app that has a chat model, in preference order', async () => {
    const resolve = createLocalModelResolver({
      candidates: CANDIDATES,
      probe: apps({ 1234: ['qwen3-8b'], 11434: ['llama3.2'] }),
      describe: () => null
    })
    expect(await resolve()).toEqual({ baseUrl: 'http://127.0.0.1:1234', model: 'qwen3-8b', source: 'lmstudio', label: 'LM Studio' })
  })

  it('passes over an app that is open with only an embedding model', async () => {
    const resolve = createLocalModelResolver({
      candidates: CANDIDATES,
      probe: apps({ 1234: ['text-embedding-nomic-embed-text-v1.5'], 11434: ['gemma4'] }),
      describe: () => null
    })
    expect(await resolve()).toMatchObject({ source: 'ollama', model: 'gemma4' })
  })

  it('answers null when nothing is installed, and does not ask again within the window', async () => {
    let asked = 0
    let t = 0
    const resolve = createLocalModelResolver({
      candidates: CANDIDATES,
      probe: async () => { asked += 1; return null },
      describe: () => null,
      now: () => t
    })
    expect(await resolve()).toBeNull()
    expect(await resolve()).toBeNull()
    expect(asked).toBe(3)
    t = 11_000
    await resolve()
    expect(asked).toBe(6)
  })

  it('finds an app that was opened after the first look', async () => {
    let t = 0
    const answers = {}
    const resolve = createLocalModelResolver({ candidates: CANDIDATES, probe: apps(answers), describe: () => null, now: () => t })
    expect(await resolve()).toBeNull()
    answers[11434] = ['qwen3:4b']
    t = 11_000
    expect(await resolve()).toMatchObject({ source: 'ollama', model: 'qwen3:4b' })
  })

  it('DI_LOCAL_MODEL_DETECT=0 turns the looking off', async () => {
    const resolve = createLocalModelResolver({
      candidates: CANDIDATES,
      probe: apps({ 1234: ['qwen3-8b'] }),
      describe: () => null,
      env: { DI_LOCAL_MODEL_DETECT: '0' }
    })
    expect(await resolve()).toBeNull()
  })

  it('pickChatModel skips embedders and rerankers', () => {
    expect(pickChatModel(['bge-m3', 'qwen3-reranker', 'granite-4.0-h-1b'])).toBe('granite-4.0-h-1b')
    expect(pickChatModel([])).toBeNull()
  })
})

describe('localModelDetect — getModels against a real socket', () => {
  let server
  afterEach(() => new Promise((r) => (server ? server.close(() => r()) : r())))

  const listen = (handler) => new Promise((r) => {
    server = http.createServer(handler)
    server.listen(0, '127.0.0.1', () => r(server.address().port))
  })

  it('reads an OpenAI-style model list', async () => {
    const port = await listen((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'qwen3-8b' }, { id: 'nomic-embed' }] }))
    })
    expect(await getModels(port)).toEqual(['qwen3-8b', 'nomic-embed'])
  })

  it('is null for a port that answers something else', async () => {
    const port = await listen((req, res) => { res.writeHead(404); res.end('no') })
    expect(await getModels(port)).toBeNull()
  })

  it('is null, quickly, for a port nobody listens on', async () => {
    const port = await listen(() => {})
    await new Promise((r) => server.close(() => r()))
    server = null
    const started = Date.now()
    expect(await getModels(port)).toBeNull()
    expect(Date.now() - started).toBeLessThan(1500)
  })
})
