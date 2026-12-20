# Fly Sprite Sessions

Build three Herdr mods that turn Fly.io Sprites into terminal-session hosts
without creating Herdr spaces:

- `sprite-spaces`: the Fly Sprites sidebar, including each Sprite's sessions
  and lifecycle controls.
- `sprite-space`: the New Sprite Session dialog.
- `sprite-terminal`: the title bar used by Fly Sprites terminal windows.

The central rule is: **never call `space.new`, `tab.new`, or `pane.split` for a
Sprite session.** A session is a Herdr Core terminal started with `hc run` and
identified by labels. It is shown in a `kind: "window"` overlay with a
terminal block. It is not part of Herdr's spaces layout.

![Fly Sprite Spaces](preview.png)

## What you see

All mods use `theme()` tokens. The panel fills its layout block and needs a
real height because its list is a `flex_1()` scroll area.

### Fly Sprites panel

The header is 30px high with 8px horizontal padding:

- Left: `Fly Sprites` in 11.5px medium `dim`, plus the Sprite count when
  nonzero.
- Right: `+` opens New Sprite Session and `↻` refreshes the list. Both are
  22×22px icon buttons with tooltips.

The body is one of:

- `Loading Sprites…`
- an error line in `blocked`
- a vertically scrolling list with 8px horizontal padding.

A Sprite row is 28px high, rounded 6px, with 8px horizontal padding and 7px
gaps. It contains a 6px Fly-status dot, the truncated Sprite name, an optional
session count, copy/fork/actions buttons, and the Fly status word.

- Clicking a Sprite with no sessions connects it and starts its first shell.
- Clicking a Sprite with sessions expands or collapses its session list.
  Sprites with sessions start expanded.
- The row remains a file-drop target for uploads to
  `/home/sprite/herdr-drops/`.

Expanded sessions are indented 27px. Each session row is 26px high and shows
a status dot, the session name, the current program name, and a × button.
Clicking the row opens that session's window. The × requires a second click
before ending the session.

Below the sessions is a `+ New session` row. While a session is starting it
reads `Starting session…`.

The `⋯` action row remains below the Sprite row with Start, Stop, Restart,
and Delete. Stop, Restart, and Delete require confirmation.

Status colors:

| Fly status | Dot and text |
|---|---|
| `running` | `ansi2` |
| `suspended` | `working` |
| `cold` or unknown | `dim` |

Session status dots use `working`, `blocked`, `done`, or `idle` when the
terminal reports one; otherwise they use `dim`.

### New Sprite Session dialog

A 520px dialog with `surface` background, 24px padding, and a 12px vertical
gap:

1. Title `Creating a new Sprite session`; detail
   `Allocating an isolated Fly.io environment…`.
2. Detail becomes `Creating <name>…`.
3. Title `Connecting Herdr to your Sprite`; detail
   `Installing herdr-core and opening a secure session…`.
4. Title `Starting your Sprite session`; detail is the Sprite name.
5. The dialog closes and a terminal window opens on the new shell.

On failure the title is `Couldn’t create the Sprite session`, the detail
contains the error and Sprite name, and the footer says the created Sprite is
left intact for inspection.

### Session window

`openOverlay` with `kind: "window"`, a stable `key` derived from the terminal
address, width 760, and height 480. Its layout is a column:

```js
{
  type: "column",
  background: "background",
  children: [
    {
      type: "block",
      size: { px: 30 },
      content: {
        mod: "sprite-terminal",
        props: { terminal: address, sprite, title },
      },
    },
    { type: "block", content: { terminal: address } },
  ],
}
```

The title bar shows a status dot, `<sprite> · <session>`, the current program,
and a × button. The × closes only the window; the session keeps running.
Because the overlay is a window, users can drag it by the title bar and click
into the terminal normally.

## Behavior

### Sessions

A session is started with:

```sh
hc run --on <sprite> --bg --json --keep --no-parent --no-notify \
  --label fly-sprites.sprite=<sprite> \
  --label fly-sprites.name=<name>
```

No command follows the options, so the Sprite user's shell starts.

Labels are the source of truth. `terminals()` is filtered to live terminals
whose `labels["fly-sprites.sprite"]` equals the Sprite name. Session names are
automatic: `shell`, `shell 2`, `shell 3`, skipping names already in use.

Do not add `herdr.space` or `herdr.tab` labels. Without those labels Herdr
does not adopt the terminal into its spaces layout.

Opening a session calls `openOverlay` and stores the returned overlay id by
terminal address. Reopening the same session uses the same window key, so it
replaces the existing window instead of making duplicates.

Ending a session runs `terminal.kill {terminal: address}` and closes the
stored overlay id. Closing only the window never kills the terminal.

### Connecting a Sprite

Before starting a session:

1. Ask `hc machine ls --json` whether the Sprite name is already a machine.
   The app's `machines()` is not enough here because it intentionally omits
   temporary machines.
2. If an existing machine is not temporary, convert it only when it has no
   spaces or live terminals: remove it and add it again with `--temp`. If it
   still has old spaces or sessions, stop and tell the person to close them
   once rather than hiding live work.
3. If the machine is absent, run
   `hc machine add --name <sprite> --via '<fly> sprites exec -o <org> -s
   <sprite> --stdin -- sh -c' --install --temp --json`.
4. Poll `hc machine ls --json` every 250ms for up to 20 seconds until that
   machine's `state` is `connected`.
5. Start the raw terminal with `hc run`.

`--temp` is essential. Herdr leaves temporary machines out of `machines()`
and the Spaces sidebar, but their terminals still appear in `terminals()`
and can be shown in terminal blocks. Without it, every Sprite would leave an
empty machine section with a "New space there" row.

Machine names are Sprite names. If a machine with that name already exists,
the mod uses it even if it points somewhere else.

### Lifecycle

- `start`: `fly sprites start -o <org> -s <sprite> --json`.
- `stop`: close known session windows, then
  `fly sprites stop -o <org> -s <sprite> --yes --json`.
- `restart`: close known session windows, stop, then start.
- `destroy`: close known session windows, destroy the Sprite, then best-effort
  `hc machine rm <sprite> --json`.

There is no space cleanup because the mod never creates spaces.

### Other actions

- Fork: first click arms, second creates a billable Sprite with
  `fly sprites fork`.
- Copy: writes the Sprite name to the clipboard and changes the glyph to ✓.
- Drop: `fly sprites file push ... /home/sprite/herdr-drops/`.
- Refresh: `fly sprites list -o <org> --json`, with a queued refresh if one
  is already running. A 30-second timer refreshes in the background.

## Files

```text
mods/sprite-space/main.js
mods/sprite-space/mod.json
mods/sprite-spaces/main.js
mods/sprite-spaces/mod.json
mods/sprite-terminal/main.js
mods/sprite-terminal/mod.json
keys.json
scripts/install.sh
scripts/check.sh
```

`mod.json` for all three mods uses `"place": "none"`. `sprite-space` is a
520px dialog and has a palette entry that runs `mod.open` with
`{name: "sprite-space"}`. `sprite-spaces` and `sprite-terminal` are only used
by layouts or the session window.

The optional `keys.json` binds `ctrl-shift-n` to `mod.open` for
`sprite-space`.

The installer copies all three mod folders. The checker runs `herdr-app
check` on all three.

## Constants

At the top of the two mods that call external programs:

```js
const ORG = "jay-miller-980-sprites-2";
const FLY = "/home/kjaymiller/.local/share/mise/installs/flyctl/latest/fly";
const HC = "/home/kjaymiller/.local/bin/hc";
```

Change these for another machine. `FLY` and `HC` may be bare command names.

## Watch out

- **Never create a space for a session.** This is the whole point of the
  design. Do not use `space.new`, `tab.new`, or `pane.split`.
- **Checks must stay free.** `herdr-app check` runs `init()`. The
  `if (checking()) return;` guard in `sprite-space` prevents billable Sprite
  creation. `sprite-spaces` skips its first refresh and timer while checking.
- **The title bar is a separate mod.** A terminal block cannot be embedded
  directly in a `mod` view. The window layout combines a title-bar mod block
  and a terminal block.
- **Keep overlay ids.** `openOverlay` returns the id needed by
  `closeOverlay`. The status output's generic `layout` label is not a reliable
  id to close later.
- **Do not use `setTimeout` or `setInterval`.** Use `cx.timer` if a delay is
  needed. Always use the callback's `cx`.
- **Sprite machines must be temporary.** A regular machine appears in the
  Spaces sidebar even with zero spaces. Add `--temp` and poll `hc machine
  ls --json`; `machines()` omits temporary machines.
- **Machine names are Sprite names.** Clean up stale Herdr machines or choose
  unique Sprite names.
- **Connection is asynchronous.** The 20s/250ms `hc machine ls --json`
  readiness poll is required after `machine add`.
- **Confirmation state is sticky.** Toast timeouts do not disarm fork or
  lifecycle confirmations.
- **The panel needs height.** Use a weighted child of a column or an explicit
  height.
- **No layout is shipped.** The user adds the `sprite-spaces` block to a
  personal layout.

## Done when

1. `herdr-app check` passes for all three mods, and checking creates no new
   `herdr-*` Sprite.
2. With the mods installed and the panel in a layout, `herdr-app status`
   reports no errors.
3. The Sprite list matches `fly sprites list -o <ORG> --json`, sorted by
   running/suspended/cold and then name.
4. Clicking a Sprite with no sessions starts a shell and opens a terminal
   window. `herdr-app ls` shows no new space.
5. Starting another session adds a row under the same Sprite, still without
   creating a space.
6. Closing a session window leaves its terminal live; clicking the session
   reopens a window on the same terminal.
7. Ending a session requires two clicks and removes its row.
8. Stop and Delete close known session windows and never call `space.close`.
9. New Sprite Session creates a labeled Sprite, connects Herdr Core, starts a
   labeled shell, and opens its window. A failure leaves the created Sprite
   intact.
10. `preview.png` exists beside this recipe and the image resolves.
