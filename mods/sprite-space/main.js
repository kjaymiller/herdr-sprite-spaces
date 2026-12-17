import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { checking, exec, machines, notify, props, run, theme } from "herdr";

const ORG = "jay-miller-980-sprites-2";
const FLY = "/home/kjaymiller/.local/share/mise/installs/flyctl/latest/fly";
const HC = "/home/kjaymiller/.local/bin/hc";

function message(result) {
  return (result.stderr || result.stdout || `Command exited with ${result.code}`).trim();
}

export default class SpriteSpace extends View {
  init(_props, cx) {
    this.title = "Creating a new Sprite Space";
    this.detail = "Allocating an isolated Fly.io environment…";
    this.failed = false;
    this.overlay = props()?.overlay;

    // `herdr-app check` must never create billable resources.
    if (checking()) return;

    cx.spawn(async (cx) => {
      const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const name = `herdr-${suffix}`;
      this.spriteName = name;

      try {
        this.detail = `Creating ${name}…`;
        cx.notify();
        const created = await exec(
          FLY,
          ["sprites", "create", "-o", ORG, "--skip-console", "--label", "env:herdr", name],
          { timeout: 180000 },
        );
        if (created.code !== 0) throw new Error(message(created));

        this.title = "Connecting Herdr to your Sprite";
        this.detail = "Installing herdr-core and opening a secure session…";
        cx.notify();
        const via = `${FLY} sprites exec -o ${ORG} -s ${name} --stdin -- sh -c`;
        const machine = await exec(
          HC,
          ["machine", "add", "--name", name, "--via", via, "--install", "--json"],
          { timeout: 180000 },
        );
        if (machine.code !== 0) throw new Error(message(machine));

        // The app discovers new core machines asynchronously. Wait until its
        // layout document is ready before asking it to open a Space there.
        const deadline = Date.now() + 20000;
        while (!machines().some((m) => m.name === name && m.layout === "ready")) {
          if (Date.now() > deadline) throw new Error("Herdr did not finish connecting to the new Sprite.");
          await cx.sleep(250);
        }

        this.title = "Opening your Sprite Space";
        this.detail = name;
        cx.notify();
        // Structural commands are rejected while a modal overlay is open.
        if (this.overlay) {
          run("overlay.close", { id: this.overlay });
          this.overlay = null;
        }
        run("space.new", { name, machine: name, focus: true });
      } catch (error) {
        this.failed = true;
        this.title = "Couldn’t create the Sprite Space";
        this.detail = `${error?.message ?? error}${this.spriteName ? `\n\nSprite: ${this.spriteName}` : ""}`;
        cx.notify();
        if (!this.overlay) {
          notify({
            title: this.title,
            body: this.detail,
            level: "error",
            timeout: 15000,
          });
        }
      }
    });
  }

  render() {
    const t = theme();
    return v_flex()
      .size_full()
      .p(24)
      .gap(12)
      .bg(t.surface)
      .child(div().text_size(18).font_semibold().text_color(this.failed ? t.blocked : t.foreground).child(this.title))
      .child(div().text_size(13).text_color(t.muted).child(this.detail))
      .child(
        div()
          .mt(8)
          .text_size(12)
          .text_color(t.dim)
          .child(this.failed ? "Press Escape to close. Any created Sprite is left intact for inspection." : "This usually takes a few seconds."),
      );
  }
}
