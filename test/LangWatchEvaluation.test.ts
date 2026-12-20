import { describe, expect, it, vi } from 'vitest';
import { LangWatchEvaluation } from '../nodes/LangWatchEvaluation/LangWatchEvaluation.node';
import { credentials, fakeContext } from './helpers';

const node = new LangWatchEvaluation();
const batchItem = {
	json: {
		input: 'hi',
		_langwatch: {
			batch: { runId: 'run_1', experimentId: 'exp_1', experimentSlug: 'exp', workflowId: 'wf' },
		},
		_progress: { current: 2, total: 2 },
	},
};

describe('LangWatchEvaluation', () => {
	it('splits items on whether they come from an evaluation run, with no requests', async () => {
		const { context, requests } = fakeContext({
			params: { operation: 'checkIfEvaluating' },
			items: [batchItem, { json: { input: 'plain' } }],
		});

		const [yes, no] = await node.execute.call(context);

		expect(requests()).toEqual([]);
		expect(yes.map((i: any) => i.pairedItem)).toEqual([{ item: 0 }]);
		expect(no.map((i: any) => i.pairedItem)).toEqual([{ item: 1 }]);
	});

	it('records a result to the batch log', async () => {
		vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
		const { context, requests } = fakeContext({
			params: { operation: 'recordResult', result: '{"passed":true,"score":1}', name: 'acc' },
			items: [batchItem],
			responses: [{}],
		});

		await node.execute.call(context);

		expect(requests()).toEqual([
			{
				type: 'langwatchApi',
				options: {
					baseURL: credentials.host,
					method: 'POST',
					url: '/api/evaluations/batch/log_results',
					json: true,
					body: {
						run_id: 'run_1',
						experiment_id: 'exp_1',
						experiment_slug: 'exp',
						name: 'acc',
						workflow_id: 'wf',
						evaluations: [{ passed: true, score: 1 }],
						progress: 2,
						total: 2,
						timestamps: { created_at: 1700000000000, finished_at: 1700000000000, stopped_at: null },
					},
				},
			},
		]);
		vi.restoreAllMocks();
	});

	it('runs an evaluator, then logs its result', async () => {
		const evaluation = { passed: true, score: 0.9 };
		const { context, requests } = fakeContext({
			params: {
				operation: 'runAndRecord',
				evaluatorId: 'langevals/llm_boolean',
				name: 'check',
				evaluationData: '{"input":"a","output":"b"}',
				evaluatorSettings: '{"threshold":0.5}',
				asGuardrail: true,
			},
			items: [batchItem],
			responses: [evaluation, {}],
		});

		const [[item]] = await node.execute.call(context);

		expect(requests()[0]).toEqual({
			type: 'langwatchApi',
			options: {
				baseURL: credentials.host,
				method: 'POST',
				url: '/api/evaluations/langevals%2Fllm_boolean/evaluate',
				json: true,
				body: {
					name: 'check',
					data: { input: 'a', output: 'b' },
					as_guardrail: true,
					settings: { threshold: 0.5 },
				},
			},
		});
		expect(requests()[1].options.url).toBe('/api/evaluations/batch/log_results');
		expect(item.json.evaluation).toEqual(evaluation);
	});

	it('fails the workflow when the evaluation fails', async () => {
		const { context } = fakeContext({
			params: { operation: 'runAndRecord', evaluatorId: 'e', evaluationData: '{"input":"a"}' },
			items: [{ json: {} }],
			responses: [{ passed: false, details: 'nope' }],
		});

		await expect(node.execute.call(context)).rejects.toThrow('nope');
	});

	it('writes outputs to a dataset in one request', async () => {
		const { context, requests } = fakeContext({
			params: { operation: 'setOutputs', datasetSlug: 'my set', inputPath: 'q', outputPath: 'a' },
			items: [{ json: { row_id: 'r1', row_number: 0 } }],
			responses: [{}],
		});

		await node.execute.call(context);

		expect(requests()).toEqual([
			{
				type: 'langwatchApi',
				options: {
					baseURL: credentials.host,
					method: 'POST',
					url: '/api/dataset/my%20set/entries',
					json: true,
					body: { entries: [{ input: 'q', output: 'a', _meta: { row_id: 'r1', row_number: 0 } }] },
				},
			},
		]);
	});

	it('lists evaluators for the dropdown', async () => {
		const { context, requests } = fakeContext({
			responses: [
				JSON.stringify({ evaluators: { 'langevals/x': { name: 'X', description: 'd' } } }),
			],
		});

		const options = await node.methods.loadOptions.getEvaluators.call(context);

		expect(requests()[0].options).toEqual({
			baseURL: credentials.host,
			method: 'GET',
			url: '/api/evaluations/list',
		});
		expect(options).toEqual([{ name: 'X', value: 'langevals/x', description: 'd' }]);
	});
});
