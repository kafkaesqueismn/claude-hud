export type Vitals = {
  cpu: number; mem: number; memUsedGb: number; memTotalGb: number; swap: number
  disk: number; diskFree: string; load: string; uptime: string
  bat: number | null; batState: string; vpn: string; relay: string
  model: string; ctx: number; ctxTokens: number; ctxWindow: number
  cost: number | null; limits: { kind: string; pct: number; resets: string }[]; turns: number
}
export type Cmd = { id: string; tool: string; label: string; ok: boolean | null; at: number; ms: number; why: string }
export type Mind = {
  phase: 'idle' | 'thinking' | 'writing' | 'acting' | 'waiting'
  why: string; whyFrom: 'thinking' | 'text' | ''
  what: string; how: string; tool: string
  step: number; model: string; effort: string; at: number
}
export type Task = { text: string; done: boolean; due: string }
export type Vault = {
  total: number; folders: { name: string; n: number }[]; sessions: string[]
  recent: string[]; logToday: number; inbox: number
}

declare module 'claude-code' {
  interface PluginState {
    hud: {
      vitals: Shaped<Vitals | null>
      cmds: Shaped<Cmd[]>
      prompt: Shaped<string>
      mind: Shaped<Mind>
      agenda: Shaped<Task[]>
      vault: Shaped<Vault | null>
    }
  }
}
