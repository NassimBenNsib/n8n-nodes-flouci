import { NodeOperationError, type IExecuteSingleFunctions, type IHttpRequestOptions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import {
	generatePaymentPreSend,
	getPaymentPreSend,
	refundPaymentPreSend,
	shapePaymentPostReceive,
	unwrapResultPostReceive,
} from '../nodes/Flouci/resources/payment/hooks';

function ctx(params: Record<string, unknown>): IExecuteSingleFunctions {
	return {
		getNodeParameter: (name: string, fallback?: unknown) => (name in params ? params[name] : fallback),
		getNode: () => ({ name: 'Flouci', type: 'n8n-nodes-flouci.flouci', typeVersion: 1, position: [0, 0], parameters: {} }),
	} as unknown as IExecuteSingleFunctions;
}
const response = { body: {}, headers: {}, statusCode: 200 };

describe('generatePaymentPreSend', () => {
	it('builds the generate_payment body', async () => {
		const options = await generatePaymentPreSend.call(
			ctx({ amount: 40.3, amountIn: 'tnd', successLink: 'https://s.tn/ok', failLink: 'https://s.tn/ko', additionalFields: {} }),
			{} as IHttpRequestOptions,
		);
		expect(options.body).toEqual({ amount: '40300', success_link: 'https://s.tn/ok', fail_link: 'https://s.tn/ko' });
	});

	it('reports invalid input as a NodeOperationError', async () => {
		await expect(
			generatePaymentPreSend.call(
				ctx({ amount: 0.05, amountIn: 'tnd', successLink: 'https://s.tn/ok', failLink: 'https://s.tn/ko', additionalFields: {} }),
				{} as IHttpRequestOptions,
			),
		).rejects.toBeInstanceOf(NodeOperationError);
	});
});

describe('getPaymentPreSend', () => {
	it('sets the encoded verify path', async () => {
		const options = await getPaymentPreSend.call(ctx({ paymentId: ' p1 ' }), {} as IHttpRequestOptions);
		expect(options.url).toBe('/verify_payment/p1');
	});

	it('rejects a dot path', async () => {
		await expect(getPaymentPreSend.call(ctx({ paymentId: '..' }), {} as IHttpRequestOptions)).rejects.toBeInstanceOf(
			NodeOperationError,
		);
	});
});

describe('refundPaymentPreSend', () => {
	it('sends the trimmed payment id', async () => {
		const options = await refundPaymentPreSend.call(ctx({ paymentId: ' p1 ' }), {} as IHttpRequestOptions);
		expect(options.body).toEqual({ payment_id: 'p1' });
	});

	it('requires a payment id', async () => {
		await expect(refundPaymentPreSend.call(ctx({ paymentId: ' ' }), {} as IHttpRequestOptions)).rejects.toBeInstanceOf(
			NodeOperationError,
		);
	});
});

describe('postReceive hooks', () => {
	it('unwraps result', async () => {
		const items = await unwrapResultPostReceive.call(ctx({}), [{ json: { result: { success: true, payment_id: 'p1', link: 'L' } } }], response);
		expect(items).toEqual([{ json: { success: true, payment_id: 'p1', link: 'L' } }]);
	});

	it('turns Flouci errors into NodeOperationError', async () => {
		await expect(
			unwrapResultPostReceive.call(ctx({}), [{ json: { status: 'error', message: 'Payment cannot be refunded' } }], response),
		).rejects.toBeInstanceOf(NodeOperationError);
	});

	it('shapes verify responses with paid', async () => {
		const items = await shapePaymentPostReceive.call(ctx({}), [{ json: { success: true, result: { status: 'SUCCESS' } } }], response);
		expect(items).toEqual([{ json: { status: 'SUCCESS', paid: true } }]);
	});
});

describe('routing passes HTTP errors to the hooks', () => {
	it('every operation ignores HTTP status errors so Flouci messages reach unwrapResult', async () => {
		const { paymentDescription } = await import('../nodes/Flouci/resources/payment');
		const operation = paymentDescription.find((p) => p.name === 'operation');
		const options = (operation?.options ?? []) as Array<{ value: string; routing?: { request?: { ignoreHttpStatusErrors?: boolean } } }>;
		expect(options.map((o) => [o.value, o.routing?.request?.ignoreHttpStatusErrors])).toEqual([
			['create', true],
			['get', true],
			['refund', true],
		]);
	});

	it('shows the Flouci refund error', async () => {
		await expect(
			unwrapResultPostReceive.call(
				ctx({}),
				[{ json: { status: 'error', message: 'Payment cannot be refunded', code: 'REFUND_NOT_ALLOWED' } }],
				response,
			),
		).rejects.toThrow(/REFUND_NOT_ALLOWED/);
	});
});
