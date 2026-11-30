import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from 'vitest'
import { EventEmitter, once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocketServer } from 'ws'
import { ClaudeDictation } from '../src/main/ClaudeDictation.js'

// the app's Agent SDK, whose session renews the login: by default one that can't start
const sdk = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@anthropic-ai/claude-agent-sdk', () => sdk)
beforeEach(() => sdk.query.mockReset().mockReturnValue({ initializationResult: async () => { throw new Error('No Claude Code') }, close: () => {} }))

const HOUR = 60 * 60_000

// Claude Code's folder, which holds its login, and a Claude of our own to dictate to
const dir = await mkdtemp(join(tmpdir(), 'claude-dictation-'))
process.env.CLAUDE_CONFIG_DIR = dir
const signIn = (accessToken, expiresAt = Date.now() + HOUR) =>
  writeFile(join(dir, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken, expiresAt } }))
beforeEach(() => signIn('token'))
afterEach(() => vi.useRealTimers())

const claude = new WebSocketServer({ port: 0 })
await once(claude, 'listening')
const url = `ws://localhost:${claude.address().port}`

afterAll(async () => {
  claude.close()
  await rm(dir, { recursive: true, force: true })
})

// What Claude's end of a dictation is sent: audio as bytes, the rest as text
const hears = socket => {
  const heard = []
  socket.on('message', (data, isBinary) => heard.push(isBinary ? [...data] : data.toString()))
  return heard
}

// What Claude writes back
const writes = (socket, type, data) => socket.send(JSON.stringify({ type, data }))

// An app's page at `at`, in an app that serves app:, on Electron's ipcMain that the ClaudeDictation serves: what it sends,
// and the said it is told
function page({ at = 'file:///app/index.html', ...options } = {}) {
  const ipcMain = new EventEmitter()
  new ClaudeDictation({ _url: url, _quiet: true, ...options }).serve(ipcMain)
  const said = []
  const sender = { isDestroyed: () => false, session: { protocol: { isProtocolHandled: scheme => scheme === 'app' } } }
  const event = { sender, senderFrame: { url: at }, reply: (_, event) => said.push(event) }
  const send = (...args) => ipcMain.emit('claude-dictation', event, ...args)
  return { said, begin: () => send('begin', 'a'), hear: audio => send('hear', 'a', audio), end: () => send('end', 'a') }
}

// A dictation begun, with Claude's end of it and what the request for it said
async function dictate(options) {
  const dictation = page(options)
  dictation.begin()
  const [socket, request] = await once(claude, 'connection')
  return { ...dictation, socket, request, writes: (type, data) => writes(socket, type, data) }
}

describe('ClaudeDictation', () => {
  it('writes what Claude hears while it is said, to the last word', async () => {
    const keyterms = () => ['Maya', 'Zdravko, Jr.', 'Пешо', 'José', ' ']
    const { hear, end, said, socket, request, writes } = await dictate({ keyterms, audio: { language: 'de' } })
    expect(request.headers.authorization).toBe('Bearer token')
    expect(sdk.query).not.toHaveBeenCalled() // no Claude Code started while the login lasts
    expect(request.url).toContain('encoding=linear16&sample_rate=16000')
    expect(request.url).toContain('language=de')
    expect(request.headers['x-config-keyterms']).toBe('Maya,Zdravko Jr.') // as a header takes them

    const heard = hears(socket)
    hear(Int16Array.of(1, 2))
    hear(Int16Array.of(3, 4))
    writes('TranscriptText', 'Hello')
    writes('TranscriptText', 'Hello Maya.')
    writes('TranscriptEndpoint')
    writes('TranscriptText', 'How are')
    await vi.waitFor(() => expect(said.map(({ text }) => text)).toEqual(['Hello', 'Hello Maya.', 'Hello Maya.', 'Hello Maya. How are']))

    end()
    hear(Int16Array.of(5, 6)) // a piece on its way when it ended
    await vi.waitFor(() => expect(heard).toEqual([[1, 0, 2, 0], [3, 0, 4, 0], '{"type":"CloseStream"}']))
    writes('TranscriptText', 'How are you?')
    socket.close()
    await vi.waitFor(() => expect(said.at(-1)).toEqual({ id: 'a', text: 'Hello Maya. How are you?', ended: true }))
  })

  it('ends with the error Claude gives', async () => {
    const { said, socket, writes } = await dictate()
    writes('TranscriptText', 'Hello')
    socket.send(JSON.stringify({ type: 'TranscriptError', description: 'No audio' }))
    await vi.waitFor(() => expect(said.at(-1)).toEqual({ id: 'a', text: 'Hello', error: 'No audio', ended: true }))
  })

  it('ends on a message it cannot read, rather than quit the process', async () => {
    const { said, socket, writes } = await dictate()
    writes('TranscriptText', 'Hello')
    socket.send('{ not JSON')
    await vi.waitFor(() => expect(said.at(-1)).toEqual({ id: 'a', text: 'Hello', error: expect.any(String), ended: true }))
  })

  it('has Claude Code renew a login about to expire', async () => {
    await signIn('old', Date.now() + 1000)
    process.env.CLAUDE_CODE_OAUTH_TOKEN = 'setup'
    const close = vi.fn()
    sdk.query.mockReturnValue({ initializationResult: () => signIn('new'), close })
    const { request, socket } = await dictate()
    delete process.env.CLAUDE_CODE_OAUTH_TOKEN
    const [[{ prompt, options }]] = sdk.query.mock.calls
    expect(prompt).toEqual([])
    expect(options).toMatchObject({ settingSources: [], strictMcpConfig: true, persistSession: false })
    expect(options.env.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined() // or Claude Code would use it, not the login
    expect(close).toHaveBeenCalled()
    expect(request.headers.authorization).toBe('Bearer new')
    socket.close()
  })

  it('holds what it hears, and its end, until Claude listens', async () => {
    const { begin, hear, end, said } = page()
    const connection = once(claude, 'connection')
    begin()
    hear(Int16Array.of(1, 2))
    end()
    const [socket] = await connection
    const heard = hears(socket)
    await vi.waitFor(() => expect(heard).toEqual([[1, 0, 2, 0], '{"type":"CloseStream"}']))
    writes(socket, 'TranscriptText', 'Hello')
    socket.close()
    await vi.waitFor(() => expect(said.at(-1)).toEqual({ id: 'a', text: 'Hello', ended: true }))
  })

  it("ends a dictation whose mic sends no more, as a closed page's, or never sent, given time to allow the mic", async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const never = await dictate()
    const neverHeard = hears(never.socket)
    vi.advanceTimersByTime(59_000)
    await vi.waitFor(() => expect(neverHeard).toEqual([]))
    vi.advanceTimersByTime(1_000)
    await vi.waitFor(() => expect(neverHeard).toEqual(['{"type":"CloseStream"}']))
    never.socket.close()

    const { hear, socket } = await dictate()
    const heard = hears(socket)
    vi.advanceTimersByTime(8_000)
    hear(Int16Array.of(1, 2))
    vi.advanceTimersByTime(8_000)
    await vi.waitFor(() => expect(heard).toEqual([[1, 0, 2, 0]]))
    vi.advanceTimersByTime(2_000)
    await vi.waitFor(() => expect(heard).toEqual([[1, 0, 2, 0], '{"type":"CloseStream"}']))
    socket.close()
  })

  it('begins a dictation once, as begun again its first connection would stay open', async () => {
    const { begin, end } = page()
    const sockets = []
    const heard = vi.fn()
    const connected = socket => sockets.push(socket.on('message', heard))
    claude.on('connection', connected)
    begin()
    begin()
    end()
    await vi.waitFor(() => expect(heard).toHaveBeenCalled())
    claude.off('connection', connected)
    expect(sockets).toHaveLength(1)
    sockets.forEach(socket => socket.close())
  })

  // What a dictation that never reached Claude says
  const failed = async options => {
    const { begin, said } = page(options)
    begin()
    await vi.waitFor(() => expect(said).toEqual([{ id: 'a', text: '', error: expect.any(String), ended: true }]))
    return said[0].error
  }

  it('ends with why, when the login expired and Claude Code cannot renew it', async () => {
    await signIn('old', Date.now() - HOUR)
    expect(await failed()).toContain('expired')
    expect(sdk.query).toHaveBeenCalledOnce()
  })

  it('ends with why, when Claude Code is not signed in', async () => {
    await rm(join(dir, '.credentials.json'))
    expect(await failed()).toContain('claude.ai sign-in')
  })

  it('ends with why, when Claude cannot be reached', async () => {
    expect(await failed({ _url: 'ws://localhost:1' })).toContain('ECONNREFUSED')
  })

  it("dictates only for the app's own pages", async () => {
    for (const at of ['https://evil.example/', 'blob:https://evil.example/1', 'about:blank', 'data:text/html,', '']) {
      expect(await failed({ at })).toBe("Only the app's own pages can dictate")
    }
    for (const at of ['http://localhost:5173/', 'app://app/index.html']) { // a dev server, and the scheme the app serves
      const { socket, said } = await dictate({ at })
      socket.close()
      await vi.waitFor(() => expect(said).toEqual([{ id: 'a', text: '', ended: true }]))
    }
  })

  it('warns that it is for local use only, unless told to be quiet', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    new ClaudeDictation({ _quiet: true })
    expect(warn).not.toHaveBeenCalled()
    new ClaudeDictation()
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[electron-claude-dictation\] For local use only/))
    warn.mockRestore()
  })
})
