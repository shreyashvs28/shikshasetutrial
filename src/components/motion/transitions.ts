import type { CSSProperties } from "react"

/*
 * View transition types put on links (`<Link transitionTypes={...}>`). PageTransition maps
 * them to animations:
 * - `nav-forward`: to another page (main menus, a card to its detail page). Content rises in.
 * - `nav-back`: back up the hierarchy (BackLink). Content settles in from above.
 * - `nav-tab`: another tab of the same list. The list crossfades; the tab pill moves.
 * Links without a type navigate without animation.
 */
export const NAV_FORWARD = ["nav-forward"]
export const NAV_BACK = ["nav-back"]
export const NAV_TAB = ["nav-tab"]

/**
 * Style for the active item of a menu: during the page transition the browser morphs it
 * from the old item to the new one. `name` must be unique among the menus on screen.
 */
export function navPillStyle(name: string): CSSProperties {
  return { viewTransitionName: name, viewTransitionClass: "nav-pill" } as CSSProperties
}
