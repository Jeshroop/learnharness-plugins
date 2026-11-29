// Test-only stand-ins for the LearnHarness plugin contexts: they record every
// registration and give the backend a throwaway data directory.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PluginBackendContext, PluginFrontendContext } from "learnharness-plugin-api";

export const tempDir = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

export interface FakeTool { name: string; execute: (toolCallId: string, input: unknown, signal?: AbortSignal) => Promise<{ content: { type: string; text: string }[]; details: unknown; isError?: true }> }

export function fakeBackendContext() {
	const dataDirectory = tempDir("drawn-cards-data-");
	const instructions: { agents: string[]; text: string }[] = [];
	const tools: { agents: string[]; create: (context: { chatId: string; agent: string }) => unknown[] }[] = [];
	const handlers = new Map<string, (input?: unknown) => unknown>();
	const controller = new AbortController();
	const ctx = {
		manifest: { id: "drawn-cards" },
		dataDirectory,
		signal: controller.signal,
		cleanup() {},
		registerInstructions(c: { agents: string[]; text: string }) { instructions.push(c); return () => {}; },
		registerTools(c: (typeof tools)[number]) { tools.push(c); return () => {}; },
		handle(name: string, handler: (input?: unknown) => unknown) { handlers.set(name, handler); return () => {}; },
		events: { on: () => () => {}, emit() {} },
	};
	const call = async <T = any>(name: string, input?: unknown): Promise<T> => {
		const handler = handlers.get(name);
		if (!handler) throw new Error(`no handler ${name}`);
		return await handler(input) as T;
	};
	const teacherTool = (name: string): FakeTool => {
		const all = tools.filter(t => t.agents.includes("teacher")).flatMap(t => t.create({ chatId: "chat_1", agent: "teacher" })) as FakeTool[];
		const found = all.find(t => t.name === name);
		if (!found) throw new Error(`no tool ${name}`);
		return found;
	};
	return { ctx: ctx as unknown as PluginBackendContext, instructions, tools, handlers, call, teacherTool, dataDirectory, abort: () => controller.abort() };
}

export function fakeFrontendContext() {
	const views: { id: string }[] = [], actions: { id: string }[] = [], placements: { actionId: string; location: string }[] = [];
	const renderers: { toolName: string }[] = [], settings: unknown[] = [];
	const ctx = {
		manifest: { id: "drawn-cards" },
		signal: new AbortController().signal,
		cleanup() {},
		registerView(view: { id: string }) { views.push(view); return () => {}; },
		registerAction(action: { id: string }) { actions.push(action); return () => {}; },
		placeAction(placement: { actionId: string; location: string }) { placements.push(placement); return () => {}; },
		registerToolRenderer(renderer: { toolName: string }) { renderers.push(renderer); return () => {}; },
		registerSettings(widget: unknown) { settings.push(widget); return () => {}; },
		call: async () => ({}),
		app: { openView() {}, openSettings() {} },
	};
	return { ctx: ctx as unknown as PluginFrontendContext, views, actions, placements, renderers, settings };
}
