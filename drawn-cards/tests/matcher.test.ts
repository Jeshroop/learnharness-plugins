import { test } from "node:test";
import assert from "node:assert/strict";
import { matchPoints, suggestRating } from "../src/matcher.ts";

const hit = (point: string, answer: string) => matchPoints([point], answer)[0]!.hit;

test("an alternative matches when its words appear in order", () => {
	assert.equal(hit("ordered / sequence (of steps)", "it is a sequence of steps that solves something"), "sequence (of steps)");
	assert.equal(hit("ordered / sequence (of steps)", "an ordered list of instructions"), "ordered");
});

test("words in brackets are optional", () => {
	assert.equal(hit("sequence (of steps)", "a sequence"), "sequence (of steps)");
});

test("a meaning in other words is not a mark-scheme term", () => {
	assert.equal(hit("terminating / finite", "it stops eventually"), null);
});

test("spoken acronyms and lower case still match", () => {
	assert.equal(hit("MAR", "it goes into the M A R first"), "MAR");
	assert.equal(hit("MAR", "the mar holds the address"), "MAR");
});

test("plurals match singulars both ways", () => {
	assert.equal(hit("register", "it uses registers"), "register");
	assert.equal(hit("registers", "a register"), "registers");
});

test("required words may have at most two words between them", () => {
	assert.equal(hit("single bus", "a single shared data bus"), "single bus");
	assert.equal(hit("single bus", "a single very slow shared data bus"), null);
});

test("an empty answer misses every point", () => {
	const results = matchPoints(["unambiguous", "finite"], "");
	assert.deepEqual(results, [{ point: "unambiguous", hit: null }, { point: "finite", hit: null }]);
	assert.equal(suggestRating(results), 1);
});

test("the suggested rating follows how many points were hit", () => {
	const points = ["a", "b", "c", "d", "e"].map(w => `${w}lpha`);
	assert.equal(suggestRating(matchPoints(points, "alpha blpha clpha dlpha elpha")), 3);
	assert.equal(suggestRating(matchPoints(points, "alpha blpha clpha dlpha")), 2);
	assert.equal(suggestRating(matchPoints(points, "alpha blpha clpha")), 2);
	assert.equal(suggestRating(matchPoints(points, "alpha blpha")), 1);
	assert.equal(suggestRating([]), 1);
});
