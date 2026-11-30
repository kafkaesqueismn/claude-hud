import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Cmd, Mind, Task, Vault, Vitals } from '../types'

const PANE = 'hud'
const TITLE = '▌HUD'
const VAULT_DIR = 'second-brain'

const vitalsA = atom({ plugin: 'hud', key: 'vitals' } as const, null, { shape: 'vitals-1' })
const cmdsA = atom({ plugin: 'hud', key: 'cmds' } as const, [], { shape: 'cmds-2' })
const IDLE: Mind = { phase: 'idle', why: '', whyFrom: '', what: '', how: '', tool: '', step: 0, model: '', effort: '', at: 0 }
const mindA = atom({ plugin: 'hud', key: 'mind' } as const, IDLE, { shape: 'mind-1' })
const promptA = atom({ plugin: 'hud', key: 'prompt' } as const, '', { shape: 'prompt-1' })
const agendaA = atom({ plugin: 'hud', key: 'agenda' } as const, [], { shape: 'agenda-1' })
const vaultA = atom({ plugin: 'hud', key: 'vault' } as const, null, { shape: 'vault-1' })

// phosphor palette
const C = {
  fg: '#c5c8c6',
  dim: '#5c6370',
  rule: '#3a3f4b',
  acc: '#5af78e',
  cyan: '#57c7ff',
  amber: '#f3f99d',
  red: '#ff5c57',
  mag: '#ff6ac1',
}

let home = ''
let prevCpu: { idle: number; total: number } | null = null

const one = (s: unknown, n: number) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, Math.max(0, n - 1)) + '…' : t
}
const base = (p: unknown) => String(p ?? '').split('/').pop() ?? ''
const pad = (s: string, n: number) => (s.length >= n ? s.slice(0, n) : s + ' '.repeat(n - s.length))
const level = (p: number) => (p >= 85 ? C.red : p >= 60 ? C.amber : C.acc)
const bar = (p: number, w: number) => {
  const f = Math.round((Math.max(0, Math.min(100, p)) / 100) * w)
  return '█'.repeat(f) + '░'.repeat(Math.max(0, w - f))
}
const hhmm = (ms: number) => {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function label(e: Record<string, unknown>): string {
  const pick = (...k: string[]) => k.map(x => e[x]).find(v => typeof v === 'string' && v) as string | undefined
  switch (e.tool) {
    case 'Bash': return pick('description', 'command') ?? ''
    case 'Read': case 'Edit': case 'Write': case 'NotebookEdit': return base(pick('file_path', 'notebook_path'))
    case 'Grep': case 'Glob': return pick('pattern') ?? ''
    case 'Agent': return pick('description') ?? ''
    case 'Skill': return pick('skill') ?? ''
    case 'WebFetch': return pick('url') ?? ''
    case 'WebSearch': return pick('query') ?? ''
    default: return pick('description', 'action', 'query', 'path', 'url') ?? ''
  }
}

function how(e: Record<string, unknown>): string {
  const s = (k: string) => (typeof e[k] === 'string' ? (e[k] as string) : '')
  const n = (k: string) => (typeof e[k] === 'string' ? (e[k] as string).split('\n').length : 0)
  const t = String(e.tool ?? '')
  switch (t) {
    case 'Bash': return `$ ${s('command')}`
    case 'Read': return `read ${s('file_path')}${e.offset ? ` @${e.offset}` : ''}`
    case 'Edit': return `edit ${s('file_path')}  −${n('old_string')} +${n('new_string')} lines${e.replace_all ? ' (all)' : ''}`
    case 'Write': return `write ${s('file_path')}  ${n('content')} lines`
    case 'Grep': return `grep /${s('pattern')}/ ${s('path') || '.'}${s('glob') ? ' ' + s('glob') : ''}`
    case 'Glob': return `glob ${s('pattern')} ${s('path')}`
    case 'Agent': return `spawn ${s('subagent_type') || 'agent'}: ${s('prompt')}`
    case 'Skill': return `skill ${s('skill')} ${s('args')}`
    case 'WebFetch': return `fetch ${s('url')}`
    case 'WebSearch': return `search "${s('query')}"`
    default: {
      const { tool: _t, tool_use_id: _i, ...rest } = e as any
      try { return `${t.replace(/^mcp__/, '')} ${JSON.stringify(rest)}` } catch { return t }
    }
  }
}

// newest reasoning, trimmed to start on a sentence boundary
function tail(txt: string, n = 700): string {
  const t = txt.replace(/\s+/g, ' ').trim()
  if (t.length <= n) return t
  const cut = t.slice(-n)
  const b = cut.search(/[.!?:]\s+[A-Z(`]/)
  return '…' + (b >= 0 && b < n / 3 ? cut.slice(b + 1).trimStart() : cut)
}

async function sh($: any, argv: string[]): Promise<string> {
  try {
    const r = await $.process.run(argv, { timeoutMs: 5000 })
    return r.stdout
  } catch {
    return ''
  }
}

async function readText($: any, p: string): Promise<string> {
  try { return await $.fs.read(p) } catch { return '' }
}

async function refreshVitals($: any) {
  const [stat, mem, load, up, df, vpn, bcap, bstat] = await Promise.all([
    readText($, '/proc/stat'),
    readText($, '/proc/meminfo'),
    readText($, '/proc/loadavg'),
    readText($, '/proc/uptime'),
    sh($, ['df', '-P', '-h', home || '/']),
    sh($, ['mullvad', 'status']),
    sh($, ['sh', '-c', 'cat /sys/class/power_supply/BAT*/capacity 2>/dev/null | head -1']),
    sh($, ['sh', '-c', 'cat /sys/class/power_supply/BAT*/status 2>/dev/null | head -1']),
  ])

  let cpu = 0
  const cl = stat.split('\n')[0]?.trim().split(/\s+/).slice(1).map(Number) ?? []
  if (cl.length >= 5) {
    const idle = (cl[3] ?? 0) + (cl[4] ?? 0)
    const total = cl.reduce((a, b) => a + b, 0)
    if (prevCpu && total > prevCpu.total) cpu = 100 * (1 - (idle - prevCpu.idle) / (total - prevCpu.total))
    prevCpu = { idle, total }
  }
  const kb = (k: string) => Number(new RegExp(`^${k}:\\s+(\\d+)`, 'm').exec(mem)?.[1] ?? 0)
  const mt = kb('MemTotal'), ma = kb('MemAvailable'), st = kb('SwapTotal'), sf = kb('SwapFree')
  const dfl = df.trim().split('\n')[1]?.split(/\s+/) ?? []
  const secs = Number(up.split(' ')[0] ?? 0)
  const d = Math.floor(secs / 86400), h = Math.floor((secs % 86400) / 3600), m = Math.floor((secs % 3600) / 60)
  const vpnLine = vpn.split('\n')[0]?.trim() ?? ''
  const relay = /Relay:\s+(\S+)/.exec(vpn)?.[1] ?? ''

  let model = '', ctx = 0, ctxTokens = 0, ctxWindow = 0, cost: number | null = null, turns = 0
  let limits: Vitals['limits'] = []
  try {
    const u = await $.session.usage()
    ctx = u.context.percent ?? 0
    ctxTokens = u.context.tokens ?? 0
    ctxWindow = u.context.window ?? 0
    cost = u.cost?.usd ?? null
    limits = (u.rateLimits ?? []).map((r: any) => ({ kind: String(r.kind), pct: r.percentUsed, resets: r.resetsAt ?? '' }))
  } catch {}
  try { model = await $.session.model() } catch {}
  try { turns = await $.session.turns() } catch {}

  const v: Vitals = {
    cpu: Math.round(cpu),
    mem: mt ? Math.round((100 * (mt - ma)) / mt) : 0,
    memUsedGb: (mt - ma) / 1048576,
    memTotalGb: mt / 1048576,
    swap: st ? Math.round((100 * (st - sf)) / st) : 0,
    disk: Number((dfl[4] ?? '0').replace('%', '')),
    diskFree: dfl[3] ?? '?',
    load: load.split(' ').slice(0, 3).join(' '),
    uptime: d ? `${d}d ${h}h` : `${h}h ${m}m`,
    bat: bcap.trim() ? Number(bcap.trim()) : null,
    batState: bstat.trim(),
    vpn: vpnLine || 'unknown',
    relay,
    model, ctx: Math.round(ctx), ctxTokens, ctxWindow, cost, limits, turns,
  }
  await update($, vitalsA, () => v)
}

async function refreshAgenda($: any) {
  const txt = await readText($, `${home}/${VAULT_DIR}/Agenda.md`)
  const tasks: Task[] = []
  for (const line of txt.split('\n')) {
    const mm = /^\s*[-*] \[( |x|X)\] (.+)$/.exec(line)
    if (!mm) continue
    const raw = mm[2] ?? ''
    const DUE = /(?:📅|due:)?\s*(\d{4}-\d{2}-\d{2})\s*$/
    const due = DUE.exec(raw)?.[1] ?? ''
    tasks.push({ done: mm[1] !== ' ', due, text: raw.replace(DUE, '').trim() })
  }
  await update($, agendaA, () => tasks)
}

async function refreshVault($: any) {
  const root = `${home}/${VAULT_DIR}`
  const out = await sh($, ['find', root, '-name', '*.md', '-not', '-path', '*/.*', '-printf', '%T@\t%P\n'])
  if (!out) return
  const rows = out.trim().split('\n').map(l => {
    const [t, p] = l.split('\t')
    return { t: Number(t), p: p ?? '' }
  })
  const counts = new Map<string, number>()
  for (const r of rows) {
    const top = r.p.includes('/') ? r.p.split('/')[0]! : '·root'
    counts.set(top, (counts.get(top) ?? 0) + 1)
  }
  const sessions = rows
    .filter(r => r.p.startsWith('Sessions/') && /\d{4}-\d{2}-\d{2}/.test(r.p))
    .map(r => base(r.p).replace(/\.md$/, ''))
    .sort()
    .reverse()
  const recent = rows
    .filter(r => !r.p.startsWith('Log/'))
    .sort((a, b) => b.t - a.t)
    .map(r => `${hhmm(r.t * 1000)} ${r.p.replace(/\.md$/, '')}`)
  const d = new Date()
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const log = await readText($, `${root}/Log/${today}.md`)
  const v: Vault = {
    total: rows.length,
    folders: [...counts.entries()].filter(([k]) => k !== '·root').map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n),
    sessions: sessions.slice(0, 8),
    recent: recent.slice(0, 8),
    logToday: log.split('\n').filter(l => l.startsWith('- `')).length,
    inbox: counts.get('Inbox') ?? 0,
  }
  await update($, vaultA, () => v)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    home = (await sh($, ['printenv', 'HOME'])).trim()
    await $.command.register({ name: 'hud', description: 'Open the HUD pane (vitals · command · agenda · vault)' })
    await $.command.register({ name: 'todo', description: 'Add a task to the HUD agenda (vault Agenda.md)', argumentHint: '<task> [📅 YYYY-MM-DD]' })
    await $.command.register({ name: 'done', description: 'Tick off HUD agenda task by number', argumentHint: '<n>' })

    void refreshVitals($)
    void refreshAgenda($)
    void refreshVault($)
    $.clock.every(3000, () => void refreshVitals($))
    $.clock.every(15000, () => { void refreshAgenda($); void refreshVault($) })

    void $.ui.open({ id: PANE, title: TITLE }).then(r => {
      if (!r.isPlaced) $.ui.toast(`HUD waiting (${r.reason}) — type /hud to open it`)
    })
    return next(e)
  })

  on('command.run', { command: 'hud' }, async $ => {
    const r = await $.ui.open({ id: PANE, title: TITLE })
    return { text: r.isPlaced ? 'HUD online.' : `HUD not placed: ${r.reason}` }
  })

  on('command.run', { command: 'todo' }, async ($, e) => {
    const t = e.args.trim()
    if (!t) return { text: 'usage: /todo <task> [📅 YYYY-MM-DD]' }
    const p = `${home}/${VAULT_DIR}/Agenda.md`
    let txt = await readText($, p)
    if (!txt) txt = '---\ntype: agenda\ntags: [agenda]\n---\n# Agenda\n\n← [[Home]]\n\n'
    if (!txt.endsWith('\n')) txt += '\n'
    await $.fs.write(p, `${txt}- [ ] ${t}\n`)
    await refreshAgenda($)
    return { text: `+ ${t}` }
  })

  on('command.run', { command: 'done' }, async ($, e) => {
    const n = Number(e.args.trim())
    const p = `${home}/${VAULT_DIR}/Agenda.md`
    const lines = (await readText($, p)).split('\n')
    let k = 0
    for (let i = 0; i < lines.length; i++) {
      if (/^\s*[-*] \[ \] /.test(lines[i]!) && ++k === n) {
        lines[i] = lines[i]!.replace('[ ]', '[x]')
        await $.fs.write(p, lines.join('\n'))
        await refreshAgenda($)
        return { text: `✓ ${lines[i]!.replace(/^\s*[-*] \[x\] /, '')}` }
      }
    }
    return { text: `no open task #${e.args.trim()}` }
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.text && !e.text.startsWith('/')) await update($, promptA, () => e.text)
    const r = await next(e)
    return r
  })

  on('turn.step', async function* ($, e, next) {
    let think = '', say = '', last = 0
    const base = { step: e.index, model: e.model, effort: e.effort === undefined ? '' : String(e.effort), at: Date.now() }
    await update($, mindA, (m): Mind => ({ ...m, ...base, phase: 'thinking', what: e.index === 0 ? 'reading your prompt' : 'reading tool results', how: `${e.messageCount} messages in context` }))
    const push = async (patch: Partial<Mind>, force = false) => {
      const now = Date.now()
      if (!force && now - last < 350) return
      last = now
      const why = say.trim().length > 20 ? tail(say) : tail(think)
      const whyFrom: Mind['whyFrom'] = say.trim().length > 20 ? 'text' : think ? 'thinking' : ''
      await update($, mindA, (m): Mind => ({ ...m, ...patch, ...(why ? { why, whyFrom } : {}) }))
    }
    for await (const c of next(e)) {
      if (c.kind === 'thinking') { think += c.text; await push({ phase: 'thinking' }) }
      else if (c.kind === 'text') { say += c.text; await push({ phase: 'writing', what: 'writing to you', how: '' }) }
      else if (c.kind === 'tool') { await push({ phase: 'acting', tool: c.name, what: `preparing ${c.name}`, how: '…' }, true) }
      yield c
    }
    await push({}, true)
  })

  on('tool.call', async ($, e, next) => {
    const m0 = await read($, mindA)
    await update($, mindA, (m): Mind => ({ ...m, phase: 'acting', tool: e.tool, what: label(e as any) || e.tool, how: how(e as any), at: Date.now() }))
    const c: Cmd = { id: e.tool_use_id, tool: e.tool, label: label(e as any), ok: null, at: Date.now(), ms: 0, why: m0.why }
    await update($, cmdsA, l => [...l, c].slice(-60))
    const r = await next(e)
    const ok = !('deny' in r && r.deny) && !r.isError
    await update($, cmdsA, l => l.map(x => (x.id === c.id ? { ...x, ok, ms: Date.now() - x.at } : x)))
    await update($, mindA, (m): Mind => (m.how === how(e as any) ? { ...m, phase: 'waiting', what: `${ok ? 'done' : 'failed'}: ${m.what}` } : m))
    return r
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const [v, cmds, prompt, agenda, vault, mind] = await Promise.all([
      read($, vitalsA), read($, cmdsA), read($, promptA), read($, agendaA), read($, vaultA), read($, mindA),
    ])
    const W = e.props.bodyColumns || e.viewport?.columns || 80
    const H = Math.max(16, (e.viewport?.rows ?? 40) - 2)
    const wide = W >= 96
    const colW = wide ? Math.floor((W - 1) / 2) : W
    const inner = colW - 4
    const nowH = Math.max(7, Math.min(12, Math.floor(H * 0.32)))
    const avail = H - 1 - nowH
    const secH = Math.max(5, wide ? Math.floor(avail / 2) : Math.floor(avail / 4))
    const body = Math.max(3, secH - 3)

    const Sec = (p: { title: string; tag?: string; children: any }) => (
      <Box flexDirection="column" width={colW} height={secH} borderStyle="round" borderColor={C.rule} paddingX={1} overflow="hidden">
        <Box flexDirection="row" justifyContent="space-between">
          <Text color={C.acc} bold>{`▍${p.title}`}</Text>
          <Text color={C.dim}>{p.tag ?? ''}</Text>
        </Box>
        {p.children}
      </Box>
    )
    const Meter = (p: { k: string; pct: number; note: string }) => {
      const bw = Math.max(6, Math.min(24, inner - 6 - 5 - p.note.length - 2))
      return (
        <Box flexDirection="row">
          <Text color={C.dim}>{pad(p.k, 6)}</Text>
          <Text color={level(p.pct)}>{bar(p.pct, bw)}</Text>
          <Text color={C.fg}>{` ${String(p.pct).padStart(3)}% `}</Text>
          <Text color={C.dim}>{one(p.note, Math.max(0, inner - 6 - bw - 6))}</Text>
        </Box>
      )
    }
    const KV = (p: { k: string; v: string; c?: string }) => (
      <Box flexDirection="row">
        <Text color={C.dim}>{pad(p.k, 6)}</Text>
        <Text color={p.c ?? C.fg}>{one(p.v, inner - 6)}</Text>
      </Box>
    )

    // ── VITALS
    const vrows: any[] = []
    if (!v) vrows.push(<Text color={C.dim}>booting sensors…</Text>)
    else {
      vrows.push(<Meter k="cpu" pct={v.cpu} note={`ld ${v.load}`} />)
      vrows.push(<Meter k="mem" pct={v.mem} note={`${v.memUsedGb.toFixed(1)}/${v.memTotalGb.toFixed(0)}G`} />)
      vrows.push(<Meter k="disk" pct={v.disk} note={`${v.diskFree} free`} />)
      vrows.push(<Meter k="ctx" pct={v.ctx} note={v.ctxWindow ? `${Math.round(v.ctxTokens / 1000)}k/${Math.round(v.ctxWindow / 1000)}k` : ''} />)
      for (const l of v.limits) vrows.push(<Meter k={l.kind.slice(0, 5)} pct={Math.round(l.pct)} note={l.resets ? `↻${l.resets.slice(11, 16)}` : ''} />)
      const vpnOk = /^connected/i.test(v.vpn)
      vrows.push(<KV k="vpn" v={`${vpnOk ? '●' : '○'} ${v.vpn.toLowerCase()} ${v.relay}`} c={vpnOk ? C.acc : C.red} />)
      if (v.bat !== null) vrows.push(<KV k="bat" v={`${v.bat}% ${v.batState.toLowerCase()}`} c={v.bat < 20 ? C.red : C.fg} />)
      vrows.push(<KV k="model" v={`${v.model}  t${v.turns}${v.cost !== null ? `  $${v.cost.toFixed(2)}` : ''}`} c={C.cyan} />)
      vrows.push(<KV k="up" v={`${v.uptime}  swap ${v.swap}%`} />)
    }

    // ── COMMAND
    const crows: any[] = []
    if (prompt) crows.push(<Text color={C.mag}>{`› ${one(prompt, inner - 2)}`}</Text>)
    const shown = cmds.slice(-(body - (prompt ? 1 : 0))).reverse()
    if (!shown.length) crows.push(<Text color={C.dim}>idle. awaiting input_</Text>)
    for (const c of shown) {
      const mark = c.ok === null ? '◌' : c.ok ? '✓' : '✗'
      const mc = c.ok === null ? C.amber : c.ok ? C.acc : C.red
      const dur = c.ok === null ? '…' : c.ms >= 1000 ? `${(c.ms / 1000).toFixed(1)}s` : `${c.ms}ms`
      const head = `${hhmm(c.at)} ${pad(c.tool.replace(/^mcp__/, ''), 6)} `
      crows.push(
        <Box flexDirection="row">
          <Text color={mc}>{`${mark} `}</Text>
          <Text color={C.dim}>{head}</Text>
          <Text color={C.fg}>{one(c.label, Math.max(0, inner - head.length - dur.length - 3))}</Text>
          <Text color={C.dim}>{` ${dur}`}</Text>
        </Box>,
      )
    }

    // ── AGENDA
    const open = agenda.filter(t => !t.done)
    const todayIso = new Date().toISOString().slice(0, 10)
    const arows: any[] = []
    if (!open.length) arows.push(<Text color={C.dim}>clear. /todo &lt;task&gt; to add</Text>)
    open.slice(0, body).forEach((t, i) => {
      const dc = !t.due ? C.dim : t.due < todayIso ? C.red : t.due === todayIso ? C.amber : C.cyan
      const due = t.due ? ` ${t.due.slice(5)}` : ''
      arows.push(
        <Box flexDirection="row">
          <Text color={C.dim}>{`${String(i + 1).padStart(2)} □ `}</Text>
          <Text color={C.fg}>{one(t.text, inner - 5 - due.length)}</Text>
          <Text color={dc}>{due}</Text>
        </Box>,
      )
    })

    // ── VAULT
    const vlrows: any[] = []
    if (!vault) vlrows.push(<Text color={C.dim}>indexing vault…</Text>)
    else {
      vlrows.push(<Text color={C.cyan}>{one(vault.folders.map(f => `${f.name} ${f.n}`).join(' · '), inner)}</Text>)
      vlrows.push(<KV k="log" v={`${vault.logToday} events today · inbox ${vault.inbox}`} />)
      const room = Math.max(1, body - 3)
      vlrows.push(<Text color={C.dim}>── recent</Text>)
      for (const r of vault.recent.slice(0, room)) vlrows.push(<Text color={C.fg}>{one(r, inner)}</Text>)
    }

    // ── NOW: what / how / why
    const PH: Record<string, string> = { idle: C.dim, thinking: C.mag, writing: C.cyan, acting: C.amber, waiting: C.acc }
    const stale = mind.phase !== 'idle' && Date.now() - mind.at > 120000
    const ph = stale ? 'idle' : mind.phase
    const ni = W - 4
    const whyLines = Math.max(1, nowH - 5)
    const nowSec = (
      <Box flexDirection="column" width={W} height={nowH} borderStyle="round" borderColor={PH[ph] ?? C.rule} paddingX={1} overflow="hidden">
        <Box flexDirection="row" justifyContent="space-between">
          <Text color={PH[ph] ?? C.acc} bold>{`▍NOW · ${ph.toUpperCase()}${ph === 'thinking' || ph === 'acting' ? ' ◌' : ''}`}</Text>
          <Text color={C.dim}>{mind.model ? `step ${mind.step + 1} · ${mind.model}${mind.effort ? ` · effort ${mind.effort}` : ''}` : ''}</Text>
        </Box>
        <Box flexDirection="row">
          <Text color={C.dim}>{'WHAT  '}</Text>
          <Text color={C.fg} bold>{one(mind.what || 'nothing — waiting for you', ni - 6)}</Text>
        </Box>
        <Box flexDirection="row">
          <Text color={C.dim}>{'HOW   '}</Text>
          <Text color={C.amber}>{one(mind.how || (mind.tool ? mind.tool : '—'), ni - 6)}</Text>
        </Box>
        <Box flexDirection="row">
          <Text color={C.dim}>{'WHY   '}</Text>
          <Box flexDirection="column" width={ni - 6} height={whyLines} overflow="hidden" justifyContent="flex-end">
            <Text color={mind.whyFrom === 'thinking' ? C.mag : C.fg} italic={mind.whyFrom === 'thinking'}>
              {mind.why ? one(mind.why, (ni - 6) * whyLines - 4) : '—'}
            </Text>
          </Box>
        </Box>
        <Text color={C.dim}>{mind.whyFrom ? `      ↳ from my ${mind.whyFrom === 'thinking' ? 'thinking' : 'reply text'}` : ''}</Text>
      </Box>
    )

    const now = new Date()
    const clock = `${now.toISOString().slice(0, 10)} ${hhmm(now.getTime())}`
    const head = (
      <Box flexDirection="row" justifyContent="space-between" width={W}>
        <Text color={C.acc} bold>{'■ CLAUDE//HUD'}</Text>
        <Text color={C.dim}>{`${v ? (/^connected/i.test(v.vpn) ? 'SECURE' : 'EXPOSED') : '----'}  ${clock}`}</Text>
      </Box>
    )
    const s1 = <Sec title="VITALS" tag={v ? `cpu ${v.cpu}%` : ''}>{vrows.slice(0, body)}</Sec>
    const s2 = <Sec title="COMMAND" tag={`${cmds.length} ops`}>{crows}</Sec>
    const s3 = <Sec title="AGENDA" tag={`${open.length} open`}>{arows}</Sec>
    const s4 = <Sec title="VAULT" tag={vault ? `${vault.total} notes` : ''}>{vlrows.slice(0, body)}</Sec>

    return wide ? (
      <Box flexDirection="column">
        {head}
        {nowSec}
        <Box flexDirection="row" gap={1}>{s1}{s2}</Box>
        <Box flexDirection="row" gap={1}>{s3}{s4}</Box>
      </Box>
    ) : (
      <Box flexDirection="column">{head}{nowSec}{s1}{s2}{s3}{s4}</Box>
    )
  })
}
