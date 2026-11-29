import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { activate } from "../src/main.ts";
import { activate as activateBackend } from "../src/backend.ts";
import { fakeBackendContext, fakeFrontendContext } from "./helpers/fake-context.ts";

const root = fileURLToPath(new URL("../", import.meta.url));

test("the frontend registers the Cards view, its sidebar entry, settings and the propose_card tool card", () => {
	const { ctx, views, actions, placements, renderers, settings } = fakeFrontendContext();
	const cleanup = activate(ctx);
	assert.deepEqual(views.map(v => v.id), ["cards"]);
	assert.deepEqual(actions.map(a => a.id), ["open"]);
	assert.deepEqual(placements.map(p => [p.actionId, p.location]), [["open", "sidebar"]]);
	assert.deepEqual(renderers.map(r => r.toolName), ["propose_card"]);
	assert.equal(settings.length, 1);
	assert.equal(typeof cleanup, "function");
});

test("the backend registers its operations", () => {
	const { ctx, handlers } = fakeBackendContext();
	activateBackend(ctx, { opener: () => {} });
	assert.deepEqual([...handlers.keys()], ["cards.settings.get", "cards.settings.set", "cards.list", "cards.next", "cards.answer", "cards.rate", "cards.open", "cards.done"]);
});

test("the build writes the runtime files the host loads", () => {
	execFileSync(process.execPath, ["scripts/build.mjs"], { cwd: root, stdio: "pipe" });
	for (const file of ["main.js", "backend.cjs", "styles.css", "manifest.json", "LICENSE"]) assert.ok(existsSync(path.join(root, "dist", file)), file);
	assert.equal(JSON.parse(readFileSync(path.join(root, "dist", "manifest.json"), "utf8")).id, "drawn-cards");
	assert.match(readFileSync(path.join(root, "dist", "backend.cjs"), "utf8"), /propose_card/);
});
