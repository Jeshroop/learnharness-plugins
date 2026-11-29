// The vault side: where cards live, finding them, their exported drawing, and
// the obsidian:// link that opens one. Never writes outside the card folder.
import fs from "node:fs";
import path from "node:path";
import { parseCardFile, type CardMeta } from "./card-file.ts";

export interface FoundCard { file: string; name: string; meta: CardMeta; canvasText: string[] }

export function checkFolder(folder: string): string {
	const clean = folder.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
	if (!clean || path.isAbsolute(folder.trim()) || clean.split("/").some(part => part === ".." || part === ".")) {
		throw new Error("The card folder must be a path inside the vault, like Flashcards/Computer Science.");
	}
	return clean;
}

export function checkVault(vault: string): string {
	const clean = vault.trim();
	if (clean && !path.isAbsolute(clean)) throw new Error("The vault must be an absolute path.");
	return clean;
}

export function folderPath(vault: string, folder: string): string {
	if (!vault) throw new Error("Set your Obsidian vault in Drawn Cards settings first.");
	return path.join(vault, checkFolder(folder));
}

export function scanCards(dir: string): FoundCard[] {
	let names: string[];
	try { names = fs.readdirSync(dir).filter(n => n.endsWith(".excalidraw.md")).sort(); }
	catch { return []; }
	const out: FoundCard[] = [];
	for (const name of names) {
		const file = path.join(dir, name);
		let text: string;
		try { text = fs.readFileSync(file, "utf8"); } catch { continue; }
		const parsed = parseCardFile(text);
		if (parsed) out.push({ file, name, ...parsed });
	}
	return out;
}

/** Excalidraw's auto-export, as a data URL, or null before the first save. */
export function pngFor(file: string): string | null {
	for (const candidate of [file.replace(/\.md$/, ".png"), file.replace(/\.excalidraw\.md$/, ".png")]) {
		try { return `data:image/png;base64,${fs.readFileSync(candidate).toString("base64")}`; } catch { /* next */ }
	}
	return null;
}

export function obsidianUri(vault: string, file: string): string {
	const relative = path.relative(vault, file).split(path.sep).join("/").replace(/\.md$/, "");
	return `obsidian://open?vault=${encodeURIComponent(path.basename(vault))}&file=${encodeURIComponent(relative)}`;
}
