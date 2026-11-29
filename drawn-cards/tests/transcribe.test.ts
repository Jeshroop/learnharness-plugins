import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { transcribe, type SpawnLike } from "../src/transcribe.ts";

const pcm = Buffer.alloc(3200);

function fakeServer(port = 0): Promise<{ url: string; port: number; seen: string[]; close: () => Promise<void> }> {
	const seen: string[] = [];
	const server = http.createServer((req, res) => {
		if (req.url === "/health") { res.end(JSON.stringify({ ok: true })); return; }
		seen.push(String(req.headers["content-type"]));
		req.resume();
		req.on("end", () => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ text: "an ordered set" })); });
	});
	return new Promise(resolve => server.listen(port, "127.0.0.1", () => {
		const actual = (server.address() as AddressInfo).port;
		resolve({ url: `http://127.0.0.1:${actual}/transcribe`, port: actual, seen, close: () => new Promise(done => server.close(() => done())) });
	}));
}

async function closedPort(): Promise<number> {
	const server = await fakeServer();
	await server.close();
	return server.port;
}

test("returns the transcriber's text and sends raw PCM", async () => {
	const server = await fakeServer();
	try {
		assert.deepEqual(await transcribe(pcm, { url: server.url }), { text: "an ordered set" });
		assert.deepEqual(server.seen, ["application/octet-stream"]);
	} finally { await server.close(); }
});

test("refuses a transcriber that is not on this machine without sending anything", async () => {
	let calls = 0;
	const fetchFn = (async () => { calls++; throw new Error("no"); }) as unknown as typeof fetch;
	const result = await transcribe(pcm, { url: "http://example.com/transcribe", fetchFn });
	assert.ok("error" in result && /this machine/.test(result.error));
	assert.equal(calls, 0);
});

test("reports an error promptly when the transcriber is down and nothing can start it", async () => {
	const started = Date.now();
	const result = await transcribe(pcm, { url: `http://127.0.0.1:${await closedPort()}/transcribe` });
	assert.ok("error" in result);
	assert.ok(Date.now() - started < 2000);
});

test("starts the transcriber once with the launch command, then transcribes", async () => {
	const port = await closedPort();
	const calls: [string, string[]][] = [];
	let server: Awaited<ReturnType<typeof fakeServer>> | undefined;
	const spawnFn: SpawnLike = (command, args) => {
		calls.push([command, args]);
		void fakeServer(port).then(s => { server = s; });
		return { unref() {} };
	};
	try {
		const result = await transcribe(pcm, { url: `http://127.0.0.1:${port}/transcribe`, launch: "/opt/stt/server --quiet", spawnFn, waitMs: 5000 });
		assert.deepEqual(result, { text: "an ordered set" });
		assert.deepEqual(calls, [["/opt/stt/server", ["--quiet"]]]);
	} finally { await server?.close(); }
});

test("a launch command that does not exist is an error, not a crash", async () => {
	const result = await transcribe(pcm, { url: `http://127.0.0.1:${await closedPort()}/transcribe`, launch: "/nonexistent/drawn-cards-stt", waitMs: 600 });
	assert.ok("error" in result);
	await new Promise(resolve => setTimeout(resolve, 100));
});

test("launchDetached survives a program that does not exist", async () => {
	const { launchDetached } = await import("../src/launch.ts");
	launchDetached("/nonexistent/drawn-cards-opener", ["obsidian://open"]);
	await new Promise(resolve => setTimeout(resolve, 200));
});

test("gives up after the wait when the launched transcriber never answers", async () => {
	let calls = 0;
	const spawnFn: SpawnLike = () => { calls++; return { unref() {} }; };
	const result = await transcribe(pcm, { url: `http://127.0.0.1:${await closedPort()}/transcribe`, launch: "stt", spawnFn, waitMs: 600 });
	assert.ok("error" in result);
	assert.equal(calls, 1);
});
