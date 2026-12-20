import { createRequire } from 'module';
import { describe, expect, it } from 'vitest';
import { LangWatch } from 'langwatch';
import { LangWatchPrompt as SourceNode } from '../nodes/LangWatchPrompt/LangWatchPrompt.node';
import { credentials, fakeContext } from './helpers';

const require = createRequire(import.meta.url);
// The built file bundles the browser build of liquidjs, so it is tested too.
const {
	LangWatchPrompt: BuiltNode,
} = require('../dist/nodes/LangWatchPrompt/LangWatchPrompt.node.js');

const serverPrompt = {
	id: 'prompt_abc',
	handle: 'support-agent',
	scope: 'PROJECT',
	name: 'Support agent',
	version: 3,
	versionId: 'prompt_version_xyz',
	model: 'openai/gpt-5',
	temperature: 0.2,
	maxTokens: 512,
	prompt: 'You help {{ user.name }} in {{ language | upcase }}.',
	messages: [
		{ role: 'system', content: 'You help {{ user.name }} in {{ language | upcase }}.' },
		{
			role: 'user',
			content:
				'{% if urgent %}URGENT: {% endif %}{% for t in topics %}[{{ t }}]{% endfor %} {{ question }}',
		},
	],
	responseFormat: {
		type: 'json_schema',
		json_schema: { name: 'answer', schema: { type: 'object' } },
	},
	inputs: [{ identifier: 'question', type: 'str' }],
	platformUrl: 'https://lw.example.com/project/prompts',
};

const variables = {
	user: { name: 'Ada' },
	language: 'en',
	urgent: true,
	topics: ['billing', 'refund'],
	question: 'Where is my money?',
};

/** What version 1.0.0 emitted, computed with the SDK class it used. */
async function legacyOutput(
	raw: unknown,
	compile: boolean,
	vars: Record<string, unknown>,
	strict: boolean,
) {
	const prompts = new LangWatch({ apiKey: 'sk-lw-test', endpoint: credentials.host })
		.prompts as any;
	prompts.promptsApiService = { get: async () => raw };
	prompts.localPromptsService = { get: async () => null };
	const prompt = await prompts.get('any');
	const output: Record<string, unknown> = { prompt: JSON.parse(JSON.stringify(prompt)) };
	if (compile) {
		const compiled = JSON.parse(
			JSON.stringify(strict ? prompt.compileStrict(vars) : prompt.compile(vars)),
		);
		delete compiled.original;
		output.compiledPrompt = compiled;
	}
	return output;
}

describe.each([
	['source', SourceNode],
	['built package', BuiltNode],
])('LangWatchPrompt (%s)', (_label, NodeClass) => {
	const node = new NodeClass();

	it('fetches the prompt by handle with the credential and no version by default', async () => {
		const { context, requests } = fakeContext({
			params: { handleOrId: 'support agent/v2' },
			responses: [serverPrompt],
		});

		await node.execute.call(context);

		expect(requests()).toEqual([
			{
				type: 'langwatchApi',
				options: {
					baseURL: credentials.host,
					method: 'GET',
					url: '/api/prompts/support%20agent%2Fv2',
					qs: undefined,
					json: true,
				},
			},
		]);
	});

	it('uses the dropdown ID and sends the specific version', async () => {
		const { context, requests } = fakeContext({
			params: {
				promptSelectionMethod: 'dropdown',
				promptId: 'prompt_abc',
				versionSelection: 'specific',
				version: '2',
			},
			responses: [serverPrompt],
		});

		await node.execute.call(context);

		expect(requests()[0].options).toMatchObject({
			url: '/api/prompts/prompt_abc',
			qs: { version: '2' },
		});
	});

	it('emits the same prompt as 1.0.0 when not compiling', async () => {
		const { context } = fakeContext({
			params: { handleOrId: 'support-agent' },
			responses: [serverPrompt],
		});

		const [[item]] = await node.execute.call(context);

		expect(item.json).toEqual(await legacyOutput(serverPrompt, false, {}, false));
		expect(item.pairedItem).toEqual({ item: 0 });
	});

	it('compiles Liquid tags, filters and loops the same as 1.0.0', async () => {
		const { context } = fakeContext({
			params: { handleOrId: 'support-agent', compile: true, variableSource: 'inputData' },
			items: [{ json: variables }],
			responses: [serverPrompt],
		});

		const [[item]] = await node.execute.call(context);

		expect(item.json).toEqual(await legacyOutput(serverPrompt, true, variables, false));
		expect((item.json.compiledPrompt as any).messages[1].content).toBe(
			'URGENT: [billing][refund] Where is my money?',
		);
	});

	it('merges manual and mapped variables in mixed mode', async () => {
		const { context } = fakeContext({
			params: {
				handleOrId: 'support-agent',
				compile: true,
				variableSource: 'mixed',
				variables: { variables: [{ name: 'language', value: 'pt' }] },
				inputDataVariables: { variables: [{ name: 'question', dataPath: 'Oi?' }] },
			},
			responses: [serverPrompt],
		});

		const [[item]] = await node.execute.call(context);

		expect((item.json.compiledPrompt as any).prompt).toBe('You help  in PT.');
		expect(item.json).toEqual(
			await legacyOutput(serverPrompt, true, { language: 'pt', question: 'Oi?' }, false),
		);
	});

	it('fails strict compilation on a missing variable', async () => {
		const { context } = fakeContext({
			params: { handleOrId: 'support-agent', compile: true, strict: true, variables: {} },
			responses: [serverPrompt],
		});

		await expect(node.execute.call(context)).rejects.toThrow(
			/^LangWatch Prompt error: Failed to compile prompt: Failed to compile prompt template: undefined variable: user/,
		);
	});

	it('falls back to the system message when the prompt field is absent', async () => {
		const { prompt: _omit, ...withoutPrompt } = serverPrompt;
		const { context } = fakeContext({ params: { handleOrId: 'x' }, responses: [withoutPrompt] });

		const [[item]] = await node.execute.call(context);

		expect(item.json).toEqual(await legacyOutput(withoutPrompt, false, {}, false));
	});

	it('reports the API error message when the request fails', async () => {
		const error = Object.assign(new Error('Request failed with status code 404'), {
			response: { data: { error: 'Prompt not found' } },
		});
		const { context } = fakeContext({ params: { handleOrId: 'missing' }, responses: [error] });

		await expect(node.execute.call(context)).rejects.toThrow(
			'LangWatch Prompt error: Failed to fetch prompt with ID "missing": Prompt not found',
		);
	});

	it('refuses a prompt without messages', async () => {
		const { context } = fakeContext({
			params: { handleOrId: 'x' },
			responses: [{ ...serverPrompt, messages: [] }],
		});

		await expect(node.execute.call(context)).rejects.toThrow(
			'LangWatch Prompt error: Invalid prompt data provided',
		);
	});

	it('lists prompts for the dropdown', async () => {
		const { context, requests } = fakeContext({
			responses: [
				[
					{ id: 'prompt_1', handle: 'greeter' },
					{ id: 'prompt_2', handle: null },
				],
			],
		});

		const options = await node.methods.loadOptions.getPrompts.call(context);

		expect(requests()[0].options).toEqual({
			baseURL: credentials.host,
			method: 'GET',
			url: '/api/prompts',
			json: true,
		});
		expect(options).toEqual([
			{ name: 'greeter', value: 'prompt_1', description: 'Handle: greeter' },
			{ name: 'prompt_2', value: 'prompt_2', description: 'ID: prompt_2' },
		]);
	});
});
