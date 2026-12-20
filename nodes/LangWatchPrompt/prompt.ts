import { Liquid } from 'liquidjs';
import type { IDataObject } from 'n8n-workflow';
import type { TemplateVariables } from '../../shared/types';

const liquid = new Liquid({ strictFilters: true });

const MESSAGE_ROLES = ['user', 'assistant', 'system'];
const PROMPT_SCOPES = ['ORGANIZATION', 'PROJECT'];

export interface PromptMessage {
	role: 'user' | 'assistant' | 'system';
	content: string;
}

export interface PromptData {
	model: string;
	messages: PromptMessage[];
	prompt: string;
	temperature?: number;
	maxTokens?: number;
	responseFormat?: IDataObject;
	id?: string;
	handle?: string | null;
	version?: number;
	versionId?: string;
	scope?: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const isMessage = (value: unknown): value is PromptMessage =>
	isObject(value) &&
	typeof value.role === 'string' &&
	MESSAGE_ROLES.includes(value.role) &&
	typeof value.content === 'string';

/**
 * Keeps the prompt fields the node outputs, in a stable order. Returns null for
 * a prompt without a model or messages. A missing `prompt` falls back to the
 * content of the system message.
 */
export function toPromptData(raw: unknown): PromptData | null {
	if (
		!isObject(raw) ||
		typeof raw.model !== 'string' ||
		raw.model.length === 0 ||
		!Array.isArray(raw.messages) ||
		raw.messages.length === 0 ||
		!raw.messages.every(isMessage)
	) {
		return null;
	}

	const messages = (raw.messages as PromptMessage[]).map(({ role, content }) => ({
		role,
		content,
	}));
	const systemPrompt = messages.find((message) => message.role === 'system')?.content ?? '';

	const data: PromptData = {
		model: raw.model,
		messages,
		prompt: typeof raw.prompt === 'string' ? raw.prompt : systemPrompt,
	};
	if (typeof raw.temperature === 'number') data.temperature = raw.temperature;
	if (typeof raw.maxTokens === 'number') data.maxTokens = raw.maxTokens;
	if (isObject(raw.responseFormat)) data.responseFormat = raw.responseFormat as IDataObject;
	if (typeof raw.id === 'string') data.id = raw.id;
	if (typeof raw.handle === 'string' || raw.handle === null) data.handle = raw.handle;
	if (typeof raw.version === 'number') data.version = raw.version;
	if (typeof raw.versionId === 'string') data.versionId = raw.versionId;
	if (typeof raw.scope === 'string' && PROMPT_SCOPES.includes(raw.scope)) data.scope = raw.scope;
	return data;
}

export type CompileResult = { compiled: PromptData } | { error: string };

/**
 * Renders the prompt and every message as Liquid templates. Strict mode fails
 * on a variable the template uses but the caller did not provide.
 */
export function compilePrompt(
	prompt: PromptData,
	variables: TemplateVariables,
	strict: boolean,
): CompileResult {
	try {
		const render = (template: string) =>
			liquid.parseAndRenderSync(template, variables, { strictVariables: strict }) as string;
		const compiled: PromptData = {
			...prompt,
			prompt: prompt.prompt ? render(prompt.prompt) : '',
			messages: prompt.messages.map((message) => ({
				...message,
				content: message.content ? render(message.content) : message.content,
			})),
		};
		return { compiled };
	} catch (error) {
		return {
			error: `Failed to compile prompt template: ${error instanceof Error ? error.message : 'Unknown error'}`,
		};
	}
}

/** The message the API put in its error body, else the transport error's own. */
export function apiErrorMessage(error: unknown): string {
	const err = error as {
		message?: string;
		response?: { data?: unknown; body?: unknown };
		description?: string;
	};
	const body = err?.response?.data ?? err?.response?.body;
	if (isObject(body)) {
		if (typeof body.error === 'string') return body.error;
		if (typeof body.message === 'string') return body.message;
	}
	return err?.message ?? 'Unknown error occurred';
}
