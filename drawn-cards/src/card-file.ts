// One card = one ordinary Obsidian Excalidraw file (`<slug>.excalidraw.md`).
// The card's facts live in frontmatter, exact text; the learner's own words and
// drawing live on the canvas. Parsing never reads the drawing JSON, because
// Obsidian re-saves it compressed.

export interface CardMeta {
	id: string;
	prompt: string;
	/** Mark points in mark-scheme wording; "/" separates accepted alternatives. */
	points: string[];
	spec?: string;
	source?: string;
	status: "drawing" | "ready";
}

const WARNING = "==⚠  Switch to EXCALIDRAW VIEW in the MORE OPTIONS menu of this document. ⚠== You can decompress Drawing data with the command palette: 'Decompress current Excalidraw file'. For more info check in plugin settings under 'Saving'";
const quote = (value: string) => JSON.stringify(value);

function textElement(id: string, text: string, x: number, y: number, fontSize: number) {
	const lines = text.split("\n");
	return {
		id, type: "text", x, y,
		width: Math.max(...lines.map(l => l.length)) * fontSize * 0.55, height: lines.length * fontSize * 1.25,
		angle: 0, strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2,
		strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null,
		seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false,
		text, rawText: text, originalText: text, fontSize, fontFamily: 5, textAlign: "left", verticalAlign: "top",
		containerId: null, autoResize: true, lineHeight: 1.25,
	};
}

export function createCardFile(meta: CardMeta): string {
	const front = [
		"---",
		"excalidraw-plugin: parsed",
		"excalidraw-autoexport: png",
		"tags: [excalidraw, flashcards]",
		`card-id: ${quote(meta.id)}`,
		`card-prompt: ${quote(meta.prompt)}`,
		...(meta.spec !== undefined ? [`card-spec: ${quote(meta.spec)}`] : []),
		...(meta.source !== undefined ? [`card-source: ${quote(meta.source)}`] : []),
		`card-status: ${meta.status}`,
		"card-points:",
		...meta.points.map(p => `  - ${quote(p)}`),
		"---",
	];
	const texts: [string, string, number][] = [["prompt", meta.prompt, 36]];
	if (meta.spec !== undefined) texts.push(["spec", meta.spec, 16]);
	if (meta.source !== undefined) texts.push(["source", meta.source, 16]);
	const elements = texts.map(([id, text, size], index) => textElement(id, text, 0, index === 0 ? 0 : 60 + index * 28, size));
	const drawing = { type: "excalidraw", version: 2, source: "learnharness-drawn-cards", elements, appState: { gridSize: null, viewBackgroundColor: "#ffffff" }, files: {} };
	return [
		...front,
		WARNING,
		"",
		"",
		"# Excalidraw Data",
		"",
		"## Text Elements",
		...texts.flatMap(([id, text]) => [`${text} ^${id}`, ""]),
		"%%",
		"## Drawing",
		"```json",
		JSON.stringify(drawing, null, "\t"),
		"```",
		"%%",
		"",
	].join("\n");
}

function frontmatter(text: string): string[] | null {
	if (!text.startsWith("---\n")) return null;
	const end = text.indexOf("\n---\n", 3);
	return end < 0 ? null : text.slice(4, end).split("\n");
}

const unquote = (raw: string): string => {
	const value = raw.trim();
	if (!value.startsWith("\"")) return value;
	try { return JSON.parse(value) as string; } catch { return value.slice(1, -1); }
};

/** Canvas text from the `## Text Elements` section, block ids removed. */
function canvasTexts(text: string): string[] {
	const start = text.indexOf("\n## Text Elements\n");
	if (start < 0) return [];
	let section = text.slice(start + "\n## Text Elements\n".length);
	const stop = section.search(/\n(?:%%|## )/);
	if (stop >= 0) section = section.slice(0, stop + 1);
	const out: string[] = [];
	for (const match of section.matchAll(/([\s\S]*?) \^[A-Za-z0-9_-]+\n/g)) {
		const value = match[1]!.replace(/^\n+/, "");
		if (value.trim()) out.push(value);
	}
	return out;
}

export function parseCardFile(text: string): { meta: CardMeta; canvasText: string[] } | null {
	const lines = frontmatter(text);
	if (!lines) return null;
	const fields = new Map<string, string>();
	const points: string[] = [];
	let inPoints = false;
	for (const line of lines) {
		const item = /^\s+-\s+(.*)$/.exec(line);
		if (inPoints && item) { points.push(unquote(item[1]!)); continue; }
		inPoints = false;
		const field = /^([A-Za-z-]+):\s*(.*)$/.exec(line);
		if (!field) continue;
		if (field[1] === "card-points") { inPoints = true; continue; }
		fields.set(field[1]!, unquote(field[2]!));
	}
	const id = fields.get("card-id");
	const prompt = fields.get("card-prompt");
	if (!id || prompt === undefined) return null;
	const spec = fields.get("card-spec");
	const source = fields.get("card-source");
	const meta: CardMeta = {
		id, prompt, points,
		...(spec !== undefined ? { spec } : {}),
		...(source !== undefined ? { source } : {}),
		status: fields.get("card-status") === "ready" ? "ready" : "drawing",
	};
	return { meta, canvasText: canvasTexts(text) };
}

export function setStatus(text: string, status: CardMeta["status"]): string {
	return text.replace(/^card-status: .*$/m, `card-status: ${status}`);
}

export function slugFor(prompt: string): string {
	const slug = prompt.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
	return slug || "card";
}
