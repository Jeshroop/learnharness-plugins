import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Session } from "../src/schedule.ts";
import { openStore } from "../src/store.ts";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "drawn-cards-"));
const t0 = new Date("2030-01-01T10:00:00Z");
const minutes = (n: number) => new Date(t0.getTime() + n * 60_000);
const none = { answer: "", results: [] };

test("a new card answered Good is not due again straight away", () => {
	const store = openStore(tmp());
	const saved = store.review("a", 3, t0, none);
	assert.ok(new Date(saved.due) > t0);
});

test("a card answered Again comes back the same day", () => {
	const store = openStore(tmp());
	const saved = store.review("a", 1, t0, none);
	assert.ok(new Date(saved.due).getTime() - t0.getTime() < 24 * 3600_000);
});

test("every review is logged in full, one JSON line each", () => {
	const dir = tmp();
	const store = openStore(dir);
	store.review("a", 1, t0, { answer: "an ordered list", results: [{ point: "ordered", hit: "ordered" }] });
	store.review("a", 3, minutes(2), none);
	const lines = fs.readFileSync(path.join(dir, "reviews.jsonl"), "utf8").trim().split("\n").map(l => JSON.parse(l));
	assert.equal(lines.length, 2);
	assert.deepEqual(Object.keys(lines[0]).sort(), ["after", "answer", "at", "before", "cardId", "rating", "results"]);
	assert.equal(lines[0].before, null);
	assert.equal(lines[0].answer, "an ordered list");
	assert.deepEqual(lines[1].before, lines[0].after);
	assert.equal(lines[1].at, minutes(2).toISOString());
});

test("schedules survive reopening the store", () => {
	const dir = tmp();
	const first = openStore(dir).review("a", 3, t0, none);
	assert.deepEqual(openStore(dir).schedules().a, first);
});

test("due lists reviews that are due (earliest first), then cards never seen, and only ids it was given", () => {
	const store = openStore(tmp());
	store.review("later", 3, t0, none);
	store.review("x", 1, t0, none);
	store.review("y", 1, minutes(-30), none);
	assert.deepEqual(store.due(["new1", "x", "later", "y", "new2"], minutes(5 * 24 * 60)).slice(0, 2), ["y", "x"]);
	assert.deepEqual(store.due(["new1", "x", "y"], minutes(30)), ["y", "x", "new1"]);
	assert.deepEqual(store.due(["new1"], minutes(30)), ["new1"]);
});

test("higher desired retention brings a graduated card back sooner", () => {
	const interval = (retention: number) => {
		const store = openStore(tmp());
		store.setRetention(retention);
		store.review("a", 3, t0, none);
		const saved = store.review("a", 3, minutes(10), none);
		return new Date(saved.due).getTime() - minutes(10).getTime();
	};
	assert.ok(interval(0.97) < interval(0.7));
});

test("retention outside 0.70–0.97 is refused", () => {
	const store = openStore(tmp());
	assert.throws(() => store.setRetention(0.5), /0\.7/);
	assert.throws(() => store.setRetention(0.99), /0\.97/);
	store.setRetention(0.85);
});

test("a missed card goes back two places in the session and is dropped once recalled", () => {
	const session = new Session(["a", "b", "c", "d"]);
	const order: string[] = [];
	const ratings: Record<string, number[]> = { a: [1, 3] };
	for (let id = session.next(); id; id = session.next()) {
		order.push(id);
		session.answer(id, ratings[id]?.shift() ?? 3);
	}
	assert.deepEqual(order, ["a", "b", "c", "a", "d"]);
});

test("a missed card near the end of the session goes last", () => {
	const session = new Session(["a", "b"]);
	assert.equal(session.next(), "a");
	session.answer("a", 3);
	assert.equal(session.next(), "b");
	session.answer("b", 1);
	assert.equal(session.next(), "b");
	session.answer("b", 2);
	assert.equal(session.next(), null);
});
