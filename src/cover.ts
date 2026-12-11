// Covers drawn by code (Canvas 2D), optionally around the author's own drawing. No AI images.

export interface CoverOptions {
	template: string;
	palette: string;
	title: string;
	subtitle: string;
	author: string;
	tagline: string;
	seed: number;
	image?: HTMLImageElement | null;   // the author's drawing (for the "drawing" template, or as an accent)
	blurb?: string;                    // back cover text (paperback wrap only)
}

export interface Palette { name: string; bg1: string; bg2: string; ink: string; accent: string; soft: string; }
export const PALETTES: Record<string, Palette> = {
	night: { name: "Night sea", bg1: "#0b1026", bg2: "#1d3557", ink: "#f1e9da", accent: "#e9c46a", soft: "#7fa7c9" },
	dawn: { name: "Dawn", bg1: "#f6d6b8", bg2: "#e07a5f", ink: "#2b1d1a", accent: "#fff3e0", soft: "#b5524a" },
	forest: { name: "Forest", bg1: "#0f2419", bg2: "#2d5a3d", ink: "#eef2e6", accent: "#d4b483", soft: "#8fb996" },
	ember: { name: "Ember", bg1: "#1a0b0b", bg2: "#7a1f1f", ink: "#fbe9d0", accent: "#f4a259", soft: "#c4553b" },
	ink: { name: "Ink & paper", bg1: "#f3ede2", bg2: "#e2d8c6", ink: "#1b1b1b", accent: "#9b2c2c", soft: "#8a8173" },
	rose: { name: "Rose", bg1: "#2a1a2e", bg2: "#8e4a6b", ink: "#fdf0f5", accent: "#f7c6d9", soft: "#c98aa8" },
};
export const TEMPLATES: Record<string, string> = {
	sea: "Night sea (stars and waves)",
	sun: "Sunrise (sun and hills)",
	minimal: "Minimal (frame and type)",
	deco: "Art deco (arcs and lines)",
	drawing: "Your drawing (picture with the title)",
};

/** Small seeded random generator, so the same seed always gives the same cover. */
function rng(seed: number) {
	let s = seed >>> 0 || 1;
	return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}

const SERIF = `Georgia, "Palatino Linotype", "Book Antiqua", "Noto Serif", "Times New Roman", serif`;
const SANS = `"Segoe UI", "Helvetica Neue", Roboto, Arial, sans-serif`;

/** Wrap text into lines that fit `maxW`, shrinking the font until it fits in `maxLines`. Returns the size used and the lines. */
function fitText(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, start: number, maxW: number, maxLines: number, min = 10) {
	const words = text.split(/\s+/).filter(Boolean);
	for (let px = start; px >= min; px = Math.floor(px * 0.93)) {
		ctx.font = font(px);
		const lines: string[] = [];
		let line = "";
		let ok = true;
		for (const w of words) {
			const test = line ? `${line} ${w}` : w;
			if (ctx.measureText(test).width <= maxW) line = test;
			else {
				if (!line) { ok = false; break; }
				lines.push(line); line = w;
				if (ctx.measureText(w).width > maxW) { ok = false; break; }
			}
		}
		if (line) lines.push(line);
		if (ok && lines.length <= maxLines) return { px, lines };
	}
	ctx.font = font(min);
	return { px: min, lines: [text] };
}

function drawLines(ctx: CanvasRenderingContext2D, lines: string[], x: number, y: number, lh: number) {
	lines.forEach((l, i) => ctx.fillText(l, x, y + i * lh));
	return y + lines.length * lh;
}

function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
	const r = Math.max(w / img.naturalWidth, h / img.naturalHeight);
	const iw = img.naturalWidth * r, ih = img.naturalHeight * r;
	ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
}

/** Draw the artwork (no text) for a template into the rectangle. */
function art(ctx: CanvasRenderingContext2D, o: CoverOptions, p: Palette, x: number, y: number, w: number, h: number) {
	const rand = rng(o.seed);
	const g = ctx.createLinearGradient(0, y, 0, y + h);
	g.addColorStop(0, p.bg1); g.addColorStop(1, p.bg2);
	ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
	const S = Math.min(w, h);
	const wide = w > h;
	ctx.save();
	ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
	switch (o.template) {
		case "sea": {
			for (let i = 0; i < 260; i++) {           // stars
				const sx = x + rand() * w, sy = y + rand() * h * 0.62, r = rand() * rand() * S * 0.004 + S * 0.0008;
				ctx.globalAlpha = 0.3 + rand() * 0.7; ctx.fillStyle = p.ink;
				ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
			}
			ctx.globalAlpha = 1;
			const moonX = wide ? x + w * (0.86 + rand() * 0.04) : x + w * (0.3 + rand() * 0.4), moonY = y + h * (wide ? 0.56 : 0.5 + rand() * 0.04), mr = S * (wide ? 0.065 : 0.08);
			const glow = ctx.createRadialGradient(moonX, moonY, mr * 0.5, moonX, moonY, mr * 4);
			glow.addColorStop(0, p.accent + "55"); glow.addColorStop(1, p.accent + "00");
			ctx.fillStyle = glow; ctx.fillRect(x, y, w, h);
			ctx.fillStyle = p.accent; ctx.beginPath(); ctx.arc(moonX, moonY, mr, 0, Math.PI * 2); ctx.fill();
			const horizon = y + h * 0.66;
			for (let i = 0; i < 14; i++) {               // layered waves
				const wy = horizon + (i * i) * h * 0.0022 + i * h * 0.006;
				ctx.strokeStyle = i % 3 === 0 ? p.accent : p.soft; ctx.globalAlpha = 0.25 + i * 0.04; ctx.lineWidth = S * (0.002 + i * 0.0004);
				ctx.beginPath();
				const amp = S * (0.004 + i * 0.0012), len = w / (3 + rand() * 3), ph = rand() * Math.PI * 2;
				for (let xx = x; xx <= x + w; xx += w / 120) ctx.lineTo(xx, wy + Math.sin((xx - x) / len * Math.PI * 2 + ph) * amp);
				ctx.stroke();
			}
			ctx.globalAlpha = 1;
			// moon path on the water
			for (let i = 0; i < 26; i++) {
				const ry = horizon + i * h * 0.012, rw = S * (0.01 + rand() * 0.05);
				ctx.globalAlpha = 0.5 - i * 0.017; ctx.fillStyle = p.accent;
				ctx.fillRect(moonX - rw / 2 + (rand() - 0.5) * S * 0.03, ry, rw, S * 0.003);
			}
			ctx.globalAlpha = 1;
			break;
		}
		case "sun": {
			const sunX = wide ? x + w * 0.85 : x + w * (0.3 + rand() * 0.4), sunY = y + h * (wide ? 0.45 : 0.52), sr = S * 0.14;
			const glow = ctx.createRadialGradient(sunX, sunY, sr * 0.6, sunX, sunY, sr * 3.5);
			glow.addColorStop(0, p.accent + "aa"); glow.addColorStop(1, p.accent + "00");
			ctx.fillStyle = glow; ctx.fillRect(x, y, w, h);
			ctx.fillStyle = p.accent; ctx.beginPath(); ctx.arc(sunX, sunY, sr, 0, Math.PI * 2); ctx.fill();
			for (let layer = 0; layer < 5; layer++) {      // hills, back to front
				const base = y + h * (0.5 + layer * 0.09);
				ctx.fillStyle = layer % 2 ? p.soft : p.bg2; ctx.globalAlpha = 0.55 + layer * 0.11;
				ctx.beginPath(); ctx.moveTo(x, y + h);
				const peaks = 2 + Math.floor(rand() * 3), ph = rand() * 10;
				for (let xx = x; xx <= x + w + 1; xx += w / 80) {
					const t = (xx - x) / w;
					ctx.lineTo(xx, base - Math.abs(Math.sin(t * Math.PI * peaks + ph)) * h * (0.05 + layer * 0.01) - Math.sin(t * 17 + ph) * h * 0.006);
				}
				ctx.lineTo(x + w, y + h); ctx.closePath(); ctx.fill();
			}
			ctx.globalAlpha = 1;
			ctx.fillStyle = p.bg1; ctx.globalAlpha = 0.9; ctx.fillRect(x, y + h * 0.9, w, h * 0.1); ctx.globalAlpha = 1;
			break;
		}
		case "deco": {
			const cx = x + w / 2, cy = y + h * 0.52;
			ctx.strokeStyle = p.accent;
			for (let i = 0; i < 18; i++) {
				ctx.globalAlpha = 0.15 + (i % 3 === 0 ? 0.5 : 0.1); ctx.lineWidth = S * (i % 3 === 0 ? 0.004 : 0.0016);
				ctx.beginPath(); ctx.arc(cx, cy, S * (0.08 + i * 0.035), Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
			}
			for (let i = -10; i <= 10; i++) {          // rays
				const a = -Math.PI / 2 + i * 0.075;
				ctx.globalAlpha = 0.25; ctx.lineWidth = S * 0.0015;
				ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * S * 0.75, cy + Math.sin(a) * S * 0.75); ctx.stroke();
			}
			ctx.globalAlpha = 1;
			ctx.fillStyle = p.accent; ctx.beginPath(); ctx.arc(cx, cy, S * 0.05, Math.PI, 0); ctx.fill();
			ctx.fillRect(cx - S * 0.25, cy, S * 0.5, S * 0.006);
			break;
		}
		case "drawing": {
			if (o.image) {
				cover(ctx, o.image, x, y, w, h);
				const shade = ctx.createLinearGradient(0, y, 0, y + h);
				shade.addColorStop(0, p.bg1 + "f2"); shade.addColorStop(0.28, p.bg1 + "b0"); shade.addColorStop(0.45, p.bg1 + "00");
				shade.addColorStop(0.68, p.bg1 + "00"); shade.addColorStop(0.82, p.bg1 + "c0"); shade.addColorStop(1, p.bg1 + "f5");
				ctx.fillStyle = shade; ctx.fillRect(x, y, w, h);
			} else {
				ctx.fillStyle = p.soft; ctx.globalAlpha = 0.3;
				ctx.font = `${Math.round(S * 0.04)}px ${SANS}`; ctx.textAlign = "center";
				ctx.fillText("Choose a drawing from your vault", x + w / 2, y + h / 2); ctx.globalAlpha = 1;
			}
			break;
		}
		default: {   // minimal
			ctx.strokeStyle = p.accent; ctx.lineWidth = S * 0.004;
			const m = S * 0.06;
			ctx.strokeRect(x + m, y + m, w - 2 * m, h - 2 * m);
			ctx.lineWidth = S * 0.0015; ctx.strokeRect(x + m * 1.3, y + m * 1.3, w - 2.6 * m, h - 2.6 * m);
		}
	}
	ctx.restore();
}

/** Front cover (any size; portrait or landscape). */
export function drawFront(ctx: CanvasRenderingContext2D, w: number, h: number, o: CoverOptions, x = 0, y = 0) {
	const p = PALETTES[o.palette] ?? PALETTES.night;
	art(ctx, o, p, x, y, w, h);
	const landscape = w > h;
	const S = Math.min(w, h);
	const pad = w * 0.1;
	ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
	ctx.fillStyle = p.ink;
	ctx.shadowColor = "rgba(0,0,0,0.35)"; ctx.shadowBlur = S * 0.02;
	const titleTop = landscape ? y + h * 0.12 : o.template === "minimal" ? y + h * 0.16 : y + h * 0.1;
	const t = fitText(ctx, o.title.toUpperCase(), (px) => `600 ${px}px ${SERIF}`, Math.round(S * (landscape ? 0.13 : 0.12)), w - 2 * (landscape ? w * 0.16 : pad), landscape ? 2 : 3);
	ctx.font = `600 ${t.px}px ${SERIF}`;
	(ctx as any).letterSpacing = `${Math.round(t.px * 0.06)}px`;
	let yy = drawLines(ctx, t.lines, x + w / 2, titleTop + t.px, t.px * 1.12);
	(ctx as any).letterSpacing = "0px";
	if (o.subtitle) {
		const st = fitText(ctx, o.subtitle, (px) => `italic ${px}px ${SERIF}`, Math.round(S * 0.045), w - 2 * pad, 2);
		ctx.font = `italic ${st.px}px ${SERIF}`;
		yy = drawLines(ctx, st.lines, x + w / 2, yy + st.px * 0.6, st.px * 1.25);
	}
	// small ornament under the title
	ctx.shadowBlur = 0;
	ctx.fillStyle = p.accent;
	ctx.fillRect(x + w / 2 - S * 0.06, yy + S * 0.012, S * 0.12, Math.max(1, S * 0.004));
	ctx.fillStyle = p.ink; ctx.shadowBlur = S * 0.02;
	const bottomText = y + h * (landscape ? 0.78 : o.tagline ? 0.78 : 0.86);
	if (o.template === "minimal" && o.image) {   // the drawing as a round vignette in the space between title and tagline
		const top = yy + S * 0.06, r = Math.min(w * 0.24, (bottomText - top) / 2 - S * 0.02);
		if (r > S * 0.05) {
			const cy = top + (bottomText - top) / 2;
			ctx.shadowBlur = 0;
			ctx.save(); ctx.beginPath(); ctx.arc(x + w / 2, cy, r, 0, Math.PI * 2); ctx.clip();
			cover(ctx, o.image, x + w / 2 - r, cy - r, 2 * r, 2 * r); ctx.restore();
			ctx.strokeStyle = p.accent; ctx.lineWidth = S * 0.004;
			ctx.beginPath(); ctx.arc(x + w / 2, cy, r, 0, Math.PI * 2); ctx.stroke();
			ctx.fillStyle = p.ink; ctx.shadowBlur = S * 0.02;
		}
	}
	if (o.template === "drawing") { ctx.shadowColor = "rgba(0,0,0,0.85)"; ctx.shadowBlur = S * 0.035; }
	if (o.tagline && !landscape) {   // wide covers (itch.io) are small: the store page shows the tagline
		const tg = fitText(ctx, o.tagline, (px) => `italic ${px}px ${SERIF}`, Math.round(S * 0.036), w - 2 * pad, 2);
		ctx.font = `italic ${tg.px}px ${SERIF}`;
		drawLines(ctx, tg.lines, x + w / 2, y + h * 0.83, tg.px * 1.25);
	}
	const au = fitText(ctx, o.author.toUpperCase(), (px) => `${px}px ${SANS}`, Math.round(S * 0.04), w - 2 * pad, 1);
	ctx.font = `${au.px}px ${SANS}`;
	(ctx as any).letterSpacing = `${Math.round(au.px * 0.25)}px`;
	ctx.fillText(au.lines[0], x + w / 2, o.template === "minimal" ? y + h - S * 0.12 : y + h - h * 0.05);
	(ctx as any).letterSpacing = "0px";
	ctx.shadowBlur = 0;
}

/** Paperback wrap: back + spine + front, with bleed. Sizes in inches; KDP white paper spine = pages x 0.002252 in. */
export function wrapSize(trimW: number, trimH: number, pages: number, dpi = 300) {
	const bleed = 0.125, spine = Math.max(0.06, pages * 0.002252);
	const wIn = bleed * 2 + trimW * 2 + spine, hIn = trimH + bleed * 2;
	return { wIn, hIn, spine, bleed, w: Math.round(wIn * dpi), h: Math.round(hIn * dpi), dpi };
}

export function drawWrap(ctx: CanvasRenderingContext2D, trimW: number, trimH: number, pages: number, o: CoverOptions, dpi = 300) {
	const z = wrapSize(trimW, trimH, pages, dpi);
	const p = PALETTES[o.palette] ?? PALETTES.night;
	const px = (inch: number) => Math.round(inch * dpi);
	const frontX = px(z.bleed + trimW + z.spine);
	// back + spine share a plain background in the palette
	const g = ctx.createLinearGradient(0, 0, 0, z.h);
	g.addColorStop(0, p.bg1); g.addColorStop(1, p.bg2);
	ctx.fillStyle = g; ctx.fillRect(0, 0, frontX, z.h);
	drawFront(ctx, z.w - frontX, z.h, o, frontX, 0);
	// spine text (only if the spine is wide enough: KDP needs 79+ pages for spine text)
	const spineX = px(z.bleed + trimW), spineW = px(z.spine);
	if (pages >= 79) {
		ctx.save();
		ctx.translate(spineX + spineW / 2, z.h / 2); ctx.rotate(Math.PI / 2);
		ctx.fillStyle = p.ink; ctx.textAlign = "center"; ctx.textBaseline = "middle";
		const fs = Math.min(spineW * 0.55, px(0.22));
		ctx.font = `600 ${fs}px ${SERIF}`;
		ctx.fillText(`${o.title.toUpperCase()}   ·   ${o.author.toUpperCase()}`, 0, 0);
		ctx.restore();
	}
	// back cover text
	const bx = px(z.bleed + 0.6), bw = px(trimW - 1.2);
	ctx.fillStyle = p.ink; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
	let yy = px(z.bleed + 1.1);
	if (o.tagline) {
		const tg = fitText(ctx, o.tagline, (s) => `italic ${s}px ${SERIF}`, px(0.2), bw, 3);
		ctx.font = `italic ${tg.px}px ${SERIF}`;
		yy = drawLines(ctx, tg.lines, bx, yy, tg.px * 1.3) + px(0.25);
	}
	const fs = px(0.155);
	ctx.font = `${fs}px ${SERIF}`;
	for (const para of (o.blurb ?? "").split(/\n+/)) {
		const words = para.split(/\s+/);
		let line = "";
		for (const w of words) {
			const test = line ? `${line} ${w}` : w;
			if (ctx.measureText(test).width > bw && line) { ctx.fillText(line, bx, yy); yy += fs * 1.45; line = w; } else line = test;
		}
		if (line) { ctx.fillText(line, bx, yy); yy += fs * 1.45; }
		yy += fs * 0.6;
	}
	// barcode area (KDP places the barcode here: keep it clear)
	ctx.fillStyle = "#ffffff";
	ctx.fillRect(px(z.bleed + trimW - 0.25 - 2), px(z.bleed + trimH - 0.25 - 1.2), px(2), px(1.2));
	return z;
}
