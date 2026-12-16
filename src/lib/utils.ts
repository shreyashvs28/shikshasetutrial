import { createCn } from "cn/config"

/**
 * Class joining + Tailwind conflict resolution. Custom design tokens from
 * globals.css are registered here so that, for example, `cn("text-base", "text-title")`
 * keeps only `text-title`. Add new token names here when you add them to @theme.
 */
export const cn = createCn({
  extend: {
    theme: {
      text: ["display", "title", "heading", "subheading", "eyebrow", "meta"],
      font: ["display", "heading"],
      ease: ["out-quint", "snappy"],
      animate: ["shimmer", "live", "fill-x"],
      "inset-shadow": ["highlight"],
      container: ["page"],
    },
  },
})
