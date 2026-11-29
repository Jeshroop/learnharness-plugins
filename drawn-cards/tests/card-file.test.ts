import { test } from "node:test";
import assert from "node:assert/strict";
import LZString from "lz-string";
import { createCardFile, parseCardFile, setStatus, slugFor, type CardMeta } from "../src/card-file.ts";

const meta: CardMeta = {
	id: "c-123",
	prompt: "Define an algorithm.",
	points: ["ordered / sequence (of steps)", "unambiguous", "terminating / finite", "solves a problem: \"task\""],
	spec: "2.1.1",
	source: "[[book.pdf#page=30|book, p.29]]",
	status: "drawing",
};

test("a created card parses back to the same metadata, with the prompt on the canvas", () => {
	const parsed = parseCardFile(createCardFile(meta));
	assert.ok(parsed);
	assert.deepEqual(parsed.meta, meta);
	assert.ok(parsed.canvasText.includes("Define an algorithm."));
});

test("a created card is an Excalidraw file that auto-exports a PNG", () => {
	const text = createCardFile(meta);
	assert.match(text, /^---\nexcalidraw-plugin: parsed\n/);
	assert.match(text, /\nexcalidraw-autoexport: png\n/);
	assert.match(text, /## Drawing\n```json\n/);
	const json = JSON.parse(text.split("```json\n")[1]!.split("\n```")[0]!);
	assert.equal(json.type, "excalidraw");
	assert.ok(json.elements.some((e: { type: string; text?: string }) => e.type === "text" && e.text === "Define an algorithm."));
});

test("a card Obsidian re-saved with a compressed drawing still parses from its text elements", () => {
	const drawing = LZString.compressToBase64(JSON.stringify({ type: "excalidraw", elements: [] }));
	const resaved = createCardFile(meta)
		.replace(/## Text Elements\n[\s\S]*?\n%%/, "## Text Elements\nDefine an algorithm. ^prompt\n\nAn ordered set of\nunambiguous steps ^abc12345\n\n%%")
		.replace(/```json\n[\s\S]*?\n```/, "```compressed-json\n" + drawing + "\n```");
	const parsed = parseCardFile(resaved);
	assert.ok(parsed);
	assert.deepEqual(parsed.meta, meta);
	assert.ok(parsed.canvasText.includes("An ordered set of\nunambiguous steps"));
	assert.ok(!parsed.canvasText.some(t => t.includes("^abc12345")));
});

test("optional fields may be absent", () => {
	const bare: CardMeta = { id: "c-1", prompt: "State what MAR stands for.", points: ["Memory Address Register"], status: "ready" };
	assert.deepEqual(parseCardFile(createCardFile(bare))?.meta, bare);
});

test("setStatus changes only the status line", () => {
	const before = createCardFile(meta);
	const after = setStatus(before, "ready");
	assert.equal(parseCardFile(after)?.meta.status, "ready");
	assert.equal(after.replace("card-status: ready", "card-status: drawing"), before);
});

test("slugFor makes a short filesystem-safe name", () => {
	assert.equal(slugFor("Define an algorithm."), "define-an-algorithm");
	assert.equal(slugFor("What is meant by 'two's complement'?"), "what-is-meant-by-two-s-complement");
	assert.ok(slugFor("x".repeat(200)).length <= 60);
	assert.equal(slugFor("???"), "card");
});

test("a file without a card id is not a card", () => {
	assert.equal(parseCardFile("---\nexcalidraw-plugin: parsed\n---\n# Excalidraw Data\n"), null);
	assert.equal(parseCardFile("just a note"), null);
});
