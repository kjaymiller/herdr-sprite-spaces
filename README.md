# Herdr Sprite Spaces

Native [Fly.io Sprite](https://sprites.dev)-backed spaces for the
[Herdr](https://herdr.dev) app.

This is the small custom bridge between Herdr and Sprites:

- **Sprite Spaces** lists the Sprites in your organization in a Herdr sidebar.
  Selecting one connects it as a Herdr machine and opens a native Herdr space
  on that machine.
- **New Sprite Space** creates a Sprite, installs/connects Herdr core, waits for
  the machine to become ready, and opens a space there.

It is complementary to the
[`superfly/herdr-sprites-plugin`](https://github.com/superfly/herdr-sprites-plugin).
That plugin runs a Sprite-backed coding agent in a local Herdr pane. These mods
provide a different workflow: **the Sprite itself becomes a Herdr machine with
native spaces, tabs, panes, and terminals**.

## What is in this repo

This repository is a Herdr **mod share**: a `mods/` folder, an optional
`keys.json`, a `RECIPE.md` build brief, and a `preview.png`. It intentionally
has no `layouts/` folder; add the panel to a personal layout yourself.

```text
mods/sprite-space/       New Sprite Space dialog
mods/sprite-spaces/      Fly Sprites sidebar
keys.json                Optional Ctrl-Shift-N binding for the dialog
RECIPE.md                Brief for rebuilding the mods from scratch
preview.png              Screenshot of the Fly Sprites panel
scripts/install.sh       Copies the mods into a Herdr app home
scripts/check.sh         Runs Herdr's mod checks
```

Herdr generates `gpui-kit.d.ts` and `jsconfig.json` inside mod folders. They are
intentionally not committed.

## Requirements

- Herdr app and Herdr core (`herdr-app` and `hc`)
- The latest [Fly CLI](https://fly.io/docs/flyctl/) (`fly`), including the
  `fly sprites` commands
- Fly authentication via `fly auth login`, or a Sprites API token in
  `SPRITE_TOKEN`
- Permission to list/create Sprites and use `fly sprites exec` in your
  organization
- A Herdr core version supported by `hc machine add --install`

The mods currently contain machine-specific defaults near the top of each
`main.js`:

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

The installer copies only `main.js` and `mod.json` for each mod into
`${HERDR_APP_HOME:-~/.config/herdr-app}/mods/`. Existing files are backed up
before replacement.

The mods use `"place": "none"`, so installing them does not change your
window. To add the sidebar, put this block in a personal layout (see
`RECIPE.md` for sizing guidance):

```json
{
  "id": "fly-sprites",
  "type": "block",
  "content": { "mod": "sprite-spaces" },
  "size": { "weight": 1 },
  "min": 90
}
```

To enable the **New Sprite Space** keyboard shortcut, merge `keys.json` into
your Herdr `keys.json`:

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

## Usage

- Press **Ctrl-Shift-N** to create a Sprite and open a Herdr space on it.
- Use the **Fly Sprites** sidebar to refresh and open existing Sprites.
- Click a Sprite row to open or select its Herdr space.
- Click **⧉** to copy the Sprite's name to the clipboard.
- Click **⑂** twice to fork a Sprite. The second click confirms creation of a
  new billable Sprite. Forks copy the source filesystem checkpoint, config,
  labels, and network policy.
- Drop local files or folders onto a Sprite row to upload them to
  `/home/sprite/herdr-drops/` in that Sprite.
- Click **⋯** for lifecycle actions:
  - **Start** starts a stopped, suspended, or cold Sprite.
  - **Stop** gracefully stops a running Sprite.
  - **Restart** stops and then starts it; the Fly CLI has no single `restart`
    subcommand.
  - **Delete** permanently destroys the Sprite and its checkpoints, then makes
    a best-effort attempt to close its Herdr spaces and forget the machine.
- Stop, Restart, and Delete require a second confirming click. Stop and
  Restart interrupt running processes and disconnect Herdr terminals on that
  Sprite. Delete cannot be undone.
- A Sprite that already has a Herdr space is selected instead of duplicated.
- A newly created Sprite is left intact if a later connection step fails, so it
  can be inspected or retried.

### Drag-and-drop limits

Herdr's mod API does not currently expose arbitrary draggable sidebar rows or
custom drag payloads, so a Sprite row cannot be dragged into a space as a
"Sprite object." It does support dropping external files onto a plain layout
element, which is what the upload action uses. For Sprite-level operations,
the panel uses buttons instead.

## How it works

The mods are intentionally thin glue around the Fly CLI and Herdr core. They
use the current `fly sprites` command surface, not the legacy standalone
`sprite` command:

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
  --install --json
```

Once Herdr reports that the remote machine's layout is ready, the mod calls
`space.new` with that machine. Herdr core and Sprites provide the persistent
terminals and environment; these mods do not implement durability themselves.

## Check

```sh
./scripts/check.sh
```

This runs `herdr-app check` against both mods. The checks load the mods without
creating billable Sprites.

## License

MIT