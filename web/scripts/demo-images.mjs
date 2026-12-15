// Draws placeholder photos for the demo products into backend/seed/images.
// Replace them with real photography through the admin before launch.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../backend/seed");
const out = path.join(root, "images");
const { products } = JSON.parse(fs.readFileSync(path.join(root, "products.json"), "utf8"));

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) =>
  "#" + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t).toString(16).padStart(2, "0")).join("");
const light = (h, t = 0.2) => mix(h, "#ffffff", t);
const dark = (h, t = 0.2) => mix(h, "#14100f", t);
const luma = (h) => rgb(h).reduce((s, v, i) => s + v * [0.3, 0.59, 0.11][i], 0);

const path_ = (d, fill, extra = "") => `<path d="${d}" fill="${fill}" ${extra}/>`;
const line = (d, stroke, w = 3, extra = "") =>
  `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const rect = (x, y, w, h, r, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const dots = (x, y, n, gap, fill) =>
  Array.from({ length: n }, (_, i) => `<circle cx="${x}" cy="${y + i * gap}" r="6" fill="${fill}"/>`).join("");

// Each piece is drawn on a 900 x 1200 canvas.
const art = {
  kurti: (c) =>
    path_("M330 250 L235 330 L150 640 L235 670 L300 470 L272 1000 Q450 1030 628 1000 L600 470 L665 670 L750 640 L665 330 L570 250 Q450 330 330 250Z", c) +
    line("M290 800 L306 1004 M610 800 L594 1004", dark(c, 0.35), 5) +
    line("M330 250 Q450 330 570 250", light(c, 0.45), 9) +
    line("M450 292 L450 470", light(c, 0.45), 7) + dots(450, 330, 4, 42, light(c, 0.75)) +
    line("M158 615 L243 645 M742 615 L657 645", light(c, 0.45), 8) +
    line("M480 560 Q500 720 490 880 M410 600 Q400 740 412 880", dark(c, 0.2), 4),
  panjabi: (c) =>
    path_("M345 225 L225 300 L165 760 L245 775 L305 480 L295 1040 L605 1040 L595 480 L655 775 L735 760 L675 300 L555 225Z", c) +
    path_("M345 225 Q450 262 555 225 L545 185 Q450 215 355 185Z", light(c, 0.16)) +
    path_("M428 240 L472 240 L472 560 L450 590 L428 560Z", light(c, 0.14)) +
    dots(450, 290, 4, 62, dark(c, 0.45)) +
    line("M305 480 L295 1040 M595 480 L605 1040", dark(c, 0.2), 4) +
    line("M390 640 Q380 840 392 1020 M520 620 Q530 830 516 1020", dark(c, 0.13), 4),
  shirt: (c) =>
    path_("M335 270 L205 350 L145 800 L235 815 L290 530 L285 930 Q450 985 615 930 L610 530 L665 815 L755 800 L695 350 L565 270Z", c) +
    path_("M335 270 L450 345 L565 270 L535 225 L365 225Z", dark(c, 0.16)) +
    path_("M365 225 L335 270 L395 375 L450 310Z M535 225 L565 270 L505 375 L450 310Z", light(c, 0.22)) +
    line("M450 320 L450 956", dark(c, 0.2), 4) + dots(450, 420, 6, 88, dark(c, 0.4)) +
    path_("M505 490 L590 490 L590 575 L547 598 L505 575Z", dark(c, 0.08)) +
    line("M148 775 L238 790 M752 775 L662 790", dark(c, 0.2), 4),
  tee: (c) =>
    path_("M330 280 L165 375 L215 575 L290 545 L285 950 L615 950 L610 545 L685 575 L735 375 L570 280 Q450 350 330 280Z", c) +
    line("M330 280 Q450 350 570 280", light(c, 0.22), 20) +
    line("M290 545 L296 450 M610 545 L604 450", dark(c, 0.28), 4) +
    line("M287 920 L613 920 M205 535 L282 505 M695 535 L618 505", dark(c, 0.25), 3) +
    line("M400 620 Q385 760 400 900 M520 580 Q540 740 525 900", dark(c, 0.14), 4),
  dress: (c) =>
    path_("M355 235 L265 300 L190 640 L270 660 L335 460 L330 520 L285 720 L235 1050 Q450 1095 665 1050 L615 720 L570 520 L565 460 L630 660 L710 640 L635 300 L545 235 Q450 290 355 235Z", c) +
    path_("M285 720 L235 1050 Q450 1095 665 1050 L615 720 Q450 760 285 720Z", dark(c, 0.12)) +
    path_("M330 520 L285 720 Q450 760 615 720 L570 520 Q450 548 330 520Z", light(c, 0.06)) +
    line("M330 520 Q450 548 570 520 M285 720 Q450 760 615 720", dark(c, 0.35), 5) +
    line("M370 560 L350 700 M450 566 L450 720 M530 560 L550 700 M340 770 L310 1040 M420 780 L405 1060 M500 780 L515 1060 M570 770 L600 1040", dark(c, 0.24), 4),
  trousers: (c) =>
    path_("M325 210 L575 210 L600 420 L690 1040 L480 1050 L450 520 L420 1050 L210 1040 L300 420Z", c) +
    path_("M325 210 L575 210 L580 262 L320 262Z", dark(c, 0.2)) +
    line("M450 262 L450 520", dark(c, 0.3), 4) +
    line("M375 280 L315 1030 M525 280 L585 1030", light(c, 0.18), 4) +
    line("M322 280 Q345 380 306 420 M578 280 Q555 380 594 420", dark(c, 0.32), 5),
  saree: (c) => {
    const gold = luma(c) > 120 ? "#7d2238" : "#e0b04f";
    const folds = [0, 1, 2, 3, 4].map((i) => line(`M${345 + i * 52} 300 L${330 + i * 58} 1000`, dark(c, 0.22), 4)).join("");
    return (
      path_("M300 220 L600 220 L640 1010 L260 1010Z", c) + folds +
      path_("M260 940 L640 940 L640 1010 L260 1010Z", gold) +
      path_("M560 220 L690 250 L735 900 L600 925Z", light(c, 0.1)) +
      path_("M606 800 L728 790 L735 900 L600 925Z", gold) +
      line("M612 840 L724 828 M610 870 L728 858", dark(c, 0.35), 4) +
      path_("M300 220 Q450 165 600 220 L600 275 Q450 222 300 275Z", gold) +
      line("M285 962 L615 962", dark(c, 0.35), 5, 'stroke-dasharray="4 22"')
    );
  },
  lipstick: (c) =>
    path_("M385 560 L385 330 Q400 240 515 215 L515 560Z", c) +
    path_("M385 330 Q400 240 515 215 Q505 310 385 360Z", light(c, 0.28)) +
    rect(370, 545, 160, 110, 4, "#d9b98a") + rect(370, 545, 46, 110, 4, "#ecd6b3") +
    rect(345, 650, 210, 330, 8, "#20302a") + rect(345, 650, 50, 330, 8, "#33473f"),
  kajal: (c) =>
    `<g transform="rotate(24 450 600)">` +
    path_("M410 330 L450 195 L490 330Z", "#e3c9a6") + path_("M434 250 L450 195 L466 250Z", c) +
    rect(410, 328, 80, 560, 0, c) + rect(410, 328, 22, 560, 0, light(c, 0.22)) +
    rect(408, 860, 84, 36, 0, "#d9b98a") + rect(410, 894, 80, 70, 10, dark(c, 0.3)) + `</g>`,
  compact: (c) =>
    `<ellipse cx="450" cy="470" rx="235" ry="235" fill="#20302a"/><circle cx="450" cy="470" r="200" fill="#dfe8e6"/>` +
    line("M330 560 L520 350 M400 590 L580 395", "#ffffff", 16) +
    `<ellipse cx="450" cy="850" rx="240" ry="150" fill="#16231e"/><ellipse cx="450" cy="832" rx="240" ry="150" fill="#2a3d35"/><ellipse cx="450" cy="826" rx="190" ry="112" fill="${c}"/>` +
    path_("M330 800 Q440 740 560 790 Q470 800 400 860Z", light(c, 0.3)),
  serum: () =>
    rect(418, 190, 64, 130, 30, "#20302a") + rect(395, 310, 110, 95, 6, "#33473f") +
    rect(330, 400, 240, 560, 34, "#d58a3a") + rect(350, 420, 40, 520, 20, "#eeb873") +
    rect(330, 560, 240, 270, 0, "#fbf6ee") + line("M375 620 L525 620", "#20302a", 12) + line("M375 660 L480 660 M375 690 L505 690", "#8b9690", 6),
  tube: () =>
    path_("M325 230 L575 230 L545 860 L355 860Z", "#f7d35f") + path_("M325 230 L575 230 L573 275 L327 275Z", "#e5ba35") +
    path_("M325 275 L370 275 L392 860 L355 860Z", "#fbe391") + rect(365, 855, 170, 130, 8, "#20302a") +
    `<circle cx="450" cy="450" r="62" fill="#ef7c48"/>` + line("M395 590 L505 590", "#20302a", 12) + line("M405 630 L495 630", "#7c6a2b", 6),
  jar: () =>
    rect(255, 440, 390, 140, 14, "#1f5c4a") + rect(255, 440, 80, 140, 14, "#33786a") +
    rect(275, 575, 350, 290, 40, "#f6efe9") + rect(275, 575, 60, 290, 30, "#ffffff") +
    line("M370 680 L530 680", "#1f5c4a", 12) + line("M395 725 L505 725 M410 755 L490 755", "#9aa8a2", 6),
  perfume: () =>
    rect(385, 235, 130, 150, 8, "#20302a") + rect(410, 380, 80, 50, 0, "#d9b98a") +
    rect(270, 425, 360, 500, 26, "#f3c3cf") + rect(300, 560, 300, 335, 12, "#e79bb0") + rect(292, 450, 46, 450, 20, "#fbe2e8") +
    rect(370, 620, 160, 130, 0, "#ffffff") + line("M400 670 L500 670", "#20302a", 9) + line("M415 705 L485 705", "#8b9690", 5),
  rollon: () =>
    rect(385, 260, 130, 250, 14, "#c9a15c") + rect(385, 260, 36, 250, 14, "#e2c48c") +
    rect(370, 505, 160, 450, 18, "#4b2233") + rect(384, 520, 30, 420, 14, "#7a4058") +
    rect(370, 640, 160, 190, 0, "#e9d4b0") + line("M400 700 L500 700", "#4b2233", 9) + line("M415 740 L485 740", "#8f7352", 5),
};

const backdrops = { serum: "#f3ddc2", tube: "#cfe3ea", jar: "#d5e4dc", perfume: "#cfdcd5", rollon: "#e6d8c3" };

fs.mkdirSync(out, { recursive: true });
for (const p of products) {
  const kind = p.attributes.art;
  for (const [i, [, hex]] of (p.colors ?? [["", "#888888"]]).entries()) {
    const l = luma(hex);
    // Pale pieces need a deeper backdrop to stay visible.
    const bg = backdrops[kind] ?? (l > 190 ? "#a9bdb3" : l < 60 ? "#dfe0e4" : light(hex, 0.74));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200">
      <defs><linearGradient id="g" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="${light(bg, 0.25)}"/><stop offset="1" stop-color="${dark(bg, 0.06)}"/></linearGradient>
      <filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="22" dy="30" stdDeviation="26" flood-color="${dark(bg, 0.7)}" flood-opacity=".32"/></filter></defs>
      <rect width="900" height="1200" fill="url(#g)"/><g filter="url(#s)">${art[kind](hex)}</g></svg>`;
    await sharp(Buffer.from(svg)).webp({ quality: 86 }).toFile(path.join(out, `${p.slug}-${i}.webp`));
  }
}
console.log(`Wrote ${fs.readdirSync(out).length} images to ${out}`);
