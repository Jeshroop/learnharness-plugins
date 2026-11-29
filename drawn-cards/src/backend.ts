// Drawn Cards' server half: settings, the card folder, reviews, and the
// teacher's two tools. Cards are files in the learner's vault; schedules and the
// review log live in the plugin's data directory.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { PluginBackendContext } from "learnharness-plugin-api";
import { createCardFile, setStatus, slugFor } from "./card-file.ts";
import { TEACHER_INSTRUCTIONS } from "./instructions.ts";
import { matchPoints, suggestRating, type PointResult } from "./matcher.ts";
import { checkRetention, Session, type Rating } from "./schedule.ts";
import { openStore } from "./store.ts";
import { isLoopbackUrl, transcribe } from "./transcribe.ts";
import { checkFolder, checkVault, folderPath, obsidianUri, pngFor, scanCards, type FoundCard } from "./vault.ts";

export interface Settings { vault: string; folder: string; retention: number; transcriberUrl: string; transcriberLaunch: string }
export const DEFAULT_SETTINGS: Settings = { vault: "", folder: "Flashcards/Computer Science", retention: 0.9, transcriberUrl: "http://127.0.0.1:8041/transcribe", transcriberLaunch: "" };

export interface Deps {
	opener?: (uri: string) => void;
	transcribeFn?: (pcm: Buffer) => Promise<{ text: string } | { error: string }>;
	now?: () => Date;
}

interface ToolResult { content: { type: "text"; text: string }[]; details: unknown; isError?: true }
const ok = (text: string, details: unknown = {}): ToolResult => ({ content: [{ type: "text", text }], details });
const fail = (text: string): ToolResult => ({ content: [{ type: "text", text }], details: {}, isError: true });
const asObject = (input: unknown): Record<string, unknown> => (input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {});
const text = (value: unknown) => (typeof value === "string" ? value : "");

function defaultOpener(uri: string): void {
	const [command, args] = process.platform === "darwin" ? ["open", [uri]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", uri]] : ["xdg-open", [uri]];
	spawn(command as string, args as string[], { detached: true, stdio: "ignore" }).unref();
}

export function validateSettings(patch: Record<string, unknown>, old: Settings): Settings {
	const next: Settings = { ...old };
	for (const [key, value] of Object.entries(patch)) {
		if (key === "vault") next.vault = checkVault(text(value));
		else if (key === "folder") next.folder = checkFolder(text(value));
		else if (key === "retention") next.retention = checkRetention(Number(value));
		else if (key === "transcriberUrl") {
			if (!isLoopbackUrl(text(value))) throw new Error("The transcriber must run on this machine (127.0.0.1 or localhost).");
			next.transcriberUrl = text(value);
		} else if (key === "transcriberLaunch") next.transcriberLaunch = text(value).trim();
		else throw new Error(`Unknown setting: ${key}`);
	}
	return next;
}

function tool(name: string, label: string, description: string, parameters: object, run: (input: Record<string, unknown>) => Promise<ToolResult> | ToolResult): AgentTool<any> {
	return {
		name, label, description, parameters: parameters as never, executionMode: "sequential",
		execute: async (_toolCallId: string, input: unknown, signal?: AbortSignal) => {
			if (signal?.aborted) throw new Error("Drawn Cards tool cancelled");
			return run(asObject(input)) as never;
		},
	} as unknown as AgentTool<any>;
}

export function activate(ctx: PluginBackendContext, deps: Deps = {}): () => void {
	const now = deps.now ?? (() => new Date());
	const opener = deps.opener ?? defaultOpener;
	const settingsFile = path.join(ctx.dataDirectory, "settings.json");
	let settings: Settings = DEFAULT_SETTINGS;
	try { settings = validateSettings(JSON.parse(fs.readFileSync(settingsFile, "utf8")) as Record<string, unknown>, DEFAULT_SETTINGS); }
	catch { /* first run or unreadable: defaults */ }
	const store = openStore(ctx.dataDirectory);
	store.setRetention(settings.retention);
	const transcribeFn = deps.transcribeFn ?? (pcm => transcribe(pcm, { url: settings.transcriberUrl, launch: settings.transcriberLaunch }));
	const lastAnswers = new Map<string, { answer: string; results: PointResult[] }>();
	let session: Session | null = null;

	const cards = (): FoundCard[] => scanCards(folderPath(settings.vault, settings.folder));
	const find = (id: unknown): FoundCard => {
		const card = cards().find(c => c.meta.id === id);
		if (!card) throw new Error("That card is no longer in the card folder.");
		return card;
	};
	const readyIds = () => cards().filter(c => c.meta.status === "ready").map(c => c.meta.id);

	const proposeCard = (input: Record<string, unknown>): ToolResult => {
		const prompt = text(input.prompt).trim();
		const points = Array.isArray(input.points) ? input.points.filter((p): p is string => typeof p === "string" && p.trim() !== "").map(p => p.trim()) : [];
		const wordingSource = text(input.wordingSource).trim() || "unchecked wording";
		if (!prompt || !points.length) return fail("propose_card needs a prompt and at least one mark point.");
		let dir: string;
		try { dir = folderPath(settings.vault, settings.folder); } catch (error) { return fail((error as Error).message); }
		const name = `${slugFor(prompt)}.excalidraw.md`;
		const existing = scanCards(dir).find(c => c.name === name);
		if (existing) return ok(`A card for this already exists ("${existing.meta.prompt}").`, { cardId: existing.meta.id, file: name, prompt: existing.meta.prompt, wordingSource, existing: true });
		const id = `card-${randomUUID()}`;
		const spec = text(input.spec).trim();
		const source = text(input.source).trim();
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, name), createCardFile({ id, prompt, points, ...(spec ? { spec } : {}), ...(source ? { source } : {}), status: "drawing" }), { flag: "wx" });
		return ok(`Card created: "${prompt}". The learner draws it in Obsidian now. Say nothing about the card until they say it is done, then call check_card.`, { cardId: id, file: name, prompt, wordingSource, existing: false });
	};

	const checkCard = (input: Record<string, unknown>): ToolResult => {
		let card: FoundCard;
		try { card = find(input.cardId); } catch (error) { return fail((error as Error).message); }
		const results = matchPoints(card.meta.points, card.canvasText.join("\n"));
		return ok([
			`Card: ${card.meta.prompt}`,
			"On the canvas:",
			...card.canvasText.map(t => `- ${t.replace(/\n/g, " ")}`),
			"Mark points:",
			...results.map(r => (r.hit ? `✓ ${r.point}` : `✗ ${r.point}`)),
			"Coach the swap from the learner's own words to each missing mark-scheme term. Do not rewrite their drawing.",
		].join("\n"), { cardId: card.meta.id, results });
	};

	const off: (() => void)[] = [];
	off.push(ctx.registerInstructions({ agents: ["teacher"], text: TEACHER_INSTRUCTIONS }));
	off.push(ctx.registerTools({
		agents: ["teacher"],
		create: () => [
			tool("propose_card", "Propose a card", "Create a flashcard file the learner will draw in Obsidian Excalidraw: the prompt, the mark points in mark-scheme wording (\" / \" between accepted alternatives), and where the wording came from.",
				{ type: "object", additionalProperties: false, required: ["prompt", "points", "wordingSource"], properties: {
					prompt: { type: "string", description: "What the card asks, e.g. \"Define an algorithm.\"" },
					points: { type: "array", items: { type: "string" }, description: "One mark point per item, in mark-scheme wording." },
					spec: { type: "string", description: "The specification point, e.g. \"1.1.1\"." },
					source: { type: "string", description: "Where the learner can read it, e.g. a book page link." },
					wordingSource: { type: "string", description: "The mark scheme the wording came from, or \"unchecked wording\"." },
				} },
				proposeCard),
			tool("check_card", "Check a card", "After the learner says a card is done: their canvas text beside each mark point, found or missing.",
				{ type: "object", additionalProperties: false, required: ["cardId"], properties: { cardId: { type: "string", description: "The id propose_card returned." } } },
				checkCard),
		],
	}));

	off.push(ctx.handle("cards.settings.get", () => ({ ...settings })));
	off.push(ctx.handle("cards.settings.set", input => {
		const next = validateSettings(asObject(input), settings);
		fs.mkdirSync(ctx.dataDirectory, { recursive: true });
		fs.writeFileSync(settingsFile, JSON.stringify(next, null, "\t"));
		settings = next;
		store.setRetention(settings.retention);
		session = null;
		return { ...settings };
	}));
	off.push(ctx.handle("cards.list", () => {
		const all = cards();
		const schedules = store.schedules();
		return {
			cards: all.map(c => ({ id: c.meta.id, prompt: c.meta.prompt, file: c.name, status: c.meta.status, due: schedules[c.meta.id]?.due ?? null })),
			dueCount: store.due(all.filter(c => c.meta.status === "ready").map(c => c.meta.id), now()).length,
		};
	}));
	off.push(ctx.handle("cards.next", () => {
		session ??= new Session(store.due(readyIds(), now()));
		const present = new Map(cards().map(c => [c.meta.id, c]));
		for (let id = session.next(); id; id = session.next()) {
			const card = present.get(id);
			if (card) return { card: { id, prompt: card.meta.prompt, points: card.meta.points } };
			session.answer(id, 3);
		}
		session = null;
		return { done: true };
	}));
	off.push(ctx.handle("cards.answer", async input => {
		const { id, typed, pcmBase64 } = asObject(input);
		const card = find(id);
		let answer = text(typed);
		if (typeof pcmBase64 === "string" && pcmBase64) {
			const heard = await transcribeFn(Buffer.from(pcmBase64, "base64"));
			if ("error" in heard) return { error: heard.error };
			answer = heard.text;
		}
		const results = matchPoints(card.meta.points, answer);
		lastAnswers.set(card.meta.id, { answer, results });
		const png = pngFor(card.file);
		return { answer, results, suggestion: suggestRating(results), png, pngMissing: png === null };
	}));
	off.push(ctx.handle("cards.rate", input => {
		const { id, rating } = asObject(input);
		if (![1, 2, 3, 4].includes(rating as number)) throw new Error("The rating must be 1 (Again) to 4 (Easy).");
		const card = find(id);
		store.review(card.meta.id, rating as Rating, now(), lastAnswers.get(card.meta.id) ?? { answer: "", results: [] });
		lastAnswers.delete(card.meta.id);
		session?.answer(card.meta.id, rating as number);
		return { saved: true };
	}));
	off.push(ctx.handle("cards.open", input => {
		opener(obsidianUri(settings.vault, find(asObject(input).id).file));
		return { opened: true };
	}));
	off.push(ctx.handle("cards.done", input => {
		const card = find(asObject(input).id);
		const results = matchPoints(card.meta.points, card.canvasText.join("\n"));
		fs.writeFileSync(card.file, setStatus(fs.readFileSync(card.file, "utf8"), "ready"));
		session = null;
		return { found: results.filter(r => r.hit).map(r => r.point), missing: results.filter(r => !r.hit).map(r => r.point) };
	}));

	return () => { for (const dispose of off.splice(0)) dispose(); };
}
