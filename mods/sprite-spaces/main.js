import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, exec, machines, notify, run, spaces, theme } from "herdr";

const ORG = "jay-miller-980-sprites-2";
const FLY = "/home/kjaymiller/.local/share/mise/installs/flyctl/latest/fly";
const HC = "/home/kjaymiller/.local/bin/hc";

const STATUS_ORDER = { running: 0, suspended: 1, cold: 2 };

function message(result) {
  return (result.stderr || result.stdout || `Command exited with ${result.code}`).trim();
}

function byStatusThenName(a, b) {
  const rank = (STATUS_ORDER[a.status] ?? 3) - (STATUS_ORDER[b.status] ?? 3);
  return rank || a.name.localeCompare(b.name);
}

export default class SpriteSpaces extends View {
  init(_props, cx) {
    this.sprites = [];
    this.loading = true;
    this.refreshing = false;
    this.refreshQueued = false;
    this.error = "";
    this.opening = {};
    this.forking = {};
    this.dropping = {};
    this.copied = "";
    this.forkArmed = "";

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

  openSprite(sprite, cx) {
    const existing = spaces().find((space) => space.machine === sprite.name);
    if (existing) {
      run("space.select", { id: existing.id });
      return;
    }
    if (this.opening[sprite.name]) return;

    this.opening[sprite.name] = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (!machines().some((machine) => machine.name === sprite.name)) {
          const via = `${FLY} sprites exec -o ${ORG} -s ${sprite.name} --stdin -- sh -c`;
          const result = await exec(
            HC,
            ["machine", "add", "--name", sprite.name, "--via", via, "--install", "--json"],
            { timeout: 180000 },
          );
          if (result.code !== 0) throw new Error(message(result));
        }

        const deadline = Date.now() + 20000;
        while (!machines().some((machine) => machine.name === sprite.name && machine.layout === "ready")) {
          if (Date.now() > deadline) throw new Error("Herdr did not finish connecting to this Sprite.");
          await cx.sleep(250);
        }

        run("space.new", { name: sprite.name, machine: sprite.name, focus: true });
      } catch (error) {
        notify({
          title: `Couldn’t open ${sprite.name}`,
          body: `${error?.message ?? error}`,
          level: "error",
          timeout: 15000,
        });
      } finally {
        delete this.opening[sprite.name];
        cx.notify();
      }
    });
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
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .cursor_pointer()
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

  render(cx) {
    const t = theme();
    const open = spaces();
    const rows = this.sprites.map((sprite) => {
      const current = open.find((space) => space.machine === sprite.name);
      const opening = Boolean(this.opening[sprite.name]);
      const forking = Boolean(this.forking[sprite.name]);
      const dropping = Boolean(this.dropping[sprite.name]);
      const copied = this.copied === sprite.name;
      const forkArmed = this.forkArmed === sprite.name;
      const busy = opening || forking || dropping;
      const color = this.statusColor(t, sprite.status);
      return h_flex()
        .id(`fly-sprite-${sprite.name}`)
        .h(28)
        .px(8)
        .gap(7)
        .items_center()
        .rounded(6)
        .cursor_pointer()
        .when(Boolean(current?.active), (el) => el.bg(t.selected))
        .hover((s) => s.bg(t.hover))
        .on_click((_event, cx) => this.openSprite(sprite, cx))
        .on_drop((event, cx) => this.dropFiles(sprite, event.paths, cx))
        .child(div().size(6).rounded_full().flex_none().bg(color))
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(12.5)
            .text_color(current ? t.foreground : t.muted)
            .child(sprite.name),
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
          div()
            .flex_none()
            .text_size(10)
            .text_color(busy ? t.accent : color)
            .child(opening ? "opening" : forking ? "forking" : dropping ? "copying" : sprite.status),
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
              .child(this.button(t, "fly-sprites-new", "New Sprite Space", "+", () => run("mod.open", { name: "sprite-space" })))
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
