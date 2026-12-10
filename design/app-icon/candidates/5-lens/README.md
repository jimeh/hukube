# Lens

A magnifier over a Cluster hexagon. The lens disc is its own layer for Icon Composer's lens-like refraction.

Import this folder's group folders into Icon Composer. Each folder becomes a group and each SVG a layer, ordered back to front by number.

## Icon Composer settings

- Background (Default): linear gradient `#2F6BFF` (top) to `#1430A0` (bottom).
- Background (Dark): linear gradient `#262A38` to `#0F1117`.
- Layers are exported fully opaque. Set the opacities below in Icon Composer.

| Layer                      | Default fill | Dark fill | Opacity | Mono opacity |
| -------------------------- | ------------ | --------- | ------- | ------------ |
| `1-cluster/1-hex.svg`      | `#FFB547`    | `#FFB547` | 100%    | 60%          |
| `2-glass/1-disc.svg`       | `#FFFFFF`    | `#9DB6FF` | 28%     | 25%          |
| `3-magnifier/1-ring.svg`   | `#FFFFFF`    | `#DCE5FF` | 100%    | 100%         |
| `3-magnifier/2-handle.svg` | `#FFFFFF`    | `#DCE5FF` | 100%    | 100%         |
