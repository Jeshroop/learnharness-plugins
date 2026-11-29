import type { PluginFrontendContext } from "learnharness-plugin-api";
import { mountProposalCard } from "./renderer.ts";
import { mountSettings } from "./settings.ts";
import { mountCardsView } from "./view.ts";

const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="14" height="14" rx="2"/><path d="M7 3h12a2 2 0 0 1 2 2v12"/><path d="M7 15l3-3 2 2 3-4"/></svg>`;

/** Drawn Cards' window half: the Cards view, its sidebar entry, settings, and the tutor's card in chat. */
export function activate(ctx: PluginFrontendContext): () => void {
	const off: (() => void)[] = [];
	off.push(ctx.registerView({ id: "cards", name: "Cards", mount: (container, signal) => mountCardsView(ctx, container, signal) }));
	off.push(ctx.registerAction({ id: "open", name: "Cards", icon: ICON, run: () => ctx.app.openView("cards") }));
	off.push(ctx.placeAction({ id: "open-sidebar", actionId: "open", location: "sidebar" }));
	off.push(ctx.registerSettings((container, signal) => mountSettings(ctx, container, signal)) as () => void);
	off.push(ctx.registerToolRenderer({ toolName: "propose_card", mount: (container, tool) => mountProposalCard(ctx, container, tool) }));
	return () => { for (const dispose of off.splice(0)) dispose(); };
}
