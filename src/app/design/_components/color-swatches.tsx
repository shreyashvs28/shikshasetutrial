type Swatch = { token: string; usage: string; outlined?: boolean }

const GROUPS: { title: string; swatches: Swatch[] }[] = [
  {
    title: "Surfaces",
    swatches: [
      { token: "background", usage: "Page", outlined: true },
      { token: "card", usage: "Cards, inputs, popovers", outlined: true },
      { token: "muted", usage: "Quiet fills, skeletons" },
      { token: "secondary", usage: "Secondary buttons" },
      { token: "accent", usage: "Hover surface" },
      { token: "border", usage: "Dividers, outlines" },
    ],
  },
  {
    title: "Ink",
    swatches: [
      { token: "foreground", usage: "Primary text, primary button" },
      { token: "muted-foreground", usage: "Secondary text (AA on every surface)" },
    ],
  },
  {
    title: "Accent",
    swatches: [
      { token: "brand", usage: "Saffron. Key actions and highlights" },
      { token: "brand-ink", usage: "Accent text and links (AA)" },
      { token: "brand-foreground", usage: "Text on saffron" },
      { token: "ring", usage: "Focus outline (3:1)" },
    ],
  },
  {
    title: "Status tones",
    swatches: [
      { token: "info", usage: "Applied" },
      { token: "progress", usage: "Admitted" },
      { token: "success", usage: "Fee paid" },
      { token: "warning", usage: "Needs attention" },
      { token: "destructive", usage: "Rejected, errors" },
    ],
  },
]

export function ColorSwatches() {
  return (
    <div className="flex flex-col gap-8">
      {GROUPS.map((group) => (
        <div key={group.title}>
          <h3 className="mb-3 text-sm font-semibold tracking-tight">{group.title}</h3>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {group.swatches.map(({ token, usage, outlined }) => (
              <li key={token} className="flex flex-col gap-2">
                <span
                  className={
                    outlined
                      ? "h-16 rounded-lg ring-1 ring-border ring-inset"
                      : "h-16 rounded-lg ring-1 ring-foreground/5 ring-inset"
                  }
                  style={{ background: `var(--${token})` }}
                />
                <span className="flex flex-col gap-0.5">
                  <code className="font-mono text-xs font-medium">--{token}</code>
                  <span className="text-xs leading-snug text-muted-foreground">{usage}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
