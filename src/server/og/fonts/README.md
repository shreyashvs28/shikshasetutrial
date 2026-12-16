# Fonts for generated social images

Static TTF instances used only by the `opengraph-image` routes (Satori can't read
WOFF2 or variable fonts). They never ship to the browser; pages load fonts with
`next/font`.

| File                    | Family   | Weight | Source                         |
| ----------------------- | -------- | ------ | ------------------------------ |
| `Fraunces-SemiBold.ttf` | Fraunces | 600    | Google Fonts (optical size 72) |
| `Geist-Medium.ttf`      | Geist    | 500    | Google Fonts                   |
| `Geist-SemiBold.ttf`    | Geist    | 600    | Google Fonts                   |

Both families are licensed under the SIL Open Font License 1.1
(https://openfontlicense.org), which allows bundling them with this app.
