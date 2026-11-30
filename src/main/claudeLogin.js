import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'

const RENEW_BEFORE = 60_000
const RENEWS_WITHIN = 30_000
const CHECK_EVERY = 200
let renewing = null // one Claude Code session for all the dictations that find the login expiring

// Claude Code's claude.ai login as it keeps it on this computer: in its folder, or in the keychain (@macOS), under a name of
// that folder; null when never signed in. Undocumented: check it on a Claude Code update
async function readClaudeLogin() {
  const dir = process.env.CLAUDE_CONFIG_DIR
  const file = () => readFile(join(dir ?? join(homedir(), '.claude'), '.credentials.json'), 'utf8')
  const keychain = async () => {
    const name = dir ? `-${createHash('sha256').update(dir.normalize('NFC')).digest('hex').slice(0, 8)}` : ''
    return (await promisify(execFile)('/usr/bin/security', ['find-generic-password', '-s', `Claude Code-credentials${name}`, '-w'])).stdout
  }
  const kept = await (process.platform === 'darwin' ? keychain().catch(file) : file()).catch(() => null)
  return kept ? JSON.parse(kept).claudeAiOauth : null
}

export async function claudeAiToken() {
  let login = await readClaudeLogin()
  if (!login) throw new Error('Dictating needs a claude.ai sign-in: run `claude` and /login')
  if (login.expiresAt < Date.now() + RENEW_BEFORE) login = await (renewing ??= renew(login).finally(() => { renewing = null })) ?? login
  if (login.expiresAt < Date.now()) throw new Error('The claude.ai sign-in expired: run `claude` to renew it')
  return login.accessToken
}

// Only Claude Code renews the login, whenever it runs: a session of it does, through the Agent SDK when the app has it. One
// with no prompt, kept until it has saved the new login, as closed sooner the renewed one is lost: check it on a Claude Code update
async function renew(login) {
  let sdk
  try {
    sdk = await import('@anthropic-ai/claude-agent-sdk')
  } catch (err) {
    if (err.code === 'ERR_MODULE_NOT_FOUND') return
    throw err
  }
  const { CLAUDE_CODE_OAUTH_TOKEN, ...env } = process.env // a setup token would outrank the login, which then isn't renewed
  const session = sdk.query({ prompt: [], options: { settingSources: [], strictMcpConfig: true, persistSession: false, env } })
  let failed = false
  session.initializationResult().catch(() => { failed = true }) // as when Claude Code can't start
  try {
    for (const until = Date.now() + RENEWS_WITHIN; !failed && Date.now() < until; await sleep(CHECK_EVERY)) {
      const kept = await readClaudeLogin()
      if (kept?.expiresAt > login.expiresAt) return kept
    }
  } finally {
    session.close()
  }
}
