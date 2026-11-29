// Record one spoken answer and turn it into what the transcriber wants:
// 16 kHz mono 16-bit little-endian PCM.

/** Box-filter downsample to 16 kHz and convert to 16-bit, clamping loud samples. */
export function toPcm16k(samples: Float32Array, rate: number): Int16Array {
	const ratio = rate / 16000;
	const length = Math.round(samples.length / ratio);
	const out = new Int16Array(length);
	for (let i = 0; i < length; i++) {
		const start = Math.floor(i * ratio);
		const end = Math.max(start + 1, Math.min(samples.length, Math.floor((i + 1) * ratio)));
		let sum = 0;
		for (let j = start; j < end; j++) sum += samples[j]!;
		const value = Math.max(-1, Math.min(1, sum / (end - start)));
		out[i] = Math.round(value * 32767);
	}
	return out;
}

export function pcmToBase64(pcm: Int16Array): string {
	const bytes = new Uint8Array(pcm.length * 2);
	const view = new DataView(bytes.buffer);
	pcm.forEach((value, index) => view.setInt16(index * 2, value, true));
	let binary = "";
	for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(binary);
}

export interface Recording { stop(): Promise<Int16Array>; cancel(): void }

/** Start the microphone; stop() resolves with the take as 16 kHz PCM. */
export async function startRecording(): Promise<Recording> {
	const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
	const recorder = new MediaRecorder(stream);
	const chunks: Blob[] = [];
	recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
	recorder.start();
	const release = () => stream.getTracks().forEach(track => track.stop());
	return {
		stop: () => new Promise((resolve, reject) => {
			recorder.onstop = async () => {
				release();
				try {
					const context = new AudioContext();
					const audio = await context.decodeAudioData(await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer());
					await context.close();
					resolve(toPcm16k(audio.getChannelData(0), audio.sampleRate));
				} catch (error) { reject(error); }
			};
			recorder.stop();
		}),
		cancel: () => { if (recorder.state !== "inactive") recorder.stop(); release(); },
	};
}
