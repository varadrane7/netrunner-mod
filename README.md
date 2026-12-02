# NetRunner

A cyberpunk HUD mod for Claude Code. It uses red-on-black lines, cyan for interactive accents and a single yellow emphasis per region. Chamfered frames, label tabs and microtext draw on cyberpunk game interfaces; no icons, logos or layouts are copied.

## Install

At the prompt of a terminal session:

```
/plugin install netrunner --marketplace varadrane7/netrunner-mod
```

From a shell:

```bash
claude plugin install netrunner --marketplace varadrane7/netrunner-mod
```

In the desktop app: click + next to the prompt box, then Plugins, Add marketplace with `varadrane7/netrunner-mod`, then Add plugin.

## What it draws

| Part | Where | What |
| --- | --- | --- |
| HUD strip | band above the prompt | `NETRUNNER` hero tab, model, segmented context meter with a peak cap, cost, daemon (subagent) count, motion level, `1: NETWATCH` button. A second row appears while a turn runs, showing a microtext serial and live turn counters. |
| Spinner | spinner line | In-world verb for the mode (`UPLINKING`, `COMPILING`, `JACKING IN`…), a marching chevron run `›»››` and the turn's call count |
| Tool rows | transcript (terminal) | Status bar `▌`, the tool name in caps, the target and a status chip: `RUN` cyan, `DONE` green, `FAULT` red, `ICE BREACH` red fill for denied calls |
| Error line | under a failed tool row | The reason in red.alert |
| Turn footer | end of each turn (terminal) | `▌ BAKED 48s »» TURN CLOSED` |
| NetWatch pane | `/netwatch` | Tabs `AGENTS · TOOLS · LOG` (hotkeys `1` `2` `3`), chamfered daemon cards, the tool log, the event log, a key legend and a serial |
| Toasts | at most one per turn | Context compaction, or a background agent finishing while the session is quiet |

Message bodies, the prompt box and the permission prompt keep their stock look.

## Commands

- `/netwatch [agents|tools|log]` opens the NetWatch pane, optionally on a given tab. Esc closes it.
- `/cyber motion off|low|high` sets the animation level (stored across sessions).
  - `off`: no animation.
  - `low` (default): chevron march, meter ease, pulse on cards waiting for you.
  - `high`: everything in `low`, plus glitch-in when the pane opens, a scan sweep, the ticking data stream and log lines that type on.
- `/cyber theme red|clouds` switches the palette. `clouds` is a magenta/violet variant.
- `/cyber` with no arguments shows the current settings.

Animations run only while their state lasts, such as a running turn or a pane opening. No timer runs while the session is idle.

## Font tip

The look comes from case, spacing and box glyphs, so any monospace font works. A squared face such as **Rajdhani Mono**-style fonts, **Share Tech Mono**, **JetBrains Mono** or **Iosevka** gets closest. Check that `╲` lines up with `─` in your font, because the chamfered corners rely on it.

## Privacy

NetRunner makes no network calls. It reads the session's own usage, model and agent list through the mods API, and it stores only its two settings (`cyber.motion`, `cyber.theme`) in the local plugin store.

## Developing

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

```bash
claude --plugin-dir .
```

## Disclaimer

NetRunner is an unofficial fan-style project. It is not affiliated with, endorsed by or sponsored by CD PROJEKT RED, R. Talsorian Games, Wizards of the Coast, Null Signal Games or Anthropic. All trademarks belong to their owners.

## License

MIT. See [LICENSE](LICENSE).
