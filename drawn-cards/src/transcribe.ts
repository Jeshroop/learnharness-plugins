// Send one spoken answer (16 kHz mono 16-bit PCM) to a whole-take transcriber
// on this machine: POST <url> as application/octet-stream → {"text": "..."}.
// When it is not running and a launch command is set, start it once and wait
// for GET /health. Audio never goes anywhere but a loopback address.
import { spawn } from "node:child_process";

export type SpawnLike = (command: string, args: string[], options: { detached: boolean; stdio: "ignore" }) => { unref(): void };

export interface TranscribeOptions {
	url: string;
	launch?: string;
	waitMs?: number;
	spawnFn?: SpawnLike;
	fetchFn?: typeof fetch;
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const POLL_MS = 300;

export function isLoopbackUrl(url: string): boolean {
	try {
		const parsed = new URL(url);
		return (parsed.protocol === "http:" || parsed.protocol === "https:") && LOOPBACK.has(parsed.hostname);
	} catch { return false; }
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export async function transcribe(pcm: Buffer, opts: TranscribeOptions): Promise<{ text: string } | { error: string }> {
	if (!isLoopbackUrl(opts.url)) return { error: "The transcriber must run on this machine (127.0.0.1 or localhost)." };
	const fetchFn = opts.fetchFn ?? fetch;
	const health = new URL("/health", opts.url).toString();
	const healthy = async () => {
		try { return (await fetchFn(health, { signal: AbortSignal.timeout(1000) })).ok; } catch { return false; }
	};

	if (!(await healthy())) {
		const launch = opts.launch?.trim();
		if (!launch) return { error: "The transcriber is not running." };
		const [command, ...args] = launch.split(/\s+/);
		try { (opts.spawnFn ?? (spawn as unknown as SpawnLike))(command!, args, { detached: true, stdio: "ignore" }).unref(); }
		catch (error) { return { error: `Could not start the transcriber: ${(error as Error).message}` }; }
		const deadline = Date.now() + (opts.waitMs ?? 20_000);
		let up = false;
		while (Date.now() < deadline && !(up = await healthy())) await sleep(POLL_MS);
		if (!up) return { error: "The transcriber did not start in time." };
	}

	try {
		const response = await fetchFn(opts.url, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: new Uint8Array(pcm), signal: AbortSignal.timeout(60_000) });
		if (!response.ok) return { error: `The transcriber answered ${response.status}.` };
		const body = await response.json() as { text?: unknown };
		return typeof body.text === "string" ? { text: body.text.trim() } : { error: "The transcriber sent no text." };
	} catch (error) {
		return { error: `Transcription failed: ${(error as Error).message}` };
	}
}
