# Herdr Sprite Spaces

Fly.io Sprite-backed **terminal sessions** for the
[Herdr](https://herdr.dev) app.

This mod share keeps Sprite sessions out of Herdr's Spaces area:

- **Fly Sprites** lists the Sprites in your Fly organization. Expanding a
  Sprite shows the terminal sessions running on that Sprite.
- **New session** starts a persistent shell on the Sprite through
  `herdr-core`. It does **not** create a Herdr space, tab, or pane.
- Clicking a session opens it in a **Fly Sprites-owned terminal window**.
  Closing that window leaves the session running; ending the session is an
  explicit action.
- **New Sprite Session** creates a Sprite, installs/connects Herdr Core, starts
  its first shell session, and opens that session's window.

The important distinction is that these are Herdr Core terminals, not Herdr
spaces. They are visible to core APIs such as `hc ls` and the mod API's
`terminals()`, but they do not appear in the Spaces sidebar and do not need
space cleanup when a Sprite stops or is deleted.

Sprite machines are added with `hc machine add --temp`. Herdr omits temporary
machines from `machines()` and the Spaces sidebar, while still allowing their
terminals to be listed and displayed. This is what keeps an empty "New space
there" section from appearing for every Sprite you have opened.

## What is in this repo

```text
mods/sprite-space/       New Sprite Session dialog
mods/sprite-spaces/      Fly Sprites sidebar and session list
mods/sprite-terminal/    Title bar for Fly Sprites terminal windows
keys.json                Optional Ctrl-Shift-N binding for the dialog
RECIPE.md                Build brief for the mods
preview.png              Screenshot
scripts/install.sh       Copies the mods into a Herdr app home
scripts/check.sh         Runs Herdr's mod checks
```

Herdr generates `gpui-kit.d.ts` and `jsconfig.json` inside mod folders. They
are intentionally not committed.

## Requirements

- Herdr app and Herdr core (`herdr-app` and `hc`)
- The latest [Fly CLI](https://fly.io/docs/flyctl/) (`fly`), including the
  `fly sprites` commands
- Fly authentication via `fly auth login`, or a Sprites API token in
  `SPRITE_TOKEN`
- Permission to list/create/exec Sprites in your organization
- A Herdr core version supported by `hc machine add --install`

The mods contain machine-specific defaults near the top of each `main.js`:

```js
const ORG = "jay-miller-980-sprites-2";
const FLY = "/home/kjaymiller/.local/share/mise/installs/flyctl/latest/fly";
const HC = "/home/kjaymiller/.local/bin/hc";
```

Change these before installing on another machine. `FLY` and `HC` can be
command names if both executables are on the environment PATH used by Herdr.

## Install

```sh
git clone https://github.com/kjaymiller/herdr-sprite-spaces.git
cd herdr-sprite-spaces
./scripts/install.sh
```

The installer copies `main.js` and `mod.json` for all three mods into
`${HERDR_APP_HOME:-~/.config/herdr-app}/mods/`. Existing files are backed up
before replacement.

The mods use `"place": "none"`, so installing them does not change your
window. To add the sidebar, put this block in a personal layout:

```json
{
  "id": "fly-sprites",
  "type": "block",
  "content": { "mod": "sprite-spaces" },
  "size": { "weight": 1 },
  "min": 90
}
```

To enable the **New Sprite Session** keyboard shortcut, merge `keys.json`
into your Herdr `keys.json`:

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

### One-time migration from Sprite Spaces

Older versions of this project created a native Herdr space for each Sprite.
This version never calls `space.new`. Existing spaces created by the old
version are not deleted automatically; close them once from Herdr's Spaces
sidebar. New sessions will not recreate them.

## Usage

- Click a Sprite with no sessions to connect it and start its first shell.
- Click a Sprite with sessions to expand or collapse its session list.
- Click **+ New session** under a Sprite to start another shell.
- Click a session to open or replace its Fly Sprites terminal window.
- Close the terminal window with its **×** title-bar button. The shell keeps
  running.
- Click the **×** on a session row, then confirm, to end that session.
- Press **Ctrl-Shift-N** to create a new Sprite and open its first session.
- Click **↗** to open a Sprite's web URL when it has one.
- Click **⧉** to copy a Sprite name.
- Click **⑂** twice to fork a Sprite. The second click confirms creation of a
  new billable Sprite.
- Drop local files or folders onto a Sprite row to upload them to
  `/home/sprite/herdr-drops/`.
- Click **⋯** for Start, Stop, Restart, and Delete. Stop, Restart, and Delete
  require a second confirming click.

Sessions are discovered from labels on Herdr Core terminals:

```text
fly-sprites.sprite=<sprite name>
fly-sprites.name=<session name>
```

That means the session list survives sidebar reloads and app restarts for as
long as the terminals exist in Herdr Core. It also means the mods do not need
a separate session database.

## How it works

For each new session, the mod runs the equivalent of:

```sh
hc run --on <sprite> --bg --json --keep --no-parent --no-notify \
  --label fly-sprites.sprite=<sprite> \
  --label fly-sprites.name=<name>
```

No command is supplied, so the Sprite user's shell starts. The terminal has
no `herdr.space` or `herdr.tab` label, so Herdr does not adopt it into the
spaces layout.

The session window is a Herdr `kind: "window"` overlay whose layout contains
a `sprite-terminal` title-bar block and a terminal block:

```js
{
  type: "block",
  content: { terminal: "<sprite>/<terminal-id>" }
}
```

The window is only a view. Closing it does not end the terminal. Killing the
terminal from the session list closes its window and removes the session.

Sprite lifecycle operations still use the Fly CLI:

```sh
fly sprites create -o <org> --skip-console --label env:herdr <name>
fly sprites list -o <org> --json
fly sprites fork <name> -o <org> --json
fly sprites file push -o <org> -s <name> --parents --recursive \
  <local-paths>... /home/sprite/herdr-drops/
fly sprites start -o <org> -s <name> --json
fly sprites stop -o <org> -s <name> --yes --json
fly sprites destroy -o <org> -s <name> --yes --json
hc machine add --name <name> \
  --via 'fly sprites exec -o <org> -s <name> --stdin -- sh -c' \
  --install --temp --json
```

## Check

```sh
./scripts/check.sh
```

This runs `herdr-app check` against all three mods. The checks load the mods
without creating billable Sprites.

## Limits

- A Herdr Core terminal is still a core terminal. Other mods using
  `terminals()` or tools using `hc ls` can see it; "only in Fly Sprites"
  refers to Herdr's Spaces UI and layout.
- Session survival across Sprite stop/restart depends on the Sprite and
  `herdr-core` lifecycle. The mod does not snapshot processes itself.
- Terminal windows need the `sprite-terminal` mod installed. The install
  script installs it alongside the other two.

## License

MIT
