import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { activate } from "../src/backend.ts";
import { parseCardFile } from "../src/card-file.ts";
import { fakeBackendContext, tempDir } from "./helpers/fake-context.ts";

const FOLDER = "Flashcards/Computer Science";
const PNG = Buffer.from("89504e470d0a1a0a", "hex");

async function setup(options: { transcribeFn?: (pcm: Buffer) => Promise<{ text: string } | { error: string }> } = {}) {
	const fake = fakeBackendContext();
	const vault = tempDir("vault-");
	const opened: string[] = [];
	activate(fake.ctx, { opener: uri => { opened.push(uri); }, transcribeFn: options.transcribeFn, now: () => new Date("2030-01-01T10:00:00Z") });
	await fake.call("cards.settings.set", { vault });
	const propose = (input: Record<string, unknown>) => fake.teacherTool("propose_card").execute("t1", input);
	return { ...fake, vault, folder: path.join(vault, FOLDER), opened, propose };
}

const algorithm = { prompt: "Define an algorithm.", points: ["ordered / sequence (of steps)", "unambiguous", "terminating / finite"], spec: "2.1.1", wordingSource: "unchecked wording" };

test("propose_card writes one parseable card inside the folder and nothing else in the vault", async () => {
	const s = await setup();
	const result = await s.propose(algorithm);
	assert.ok(!result.isError);
	const { cardId, file } = result.details as { cardId: string; file: string };
	const text = fs.readFileSync(path.join(s.folder, file), "utf8");
	assert.equal(parseCardFile(text)?.meta.id, cardId);
	assert.equal(parseCardFile(text)?.meta.status, "drawing");
	assert.deepEqual(fs.readdirSync(s.vault), ["Flashcards"]);
	assert.deepEqual(fs.readdirSync(s.folder), ["define-an-algorithm.excalidraw.md"]);
});

test("proposing the same prompt again returns the existing card", async () => {
	const s = await setup();
	const first = (await s.propose(algorithm)).details as { cardId: string };
	const second = (await s.propose(algorithm)).details as { cardId: string };
	assert.equal(second.cardId, first.cardId);
	assert.equal(fs.readdirSync(s.folder).length, 1);
});

test("propose_card explains what to set when no vault is configured", async () => {
	const fake = fakeBackendContext();
	activate(fake.ctx, { opener: () => {} });
	const result = await fake.teacherTool("propose_card").execute("t1", algorithm);
	assert.equal(result.isError, true);
	assert.match(result.content[0]!.text, /vault/i);
});

test("the list skips drawings that are not cards and survives a deleted card", async () => {
	const s = await setup();
	await s.propose(algorithm);
	await s.propose({ ...algorithm, prompt: "State what MAR stands for.", points: ["Memory Address Register"] });
	fs.writeFileSync(path.join(s.folder, "doodle.excalidraw.md"), "---\nexcalidraw-plugin: parsed\n---\n");
	fs.rmSync(path.join(s.folder, "state-what-mar-stands-for.excalidraw.md"));
	const list = await s.call<{ cards: { prompt: string; status: string }[] }>("cards.list");
	assert.deepEqual(list.cards.map(c => c.prompt), ["Define an algorithm."]);
});

test("Done marks the card ready and reports which mark points are on the canvas", async () => {
	const s = await setup();
	const { cardId, file } = (await s.propose(algorithm)).details as { cardId: string; file: string };
	const full = path.join(s.folder, file);
	fs.writeFileSync(full, fs.readFileSync(full, "utf8").replace("\n%%\n## Drawing", "\nAn ordered set of\nunambiguous steps ^mine1\n\n%%\n## Drawing"));
	const done = await s.call<{ found: string[]; missing: string[] }>("cards.done", { id: cardId });
	assert.deepEqual(done, { found: ["ordered / sequence (of steps)", "unambiguous"], missing: ["terminating / finite"] });
	assert.equal(parseCardFile(fs.readFileSync(full, "utf8"))?.meta.status, "ready");
});

test("only ready cards are reviewed", async () => {
	const s = await setup();
	const { cardId } = (await s.propose(algorithm)).details as { cardId: string };
	assert.deepEqual(await s.call("cards.next"), { done: true });
	await s.call("cards.done", { id: cardId });
	assert.deepEqual(await s.call("cards.next"), { card: { id: cardId, prompt: algorithm.prompt, points: algorithm.points } });
});

test("a typed answer gets ticks and says when the drawing has not been exported", async () => {
	const s = await setup();
	const { cardId } = (await s.propose(algorithm)).details as { cardId: string };
	const result = await s.call("cards.answer", { id: cardId, typed: "an ordered list of unambiguous steps" });
	assert.equal(result.answer, "an ordered list of unambiguous steps");
	assert.deepEqual(result.results.map((r: { hit: string | null }) => r.hit), ["ordered", "unambiguous", null]);
	assert.equal(result.suggestion, 2);
	assert.equal(result.png, null);
	assert.equal(result.pngMissing, true);
});

test("the exported drawing comes back as a PNG data URL", async () => {
	const s = await setup();
	const { cardId } = (await s.propose(algorithm)).details as { cardId: string };
	fs.writeFileSync(path.join(s.folder, "define-an-algorithm.excalidraw.png"), PNG);
	const result = await s.call("cards.answer", { id: cardId, typed: "x" });
	assert.equal(result.png, `data:image/png;base64,${PNG.toString("base64")}`);
	assert.equal(result.pngMissing, false);
});

test("a spoken answer is transcribed; a transcriber failure comes back as an error the view can show", async () => {
	const ok = await setup({ transcribeFn: async () => ({ text: "it is finite" }) });
	const { cardId } = (await ok.propose(algorithm)).details as { cardId: string };
	const spoken = await ok.call("cards.answer", { id: cardId, pcmBase64: Buffer.alloc(320).toString("base64") });
	assert.equal(spoken.answer, "it is finite");
	const down = await setup({ transcribeFn: async () => ({ error: "The transcriber is not running." }) });
	const other = (await down.propose(algorithm)).details as { cardId: string };
	assert.deepEqual(await down.call("cards.answer", { id: other.cardId, pcmBase64: "AAAA" }), { error: "The transcriber is not running." });
});

test("rating a card logs the review with the answer that was given", async () => {
	const s = await setup();
	const { cardId } = (await s.propose(algorithm)).details as { cardId: string };
	await s.call("cards.answer", { id: cardId, typed: "unambiguous" });
	assert.deepEqual(await s.call("cards.rate", { id: cardId, rating: 1 }), { saved: true });
	const line = JSON.parse(fs.readFileSync(path.join(s.dataDirectory, "reviews.jsonl"), "utf8").trim());
	assert.equal(line.cardId, cardId);
	assert.equal(line.rating, 1);
	assert.equal(line.answer, "unambiguous");
	await assert.rejects(s.call("cards.rate", { id: cardId, rating: 7 }), /rating/i);
});

test("Open sends an obsidian:// link for the card's file", async () => {
	const s = await setup();
	const { cardId } = (await s.propose(algorithm)).details as { cardId: string };
	await s.call("cards.open", { id: cardId });
	assert.deepEqual(s.opened, [`obsidian://open?vault=${encodeURIComponent(path.basename(s.vault))}&file=${encodeURIComponent(`${FOLDER}/define-an-algorithm.excalidraw`)}`]);
});

test("check_card gives the tutor the canvas text beside each mark point", async () => {
	const s = await setup();
	const { cardId } = (await s.propose(algorithm)).details as { cardId: string };
	const result = await s.teacherTool("check_card").execute("t2", { cardId });
	const text = result.content[0]!.text;
	assert.match(text, /Define an algorithm\./);
	assert.match(text, /✗ terminating \/ finite/);
	assert.equal((await s.teacherTool("check_card").execute("t3", { cardId: "nope" })).isError, true);
});

test("settings refuse unsafe or out-of-range values", async () => {
	const s = await setup();
	await assert.rejects(s.call("cards.settings.set", { retention: 0.5 }), /0\.7/);
	await assert.rejects(s.call("cards.settings.set", { transcriberUrl: "http://example.com/x" }), /this machine/);
	await assert.rejects(s.call("cards.settings.set", { folder: "../outside" }), /folder/i);
	await assert.rejects(s.call("cards.settings.set", { vault: "relative/path" }), /absolute/i);
	await s.call("cards.settings.set", { retention: 0.85 });
	assert.equal((await s.call("cards.settings.get")).retention, 0.85);
});

test("the teacher gets the card instructions and both tools", async () => {
	const s = await setup();
	assert.equal(s.instructions.length, 1);
	assert.match(s.instructions[0]!.text, /mark-scheme/);
	assert.match(s.instructions[0]!.text, /check_card/);
	assert.deepEqual(s.tools[0]!.create({ chatId: "c", agent: "teacher" }).map(t => (t as { name: string }).name), ["propose_card", "check_card"]);
});
