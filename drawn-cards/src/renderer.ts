// The tutor's propose_card call, shown in chat: what the card asks, where its
// wording came from, and the two things the learner does with it.
import type { PluginFrontendContext, PluginToolRenderProps } from "learnharness-plugin-api";
import { button, el, message } from "./dom.ts";

interface Proposal { cardId: string; file: string; prompt: string; wordingSource: string; existing: boolean }

function proposalOf(tool: PluginToolRenderProps): Proposal | null {
	const details = (tool.output ?? tool.result?.details) as Partial<Proposal> | undefined;
	return details && typeof details.cardId === "string" ? details as Proposal : null;
}

export function mountProposalCard(ctx: PluginFrontendContext, container: HTMLElement, tool: PluginToolRenderProps): void {
	const root = el("div", "dc-proposal");
	container.append(root);
	if (tool.state === "output-error" || tool.result?.isError) {
		const text = tool.errorText ?? tool.result?.content.map(c => ("text" in c ? c.text : "")).join(" ") ?? "The card could not be created.";
		root.append(el("p", "dc-error", text));
		return;
	}
	const proposal = proposalOf(tool);
	if (!proposal) { root.append(el("p", "dc-muted", "Preparing a card…")); return; }

	root.append(el("div", "dc-kicker", proposal.existing ? "Card (already made)" : "New card to draw"));
	root.append(el("div", "dc-prompt", proposal.prompt));
	const unchecked = /unchecked/i.test(proposal.wordingSource);
	root.append(el("div", unchecked ? "dc-badge dc-badge-warn" : "dc-badge", unchecked ? "Wording unchecked against a mark scheme" : `Wording: ${proposal.wordingSource}`));

	const status = el("div", "dc-status");
	const actions = el("div", "dc-actions");
	actions.append(
		button("Open in Obsidian", async () => {
			try { await ctx.call("cards.open", { id: proposal.cardId }); status.textContent = "Opened in Obsidian. Draw it your way, then press Done."; }
			catch (error) { status.textContent = message(error); }
		}),
		button("Done", async () => {
			try {
				const result = await ctx.call<{ found: string[]; missing: string[] }>("cards.done", { id: proposal.cardId });
				status.replaceChildren(
					el("div", "", result.missing.length ? "Saved. Mark-scheme terms not on your card yet:" : "Saved. Every mark point is on your card."),
					...result.missing.map(point => el("div", "dc-miss", `✗ ${point}`)),
					el("div", "dc-muted", "Tell the tutor you're done and it will go through the wording with you."),
				);
			} catch (error) { status.textContent = message(error); }
		}, "dc-button dc-primary"),
	);
	root.append(actions, status);
}
