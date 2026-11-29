import type { PluginFrontendContext, PluginSettingsRow } from "learnharness-plugin-api";
import { el, message } from "./dom.ts";

interface Settings { vault: string; folder: string; retention: number; transcriberUrl: string; transcriberLaunch: string }

export async function mountSettings(ctx: PluginFrontendContext, container: HTMLElement, signal: AbortSignal): Promise<void> {
	let current: Settings;
	try { current = await ctx.call<Settings>("cards.settings.get"); }
	catch (error) { container.append(el("p", "dc-error", message(error))); return; }
	if (signal.aborted) return;
	const save = (key: keyof Settings) => async (value: string | number) => {
		current = await ctx.call<Settings>("cards.settings.set", { [key]: value });
		handle.update({ rows: rows() });
	};
	const rows = (): PluginSettingsRow[] => [
		{ type: "text", key: "vault", label: "Obsidian vault", description: "The vault folder's full path.", value: current.vault, onChange: save("vault") },
		{ type: "text", key: "folder", label: "Card folder", description: "Inside the vault; new cards are created here.", value: current.folder, onChange: save("folder") },
		{ type: "slider", key: "retention", label: "Desired retention", description: "How likely you still remember a card when it comes back. Lower = longer gaps, more forgetting first.", value: current.retention, min: 0.7, max: 0.97, step: 0.01, onChange: save("retention") },
		{ type: "text", key: "transcriberUrl", label: "Transcriber URL", description: "A whole-take speech-to-text server on this machine.", value: current.transcriberUrl, onChange: save("transcriberUrl") },
		{ type: "text", key: "transcriberLaunch", label: "Transcriber launch command", description: "Optional: started once when the transcriber is not running.", value: current.transcriberLaunch, onChange: save("transcriberLaunch") },
	];
	const handle = ctx.ui.mountSettingsRows(container, { rows: rows() }, { signal });
}
