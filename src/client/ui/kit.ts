import { Effect } from "effect"
import { Component, Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Button as ButtonPart, Input as InputPart, Switch as SwitchPart } from "effect/ui/kit"
import { encode } from "uqr"
import { type Icon as IconData, ICONS } from "./icons.ts"

// Four button variants in three sizes, one corner, icons of our own.

export const Button = <M>(h: Html.H<M>, options: {
  readonly variant?: "default" | "secondary" | "ghost" | "destructive"
  readonly size?: "sm" | "default" | "icon"
  readonly onPress?: M | undefined
  readonly disabled?: boolean
  readonly type?: "button" | "submit"
}) =>
  ButtonPart(h, { props: { disabled: options.disabled, type: options.type }, onPress: options.onPress })
    .class("btn", `btn-${options.variant ?? "default"}`, `btn-size-${options.size ?? "default"}`)

/** A button drawn in its own classes, such as a playing card. */
export const PlainButton = <M>(h: Html.H<M>, options: { readonly onPress?: M | undefined; readonly disabled?: boolean }) =>
  ButtonPart(h, { props: { disabled: options.disabled }, onPress: options.onPress })

export const Input = <M>(h: Html.H<M>, value: string, onUpdate: (value: string) => M) =>
  InputPart(h, { props: { value }, onUpdate: ({ value }) => onUpdate(value) }).class("input")

/** The keyboard opens by itself on the first thing to write. */
export const FocusHere = Mount.make("FocusHere", {}, (element: HTMLElement) => Effect.sync(() => (element.focus(), Component.noop)))

/** One setting per line: what it is on the left, on or off on the right. */
export const Toggle = <M>(h: Html.H<M>, label: string, checked: boolean, onToggle: (checked: boolean) => M) =>
  SwitchPart(h, {
    props: { checked },
    onToggle: ({ checked }) => onToggle(checked),
    view: (parts) =>
      h.label.class("setting").children(
        h.span.class("grow").children(label),
        parts.root(h.button.class("switch")).children(parts.thumb(h.span.class("thumb")))
      )
  })

/** A number with a button on each side. */
export const Stepper = <M>(h: Html.H<M>, options: {
  readonly label: string
  readonly value: number
  readonly low: number
  readonly high: number
  readonly less: string
  readonly more: string
  readonly onChange: (value: number) => M
}) => {
  const { high, label, less, low, more, onChange, value } = options
  const press = (to: number, name: string, icon: "plus" | "minus") =>
    Button(h, { onPress: onChange(to), disabled: to < low || to > high, variant: "secondary", size: "icon" })
      .attr("aria-label", `${label}: ${name}`).children(Icon(h, icon))
  return h.div.class("setting").children(
    h.span.class("grow").children(label),
    press(value - 1, less, "minus"),
    h.span.class("mono", "count").children(String(value)),
    press(value + 1, more, "plus")
  )
}

/** One choice out of a few. */
export const Chips = <M, K extends string | number>(h: Html.H<M>, options: {
  readonly label: string
  readonly of: ReadonlyArray<{ readonly id: K; readonly name: string; readonly says?: string }>
  readonly on: K | null
  readonly onPick: (id: K) => M
}) =>
  h.div.class("options").attrs({ role: "group", "aria-label": options.label }).children(
    h.p.class("muted").children(options.label),
    h.div.class("chips", "whole").children(
      options.of.map(({ id, name, says }) =>
        PlainButton(h, { onPress: options.onPick(id) }).key(String(id)).class("chip", options.on === id && "on")
          .attrs({ "aria-pressed": options.on === id ? "true" : "false", ...(says ? { "aria-label": says } : {}) }).children(name)
      )
    )
  )

export const Icon = <M>(h: Html.H<M>, name: keyof typeof ICONS) => {
  const icon: IconData = ICONS[name]
  const part = ([tag, attributes]: readonly [string, Readonly<Record<string, string>>]) => {
    const at = attributes as Record<string, never>
    return tag === "rect" ? h.rect.attrs(at) : tag === "circle" ? h.circle.attrs(at) : h.path.attrs(at)
  }
  return h.svg.class("icon").attrs({ viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true" }).children(
    h.g.children((icon.body ?? []).map(part)),
    h.g.class("icon-detail").children(icon.detail.map(part))
  )
}

const codes = new Map<string, { size: number; path: string }>()

/** A QR code as one path, black on white so any camera reads it. */
export const Qr = <M>(h: Html.H<M>, text: string, label: string) => {
  let code = codes.get(text)
  if (!code) {
    const { data, size } = encode(text, { ecc: "M", border: 2 })
    let path = ""
    data.forEach((row, y) => row.forEach((on, x) => on && (path += `M${x} ${y}h1v1h-1z`)))
    codes.set(text, code = { size, path })
  }
  return h.svg.class("qr").attrs({
    viewBox: `0 0 ${code.size} ${code.size}`,
    role: "img",
    "aria-label": label,
    "shape-rendering": "crispEdges"
  }).children(h.path.attrs({ d: code.path, fill: "#000" }))
}
