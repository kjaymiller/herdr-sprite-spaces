import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import {
  checking,
  exec,
  notify,
  openOverlay,
  props,
  run,
  setShared,
  shared,
  theme,
} from "herdr";

const ORG = "jay-miller-980-sprites-2";
const FLY = "/home/kjaymiller/.local/share/mise/installs/flyctl/latest/fly";
const HC = "/home/kjaymiller/.local/bin/hc";

const SPRITE_LABEL = "fly-sprites.sprite";
const SESSION_LABEL = "fly-sprites.name";
const WINDOWS_KEY = "fly-sprites.windows";

function message(result) {
  return (result.stderr || result.stdout || `Command exited with ${result.code}`).trim();
}

async function coreMachine(name) {
  const result = await exec(HC, ["machine", "ls", "--json"], { timeout: 30000 });
  if (result.code !== 0) throw new Error(message(result));
  const data = JSON.parse(result.stdout || "{}");
  return (data.machines ?? []).find((machine) => machine.name === name) ?? null;
}

async function waitForMachine(name, cx) {
  const deadline = Date.now() + 20000;
  for (;;) {
    const machine = await coreMachine(name);
    if (machine?.state === "connected") return;
    if (Date.now() > deadline) throw new Error("Herdr did not finish connecting to the new Sprite.");
    await cx.sleep(250);
  }
}

function rememberWindow(address, overlay) {
  const value = shared(WINDOWS_KEY);
  const windows = value && typeof value === "object" ? value : {};
  setShared(WINDOWS_KEY, { ...windows, [address]: overlay });
}

function openSessionWindow(address, sprite, title) {
  const overlay = openOverlay({
    kind: "window",
    key: `fly-sprite-session:${address}`,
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

export default class SpriteSpace extends View {
  init(_props, cx) {
    this.title = "Creating a new Sprite session";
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
          ["machine", "add", "--name", name, "--via", via, "--install", "--temp", "--json"],
          { timeout: 180000 },
        );
        if (machine.code !== 0) throw new Error(message(machine));

        await waitForMachine(name, cx);

        this.title = "Starting your Sprite session";
        this.detail = name;
        cx.notify();
        const session = await exec(
          HC,
          [
            "run",
            "--on", name,
            "--bg",
            "--json",
            "--keep",
            "--no-parent",
            "--no-notify",
            "--label", `${SPRITE_LABEL}=${name}`,
            "--label", `${SESSION_LABEL}=shell`,
          ],
          { timeout: 30000 },
        );
        if (session.code !== 0) throw new Error(message(session));
        const data = JSON.parse(session.stdout || "{}");
        if (!data.address) throw new Error("herdr-core did not return a terminal address.");

        // Close the modal before putting a terminal window over the layout.
        if (this.overlay) {
          run("overlay.close", { id: this.overlay });
          this.overlay = null;
        }
        openSessionWindow(data.address, name, "shell");
      } catch (error) {
        this.failed = true;
        this.title = "Couldn’t create the Sprite session";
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
