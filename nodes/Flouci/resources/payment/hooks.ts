import {
	NodeOperationError,
	type IDataObject,
	type IExecuteSingleFunctions,
	type IHttpRequestOptions,
	type INodeExecutionData,
} from 'n8n-workflow';
import {
	buildGeneratePaymentBody,
	paymentPath,
	shapePayment,
	unwrapResult,
	type AmountUnit,
} from '../../GenericFunctions';

function rethrow(context: IExecuteSingleFunctions, error: unknown): never {
	throw new NodeOperationError(context.getNode(), error as Error);
}

/** Builds the generate_payment body, converting the amount to millimes. */
export async function generatePaymentPreSend(
	this: IExecuteSingleFunctions,
	requestOptions: IHttpRequestOptions,
): Promise<IHttpRequestOptions> {
	try {
		requestOptions.body = buildGeneratePaymentBody({
			amount: this.getNodeParameter('amount') as number,
			amountIn: this.getNodeParameter('amountIn', 'tnd') as AmountUnit,
			successLink: this.getNodeParameter('successLink') as string,
			failLink: this.getNodeParameter('failLink') as string,
			additionalFields: this.getNodeParameter('additionalFields', {}) as IDataObject,
		});
	} catch (error) {
		rethrow(this, error);
	}
	return requestOptions;
}

/** Sets the verify_payment URL from the Payment ID. */
export async function getPaymentPreSend(
	this: IExecuteSingleFunctions,
	requestOptions: IHttpRequestOptions,
): Promise<IHttpRequestOptions> {
	try {
		requestOptions.url = paymentPath(this.getNodeParameter('paymentId'));
	} catch (error) {
		rethrow(this, error);
	}
	return requestOptions;
}

/** Sends the payment to refund (Flouci refunds the full amount). */
export async function refundPaymentPreSend(
	this: IExecuteSingleFunctions,
	requestOptions: IHttpRequestOptions,
): Promise<IHttpRequestOptions> {
	try {
		const paymentId = String(this.getNodeParameter('paymentId') ?? '').trim();
		paymentPath(paymentId);
		requestOptions.body = { payment_id: paymentId };
	} catch (error) {
		rethrow(this, error);
	}
	return requestOptions;
}

/** Returns Flouci's `result`, or fails with Flouci's error message. */
export async function unwrapResultPostReceive(
	this: IExecuteSingleFunctions,
	items: INodeExecutionData[],
): Promise<INodeExecutionData[]> {
	try {
		return items.map((item) => ({ ...item, json: unwrapResult(item.json) }));
	} catch (error) {
		rethrow(this, error);
	}
}

/** Unwraps verify_payment and adds the `paid` flag. */
export async function shapePaymentPostReceive(
	this: IExecuteSingleFunctions,
	items: INodeExecutionData[],
): Promise<INodeExecutionData[]> {
	try {
		return items.map((item) => ({ ...item, json: shapePayment(item.json) }));
	} catch (error) {
		rethrow(this, error);
	}
}
