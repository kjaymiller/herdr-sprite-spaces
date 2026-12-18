# Fly Sprite Spaces

A Herdr sidebar mod that turns Fly.io Sprites into native Herdr machines. The
sidebar lists every Sprite in one Fly organization, opens (or focuses) a Herdr
space on the selected Sprite, and carries the Sprite lifecycle controls:
create, fork, start, stop, restart, delete, copy its name, and drop files onto
it. A companion dialog, **New Sprite Space**, creates a Sprite, installs
herdr-core on it, waits for Herdr to connect, and opens the space. It is a mod,
not a layout: the person adds one block to a layout they already use.

![Fly Sprite Spaces](preview.png)

## What you see

The share contains two mods. `sprite-spaces` is the panel; `sprite-space` is
its create dialog. Both use `theme()` tokens, so all colors follow the active
Herdr theme rather than fixed hex values.

### The Fly Sprites panel

A vertical panel that fills its layout block (`size_full()`), root text 13px.
It has no width of its own; in the reference setup it sits in a 268px sidebar.
Give the block a real height (a weighted child of a column, or an explicit
height), because the list is a `flex_1()` scroll area and collapses without
one.

Top to bottom:

1. **Header**, 30px tall, 8px horizontal padding, space between left and right
   groups.
   - Left: `Fly Sprites` in 11.5px medium `dim`, then, when the list is
     nonempty, the Sprite count in 11px `dim` at 0.8 opacity.
   - Right: two 22×22px icon buttons, 6px radius, 14px glyphs, `dim` text.
     Hover gives `hover` background and `foreground` text; each has a tooltip.
     - `+` — tooltip `New Sprite Space`; opens the create dialog.
     - `↻` — tooltip `Refresh Sprites`; reloads the list now.
2. **Body**, exactly one of:
   - **Loading:** `Loading Sprites…`, 11.5px `dim`, 12px horizontal / 6px
     vertical padding.
   - **Error:** the error text in 11.5px `blocked`, same padding. An error
     replaces the list even if an earlier load succeeded.
   - **List:** a vertically scrolling area with 8px horizontal padding. Rows
     are separated by 2px inside each row container.

A Sprite row is a 28px-high rounded (6px) horizontal line with 8px horizontal
padding and 7px gaps. It is a click target and a file drop target.

- 6px round status dot, then the Sprite name at 12.5px, truncated. The name is
  `foreground` when any Herdr space has `machine === sprite.name`, otherwise
  `muted`. The row background is `selected` when that space is the active
  space; hovering any row uses `hover`.
- Three 22×22px icon buttons, same style as the header buttons:
  - `⧉` copy name (tooltip `Copy Sprite name`; after copying, glyph `✓` and
    tooltip `Copied`).
  - `⑂` fork (tooltip `Fork Sprite`; first click arms it: glyph `?`, tooltip
    `Click again to confirm fork`; while forking, glyph `…`).
  - `⋯` actions (tooltip `Sprite actions`; when open, `Hide Sprite actions`).
- A right-aligned status word at 10px: the raw Fly status (`running`,
  `suspended`, `cold`, or whatever Fly returns), or a busy word — `opening`,
  `forking`, `copying`, `starting`, `stopping`, `restarting`, `deleting`.
  Busy text is `accent`; otherwise it uses the status color.

Status colors:

| Fly status | Dot and status text |
|---|---|
| `running` | `ansi2` (green in the default theme) |
| `suspended` | `working` |
| `cold` or any unknown value | `dim` |

Rows sort by that status order (`running`, `suspended`, `cold`, unknown), then
alphabetically by name with `localeCompare`.

Expanding `⋯` adds an action row below the main row (21px left, 8px right, 4px
bottom padding, 4px gaps). Its buttons are 24px high, 8px horizontal padding,
5px radius, 11px text, `raised` background, `hover` on hover:

- `Start` when the Sprite is not `running`.
- `Stop` and `Restart` when it is `running`.
- `Delete` always, in `blocked` text.

Stop, Restart, and Delete become `Confirm stop`, `Confirm restart`, and
`Confirm delete` after the first click.

### The New Sprite Space dialog

A `dialog` overlay, 520px wide, `surface` background, 24px padding, 12px
vertical gap:

- Title at 18px semibold `foreground`; `blocked` when it has failed.
- Detail at 13px `muted`.
- Footer at 12px `dim`, 8px above it.

The normal sequence is:

1. Title `Creating a new Sprite Space`; detail
   `Allocating an isolated Fly.io environment…`; footer
   `This usually takes a few seconds.`
2. Detail becomes `Creating <name>…`.
3. Title `Connecting Herdr to your Sprite`; detail
   `Installing herdr-core and opening a secure session…`.
4. Title `Opening your Sprite Space`; detail is the Sprite name. The dialog
   closes itself and the new space appears.

On failure the title is `Couldn’t create the Sprite Space`, the detail is the
error plus a blank line and `Sprite: <name>` when a name was generated, and
the footer is
`Press Escape to close. Any created Sprite is left intact for inspection.`.

### Agent statuses

This mod does not draw agents and has no `working`, `blocked`, `done`, or
`idle` presentation. Do not add one. Agent status belongs to the host layout's
agents list. The only statuses here are the Fly Sprite lifecycle statuses
above.

## How it behaves

### Loading and refreshing

- On first live show, the panel runs `fly sprites list` and then refreshes on a
  30,000ms `cx.timer`. Hidden copies keep their timer, so keep the interval
  gentle.
- `↻` refreshes immediately. A refresh requested while one is in flight sets a
  queued flag; when the current request finishes, exactly one more refresh
  runs.
- A failed list command shows its stderr/stdout (or `Command exited with
  <code>`) in the error line. There is no empty-state message: a successful
  load with zero Sprites leaves the list blank under the header.

### Opening a Sprite

Clicking a row (not one of its buttons) does this:

1. If `spaces()` already has a space whose `machine` is the Sprite name, run
   `space.select {id}` on it. Never make a duplicate space.
2. Otherwise mark the row `opening`. If `machines()` has no machine with that
   name, run `hc machine add --install` using a `--via` command that runs
   `fly sprites exec … --stdin -- sh -c`.
3. Poll `machines()` every 250ms for up to 20 seconds until the machine exists
   with `layout === "ready"`.
4. Run `space.new {name: sprite.name, machine: sprite.name, focus: true}`.

Failures post an error toast titled `Couldn’t open <name>` for 15 seconds and
clear the `opening` label. A machine that was added stays added; clicking the
row again reuses it.

### Buttons, confirmations, and drops

- **Copy:** writes the Sprite name to the clipboard with
  `cx.write_to_clipboard`. The `✓`/`Copied` feedback lasts until another name
  is copied; there is no timeout.
- **Fork:** the first click only arms the button and posts a `Fork <name>?`
  toast (`Click the fork button again to create a copy.`). The second click on
  the same Sprite runs `fly sprites fork` and posts `Forked <name>`; the new
  Sprite appears on a later refresh. Clicking fork on a different Sprite moves
  the armed state there instead.
- **Actions:** `⋯` toggles that row's action row. Several rows can be expanded
  at once. Toggling any row clears the pending lifecycle confirmation.
- **Start:** runs immediately.
- **Stop / Restart / Delete:** the first click arms the action and posts a
  toast; the second click on the same action runs it. The toast's timeout does
  not disarm it. Stop/Restart say
  `This interrupts running processes. Click the action again to confirm.`
  Delete says
  `This permanently deletes the Sprite and its checkpoints. Click Delete again to confirm.`
  and uses the `warning` level.
- **Restart:** implemented as stop, then start; the Fly CLI has no single
  restart subcommand.
- **Delete:** after `fly sprites destroy`, best-effort closes every Herdr
  space whose `machine` is that Sprite (`space.close {id, confirmed: true}`,
  errors swallowed), then runs `hc machine rm <name> --json` if the machine is
  still known.
- **Drop:** dropping OS files/folders on a row uploads them with
  `fly sprites file push --parents --recursive` to
  `/home/sprite/herdr-drops/`. The row shows `copying` while it runs. There is
  no destination picker, progress bar, cancel, or custom drag payload; Herdr's
  mod API cannot make a Sprite row a drag source.
- All success/error toasts use `notify()`; none has a click action.

### Creating a Sprite Space

Triggers:

- `Ctrl-Shift-N` from the included `keys.json` (`mod.open` with
  `{name: "sprite-space"}`).
- The command palette entry `New Sprite Space` (keywords
  `fly sprite sandbox remote new space`).
- The panel header's `+` button.

The dialog generates `herdr-` + `Date.now().toString(36)` + up to four
base-36 characters from `Math.random().toString(36).slice(2,6)`, creates the
Sprite with the label `env:herdr`, adds it as a Herdr machine with
`hc machine add --install`, waits up to 20 seconds for `layout === "ready"`,
then closes its own overlay **before** calling `space.new`. Herdr rejects
structural commands while a modal dialog is open, so that ordering is
required.

If any step fails, the Sprite (and any machine already added) is left intact.
If the failure happens before the overlay closes, the dialog shows the error
and stays open until Escape. If no overlay id remains (it was opened without
one, or the failure happened after the dialog closed), it also posts the
error as a toast.

### Keys

| Key | Action |
|---|---|
| `Ctrl-Shift-N` | Open New Sprite Space (`mod.open`, `{"name":"sprite-space"}`) |
| `Escape` | Herdr's normal dialog close; the mod binds no keys itself |

There are no `mod:sprite-space` or `mod:sprite-spaces` key sections and no
`on_key_down` handlers. Check the person's existing `keys.json` before taking
`Ctrl-Shift-N` from them.

## Built from

### Files

```
mods/
  sprite-space/
    main.js          New Sprite Space dialog
    mod.json
  sprite-spaces/
    main.js          Fly Sprites panel
    mod.json
keys.json            optional global Ctrl-Shift-N binding
RECIPE.md
preview.png
```

There is deliberately no `layouts/` folder. The recipient adds the panel to a
personal layout; the optional `keys.json` is merged into theirs.

`mods/sprite-spaces/mod.json`:

```json
{
  "place": "none",
  "title": "Fly Sprites"
}
```

`mods/sprite-space/mod.json`:

```json
{
  "place": "none",
  "title": "New Sprite Space",
  "overlay": {
    "kind": "dialog",
    "width": 520
  },
  "palette": [
    {
      "title": "New Sprite Space",
      "command": "mod.open",
      "args": { "name": "sprite-space" },
      "words": "fly sprite sandbox remote new space"
    }
  ]
}
```

`keys.json`:

```json
{
  "global": {
    "ctrl-shift-n": {
      "command": "mod.open",
      "args": { "name": "sprite-space" }
    }
  }
}
```

Both mods use `"place": "none"`: Herdr must not dock them automatically. The
panel is placed by a layout; the dialog is opened on demand.

### Host layout block

Add this block wherever the panel should live (for example between the spaces
and agents lists in a sidebar column):

```json
{
  "id": "fly-sprites",
  "type": "block",
  "content": { "mod": "sprite-spaces" },
  "size": { "weight": 1 },
  "min": 90
}
```

The block needs a definite height. In the reference layout it is one of three
weighted children (spaces, Fly Sprites, agents) in a 268px-wide sidebar; each
has `weight: 1` and `min: 90`. The mod uses no `props()` in the panel and no
shipped Herdr mods. The dialog reads only `props().overlay`.

### Code shape

`sprite-spaces/main.js` default-exports `class SpriteSpaces extends View`.

- `init(_props, cx)`: initialize instance state (`sprites`, `loading`,
  `refreshing`, `refreshQueued`, `error`, and the per-Sprite `opening`,
  `forking`, `dropping`, `lifecycle`, `actions` maps, plus `copied`,
  `forkArmed`, `confirmAction`). If `checking()` is false, refresh once and
  start `cx.timer.every(30000, …)`.
- `refresh(cx)`: `cx.spawn` the list command; parse `{ "sprites": [...] }`;
  sort; set `error`/`loading`; `cx.notify()`; drain a queued refresh.
- `openSprite(sprite, cx)`, `copyName(sprite, cx)`,
  `forkSprite(sprite, cx)`, `dropFiles(sprite, paths, cx)`,
  `toggleActions(sprite, cx)`, `lifecycleAction(sprite, action, cx)`, and a
  small `fly(args, timeout)` helper that throws on a nonzero exit.
- Render helpers `button(...)`, `actionButton(...)`, and
  `statusColor(t, status)` build the rows. The icon and action button click
  handlers call `cx.stop_propagation()` so they do not also open the Sprite.


`sprite-space/main.js` default-exports `class SpriteSpace extends View`.

- `init(_props, cx)`: set the initial title/detail/`failed`, save
  `props()?.overlay`, and **return immediately if `checking()`**. Otherwise
  `cx.spawn` the create → machine-add → readiness-poll → open sequence.
- `render()`: the three-line dialog described above; no timers and no
  `close()` cleanup.

Herdr APIs used:

| Mod | Imports from `herdr` | Context calls |
|---|---|---|
| `sprite-spaces` | `checking`, `exec`, `machines`, `notify`, `run`, `spaces`, `theme` | `cx.spawn`, `cx.timer.every`, `cx.sleep`, `cx.notify`, `cx.write_to_clipboard`, `cx.stop_propagation` |
| `sprite-space` | `checking`, `exec`, `machines`, `notify`, `props`, `run`, `theme` | `cx.spawn`, `cx.sleep`, `cx.notify` |

App commands used: `space.select`, `space.new`, `space.close`, `mod.open`,
`overlay.close`. There is no `fetch`, no `localStorage`, no direct file I/O,
and no `hc()` helper call; all process execution goes through `exec`.

### Programs run

All are local `exec` calls (no `on` option), with the timeout shown:

```sh
# list, 30s
<FLY> sprites list -o <ORG> --json

# open an existing Sprite, 180s
<HC> machine add --name <sprite> \
  --via '<FLY> sprites exec -o <ORG> -s <sprite> --stdin -- sh -c' \
  --install --json

# create, 180s
<FLY> sprites create -o <ORG> --skip-console --label env:herdr <name>

# fork, 300s
<FLY> sprites fork <sprite> -o <ORG> --json

# upload, 300s
<FLY> sprites file push -o <ORG> -s <sprite> --parents --recursive \
  <local paths...> /home/sprite/herdr-drops/

# lifecycle, 300s each
<FLY> sprites start -o <ORG> -s <sprite> --json
<FLY> sprites stop -o <ORG> -s <sprite> --yes --json
<FLY> sprites destroy -o <ORG> -s <sprite> --yes --json

# best-effort cleanup after delete, 30s
<HC> machine rm <sprite> --json
```

Restart is `stop` followed by `start`. `--via` is passed to `hc machine add`
as one string argument; keep `--stdin -- sh -c` intact.

### Constants to change

At the top of both `main.js` files:

```js
const ORG = "jay-miller-980-sprites-2";
const FLY = "/home/kjaymiller/.local/share/mise/installs/flyctl/latest/fly";
const HC = "/home/kjaymiller/.local/bin/hc";
```

`FLY` and `HC` may be bare command names if Herdr's environment finds them.

### Art

No images, SVGs, fonts, or other assets. The only glyphs are text: `+`, `↻`,
`⧉`, `✓`, `⑂`, `?`, `⋯`, `…`.

## Watch out

- **Change the constants.** `ORG`, `FLY`, and `HC` are machine-specific. A
  fresh build must not ship the author's org or absolute paths. `exec` uses
  the person's real environment; test from the Herdr app, not only from a
  shell where `fly` and `hc` happen to be on PATH.
- **Prerequisites are real.** The Fly CLI must support `fly sprites` (not the
  legacy standalone `sprite` command), be authenticated (`fly auth login` or
  `SPRITE_TOKEN`), and have permission to list/create/exec Sprites in `ORG`.
  `hc machine add --install` needs a Herdr core version that supports remote
  install.
- **Checks must stay free.** `herdr-app check` runs `init()`. The
  `if (checking()) return;` guard in the dialog is what prevents a check from
  creating a billable Sprite; the panel likewise skips its first refresh and
  timer while checking. Do not move creation to module scope or remove these
  guards.
- **Close the dialog before `space.new`.** Structural commands are rejected
  while a modal overlay is open. The dialog calls
  `run("overlay.close", {id: props().overlay})` first. If you rebuild this as a
  pane instead of an overlay, that close is unnecessary.
- **Machine names are Sprite names.** If a Herdr machine with the same name
  already exists, the mod skips `machine add` and uses it, even if it points
  somewhere else. Clean up stale machines or choose unique Sprite names.
- **Connection is asynchronous.** `machines()` discovers the new core after
  `machine add`; the 20s/250ms readiness poll is required. On timeout the
  Sprite and machine remain, and clicking the row retries from the
  machine-add step (skipped if it already exists).
- **Confirmation state is sticky.** The 8–10 second toast timeouts do not
  disarm fork or lifecycle confirmations. Only another fork click, another
  lifecycle click, or toggling an action row changes them. Copy feedback also
  never resets on its own.
- **Delete cleanup is best effort.** Space-close errors are swallowed, and the
  `hc machine rm` result is not checked; a cleanup failure can produce a
  `Couldn’t destroy <name>` toast after the Sprite is already gone.
- **The list has no empty state and no per-row error state.** A failed refresh
  replaces the whole list with the error line; a successful empty list is
  blank.
- **Drops are one-way and fixed-destination.** Only external file paths are
  handled; non-file drags do nothing. Everything lands in
  `/home/sprite/herdr-drops/`. The mod cannot drag a Sprite row elsewhere.
- **The panel needs height.** `size_full()` + `flex_1()` + `min_h(0)` only
  works inside a block with a definite height. A bare block in an unsized
  row/column can render nothing.
- **No layout is shipped.** Do not invent a `layouts/` folder for this share.
  Add the block above to an existing personal layout. `place: "none"` means
  installing the folders alone shows nothing.
- **Do not commit generated files.** Herdr writes `gpui-kit.d.ts` and
  `jsconfig.json` into mod folders on load/check; they are not source.
- **Use the callback's `cx`.** Never save a context for later. Timers and
  spawned tasks belong to the copy that started them; `cx.notify()` redraws
  that copy.

## Done when

1. `herdr-app check mods/sprite-space` and
   `herdr-app check mods/sprite-spaces` both exit 0. To prove the check is
   safe, list Sprites before and after: no new `herdr-*` Sprite appears.
2. With the two mod folders installed and the block added to a personal
   layout, `herdr-app status` reports no layout or mod errors, and the panel
   shows `Fly Sprites`, then either `Loading Sprites…`, an error, or the
   sorted list.
3. With valid `ORG`/`FLY`/`HC` and Fly auth, the list matches
   `fly sprites list -o <ORG> --json`: running first, then suspended, then
   cold, alphabetical within each group; the header count matches.
4. Clicking a Sprite with no Herdr space adds the machine
   (`hc machine ls` shows it), waits for readiness, and opens a space named
   after the Sprite. Clicking it again selects that same space and creates no
   duplicate.
5. `⧉` puts the Sprite name on the clipboard and changes to `✓`; `⋯` reveals
   Start/Stop/Restart/Delete as appropriate for the current status.
6. Forking takes two clicks: the first creates nothing and only arms/toasts;
   the second creates a Sprite that appears in the list (possibly on the next
   30s refresh).
7. Dropping a test file on a row puts it at
   `/home/sprite/herdr-drops/<file>` inside that Sprite (open a terminal there
   and `ls` the directory).
8. Start, Stop, Restart, and Delete change the Fly status on the next refresh;
   Delete also removes the row, closes the Sprite's Herdr spaces, and removes
   the Herdr machine. Stop/Restart/Delete each require the confirming second
   click.
9. `Ctrl-Shift-N` (after merging `keys.json`) opens the 520px dialog. A valid
   create walks through the three titles, closes itself, and leaves a new
   `herdr-*` Sprite with label `env:herdr`, a connected Herdr machine, and a
   focused space. For a failure after creation (for example, a bad `HC`), the
   dialog stays open with the error, Escape closes it, and the created Sprite
   is still present.
10. `preview.png` exists beside this recipe and the `![Fly Sprite Spaces]`
    image resolves; the share contains `mods/` but no `layouts/` folder.