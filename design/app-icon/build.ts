// Generates the app icon candidates' layer SVGs, 1024px previews, and the
// comparison page. Run with: mise exec -- bun design/app-icon/build.ts
//
// Each candidate is written as Icon Composer expects to import it: one folder
// per group, one SVG per layer, numbered back to front, on a 1024x1024
// unmasked canvas. The background is not a layer: Icon Composer sets it as a
// solid or gradient fill, so it is listed in the candidate's README instead.

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const root = import.meta.dirname;
const oxfmt = join(root, "../../node_modules/.bin/oxfmt");

/** Runs a tool and throws with its error or output when it fails. */
function run(cmd: string, args: string[]): void {
  const r = spawnSync(cmd, args, { encoding: "utf8" });
  if (r.status !== 0)
    throw new Error(`${cmd} ${args.join(" ")} failed: ${r.error?.message ?? r.stderr}`);
}

/**
 * Builds a generated directory in a sibling staging directory and swaps it in
 * only once it is complete, so a failed build leaves the previous output.
 */
function replaceDir(target: string, build: (dir: string) => void): void {
  const staging = join(target, `../.${target.split("/").pop()}.staging`);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  build(staging);
  rmSync(target, { recursive: true, force: true });
  renameSync(staging, target);
}

// Check every tool before anything is replaced.
run("rsvg-convert", ["--version"]);
if (process.env.THUMBS_DIR) run("magick", ["-version"]);
if (!existsSync(oxfmt)) throw new Error(`${oxfmt} is missing; run mise run setup first`);
const S = 1024;

type P = [number, number];

const add = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1]];
const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const mul = (a: P, k: number): P => [a[0] * k, a[1] * k];
const len = (a: P) => Math.hypot(a[0], a[1]);
const norm = (a: P): P => mul(a, 1 / len(a));
const f = (n: number) => Number(n.toFixed(2));
const pt = (p: P) => `${f(p[0])} ${f(p[1])}`;

/** A closed polygon whose corners are filleted with radius r, or r[i] per corner. */
function roundPoly(pts: P[], r: number | number[]): string {
  const n = pts.length;
  let d = "";
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n];
    const p = pts[i];
    const b = pts[(i + 1) % n];
    const u = norm(sub(a, p));
    const v = norm(sub(b, p));
    const theta = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])));
    let t = (Array.isArray(r) ? r[i] : r) / Math.tan(theta / 2);
    t = Math.min(t, len(sub(a, p)) / 2, len(sub(b, p)) / 2);
    const rr = t * Math.tan(theta / 2);
    const p1 = add(p, mul(u, t));
    const p2 = add(p, mul(v, t));
    const cross = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]);
    d += `${i === 0 ? "M" : "L"}${pt(p1)} A${f(rr)} ${f(rr)} 0 0 ${cross > 0 ? 1 : 0} ${pt(p2)} `;
  }
  return `${d}Z`;
}

const rect = (x: number, y: number, w: number, h: number): P[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

const roundRect = (x: number, y: number, w: number, h: number, r: number) =>
  roundPoly(rect(x, y, w, h), r);

const circle = (c: P, r: number) =>
  `M${pt([c[0] - r, c[1]])} A${r} ${r} 0 1 0 ${pt([c[0] + r, c[1]])} A${r} ${r} 0 1 0 ${pt([c[0] - r, c[1]])} Z`;

/** A regular hexagon; pointy puts a vertex at the top. */
function hexPts(c: P, r: number, pointy: boolean): P[] {
  return Array.from({ length: 6 }, (_, i) => {
    const a = ((pointy ? -90 : 0) + i * 60) * (Math.PI / 180);
    return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)] as P;
  });
}

/** A bar from a to b with fully rounded ends centred on a and b. */
function capsule(a: P, b: P, w: number): string {
  const r = w / 2;
  const dir = norm(sub(b, a));
  const nrm: P = [-dir[1], dir[0]];
  const a2 = sub(a, mul(dir, r));
  const b2 = add(b, mul(dir, r));
  return roundPoly(
    [add(a2, mul(nrm, r)), add(b2, mul(nrm, r)), sub(b2, mul(nrm, r)), sub(a2, mul(nrm, r))],
    r,
  );
}

const translate = (pts: P[], d: P) => pts.map((p) => add(p, d));

type Layer = {
  name: string;
  d: string;
  fill: string;
  /** Fill in the dark appearance; defaults to fill. */
  dark?: string;
  /** Preview opacity in default and dark; set in Icon Composer, never baked. */
  opacity?: number;
  /** Opacity of this layer's white in the clear and tinted appearances. */
  mono: number;
};

type Group = { name: string; layers: Layer[] };

type Candidate = {
  slug: string;
  title: string;
  idea: string;
  bg: [string, string];
  darkBg: [string, string];
  tint: string;
  groups: Group[];
};

const WHITE = "#FFFFFF";
const DARK_BG: [string, string] = ["#2A2D35", "#111318"];

// 1. Hex split: a Cluster hexagon divided like a Workspace's Panes.
const hexSplit: Candidate = (() => {
  const c: P = [512, 512];
  const R = 360;
  const h = (R * Math.sqrt(3)) / 2;
  const top = c[1] - h;
  const bottom = c[1] + h;
  const g = 18; // half the gap between Panes
  const xOnEdge = (y: number) => c[0] + R - (Math.abs(y - c[1]) / h) * (R / 2);
  const left: P[] = [
    [c[0] - R, c[1]],
    [c[0] - R / 2, top],
    [c[0] - g, top],
    [c[0] - g, bottom],
    [c[0] - R / 2, bottom],
  ];
  const topRight: P[] = [
    [c[0] + g, top],
    [c[0] + R / 2, top],
    [xOnEdge(c[1] - g), c[1] - g],
    [c[0] + g, c[1] - g],
  ];
  const bottomRight: P[] = [
    [c[0] + g, c[1] + g],
    [xOnEdge(c[1] + g), c[1] + g],
    [c[0] + R / 2, bottom],
    [c[0] + g, bottom],
  ];
  const r = 44;
  return {
    slug: "hex-split",
    title: "Hex split",
    idea: "A Cluster hexagon split into three Panes, with the focused Pane lifted onto its own glass layer.",
    bg: ["#4F72FF", "#1F33B5"],
    darkBg: DARK_BG,
    tint: "#6E8BFF",
    groups: [
      {
        name: "1-panes",
        layers: [
          { name: "1-left", d: roundPoly(left, r), fill: WHITE, dark: "#5C7BFF", mono: 0.85 },
          {
            name: "2-bottom-right",
            d: roundPoly(bottomRight, r),
            fill: WHITE,
            dark: "#5C7BFF",
            opacity: 0.7,
            mono: 0.55,
          },
        ],
      },
      {
        name: "2-focus",
        layers: [
          {
            name: "1-top-right",
            d: roundPoly(topRight, r),
            fill: "#7FE3FF",
            dark: "#7FE3FF",
            mono: 1,
          },
        ],
      },
    ],
  };
})();

// 2. Panes: the Workspace layout itself, one Pane in the Cluster accent.
const panes: Candidate = (() => {
  const x0 = 200;
  const y0 = 216;
  const W = 624;
  const H = 592;
  const gap = 36;
  const lw = 300;
  const rw = W - lw - gap;
  const th = (H - gap) / 2;
  const r = 64;
  const active: P = [x0 + lw + gap + rw / 2, y0 + th / 2];
  const hole = roundPoly(hexPts(active, 92, true), 22);
  return {
    slug: "panes",
    title: "Panes",
    idea: "The multi-pane Workspace as three tiles; the active Pane takes the Cluster accent, carries a hexagon cut-out and sits on the front layer.",
    bg: ["#454C5C", "#1C2029"],
    darkBg: ["#24272E", "#0E1014"],
    tint: "#9AA4B8",
    groups: [
      {
        name: "1-panes",
        layers: [
          {
            name: "1-left",
            d: roundRect(x0, y0, lw, H, r),
            fill: WHITE,
            dark: "#C9D1E0",
            mono: 0.8,
          },
          {
            name: "2-bottom-right",
            d: roundRect(x0 + lw + gap, y0 + th + gap, rw, th, r),
            fill: WHITE,
            dark: "#C9D1E0",
            opacity: 0.55,
            mono: 0.45,
          },
        ],
      },
      {
        name: "2-active",
        layers: [
          {
            name: "1-top-right",
            d: `${roundRect(x0 + lw + gap, y0, rw, th, r)} ${hole}`,
            fill: "#38C8FF",
            mono: 1,
          },
        ],
      },
    ],
  };
})();

// 3. Kube: an exploded isometric cube whose faces are separate glass layers.
const kube: Candidate = (() => {
  const c: P = [512, 520];
  const R = 330;
  const cx = (R * Math.sqrt(3)) / 2;
  const T: P = [c[0], c[1] - R];
  const UR: P = [c[0] + cx, c[1] - R / 2];
  const LR: P = [c[0] + cx, c[1] + R / 2];
  const B: P = [c[0], c[1] + R];
  const LL: P = [c[0] - cx, c[1] + R / 2];
  const UL: P = [c[0] - cx, c[1] - R / 2];
  const g = 22;
  const s30 = Math.sqrt(3) / 2;
  const r = 40;
  return {
    slug: "kube",
    title: "Kube",
    idea: "An isometric container cube pulled slightly apart, each face its own layer so the glass stacks in depth.",
    bg: ["#22B8A8", "#0B5E6E"],
    darkBg: ["#20302F", "#0B1213"],
    tint: "#45D6C4",
    groups: [
      {
        name: "1-sides",
        layers: [
          {
            name: "1-right",
            d: roundPoly(translate([c, UR, LR, B], [g * s30, g / 2]), r),
            fill: WHITE,
            dark: "#2FB7A6",
            opacity: 0.5,
            mono: 0.4,
          },
          {
            name: "2-left",
            d: roundPoly(translate([UL, c, B, LL], [-g * s30, g / 2]), r),
            fill: WHITE,
            dark: "#2FB7A6",
            opacity: 0.75,
            mono: 0.65,
          },
        ],
      },
      {
        name: "2-top",
        layers: [
          {
            name: "1-top",
            d: roundPoly(translate([T, UR, c, UL], [0, -g]), r),
            fill: WHITE,
            dark: "#8FF0E2",
            mono: 1,
          },
        ],
      },
    ],
  };
})();

// 4. Stack: Panes or Resources stacked in depth, the front one cut by a hexagon.
const stack: Candidate = (() => {
  const s = 430;
  const step = 104;
  const x0 = 512 - (s + 2 * step) / 2;
  const r = 96;
  const front: P = [x0 + 2 * step + s / 2, x0 + 2 * step + s / 2];
  const hex = roundPoly(hexPts(front, 112, true), 26);
  return {
    slug: "stack",
    title: "Stack",
    idea: "Three sheets of glass stacked back to front; a hexagon cut from the front sheet shows the colour beneath.",
    bg: ["#8A6BFF", "#3E22B0"],
    darkBg: ["#2B2636", "#120F18"],
    tint: "#A48CFF",
    groups: [
      {
        name: "1-back",
        layers: [
          {
            name: "1-back",
            d: roundRect(x0, x0, s, s, r),
            fill: "#FF9F6B",
            dark: "#FF9F6B",
            mono: 0.35,
          },
        ],
      },
      {
        name: "2-middle",
        layers: [
          {
            name: "1-middle",
            d: roundRect(x0 + step, x0 + step, s, s, r),
            fill: "#6FE0FF",
            dark: "#6FE0FF",
            mono: 0.6,
          },
        ],
      },
      {
        name: "3-front",
        layers: [
          {
            name: "1-front",
            d: `${roundRect(x0 + 2 * step, x0 + 2 * step, s, s, r)} ${hex}`,
            fill: WHITE,
            dark: "#E7E0FF",
            mono: 1,
          },
        ],
      },
    ],
  };
})();

// 5. Lens: inspecting a Cluster. The lens disc is a separate layer meant for
// Icon Composer's refraction, so the hexagon bends through it.
const lens: Candidate = (() => {
  const lc: P = [566, 566];
  const ro = 236;
  const ri = 150;
  const dir = norm([1, 1]);
  return {
    slug: "lens",
    title: "Lens",
    idea: "A magnifier over a Cluster hexagon. The lens disc is its own layer for Icon Composer's lens-like refraction.",
    bg: ["#2F6BFF", "#1430A0"],
    darkBg: ["#262A38", "#0F1117"],
    tint: "#5C8BFF",
    groups: [
      {
        name: "1-cluster",
        layers: [
          {
            name: "1-hex",
            d: roundPoly(hexPts([418, 420], 250, true), 52),
            fill: "#FFB547",
            mono: 0.6,
          },
        ],
      },
      {
        name: "2-glass",
        layers: [
          {
            name: "1-disc",
            d: circle(lc, ri + 2),
            fill: WHITE,
            dark: "#9DB6FF",
            opacity: 0.28,
            mono: 0.25,
          },
        ],
      },
      {
        name: "3-magnifier",
        layers: [
          {
            name: "1-ring",
            d: `${circle(lc, ro)} ${circle(lc, ri)}`,
            fill: WHITE,
            dark: "#DCE5FF",
            mono: 1,
          },
          {
            name: "2-handle",
            d: capsule(add(lc, mul(dir, ro + 10)), add(lc, mul(dir, ro + 130)), 112),
            fill: WHITE,
            dark: "#DCE5FF",
            mono: 1,
          },
        ],
      },
    ],
  };
})();

// 6. Graph: Relationships. An owner Resource linked to the two it owns.
const graph: Candidate = (() => {
  const top: P = [512, 316];
  const l: P = [300, 716];
  const rgt: P = [724, 716];
  return {
    slug: "graph",
    title: "Graph",
    idea: "Relationships: one owner Resource linked to two it owns, drawn as bold nodes over thick links.",
    bg: ["#FF8A3D", "#D9361F"],
    darkBg: ["#35271F", "#140E0B"],
    tint: "#FF9A5A",
    groups: [
      {
        name: "1-links",
        layers: [
          {
            name: "1-left",
            d: capsule(top, l, 76),
            fill: WHITE,
            dark: "#FF8A4C",
            opacity: 0.6,
            mono: 0.45,
          },
          {
            name: "2-right",
            d: capsule(top, rgt, 76),
            fill: WHITE,
            dark: "#FF8A4C",
            opacity: 0.6,
            mono: 0.45,
          },
        ],
      },
      {
        name: "2-nodes",
        layers: [
          {
            name: "1-owner",
            d: roundRect(top[0] - 128, top[1] - 128, 256, 256, 72),
            fill: WHITE,
            dark: "#FFD3B0",
            mono: 1,
          },
          { name: "2-left", d: circle(l, 118), fill: "#2B1B6B", dark: "#FF8A4C", mono: 0.8 },
          { name: "3-right", d: circle(rgt, 118), fill: WHITE, dark: "#FFD3B0", mono: 0.8 },
        ],
      },
    ],
  };
})();

// 7. Focus: viewfinder corners framing a Cluster hexagon (from Codex concept 10).
const focus: Candidate = (() => {
  const lo = 212;
  const arm = 196;
  const t = 78;
  const corner: P[] = [
    [lo, lo],
    [lo + arm, lo],
    [lo + arm, lo + t],
    [lo + t, lo + t],
    [lo + t, lo + arm],
    [lo, lo + arm],
  ];
  const mirror = (pts: P[], mx: boolean, my: boolean) =>
    pts.map(([x, y]) => [mx ? S - x : x, my ? S - y : y] as P).toReversed();
  // A large outer corner with a concentric inner one, and fully rounded ends.
  const radii = [120, t / 2, t / 2, 120 - t, t / 2, t / 2];
  const brackets = [
    roundPoly(corner, radii),
    roundPoly(mirror(corner, true, false), radii.toReversed()),
    roundPoly(mirror(corner, false, true), radii.toReversed()),
    roundPoly(
      corner.map(([x, y]) => [S - x, S - y] as P),
      radii,
    ),
  ].join(" ");
  return {
    slug: "focus",
    title: "Focus",
    idea: "Viewfinder corners framing a Cluster hexagon: looking closely at one Cluster.",
    bg: ["#2A4BB8", "#0D1A4F"],
    darkBg: ["#232836", "#0D0F16"],
    tint: "#FF8A3D",
    groups: [
      {
        name: "1-cluster",
        layers: [
          {
            name: "1-hex",
            d: roundPoly(hexPts([512, 512], 196, true), 40),
            fill: "#FF7A1A",
            mono: 1,
          },
        ],
      },
      {
        name: "2-frame",
        layers: [{ name: "1-corners", d: brackets, fill: "#A9D2FF", dark: "#7FB4FF", mono: 0.6 }],
      },
    ],
  };
})();

const candidates = [hexSplit, panes, kube, stack, lens, focus, graph];

// ---------------------------------------------------------------------------
// Layer files

const layerSvg = (l: Layer) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">\n` +
  `  <path fill="${l.fill}" fill-rule="evenodd" d="${l.d}"/>\n</svg>\n`;

const candidatesDir = join(root, "candidates");
replaceDir(candidatesDir, (out) => {
  candidates.forEach((c, i) => {
    const dir = join(out, `${i + 1}-${c.slug}`);
    for (const g of c.groups) {
      mkdirSync(join(dir, g.name), { recursive: true });
      for (const l of g.layers) writeFileSync(join(dir, g.name, `${l.name}.svg`), layerSvg(l));
    }
    const rows = c.groups.flatMap((g) =>
      g.layers.map(
        (l) =>
          `| \`${g.name}/${l.name}.svg\` | \`${l.fill}\` | \`${l.dark ?? l.fill}\` | ${Math.round((l.opacity ?? 1) * 100)}% | ${Math.round(l.mono * 100)}% |`,
      ),
    );
    writeFileSync(
      join(dir, "README.md"),
      `# ${c.title}\n\n${c.idea}\n\n` +
        `Import this folder's group folders into Icon Composer. Each folder becomes a group and each SVG a layer, ordered back to front by number.\n\n` +
        `## Icon Composer settings\n\n` +
        `- Background (Default): linear gradient \`${c.bg[0]}\` (top) to \`${c.bg[1]}\` (bottom).\n` +
        `- Background (Dark): linear gradient \`${c.darkBg[0]}\` to \`${c.darkBg[1]}\`.\n` +
        `- Layers are exported fully opaque. Set the opacities below in Icon Composer.\n\n` +
        `| Layer | Default fill | Dark fill | Opacity | Mono opacity |\n| --- | --- | --- | --- | --- |\n${rows.join("\n")}\n`,
    );
  });
  // Keep the generated READMEs in the repository's format.
  run(oxfmt, [out]);
});

// ---------------------------------------------------------------------------
// Icon Composer documents

// Candidates chosen for a full Icon Composer document. A document is written
// only when it does not exist yet, because it is then tuned by hand in Icon
// Composer; delete it to regenerate it from the candidate.
const ICON_DOCUMENTS = ["stack", "kube"];

function srgb(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(5));
  return `srgb:${r},${g},${b},1.00000`;
}

function iconDocument(c: Candidate): object {
  const vertical = { start: { x: 0.5, y: 0 }, stop: { x: 0.5, y: 1 } };
  const gradient = ([top, bottom]: [string, string]) => ({
    "linear-gradient": [srgb(top), srgb(bottom)],
    orientation: vertical,
  });
  return {
    "fill-specializations": [
      { value: gradient(c.bg) },
      { appearance: "dark", value: gradient(c.darkBg) },
    ],
    // Icon Composer lists groups front to back.
    groups: c.groups.toReversed().map((g, i) => ({
      name: g.name.replace(/^\d+-/, ""),
      layers: g.layers.toReversed().map((l) => ({
        name: l.name,
        "image-name": `${g.name}-${l.name}.svg`,
        glass: true,
        "fill-specializations": [
          { value: "automatic" },
          ...(l.dark && l.dark !== l.fill
            ? [{ appearance: "dark", value: { solid: srgb(l.dark) } }]
            : []),
          { appearance: "tinted", value: { solid: srgb(WHITE) } },
        ],
        "opacity-specializations": [
          { value: l.opacity ?? 1 },
          { appearance: "tinted", value: l.mono },
        ],
      })),
      lighting: "individual",
      shadow: { kind: "neutral", opacity: 0.5 },
      // The front group stays nearly opaque so it reads over the ones behind.
      translucency: { enabled: true, value: i === 0 ? 0.2 : 0.4 },
    })),
    "supported-platforms": { squares: "shared" },
  };
}

const writeAssets = (c: Candidate, dir: string) => {
  mkdirSync(join(dir, "Assets"), { recursive: true });
  for (const g of c.groups)
    for (const l of g.layers)
      writeFileSync(join(dir, "Assets", `${g.name}-${l.name}.svg`), layerSvg(l));
};

// The layer art always follows its candidate. icon.json holds the Icon
// Composer tuning, so it is written only with a new document.
const iconsDir = join(root, "icons");
for (const c of candidates.filter((cand) => ICON_DOCUMENTS.includes(cand.slug))) {
  const dir = join(iconsDir, `hukube-${c.slug}.icon`);
  if (existsSync(dir)) {
    if (!existsSync(join(dir, "icon.json")))
      throw new Error(`${dir} has no icon.json; delete it to regenerate it`);
    writeAssets(c, dir);
    continue;
  }
  mkdirSync(iconsDir, { recursive: true });
  replaceDir(dir, (out) => {
    writeAssets(c, out);
    writeFileSync(join(out, "icon.json"), `${JSON.stringify(iconDocument(c), null, 2)}\n`);
  });
}

// ---------------------------------------------------------------------------
// Composed previews

type Appearance = "default" | "dark" | "clear" | "tinted";

/** A superellipse close to Apple's continuous-corner icon shape. */
function squircle(size: number, inset: number): string {
  const n = 5;
  const a = (size - 2 * inset) / 2;
  const c = size / 2;
  const pts: string[] = [];
  for (let i = 0; i < 128; i++) {
    const t = (i / 128) * Math.PI * 2;
    const ct = Math.cos(t);
    const st = Math.sin(t);
    const x = c + a * Math.sign(ct) * Math.abs(ct) ** (2 / n);
    const y = c + a * Math.sign(st) * Math.abs(st) ** (2 / n);
    pts.push(`${f(x)} ${f(y)}`);
  }
  return `M${pts.join(" L")} Z`;
}

/**
 * Composes a candidate as a rough stand-in for the system rendering: flat
 * layers, no glass. inset shrinks the shape inside the canvas, as macOS does
 * when it draws an icon in a Dock or Finder slot.
 */
function composeBody(c: Candidate, app: Appearance, inset: number, id: string): string {
  const scale = (S - 2 * inset) / S;
  let bg: string;
  if (app === "default")
    bg = `<linearGradient id="bg-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.bg[0]}"/><stop offset="1" stop-color="${c.bg[1]}"/></linearGradient>`;
  else if (app === "dark")
    bg = `<linearGradient id="bg-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.darkBg[0]}"/><stop offset="1" stop-color="${c.darkBg[1]}"/></linearGradient>`;
  else if (app === "clear")
    bg = `<linearGradient id="bg-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.32"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0.14"/></linearGradient>`;
  else
    bg = `<linearGradient id="bg-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1E1E22" stop-opacity="0.85"/><stop offset="1" stop-color="#0C0C0E" stop-opacity="0.85"/></linearGradient>`;
  const layers = c.groups
    .flatMap((g) => g.layers)
    .map((l) => {
      let fill = l.fill;
      let opacity = l.opacity ?? 1;
      if (app === "dark") fill = l.dark ?? l.fill;
      if (app === "clear") [fill, opacity] = [WHITE, l.mono];
      if (app === "tinted") [fill, opacity] = [c.tint, l.mono];
      return `<path fill="${fill}" fill-opacity="${opacity}" fill-rule="evenodd" d="${l.d}"/>`;
    })
    .join("");
  return (
    `<defs>${bg}<clipPath id="m-${id}"><path d="${squircle(S, inset)}"/></clipPath></defs>` +
    `<g clip-path="url(#m-${id})"><rect width="${S}" height="${S}" fill="url(#bg-${id})"/>` +
    `<g transform="translate(${inset} ${inset}) scale(${f(scale)})">${layers}</g></g>`
  );
}

const compose = (c: Candidate, app: Appearance, inset = 0) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">${composeBody(c, app, inset, "icon")}</svg>`;

replaceDir(join(root, "previews"), (out) => {
  for (const c of candidates) {
    const file = join(out, `${c.slug}.svg`);
    writeFileSync(file, compose(c, "default", 100));
    run("rsvg-convert", ["-w", "1024", "-h", "1024", "-o", join(out, `${c.slug}.png`), file]);
  }
});

// Linux has no Liquid Glass and electron-builder ignores .icon files there, so
// each Icon Composer document gets a folder of flat PNGs beside it. Icon themes
// only look up the sizes hicolor indexes, which stop at 512px.
const LINUX_ICON_SIZES = [16, 32, 48, 64, 128, 256, 512, 1024];
for (const slug of ICON_DOCUMENTS)
  replaceDir(join(iconsDir, `hukube-${slug}-linux`), (out) => {
    for (const px of LINUX_ICON_SIZES)
      run("rsvg-convert", [
        "-w",
        `${px}`,
        "-h",
        `${px}`,
        "-o",
        join(out, `${px}x${px}.png`),
        join(root, "previews", `${slug}.svg`),
      ]);
  });

// ---------------------------------------------------------------------------
// Comparison page

const conceptsDir = join(root, "concepts");
const thumbsDir = process.env.THUMBS_DIR;
const concepts = existsSync(conceptsDir)
  ? readdirSync(conceptsDir)
      .filter((n) => /\.(png|jpe?g|webp)$/i.test(n))
      .toSorted()
  : [];

function conceptThumb(name: string): string {
  const src = join(conceptsDir, name);
  if (!thumbsDir) return `concepts/${name}`;
  mkdirSync(thumbsDir, { recursive: true });
  const out = join(thumbsDir, `${name}.jpg`);
  run("magick", [src, "-resize", "320x320", "-quality", "82", out]);
  return `data:image/jpeg;base64,${readFileSync(out).toString("base64")}`;
}

// Every composed variant is drawn once as a symbol, and each icon on the page
// is a <use> of it, which keeps the self-contained page small.
const symbols = new Map<string, string>();
function icon(c: Candidate, app: Appearance, px: number, inset: number): string {
  const id = `${c.slug}-${app}-${inset}`;
  if (!symbols.has(id))
    symbols.set(
      id,
      `<symbol id="${id}" viewBox="0 0 ${S} ${S}">${composeBody(c, app, inset, id)}</symbol>`,
    );
  return `<svg class="icon" width="${px}" height="${px}" viewBox="0 0 ${S} ${S}" role="img" aria-label="${c.title}, ${app}, ${px} pixels"><use href="#${id}"/></svg>`;
}

// macOS draws the shape at about 80% of an icon slot; small sizes use that inset.
const SLOT_INSET = 100;

const sizeRow = (c: Candidate) =>
  `<tr><th scope="row">${c.title}</th>` +
  `<td class="light">${[128, 32, 16].map((px) => icon(c, "default", px, SLOT_INSET)).join("")}</td>` +
  `<td class="darkbg">${[128, 32, 16].map((px) => icon(c, "default", px, SLOT_INSET)).join("")}</td></tr>`;

const appearanceRow = (c: Candidate) =>
  `<tr><th scope="row">${c.title}</th>` +
  (["default", "dark", "clear", "tinted"] as Appearance[])
    .map((a) => `<td class="ap-${a}">${icon(c, a, 96, 0)}${icon(c, a, 32, 0)}</td>`)
    .join("") +
  `</tr>`;

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>hukube app icon candidates</title>
<style>
  :root { color-scheme: light dark; --muted-text: var(--muted-foreground, #5C5F66); }
  @media (prefers-color-scheme: dark) {
    :root { --muted-text: var(--muted-foreground, #A3A6AE); }
  }
  body { margin: 0; font: 14px/1.45 var(--font-sans, system-ui, sans-serif); }
  h2 { font-size: 15px; margin: 28px 0 4px; }
  p { margin: 0 0 12px; color: var(--muted-text); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 16px; }
  figure { margin: 0; }
  figure img, figure .icon { width: 100%; height: auto; display: block; }
  figcaption { margin-top: 6px; font-size: 13px; }
  figcaption b { display: block; }
  figcaption span { color: var(--muted-text); }
  .large figure .icon { background: #E9EBF0; border-radius: var(--radius, 10px); }
  .concepts figure img { border-radius: var(--radius, 10px); }
  .scroll { overflow-x: auto; }
  table { border-collapse: separate; border-spacing: 0 6px; }
  th { text-align: left; font-weight: 600; padding-right: 12px; white-space: nowrap; }
  thead th { font-weight: 500; color: var(--muted-text); font-size: 12px; }
  td { padding: 10px 12px; border-radius: 8px; white-space: nowrap; }
  td .icon { vertical-align: middle; margin-right: 12px; }
  td.light { background: #F2F2F5; }
  td.darkbg { background: #1C1C1E; }
  td.ap-default { background: #F2F2F5; }
  td.ap-dark { background: #1C1C1E; }
  td.ap-clear { background: linear-gradient(135deg, #6E8FA8, #C9A27E); }
  td.ap-tinted { background: linear-gradient(135deg, #2E3A4A, #574A3C); }
</style>
</head>
<body>
__SPRITE__
<h2>Candidates</h2>
<p>Flat layers composed under a rough superellipse mask. Icon Composer adds the glass, highlights and shadows, so these show shape and colour only.</p>
<div class="grid large">
${candidates.map((c) => `<figure>${icon(c, "default", 512, 40)}<figcaption><b>${c.title}</b><span>${c.idea}</span></figcaption></figure>`).join("\n")}
</div>

<h2>Small sizes</h2>
<p>128, 32 and 16 px, with the shape inset as macOS draws it in a slot.</p>
<div class="scroll"><table>
<thead><tr><th></th><th scope="col">Light background</th><th scope="col">Dark background</th></tr></thead>
<tbody>${candidates.map(sizeRow).join("")}</tbody>
</table></div>

<h2>Appearances</h2>
<p>Approximations of default, dark, clear and tinted. Clear and tinted use each layer's mono opacity.</p>
<div class="scroll"><table>
<thead><tr><th></th><th scope="col">Default</th><th scope="col">Dark</th><th scope="col">Clear</th><th scope="col">Tinted</th></tr></thead>
<tbody>${candidates.map(appearanceRow).join("")}</tbody>
</table></div>

${
  concepts.length
    ? `<h2>Codex concepts</h2>
<p>Image-generation concepts used as inspiration, not as final art.</p>
<div class="grid concepts">
${concepts.map((n) => `<figure><img src="${conceptThumb(n)}" alt="Concept ${n}"><figcaption><span>${n.replace(/\.\w+$/, "")}</span></figcaption></figure>`).join("\n")}
</div>`
    : ""
}
</body>
</html>
`;

const sprite = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${[...symbols.values()].join("")}</svg>`;
const pageOut = process.env.PAGE_OUT ?? join(root, "index.html");
writeFileSync(pageOut, html.replace("__SPRITE__", sprite));
run(oxfmt, [pageOut]);

console.log(`wrote ${candidates.length} candidates and ${pageOut}`);
