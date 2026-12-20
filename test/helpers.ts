import { vi } from 'vitest';

export const credentials = { host: 'https://lw.example.com', apiKey: 'sk-lw-test' };

export interface FakeContextOptions {
	params?: Record<string, unknown>;
	items?: Array<{ json: Record<string, unknown> }>;
	responses?: unknown[];
	staticData?: Record<string, unknown>;
}

/** A stand-in for the n8n execution context that records every HTTP request. */
export function fakeContext({
	params = {},
	items = [],
	responses = [],
	staticData = {},
}: FakeContextOptions) {
	const queue = [...responses];
	const httpRequestWithAuthentication = vi.fn(
		async (_credentialType: string, _options: unknown) => {
			const next = queue.shift();
			if (next instanceof Error) throw next;
			return next;
		},
	);
	const emit = vi.fn();
	const node = {
		name: 'LangWatch',
		type: 'test',
		typeVersion: 1,
		position: [0, 0],
		parameters: {},
	};
	const context = {
		getNodeParameter: (name: string, _index?: number, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		getCredentials: async () => credentials,
		getInputData: () => items,
		getNode: () => node,
		getWorkflowStaticData: () => staticData,
		emit,
		helpers: { httpRequestWithAuthentication },
	};
	return {
		context: context as any,
		emit,
		requests: () =>
			httpRequestWithAuthentication.mock.calls.map(([type, options]) => ({ type, options })),
	};
}
