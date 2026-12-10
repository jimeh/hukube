# App icon exploration

Candidate designs for hukube's macOS app icon, prepared as input to Apple's
Icon Composer, which turns layered artwork into a Liquid Glass icon.

Stack is the chosen icon, in `icons/hukube-stack.icon`. Kube is kept as an
alternative in `icons/hukube-kube.icon`.

The desktop app ships Stack. `apps/desktop/electron-builder.yml` uses
`icons/hukube-stack.icon` for macOS and `icons/hukube-stack-linux/` for Linux.
Changes saved in Icon Composer reach the macOS app directly. The Linux icons
change only when `build.ts` regenerates them from the candidate. Packaging for macOS compiles the
`.icon` with `actool`, which needs Xcode 26 or later. The web app has no icon
yet.

- `candidates/<n>-<name>/`: one candidate. Each subfolder is an Icon Composer
  group and each SVG in it is a layer, numbered back to front. The candidate's
  README lists the background gradient and the per-layer opacities to set in
  Icon Composer.
- `icons/hukube-<name>.icon`: Icon Composer documents for the chosen
  candidates: Stack, and Kube as the alternative. `build.ts` refreshes their
  layer SVGs from the candidates on every run, but writes `icon.json`, which
  holds the Icon Composer settings, only for a new document. Edits made in
  Icon Composer therefore survive a rebuild. Delete a document to regenerate
  it entirely. oxfmt ignores `.icon` bundles, because Icon Composer writes its
  own JSON style.
- `icons/hukube-<name>-linux/`: flat PNG renders of each document's
  candidate from 16px to 1024px, named `<size>x<size>.png`, for Linux, which
  has no Liquid Glass. `build.ts` draws them from the candidate, so settings
  changed only in Icon Composer do not reach them.
- `concepts/`: image-generation studies from Codex, used as inspiration only.
- `previews/`: each candidate composed under a rough mask, as SVG and 1024px
  PNG.
- `index.html`: the comparison page, with every candidate at large and small
  sizes, in each appearance, beside the Codex concepts.
- `build.ts`: generates all of the above except `concepts/`. The candidates
  are defined in code, so change them there and rebuild.

The build needs `rsvg-convert` (`brew install librsvg`) and the repository's
JavaScript dependencies (`mise run setup`). It checks for both before changing
anything, and replaces each generated folder only once its new contents are
complete.

```sh
mise exec -- bun design/app-icon/build.ts
```

## Importing a candidate into Icon Composer

1. Open Icon Composer (Xcode > Open Developer Tool > Icon Composer).
2. Drag the group folders of one candidate, such as
   `candidates/1-hex-split/1-panes` and `candidates/1-hex-split/2-focus`, onto
   the sidebar. Folders become groups and files become layers, sorted by name.
3. Set the background fill to the gradient in the candidate's README, for the
   Default and Dark appearances.
4. Set each layer's opacity and dark fill from the README, then adjust the
   Liquid Glass settings per group.

## Constraints these files follow

Checked against Apple's documentation on 2026-12-10:

- A square 1024x1024 canvas for iPhone, iPad and Mac. Layers are unmasked:
  "Don't export the canvas mask because the system applies that
  automatically." ([Creating your app icon using Icon Composer][ic])
- SVG layers rather than raster, with text converted to outlines. ([HIG][hig],
  [Icon Composer][ic])
- No background layer. Apple says to "Remove background colors and
  gradients" before export, and Icon Composer sets a solid or gradient
  background itself. ([ic], [hig])
- No blurs, shadows, specular highlights, bevels, glows, or baked opacity.
  Layers are imported fully opaque and their opacity is set in Icon Composer.
  ([hig], [ic])
- At most four groups. ([ic])
- Clearly defined edges, no feathering, no extremely thin lines or sharp
  corners, and primary content kept centered. ([hig])
- Appearances: default, dark, clear light, clear dark, tinted light and tinted
  dark. Icon Composer previews them as Default, Dark and Mono. Each
  candidate's layers differ in opacity so they stay distinct when the mono
  appearances flatten their colors. ([hig], [ic])

The comparison page only approximates the system rendering. It draws flat
layers under a superellipse mask, insets small sizes to about 80% of the slot
as macOS does, and fakes the clear and tinted appearances from each layer's
mono opacity. Judge the glass in Icon Composer itself.

[hig]: https://developer.apple.com/design/human-interface-guidelines/app-icons
[ic]: https://developer.apple.com/documentation/xcode/creating-your-app-icon-using-icon-composer
