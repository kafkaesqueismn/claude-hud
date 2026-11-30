# claude-hud

A dark, terminal-style HUD for [Claude Code](https://claude.com/claude-code): one pane beside the chat: a live NOW panel and four quadrants.

```
■ CLAUDE//HUD                                   SECURE  2026-11-29 14:02
╭ ▍VITALS            cpu 12% ╮ ╭ ▍COMMAND               42 ops ╮
│ cpu   ███░░░░░░░  12% ld … │ │ › last prompt …               │
│ mem   █████░░░░░  48% 7/15G│ │ ✓ 14:01 Bash   Validate mod 2s│
│ ctx   ██░░░░░░░░  21% 42k… │ │ ◌ 14:02 Write  register.tsx … │
╰────────────────────────────╯ ╰──────────────────────────────╯
╭ ▍AGENDA            1 open  ╮ ╭ ▍VAULT             74 notes ╮
│  1 □ ship the hud    12-01 │ │ Sessions 19 · Projects 12 … │
```

- **NOW** — full-width panel on top: WHAT Claude is doing, HOW (the exact tool call: `$ command`, `edit file −a +b lines`, `grep /pattern/`…) and WHY (the reply text for that step, or its thinking when there is no text), live, coloured by phase: thinking, writing, acting, done.
- **VITALS** — CPU, memory, disk, swap, Claude context window %, rate limits, Mullvad VPN state, battery, model / turns / cost, uptime (every 3 s).
- **COMMAND** — your last prompt and every tool call Claude makes, live: ◌ running, ✓ ok, ✗ failed, with durations.
- **AGENDA** — open `- [ ]` tasks from `~/second-brain/Agenda.md`; a trailing `YYYY-MM-DD` (or `📅 YYYY-MM-DD`) is the due date, red when overdue, amber today.
- **VAULT** — an Obsidian vault at `~/second-brain`: notes per folder, today's `Log/` events, inbox count, recently edited notes (every 15 s).

Linux only (reads `/proc`, `/sys`, `df`); the VPN line uses the `mullvad` CLI if present.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install hud --marketplace kafkaesqueismn/claude-hud
```

Answer `y` to add the marketplace, then pick a scope. From a shell:

```
claude plugin install hud --marketplace kafkaesqueismn/claude-hud
```

In the desktop app: click + next to the prompt box, then Plugins, Add marketplace with `kafkaesqueismn/claude-hud`, then Add plugin.

## Use

- `/hud` — open the pane (it opens by itself on terminals 144+ columns wide)
- `/todo <task> [YYYY-MM-DD]` — add an agenda task
- `/done <n>` — tick off task n

Grid layout at 96+ columns, stacked below that.

## License

MIT
