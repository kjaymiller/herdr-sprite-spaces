import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  checking,
  closeOverlay,
  exec,
  focused,
  notify,
  openOverlay,
  run,
  setShared,
  shared,
  spaces,
  terminals,
  theme,
} from "herdr";

const ORG = "jay-miller-980-sprites-2";
const FLY = "/home/kjaymiller/.local/share/mise/installs/flyctl/latest/fly";
const HC = "/home/kjaymiller/.local/bin/hc";

const SPRITE_LABEL = "fly-sprites.sprite";
const SESSION_LABEL = "fly-sprites.name";
const WINDOW_PREFIX = "fly-sprite-session:";
const WINDOWS_KEY = "fly-sprites.windows";

const STATUS_ORDER = { running: 0, suspended: 1, cold: 2 };

function message(result) {
  return (result.stderr || result.stdout || `Command exited with ${result.code}`).trim();
}

function byStatusThenName(a, b) {
  const rank = (STATUS_ORDER[a.status] ?? 3) - (STATUS_ORDER[b.status] ?? 3);
  return rank || a.name.localeCompare(b.name);
}

function sessionSprite(terminal) {
  return terminal?.labels?.[SPRITE_LABEL] || null;
}

function sessionName(terminal) {
  return terminal?.labels?.[SESSION_LABEL] || terminal?.name || "shell";
}

function sessionWindowKey(address) {
  return `${WINDOW_PREFIX}${address}`;
}

function windowRegistry() {
  const value = shared(WINDOWS_KEY);
  return value && typeof value === "object" ? value : {};
}

function rememberWindow(address, overlay) {
  setShared(WINDOWS_KEY, { ...windowRegistry(), [address]: overlay });
}

function forgetWindow(address) {
  const windows = { ...windowRegistry() };
  if (!windows[address]) return;
  delete windows[address];
  setShared(WINDOWS_KEY, windows);
}

function openSessionWindow(address, sprite, title) {
  const overlay = openOverlay({
    kind: "window",
    key: sessionWindowKey(address),
    width: 760,
    height: 480,
    layout: {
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
    },
  });
  rememberWindow(address, overlay);
  return overlay;
}

export default class SpriteSpaces extends View {
  init(_props, cx) {
    this.sprites = [];
    this.loading = true;
    this.refreshing = false;
    this.refreshQueued = false;
    this.error = "";
    this.expanded = {};
    this.sessionBusy = {};
    this.forking = {};
    this.dropping = {};
    this.lifecycle = {};
    this.actions = {};
    this.copied = "";
    this.forkArmed = "";
    this.confirmAction = "";
    this.confirmKill = "";
    this.windows = {};

    if (!checking()) {
      this.refresh(cx);
      cx.timer.every(30000, (cx) => this.refresh(cx));
    }
  }

  refresh(cx) {
    if (this.refreshing) {
      this.refreshQueued = true;
      return;
    }
    this.refreshing = true;
    cx.spawn(async (cx) => {
      try {
        const result = await exec(FLY, ["sprites", "list", "-o", ORG, "--json"], { timeout: 30000 });
        if (result.code !== 0) throw new Error(message(result));
        const data = JSON.parse(result.stdout || "{}");
        this.sprites = (data.sprites ?? []).slice().sort(byStatusThenName);
        this.error = "";
      } catch (error) {
        this.error = `${error?.message ?? error}`;
      } finally {
        this.loading = false;
        this.refreshing = false;
        cx.notify();
        if (this.refreshQueued) {
          this.refreshQueued = false;
          this.refresh(cx);
        }
      }
    });
  }

  sessionsFor(spriteName) {
    return terminals()
      .filter((terminal) => terminal.state === "live" && sessionSprite(terminal) === spriteName)
      .sort((a, b) => (a.created_ms ?? 0) - (b.created_ms ?? 0));
  }

  async coreMachine(name) {
    const result = await exec(HC, ["machine", "ls", "--json"], { timeout: 30000 });
    if (result.code !== 0) throw new Error(message(result));
    const data = JSON.parse(result.stdout || "{}");
    return (data.machines ?? []).find((machine) => machine.name === name) ?? null;
  }

  async waitForMachine(name, cx) {
    const deadline = Date.now() + 20000;
    for (;;) {
      const machine = await this.coreMachine(name);
      if (machine?.state === "connected") return;
      if (Date.now() > deadline) {
        throw new Error("Herdr did not finish connecting to this Sprite. Start it, then try again.");
      }
      await cx.sleep(250);
    }
  }

  async ensureMachine(sprite, cx) {
    let machine = await this.coreMachine(sprite.name);

    // Older versions added Sprites as regular machines, which makes Herdr's
    // Spaces sidebar show an empty machine section. Convert an empty one to a
    // temporary machine; those stay out of spaces() and machines().
    if (machine && !machine.temporary) {
      const hasSpaces = spaces().some((space) => space.machine === sprite.name);
      const hasTerminals = terminals().some(
        (terminal) => terminal.state === "live" && terminal.address.startsWith(`${sprite.name}/`),
      );
      if (hasSpaces || hasTerminals) {
        throw new Error(
          `${sprite.name} still has regular Herdr spaces or sessions. Close them once, then try again.`,
        );
      }
      const removed = await exec(HC, ["machine", "rm", sprite.name, "--json"], { timeout: 30000 });
      if (removed.code !== 0) throw new Error(message(removed));
      machine = null;
    }

    if (!machine) {
      const via = `${FLY} sprites exec -o ${ORG} -s ${sprite.name} --stdin -- sh -c`;
      const result = await exec(
        HC,
        ["machine", "add", "--name", sprite.name, "--via", via, "--install", "--temp", "--json"],
        { timeout: 180000 },
      );
      if (result.code !== 0) throw new Error(message(result));
    }

    await this.waitForMachine(sprite.name, cx);
  }

  nextSessionName(spriteName) {
    const used = new Set(this.sessionsFor(spriteName).map(sessionName));
    let n = 1;
    while (used.has(n === 1 ? "shell" : `shell ${n}`)) n++;
    return n === 1 ? "shell" : `shell ${n}`;
  }

  async createSession(sprite, cx) {
    if (this.sessionBusy[sprite.name]) return;

    this.sessionBusy[sprite.name] = true;
    this.expanded[sprite.name] = true;
    cx.notify();
    try {
      await this.ensureMachine(sprite, cx);
      const name = this.nextSessionName(sprite.name);
      const result = await exec(
        HC,
        [
          "run",
          "--on", sprite.name,
          "--bg",
          "--json",
          "--keep",
          "--no-parent",
          "--no-notify",
          "--label", `${SPRITE_LABEL}=${sprite.name}`,
          "--label", `${SESSION_LABEL}=${name}`,
        ],
        { timeout: 30000 },
      );
      if (result.code !== 0) throw new Error(message(result));

      const data = JSON.parse(result.stdout || "{}");
      if (!data.address) throw new Error("herdr-core did not return a terminal address.");
      this.openSession(
        { address: data.address, labels: { [SPRITE_LABEL]: sprite.name, [SESSION_LABEL]: name } },
        cx,
      );
    } catch (error) {
      notify({
        title: `Couldn’t open a session on ${sprite.name}`,
        body: `${error?.message ?? error}`,
        level: "error",
        timeout: 15000,
      });
    } finally {
      delete this.sessionBusy[sprite.name];
      cx.notify();
    }
  }

  openSession(session, cx) {
    const sprite = sessionSprite(session);
    const title = sessionName(session);
    this.windows[session.address] = openSessionWindow(session.address, sprite, title);
    cx.notify();
  }

  toggleSprite(sprite, cx) {
    const sessions = this.sessionsFor(sprite.name);
    if (sessions.length === 0) {
      this.createSession(sprite, cx);
      return;
    }
    const expanded = this.expanded[sprite.name] ?? true;
    this.expanded[sprite.name] = !expanded;
    cx.notify();
  }

  closeSpriteWindows(spriteName) {
    const prefix = `${spriteName}/`;
    const known = { ...windowRegistry(), ...this.windows };
    for (const [address, overlay] of Object.entries(known)) {
      if (!address.startsWith(prefix)) continue;
      try {
        closeOverlay(overlay);
      } catch {
        // The window may already have closed with its terminal.
      }
      delete this.windows[address];
      forgetWindow(address);
    }
  }

  killSession(session, cx) {
    if (this.confirmKill !== session.address) {
      this.confirmKill = session.address;
      cx.notify();
      notify({
        title: `End ${sessionName(session)} on ${sessionSprite(session)}?`,
        body: "Click the × again to end this terminal session.",
        timeout: 8000,
      });
      return;
    }

    this.confirmKill = "";
    try {
      run("terminal.kill", { terminal: session.address });
      const overlay = this.windows[session.address];
      if (overlay) {
        try {
          closeOverlay(overlay);
        } catch {
          // The terminal ending also closes its window.
        }
        delete this.windows[session.address];
      }
      forgetWindow(session.address);
      notify({ title: `Ended ${sessionName(session)}`, timeout: 5000 });
    } catch (error) {
      notify({
        title: `Couldn’t end ${sessionName(session)}`,
        body: `${error?.message ?? error}`,
        level: "error",
        timeout: 15000,
      });
    }
    cx.notify();
  }

  openSpriteUrl(sprite, cx) {
    const url = typeof sprite.url === "string" ? sprite.url.trim() : "";
    if (!url) return;
    try {
      cx.open_url(url);
    } catch (error) {
      notify({
        title: `Couldn’t open ${sprite.name}`,
        body: `${error?.message ?? error}`,
        level: "error",
        timeout: 15000,
      });
    }
  }

  copyName(sprite, cx) {
    cx.write_to_clipboard(sprite.name);
    this.copied = sprite.name;
    cx.notify();
  }

  forkSprite(sprite, cx) {
    if (this.forking[sprite.name]) return;

    // Forking creates a billable Sprite, so require a second click.
    if (this.forkArmed !== sprite.name) {
      this.forkArmed = sprite.name;
      cx.notify();
      notify({
        title: `Fork ${sprite.name}?`,
        body: "Click the fork button again to create a copy.",
        timeout: 8000,
      });
      return;
    }

    this.forkArmed = "";
    this.forking[sprite.name] = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const result = await exec(
          FLY,
          ["sprites", "fork", sprite.name, "-o", ORG, "--json"],
          { timeout: 300000 },
        );
        if (result.code !== 0) throw new Error(message(result));
        notify({
          title: `Forked ${sprite.name}`,
          body: "The copy will appear in the Sprites list shortly.",
          timeout: 10000,
        });
        this.refresh(cx);
      } catch (error) {
        notify({
          title: `Couldn’t fork ${sprite.name}`,
          body: `${error?.message ?? error}`,
          level: "error",
          timeout: 15000,
        });
      } finally {
        delete this.forking[sprite.name];
        cx.notify();
      }
    });
  }

  dropFiles(sprite, paths, cx) {
    if (!paths?.length || this.dropping[sprite.name]) return;

    const destination = "/home/sprite/herdr-drops/";
    this.dropping[sprite.name] = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const result = await exec(
          FLY,
          [
            "sprites", "file", "push",
            "-o", ORG,
            "-s", sprite.name,
            "--parents",
            "--recursive",
            ...paths,
            destination,
          ],
          { timeout: 300000 },
        );
        if (result.code !== 0) throw new Error(message(result));
        notify({
          title: `Copied to ${sprite.name}`,
          body: `${paths.length} item${paths.length === 1 ? "" : "s"} → ${destination}`,
          timeout: 10000,
        });
      } catch (error) {
        notify({
          title: `Couldn’t copy to ${sprite.name}`,
          body: `${error?.message ?? error}`,
          level: "error",
          timeout: 15000,
        });
      } finally {
        delete this.dropping[sprite.name];
        cx.notify();
      }
    });
  }

  async fly(args, timeout = 300000) {
    const result = await exec(FLY, args, { timeout });
    if (result.code !== 0) throw new Error(message(result));
    return result;
  }

  toggleActions(sprite, cx) {
    this.actions[sprite.name] = !this.actions[sprite.name];
    this.confirmAction = "";
    cx.notify();
  }

  lifecycleAction(sprite, action, cx) {
    if (this.lifecycle[sprite.name]) return;

    if (action !== "start") {
      const key = `${action}:${sprite.name}`;
      if (this.confirmAction !== key) {
        this.confirmAction = key;
        cx.notify();
        const destroying = action === "destroy";
        notify({
          title: `${destroying ? "Delete" : action === "stop" ? "Stop" : "Restart"} ${sprite.name}?`,
          body: destroying
            ? "This permanently deletes the Sprite and its checkpoints. Click Delete again to confirm."
            : "This interrupts running processes. Click the action again to confirm.",
          level: destroying ? "warning" : "info",
          timeout: 10000,
        });
        return;
      }
      this.confirmAction = "";
    }

    this.lifecycle[sprite.name] = action;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (action === "start") {
          await this.fly(["sprites", "start", "-o", ORG, "-s", sprite.name, "--json"]);
        } else if (action === "stop") {
          this.closeSpriteWindows(sprite.name);
          await this.fly(["sprites", "stop", "-o", ORG, "-s", sprite.name, "--yes", "--json"]);
        } else if (action === "restart") {
          this.closeSpriteWindows(sprite.name);
          await this.fly(["sprites", "stop", "-o", ORG, "-s", sprite.name, "--yes", "--json"]);
          await this.fly(["sprites", "start", "-o", ORG, "-s", sprite.name, "--json"]);
        } else if (action === "destroy") {
          this.closeSpriteWindows(sprite.name);
          await this.fly(["sprites", "destroy", "-o", ORG, "-s", sprite.name, "--yes", "--json"]);

          // Temporary machines are omitted from machines(), so ask core
          // directly and treat an already-missing machine as success.
          try {
            await exec(HC, ["machine", "rm", sprite.name, "--json"], { timeout: 30000 });
          } catch {
            // The Sprite is already gone; a missing machine is fine.
          }
        }

        const past = {
          start: "Started",
          stop: "Stopped",
          restart: "Restarted",
          destroy: "Deleted",
        };
        notify({
          title: `${past[action]} ${sprite.name}`,
          timeout: 10000,
        });
        this.refresh(cx);
      } catch (error) {
        notify({
          title: `Couldn’t ${action} ${sprite.name}`,
          body: `${error?.message ?? error}`,
          level: "error",
          timeout: 15000,
        });
      } finally {
        delete this.lifecycle[sprite.name];
        cx.notify();
      }
    });
  }

  actionButton(t, id, label, action, danger = false) {
    return div()
      .id(id)
      .h(24)
      .px(8)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(5)
      .bg(t.raised)
      .text_size(11)
      .text_color(danger ? t.blocked : t.foreground)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click((_event, cx) => {
        cx.stop_propagation();
        action(cx);
      })
      .child(label);
  }

  button(t, id, label, glyph, action) {
    return h_flex()
      .id(id)
      .size(22)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(6)
      .text_size(14)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(label)
      .on_click((_event, cx) => {
        cx.stop_propagation();
        action(cx);
      })
      .child(glyph);
  }

  statusColor(t, status) {
    if (status === "running") return t.ansi2;
    if (status === "suspended") return t.working;
    return t.dim;
  }

  sessionStatusColor(t, session) {
    if (session.status && t[session.status]) return t[session.status];
    return t.dim;
  }

  sessionRow(t, session, active) {
    const name = sessionName(session);
    const program = session.program?.name || session.foreground?.name || "";
    const confirming = this.confirmKill === session.address;
    return h_flex()
      .id(`fly-session-${session.address}`)
      .h(26)
      .pl(27)
      .pr(8)
      .gap(6)
      .items_center()
      .rounded(5)
      .cursor_pointer()
      .when(active, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .on_click((_event, cx) => this.openSession(session, cx))
      .child(div().size(5).rounded_full().flex_none().bg(this.sessionStatusColor(t, session)))
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(11.5)
          .text_color(active ? t.foreground : t.muted)
          .child(name),
      )
      .child(div().flex_none().text_size(10).text_color(t.dim).child(program))
      .child(
        this.button(
          t,
          `fly-session-kill-${session.address}`,
          confirming ? "Click again to end session" : "End session",
          confirming ? "?" : "×",
          (cx) => this.killSession(session, cx),
        ),
      );
  }

  render(cx) {
    const t = theme();
    const currentTerminal = focused()?.terminal;
    const rows = this.sprites.map((sprite) => {
      const sessions = this.sessionsFor(sprite.name);
      const hasSessions = sessions.length > 0;
      const expanded = this.expanded[sprite.name] ?? hasSessions;
      const active = sessions.some((session) => session.address === currentTerminal);
      const forking = Boolean(this.forking[sprite.name]);
      const dropping = Boolean(this.dropping[sprite.name]);
      const starting = Boolean(this.sessionBusy[sprite.name]);
      const lifecycle = this.lifecycle[sprite.name] || "";
      const lifecycleLabel = {
        start: "starting",
        stop: "stopping",
        restart: "restarting",
        destroy: "deleting",
      }[lifecycle];
      const actionsOpen = Boolean(this.actions[sprite.name]);
      const copied = this.copied === sprite.name;
      const forkArmed = this.forkArmed === sprite.name;
      const busy = starting || forking || dropping || Boolean(lifecycle);
      const color = this.statusColor(t, sprite.status);
      const confirmKey = (action) => `${action}:${sprite.name}`;

      const mainRow = h_flex()
        .id(`fly-sprite-${sprite.name}`)
        .h(28)
        .px(8)
        .gap(7)
        .items_center()
        .rounded(6)
        .cursor_pointer()
        .when(active, (el) => el.bg(t.selected))
        .hover((s) => s.bg(t.hover))
        .on_click((_event, cx) => this.toggleSprite(sprite, cx))
        .on_drop((event, cx) => this.dropFiles(sprite, event.paths, cx))
        .child(div().size(6).rounded_full().flex_none().bg(color))
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(12.5)
            .text_color(hasSessions ? t.foreground : t.muted)
            .child(sprite.name),
        )
        .when(hasSessions, (el) =>
          el.child(div().flex_none().text_size(10).text_color(t.dim).child(String(sessions.length))),
        )
        .when(Boolean(sprite.url), (el) =>
          el.child(
            this.button(
              t,
              `fly-sprite-url-${sprite.name}`,
              "Open Sprite URL",
              "↗",
              (cx) => this.openSpriteUrl(sprite, cx),
            ),
          ),
        )
        .child(
          this.button(
            t,
            `fly-sprite-copy-${sprite.name}`,
            copied ? "Copied" : "Copy Sprite name",
            copied ? "✓" : "⧉",
            (cx) => this.copyName(sprite, cx),
          ),
        )
        .child(
          this.button(
            t,
            `fly-sprite-fork-${sprite.name}`,
            forkArmed ? "Click again to confirm fork" : "Fork Sprite",
            forking ? "…" : forkArmed ? "?" : "⑂",
            (cx) => this.forkSprite(sprite, cx),
          ),
        )
        .child(
          this.button(
            t,
            `fly-sprite-actions-${sprite.name}`,
            actionsOpen ? "Hide Sprite actions" : "Sprite actions",
            "⋯",
            (cx) => this.toggleActions(sprite, cx),
          ),
        )
        .child(
          div()
            .flex_none()
            .text_size(10)
            .text_color(busy ? t.accent : color)
            .child(lifecycleLabel || (starting ? "starting" : forking ? "forking" : dropping ? "copying" : sprite.status)),
        );

      const sessionRows = sessions.map((session) =>
        this.sessionRow(t, session, session.address === currentTerminal),
      );
      const sessionSection = v_flex()
        .id(`fly-sprite-sessions-${sprite.name}`)
        .gap(1)
        .pb(2)
        .children(sessionRows)
        .child(
          h_flex()
            .id(`fly-sprite-new-session-${sprite.name}`)
            .h(24)
            .pl(27)
            .pr(8)
            .items_center()
            .rounded(5)
            .text_size(11)
            .text_color(t.accent)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .on_click((_event, cx) => this.createSession(sprite, cx))
            .child(starting ? "Starting session…" : "+ New session"),
        );

      return v_flex()
        .id(`fly-sprite-row-${sprite.name}`)
        .gap(2)
        .child(mainRow)
        .when(expanded, (el) => el.child(sessionSection))
        .when(actionsOpen, (el) =>
          el.child(
            h_flex()
              .pl(21)
              .pr(8)
              .pb(4)
              .gap(4)
              .when(sprite.status !== "running", (row) =>
                row.child(
                  this.actionButton(
                    t,
                    `fly-sprite-start-${sprite.name}`,
                    "Start",
                    (cx) => this.lifecycleAction(sprite, "start", cx),
                  ),
                ),
              )
              .when(sprite.status === "running", (row) =>
                row.child(
                  this.actionButton(
                    t,
                    `fly-sprite-stop-${sprite.name}`,
                    this.confirmAction === confirmKey("stop") ? "Confirm stop" : "Stop",
                    (cx) => this.lifecycleAction(sprite, "stop", cx),
                  ),
                ),
              )
              .when(sprite.status === "running", (row) =>
                row.child(
                  this.actionButton(
                    t,
                    `fly-sprite-restart-${sprite.name}`,
                    this.confirmAction === confirmKey("restart") ? "Confirm restart" : "Restart",
                    (cx) => this.lifecycleAction(sprite, "restart", cx),
                  ),
                ),
              )
              .child(
                this.actionButton(
                  t,
                  `fly-sprite-destroy-${sprite.name}`,
                  this.confirmAction === confirmKey("destroy") ? "Confirm delete" : "Delete",
                  (cx) => this.lifecycleAction(sprite, "destroy", cx),
                  true,
                ),
              ),
          ),
        );
    });

    return v_flex()
      .size_full()
      .min_h(0)
      .text_size(13)
      .child(
        h_flex()
          .h(30)
          .flex_none()
          .px(8)
          .items_center()
          .justify_between()
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .child(div().text_size(11.5).font_medium().text_color(t.dim).child("Fly Sprites"))
              .when(this.sprites.length > 0, (el) =>
                el.child(div().text_size(11).text_color(t.dim).opacity(0.8).child(String(this.sprites.length))),
              ),
          )
          .child(
            h_flex()
              .gap(2)
              .items_center()
              .child(this.button(t, "fly-sprites-new", "New Sprite Session", "+", () => run("mod.open", { name: "sprite-space" })))
              .child(this.button(t, "fly-sprites-refresh", "Refresh Sprites", "↻", (cx) => this.refresh(cx))),
          ),
      )
      .child(
        this.error
          ? div().px(12).py(6).text_size(11.5).text_color(t.blocked).child(this.error)
          : this.loading
            ? div().px(12).py(6).text_size(11.5).text_color(t.dim).child("Loading Sprites…")
            : v_flex()
                .id("fly-sprites-list")
                .flex_1()
                .min_h(0)
                .px(8)
                .overflow_y_scrollbar()
                .children(rows),
      );
  }
}
