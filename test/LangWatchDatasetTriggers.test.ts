import { describe, expect, it } from 'vitest';
import { LangWatchDatasetBatchTrigger } from '../nodes/LangWatchDatasetBatchTrigger/LangWatchDatasetBatchTrigger.node';
import { LangWatchDatasetRowTrigger } from '../nodes/LangWatchDatasetRowTrigger/LangWatchDatasetRowTrigger.node';
import { credentials, fakeContext } from './helpers';

const rows = [
	{
		id: 'row_1',
		datasetId: 'ds',
		projectId: 'p',
		entry: { q: 'a' },
		createdAt: 't',
		updatedAt: 't',
	},
	{
		id: 'row_2',
		datasetId: 'ds',
		projectId: 'p',
		entry: { q: 'b' },
		createdAt: 't',
		updatedAt: 't',
	},
];

const datasetRequest = {
	type: 'langwatchApi',
	options: { baseURL: credentials.host, method: 'GET', url: '/api/dataset/my-set', json: true },
};

describe('LangWatchDatasetRowTrigger', () => {
	it('fetches the dataset once and emits one row per execution', async () => {
		const staticData = {};
		const node = new LangWatchDatasetRowTrigger();
		const first = fakeContext({
			params: { datasetId: 'my-set', processingOptions: {} },
			responses: [{ data: rows }],
			staticData,
		});
		const [[row1]] = await node.execute.call(first.context);
		const second = fakeContext({
			params: { datasetId: 'my-set', processingOptions: {} },
			staticData,
		});
		const [[row2]] = await node.execute.call(second.context);

		expect(first.requests()).toEqual([datasetRequest]);
		expect(second.requests()).toEqual([]);
		expect(row1.json.row_id).toBe('row_1');
		expect(row2.json.row_id).toBe('row_2');
		expect(row1.pairedItem).toEqual({ item: 0 });
	});

	it('wraps a failed request in a node error', async () => {
		const { context } = fakeContext({
			params: { datasetId: 'my-set', processingOptions: {} },
			responses: [new Error('boom')],
		});

		await expect(new LangWatchDatasetRowTrigger().execute.call(context)).rejects.toThrow(
			"Error fetching row from dataset 'my-set': boom",
		);
	});
});

describe('LangWatchDatasetBatchTrigger', () => {
	it('starts an experiment, fetches the dataset and emits every row with the run ID', async () => {
		const experiment = { slug: 'exp', path: '/p/experiments/exp' };
		const { context, requests, emit } = fakeContext({
			params: {
				datasetId: 'my-set',
				processingOptions: {},
				experimentConfig: { enableExperiment: true, experimentSlug: 'exp', workflowId: 'wf' },
				emitIntervalMs: 1,
			},
			responses: [experiment, { data: rows }],
		});

		const response = await new LangWatchDatasetBatchTrigger().trigger.call(context);
		await new Promise((resolve) => setImmediate(resolve));
		await response.closeFunction?.();
		await new Promise((resolve) => setTimeout(resolve, 20));

		expect(requests()).toEqual([
			{
				type: 'langwatchApi',
				options: {
					baseURL: credentials.host,
					method: 'POST',
					url: '/api/experiment/init',
					json: true,
					body: {
						experiment_id: null,
						experiment_slug: 'exp',
						experiment_type: 'BATCH_EVALUATION_V2',
						experiment_name: null,
						workflowId: 'wf',
					},
				},
			},
			datasetRequest,
		]);
		const first = emit.mock.calls[0][0][0][0].json;
		expect(first.runId).toMatch(/^[0-9a-f-]{36}$/);
		expect(first._langwatch.batch).toEqual({ runId: first.runId, workflowId: 'wf' });
	});

	it('emits all rows without an experiment', async () => {
		const { context, requests, emit } = fakeContext({
			params: {
				datasetId: 'my-set',
				processingOptions: {},
				experimentConfig: { enableExperiment: false },
				emitIntervalMs: 0,
			},
			responses: [{ data: rows }],
		});

		await new LangWatchDatasetBatchTrigger().trigger.call(context);
		await new Promise((resolve) => setImmediate(resolve));

		expect(requests()).toEqual([datasetRequest]);
		expect(emit.mock.calls.map((call) => call[0][0][0].json.row_id)).toEqual(['row_1', 'row_2']);
	});
});
