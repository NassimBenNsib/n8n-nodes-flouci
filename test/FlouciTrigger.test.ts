import { createHmac } from 'node:crypto';
import { NodeApiError, type IWebhookFunctions } from 'n8n-workflow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FlouciTrigger } from '../nodes/FlouciTrigger/FlouciTrigger.node';
import { BASE_URL } from '../nodes/Flouci/GenericFunctions';

const PRIVATE_KEY = 'priv-secret';
const NOW = 1_800_000_000;

type Setup = {
	query: Record<string, unknown>;
	signature?: string;
	onlySuccessful?: boolean;
	lookup?: () => Promise<unknown>;
};

let res: { status: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> };
let request: ReturnType<typeof vi.fn>;

function sign(paymentId: string, success: string, t = NOW, key = PRIVATE_KEY) {
	return `t=${t},v1=${createHmac('sha256', key).update(`${t}.payment_id=${paymentId}&success=${success}`).digest('hex')}`;
}

function run({ query, signature, onlySuccessful = false, lookup = paid }: Setup) {
	request = vi.fn(lookup);
	const ctx = {
		getRequestObject: () => ({ query, headers: signature === undefined ? {} : { 'x-flouci-signature': signature } }),
		getResponseObject: () => res,
		getNodeParameter: (name: string) => (name === 'options' ? { onlySuccessful } : undefined),
		getCredentials: async () => ({ publicKey: 'pub', privateKey: PRIVATE_KEY }),
		getNode: () => ({ name: 'Flouci Trigger', type: 'n8n-nodes-flouci.flouciTrigger', typeVersion: 1, position: [0, 0], parameters: {} }),
		helpers: {
			httpRequestWithAuthentication: request,
			returnJsonArray: (data: object | object[]) => (Array.isArray(data) ? data : [data]).map((json) => ({ json })),
		},
	} as unknown as IWebhookFunctions;
	return new FlouciTrigger().webhook.call(ctx);
}

const paid = async () => ({ success: true, result: { status: 'SUCCESS', amount: 40300 } });
const failed = async () => ({ success: true, result: { status: 'FAILURE', amount: 40300 } });
const failWith = (httpCode?: number) => async () => {
	throw httpCode === undefined ? new Error('socket hang up') : Object.assign(new Error('fail'), { httpCode: String(httpCode) });
};

function expectAnswered(result: Awaited<ReturnType<typeof run>>, code: number) {
	expect(res.status).toHaveBeenCalledWith(code);
	expect(res.end).toHaveBeenCalled();
	expect(result.noWebhookResponse).toBe(true);
	expect(result.workflowData).toBeUndefined();
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW * 1000);
	res = { status: vi.fn(), end: vi.fn() };
	res.status.mockReturnValue(res);
});
afterEach(() => vi.useRealTimers());

describe('FlouciTrigger.webhook', () => {
	const valid = { query: { payment_id: 'p1', success: 'True' }, signature: sign('p1', 'True') };

	it('emits the verified payment with paid: true', async () => {
		const result = await run(valid);
		expect(result.workflowData?.[0]?.[0]?.json).toEqual({
			status: 'SUCCESS',
			amount: 40300,
			paid: true,
			payment_id: 'p1',
			webhook_success: 'True',
		});
	});

	it('verifies the payment with the flouciApi credential and an encoded id', async () => {
		await run({ query: { payment_id: 'a/b', success: 'True' }, signature: sign('a/b', 'True') });
		expect(request).toHaveBeenCalledWith(
			'flouciApi',
			expect.objectContaining({ method: 'GET', url: `${BASE_URL}/verify_payment/a%2Fb` }),
		);
	});

	it('answers 200 without an execution when payment_id is missing', async () => {
		expectAnswered(await run({ query: {}, signature: sign('', 'True') }), 200);
		expect(request).not.toHaveBeenCalled();
	});

	it.each([
		['no signature', undefined],
		['wrong key', sign('p1', 'True', NOW, 'attacker')],
		['tampered success flag', sign('p1', 'False')],
		['stale timestamp', sign('p1', 'True', NOW - 301)],
	])('rejects %s with 401 and no API call', async (_label, signature) => {
		expectAnswered(await run({ ...valid, signature }), 401);
		expect(request).not.toHaveBeenCalled();
	});

	it('uses the first value of a repeated query parameter', async () => {
		const result = await run({ query: { payment_id: ['p1', 'p2'], success: ['True'] }, signature: sign('p1', 'True') });
		expect(result.workflowData).toBeDefined();
	});

	it('answers 200 without an execution when Flouci does not know the payment (404)', async () => {
		expectAnswered(await run({ ...valid, lookup: failWith(404) }), 200);
	});

	it.each([403, 429, 500, undefined])('throws NodeApiError on lookup failure %s so Flouci retries', async (code) => {
		await expect(run({ ...valid, lookup: failWith(code) })).rejects.toBeInstanceOf(NodeApiError);
	});

	it('skips unsuccessful payments when Only Successful Payments is on', async () => {
		expectAnswered(await run({ ...valid, onlySuccessful: true, lookup: failed }), 200);
	});

	it('emits unsuccessful payments with paid: false when the option is off', async () => {
		const result = await run({ ...valid, lookup: failed });
		expect(result.workflowData?.[0]?.[0]?.json.paid).toBe(false);
	});

	it('answers 200 without an execution when Flouci reports not found in a 200 body', async () => {
		expectAnswered(await run({ ...valid, lookup: async () => ({ result: { status: 404, message: 'Payment not found' } }) }), 200);
	});

	it('throws so Flouci retries when the verify body is an error', async () => {
		await expect(run({ ...valid, lookup: async () => ({ result: { status: 500, message: 'oops' } }) })).rejects.toBeInstanceOf(
			NodeApiError,
		);
	});
});
