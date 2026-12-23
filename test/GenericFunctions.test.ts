import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
	buildGeneratePaymentBody,
	isNotFound,
	lookupFailureAction,
	parseSignatureHeader,
	paymentPath,
	shapePayment,
	toMillimes,
	unwrapResult,
	verifyWebhookSignature,
} from '../nodes/Flouci/GenericFunctions';

describe('toMillimes', () => {
	it.each([
		[40.3, 'tnd', 40300],
		[1.005, 'tnd', 1005],
		[0.1, 'tnd', 100],
		['12.5', 'tnd', 12500],
		[10.5555, 'tnd', 10556],
		[40300, 'millimes', 40300],
	])('%s %s → %s', (amount, unit, expected) => {
		expect(toMillimes(amount as never, unit as 'tnd' | 'millimes')).toBe(expected);
	});

	it.each([[0.099, 'tnd'], [99, 'millimes']])('rejects %s %s below the 100 millimes minimum', (amount, unit) => {
		expect(() => toMillimes(amount, unit as 'tnd' | 'millimes')).toThrow(/minimum/i);
	});

	it.each([NaN, -1, 'abc', '', Infinity])('rejects %s', (amount) => {
		expect(() => toMillimes(amount as never, 'tnd')).toThrow(/amount/i);
	});

	it('requires whole millimes', () => {
		expect(() => toMillimes(100.5, 'millimes')).toThrow(/whole/i);
	});
});

describe('buildGeneratePaymentBody', () => {
	const base = {
		amount: 40.3,
		amountIn: 'tnd' as const,
		successLink: 'https://shop.tn/ok',
		failLink: 'https://shop.tn/fail',
		additionalFields: {},
	};

	it('sends the amount as a millimes string with both links', () => {
		expect(buildGeneratePaymentBody(base)).toEqual({
			amount: '40300',
			success_link: 'https://shop.tn/ok',
			fail_link: 'https://shop.tn/fail',
		});
	});

	it('keeps set optional fields and drops empty ones', () => {
		expect(
			buildGeneratePaymentBody({
				...base,
				additionalFields: { developer_tracking_id: 'order-1', webhook: '', accept_card: false, session_timeout_secs: 600 },
			}),
		).toEqual({
			amount: '40300',
			success_link: 'https://shop.tn/ok',
			fail_link: 'https://shop.tn/fail',
			developer_tracking_id: 'order-1',
			accept_card: false,
			session_timeout_secs: 600,
		});
	});

	it.each(['', 'ftp://x', 'not a url'])('rejects success link %j', (link) => {
		expect(() => buildGeneratePaymentBody({ ...base, successLink: link })).toThrow(/success link/i);
	});

	it('rejects a tracking id longer than 50 characters', () => {
		expect(() =>
			buildGeneratePaymentBody({ ...base, additionalFields: { developer_tracking_id: 'x'.repeat(51) } }),
		).toThrow(/50/);
	});

	it('rejects a session timeout above 7200 seconds', () => {
		expect(() => buildGeneratePaymentBody({ ...base, additionalFields: { session_timeout_secs: 7201 } })).toThrow(
			/7200/,
		);
	});

	it('never lets webhook_version be set', () => {
		expect(buildGeneratePaymentBody({ ...base, additionalFields: { webhook_version: 2 } })).not.toHaveProperty(
			'webhook_version',
		);
	});
});

describe('unwrapResult', () => {
	it('returns result on success', () => {
		expect(unwrapResult({ result: { success: true, payment_id: 'p', link: 'l' } })).toEqual({
			success: true,
			payment_id: 'p',
			link: 'l',
		});
	});

	it('throws Flouci error messages', () => {
		expect(() => unwrapResult({ result: { status: 400, message: 'Bad Request' } })).toThrow(/Bad Request/);
		expect(() => unwrapResult({ status: 'error', message: 'Payment cannot be refunded', code: 'REFUND_NOT_ALLOWED' })).toThrow(
			/cannot be refunded.*REFUND_NOT_ALLOWED/,
		);
	});

	it('throws when result is missing', () => {
		expect(() => unwrapResult({})).toThrow(/unexpected/i);
	});
});

describe('shapePayment', () => {
	it('flags a successful payment as paid', () => {
		expect(shapePayment({ success: true, result: { status: 'SUCCESS', amount: 40300 } })).toEqual({
			status: 'SUCCESS',
			amount: 40300,
			paid: true,
		});
	});

	it.each(['PENDING', 'EXPIRED', 'FAILURE', 'PREAUTH_SUCCESS', 'SYSTEM_FAILURE'])('%s is not paid', (status) => {
		expect(shapePayment({ success: true, result: { status } }).paid).toBe(false);
	});

	it('is not paid when the top-level success flag is false', () => {
		expect(shapePayment({ success: false, result: { status: 'SUCCESS' } }).paid).toBe(false);
	});

	it('throws on not found', () => {
		expect(() => shapePayment({ result: { status: 404, message: 'Payment not found' } })).toThrow(/not found/i);
	});
});

describe('paymentPath', () => {
	it('encodes and trims', () => {
		expect(paymentPath(' a/b ')).toBe('/verify_payment/a%2Fb');
	});

	it.each(['', ' ', '.', '..'])('rejects %j', (id) => {
		expect(() => paymentPath(id)).toThrow(/payment id/i);
	});
});

describe('lookupFailureAction', () => {
	it.each([
		[404, 'ignore'],
		[403, 'retry'],
		[429, 'retry'],
		[500, 'retry'],
		[undefined, 'retry'],
	])('%s → %s', (status, expected) => {
		expect(lookupFailureAction(status as never)).toBe(expected);
	});
});

describe('webhook signature', () => {
	const privateKey = 'priv-secret';
	const now = 1_800_000_000;
	const sign = (t: number, paymentId: string, success: string, key = privateKey) =>
		`t=${t},v1=${createHmac('sha256', key).update(`${t}.payment_id=${paymentId}&success=${success}`).digest('hex')}`;

	it('parses the header', () => {
		expect(parseSignatureHeader('t=123,v1=abc')).toEqual({ t: 123, v1: 'abc' });
		expect(parseSignatureHeader(' t=123 , v1=abc ')).toEqual({ t: 123, v1: 'abc' });
	});

	it.each([undefined, '', 'v1=abc', 't=x,v1=abc', 't=123'])('rejects malformed header %j', (header) => {
		expect(parseSignatureHeader(header)).toBeNull();
	});

	it('accepts a valid, fresh signature', () => {
		expect(
			verifyWebhookSignature({ paymentId: 'p1', success: 'True', header: sign(now - 10, 'p1', 'True'), privateKey, now }),
		).toBe(true);
	});

	it('rejects a signature made with another key', () => {
		expect(
			verifyWebhookSignature({ paymentId: 'p1', success: 'True', header: sign(now, 'p1', 'True', 'other'), privateKey, now }),
		).toBe(false);
	});

	it('rejects a tampered success flag', () => {
		expect(
			verifyWebhookSignature({ paymentId: 'p1', success: 'True', header: sign(now, 'p1', 'False'), privateKey, now }),
		).toBe(false);
	});

	it('rejects a signature older than 5 minutes', () => {
		expect(
			verifyWebhookSignature({ paymentId: 'p1', success: 'True', header: sign(now - 301, 'p1', 'True'), privateKey, now }),
		).toBe(false);
	});

	it('rejects a missing or non-hex signature', () => {
		expect(verifyWebhookSignature({ paymentId: 'p1', success: 'True', header: undefined, privateKey, now })).toBe(false);
		expect(
			verifyWebhookSignature({ paymentId: 'p1', success: 'True', header: `t=${now},v1=zz`, privateKey, now }),
		).toBe(false);
	});

	it('rejects when no private key is configured', () => {
		expect(
			verifyWebhookSignature({ paymentId: 'p1', success: 'True', header: sign(now, 'p1', 'True', ''), privateKey: '', now }),
		).toBe(false);
	});
});

describe('unwrapResult error bodies (HTTP errors are passed through)', () => {
	it('reports the 403 authentication detail', () => {
		expect(() => unwrapResult({ detail: 'Authentication credentials were not provided.' })).toThrow(
			/Authentication credentials were not provided/,
		);
	});

	it('reports the refund error code', () => {
		expect(() => unwrapResult({ status: 'error', message: 'Payment cannot be refunded', code: 'REFUND_NOT_ALLOWED' })).toThrow(
			'Flouci: Payment cannot be refunded (REFUND_NOT_ALLOWED)',
		);
	});

	it('rejects a non-object body', () => {
		expect(() => unwrapResult('<html>Too Many Requests</html>' as never)).toThrow(/unexpected/i);
	});
});

describe('isNotFound', () => {
	it.each([
		[{ result: { status: 404, message: 'Payment not found' } }, true],
		[{ result: { status: 400 } }, false],
		[{ success: true, result: { status: 'SUCCESS' } }, false],
		[{}, false],
	])('%j → %s', (body, expected) => {
		expect(isNotFound(body)).toBe(expected);
	});
});
