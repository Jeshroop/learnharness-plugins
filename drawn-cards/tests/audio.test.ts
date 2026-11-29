import { test } from "node:test";
import assert from "node:assert/strict";
import { pcmToBase64, toPcm16k } from "../src/audio.ts";

test("48 kHz audio becomes 16 kHz: one second stays one second", () => {
	assert.equal(toPcm16k(new Float32Array(48000), 48000).length, 16000);
	assert.equal(toPcm16k(new Float32Array(44100), 44100).length, 16000);
	assert.equal(toPcm16k(new Float32Array(16000), 16000).length, 16000);
});

test("samples become 16-bit and loud samples clamp instead of wrapping", () => {
	const out = toPcm16k(Float32Array.from([0, 0.5, 1, 2, -2]), 16000);
	assert.deepEqual([...out], [0, 16384, 32767, 32767, -32767]);
});

test("PCM travels as little-endian base64", () => {
	assert.equal(pcmToBase64(Int16Array.from([1, -1])), Buffer.from([1, 0, 255, 255]).toString("base64"));
});
