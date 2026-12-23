import { createHmac, timingSafeEqual } from 'node:crypto';
import { ApplicationError, type IDataObject } from 'n8n-workflow';

export const BASE_URL = 'https://developers.flouci.com/api/v2';

/** Flouci rejects payments below 100 millimes (0.100 TND). */
export const MIN_MILLIMES = 100;
const MAX_TRACKING_ID_LENGTH = 50;
const MAX_SESSION_TIMEOUT_SECS = 7200;
const SIGNATURE_TOLERANCE_SECS = 300;

/** Fields the node manages itself; never taken from user input. */
const MANAGED_FIELDS = new Set(['webhook_version', 'amount', 'success_link', 'fail_link']);

export type AmountUnit = 'tnd' | 'millimes';

function isEmpty(value: unknown): boolean {
	return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
}

/**
 * Converts an amount to Flouci's integer millimes. TND values are scaled in decimal
 * notation so binary floating point cannot shift the result (1.005 TND → 1005).
 */
export function toMillimes(amount: number | string, unit: AmountUnit): number {
	const value = typeof amount === 'string' && amount.trim() === '' ? NaN : Number(amount);
	if (!Number.isFinite(value) || value <= 0) {
		throw new ApplicationError('Amount must be a positive number');
	}
	let millimes: number;
	if (unit === 'millimes') {
		if (!Number.isInteger(value)) {
			throw new ApplicationError('Amount in millimes must be a whole number');
		}
		millimes = value;
	} else {
		millimes = Math.round(Number(`${value}e3`));
	}
	if (!Number.isSafeInteger(millimes)) {
		throw new ApplicationError('Amount is too large');
	}
	if (millimes < MIN_MILLIMES) {
		throw new ApplicationError('Flouci minimum amount is 0.100 TND (100 millimes)');
	}
	return millimes;
}

function assertHttpUrl(value: string, label: string): string {
	const url = String(value ?? '').trim();
	let ok = false;
	try {
		const parsed = new URL(url);
		ok = parsed.protocol === 'https:' || parsed.protocol === 'http:';
	} catch {
		ok = false;
	}
	if (!ok) {
		throw new ApplicationError(`${label} must be a valid http(s) URL`);
	}
	return url;
}

export interface GeneratePaymentInput {
	amount: number | string;
	amountIn: AmountUnit;
	successLink: string;
	failLink: string;
	additionalFields: IDataObject;
}

export function buildGeneratePaymentBody(input: GeneratePaymentInput): IDataObject {
	const body: IDataObject = {
		amount: String(toMillimes(input.amount, input.amountIn)),
		success_link: assertHttpUrl(input.successLink, 'Success link'),
		fail_link: assertHttpUrl(input.failLink, 'Fail link'),
	};
	for (const [key, value] of Object.entries(input.additionalFields ?? {})) {
		if (MANAGED_FIELDS.has(key) || isEmpty(value)) continue;
		body[key] = value;
	}
	const trackingId = body.developer_tracking_id;
	if (typeof trackingId === 'string' && trackingId.length > MAX_TRACKING_ID_LENGTH) {
		throw new ApplicationError(`Developer tracking ID must be at most ${MAX_TRACKING_ID_LENGTH} characters`);
	}
	const timeout = body.session_timeout_secs;
	if (typeof timeout === 'number' && (timeout < 1 || timeout > MAX_SESSION_TIMEOUT_SECS)) {
		throw new ApplicationError(`Session timeout must be between 1 and ${MAX_SESSION_TIMEOUT_SECS} seconds`);
	}
	if (typeof body.webhook === 'string') {
		body.webhook = assertHttpUrl(body.webhook, 'Webhook URL');
	}
	if (typeof body.image_url === 'string') {
		body.image_url = assertHttpUrl(body.image_url, 'Image URL');
	}
	return body;
}

function errorMessage(source: IDataObject): string {
	const message = typeof source.message === 'string' ? source.message : 'Request failed';
	return typeof source.code === 'string' ? `${message} (${source.code})` : message;
}

/** Returns Flouci's `result` object, or throws Flouci's own error message. */
export function unwrapResult(response: IDataObject): IDataObject {
	if (!response || typeof response !== 'object' || Array.isArray(response)) {
		throw new ApplicationError('Unexpected response from Flouci');
	}
	if (typeof response.detail === 'string') {
		throw new ApplicationError(`Flouci: ${response.detail}`);
	}
	if (response.status === 'error') {
		throw new ApplicationError(`Flouci: ${errorMessage(response)}`);
	}
	const result = response?.result;
	if (!result || typeof result !== 'object' || Array.isArray(result)) {
		throw new ApplicationError('Unexpected response from Flouci');
	}
	const data = result as IDataObject;
	if (typeof data.status === 'number' && data.status >= 400) {
		throw new ApplicationError(`Flouci: ${errorMessage(data)}`);
	}
	return data;
}

/** Whether a verify_payment body says the payment does not exist. */
export function isNotFound(response: IDataObject): boolean {
	const result = response?.result as IDataObject | undefined;
	return !!result && typeof result === 'object' && result.status === 404;
}

/** Unwraps a verify_payment response and adds `paid` (true only for success + SUCCESS). */
export function shapePayment(response: IDataObject): IDataObject {
	const payment = unwrapResult(response);
	return { ...payment, paid: response.success === true && payment.status === 'SUCCESS' };
}

/** Builds `/verify_payment/{id}`; rejects empty and dot segments that would change the path. */
export function paymentPath(paymentId: unknown): string {
	const id = String(paymentId ?? '').trim();
	if (!id || id === '.' || id === '..') {
		throw new ApplicationError('A valid payment ID is required');
	}
	return `/verify_payment/${encodeURIComponent(id)}`;
}

/** A 404 means an unknown payment (retrying cannot help); anything else may be temporary. */
export function lookupFailureAction(statusCode: number | undefined): 'ignore' | 'retry' {
	return statusCode === 404 ? 'ignore' : 'retry';
}

export function parseSignatureHeader(header: unknown): { t: number; v1: string } | null {
	if (typeof header !== 'string' || header.trim() === '') return null;
	const parts: Record<string, string> = {};
	for (const item of header.split(',')) {
		const index = item.indexOf('=');
		if (index > 0) parts[item.slice(0, index).trim()] = item.slice(index + 1).trim();
	}
	const t = Number(parts.t);
	if (!parts.t || !Number.isInteger(t) || !parts.v1) return null;
	return { t, v1: parts.v1 };
}

export interface WebhookSignatureInput {
	paymentId: string;
	success: string;
	header: unknown;
	privateKey: string;
	/** Current time in Unix seconds. */
	now: number;
}

/**
 * Checks Flouci's `X-Flouci-Signature` for a version 1 (GET) payment webhook:
 * HMAC-SHA256(privateKey, "<t>.payment_id=<id>&success=<success>"), within 5 minutes.
 */
export function verifyWebhookSignature(input: WebhookSignatureInput): boolean {
	if (!input.privateKey) return false;
	const parsed = parseSignatureHeader(input.header);
	if (!parsed) return false;
	if (Math.abs(input.now - parsed.t) > SIGNATURE_TOLERANCE_SECS) return false;
	if (!/^[0-9a-f]+$/i.test(parsed.v1)) return false;
	const expected = createHmac('sha256', input.privateKey)
		.update(`${parsed.t}.payment_id=${input.paymentId}&success=${input.success}`)
		.digest();
	const received = Buffer.from(parsed.v1, 'hex');
	return received.length === expected.length && timingSafeEqual(received, expected);
}
