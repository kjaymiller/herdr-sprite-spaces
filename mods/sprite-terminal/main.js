import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { closeOverlay, props, setShared, shared, terminals, theme } from "herdr";

const SPRITE_LABEL = "fly-sprites.sprite";
const SESSION_LABEL = "fly-sprites.name";
const WINDOWS_KEY = "fly-sprites.windows";

export default class SpriteTerminal extends View {
  init() {
    const p = props() ?? {};
    this.terminal = p.terminal;
    this.overlay = p.overlay;
  }

  close() {
    if (!this.terminal || !this.overlay) return;
    const value = shared(WINDOWS_KEY);
    const windows = value && typeof value === "object" ? { ...value } : {};
    if (windows[this.terminal] !== this.overlay) return;
    delete windows[this.terminal];
    setShared(WINDOWS_KEY, windows);
  }

  render() {
    const t = theme();
    const p = props() ?? {};
    const session = terminals().find((terminal) => terminal.address === p.terminal);
    const sprite = p.sprite || session?.labels?.[SPRITE_LABEL] || "Sprite";
    const name = p.title || session?.labels?.[SESSION_LABEL] || "shell";
    const program = session?.program?.name || session?.foreground?.name || "";
    const status = session?.status;
    const statusColor = status && t[status] ? t[status] : t.dim;

    return h_flex()
      .id("sprite-terminal-titlebar")
      .h(30)
      .flex_none()
      .px(10)
      .gap(8)
      .items_center()
      .bg(t.chrome)
      .child(div().size(6).rounded_full().flex_none().bg(statusColor))
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(11.5)
          .text_color(t.muted)
          .child(`${sprite} · ${name}`),
      )
      .child(div().flex_none().text_size(10).text_color(t.dim).child(program))
      .child(
        h_flex()
          .id("sprite-terminal-close")
          .size(20)
          .flex_none()
          .items_center()
          .justify_center()
          .rounded(5)
          .text_size(14)
          .text_color(t.dim)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Close window (the session keeps running)")
          .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
          .on_click((_event, cx) => {
            cx.stop_propagation();
            if (p.overlay) closeOverlay(p.overlay);
          })
          .child("×"),
      );
  }
}
