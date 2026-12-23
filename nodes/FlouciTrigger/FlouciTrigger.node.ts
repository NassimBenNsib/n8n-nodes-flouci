import {
	NodeApiError,
	NodeConnectionTypes,
	type IDataObject,
	type IHookFunctions,
	type INodeType,
	type INodeTypeDescription,
	type IWebhookFunctions,
	type IWebhookResponseData,
	type JsonObject,
} from 'n8n-workflow';
import {
	BASE_URL,
	isNotFound,
	lookupFailureAction,
	paymentPath,
	shapePayment,
	verifyWebhookSignature,
} from '../Flouci/GenericFunctions';

function firstValue(value: unknown): string {
	const first = Array.isArray(value) ? value[0] : value;
	return typeof first === 'string' ? first : '';
}

function statusOf(error: { httpCode?: unknown; statusCode?: unknown; response?: { status?: unknown } }): number | undefined {
	const status = Number(error?.httpCode ?? error?.response?.status ?? error?.statusCode);
	return Number.isFinite(status) ? status : undefined;
}

export class FlouciTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Flouci Trigger',
		name: 'flouciTrigger',
		icon: { light: 'file:flouci.svg', dark: 'file:flouci.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: 'Payment finished',
		description: 'Starts the workflow when a Flouci payment succeeds or fails (unofficial)',
		defaults: {
			name: 'Flouci Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'flouciApi', required: true }],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'GET',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName:
					"Flouci takes the webhook URL per payment: copy this node's Production URL into the Flouci node's Create → Webhook URL field. Each notification's signature is checked, then the payment is verified with Flouci before the workflow starts.",
				name: 'notice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Only Successful Payments',
						name: 'onlySuccessful',
						type: 'boolean',
						default: false,
						description: 'Whether to start the workflow only when the verified payment status is SUCCESS',
					},
				],
			},
		],
	};

	// Flouci takes the webhook URL per payment (Create → Webhook URL), so there is
	// nothing to register, check or remove on Flouci's side.
	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				return true;
			},
			async create(this: IHookFunctions): Promise<boolean> {
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const res = this.getResponseObject();
		const answer = (code: number): IWebhookResponseData => {
			res.status(code).end();
			return { noWebhookResponse: true };
		};

		const paymentId = firstValue(req.query?.payment_id);
		const success = firstValue(req.query?.success);
		let path: string;
		try {
			path = paymentPath(paymentId);
		} catch {
			return answer(200);
		}

		const credentials = await this.getCredentials('flouciApi');
		const signed = verifyWebhookSignature({
			paymentId,
			success,
			header: req.headers?.['x-flouci-signature'],
			privateKey: String(credentials.privateKey ?? ''),
			now: Math.floor(Date.now() / 1000),
		});
		if (!signed) return answer(401);

		let response: IDataObject;
		try {
			response = (await this.helpers.httpRequestWithAuthentication.call(this, 'flouciApi', {
				method: 'GET',
				url: `${BASE_URL}${path}`,
				json: true,
			})) as IDataObject;
		} catch (error) {
			if (lookupFailureAction(statusOf(error)) === 'ignore') return answer(200);
			// Thrown so n8n answers 500 and Flouci retries; the error is logged by n8n.
			throw new NodeApiError(this.getNode(), error as JsonObject);
		}

		if (isNotFound(response)) return answer(200);
		let shaped: IDataObject;
		try {
			shaped = shapePayment(response);
		} catch (error) {
			// An error body from Flouci: answer 500 so Flouci retries.
			throw new NodeApiError(this.getNode(), { message: (error as Error).message } as JsonObject);
		}
		const payment: IDataObject = { ...shaped, payment_id: paymentId, webhook_success: success };
		const { onlySuccessful = false } = this.getNodeParameter('options', {}) as { onlySuccessful?: boolean };
		if (onlySuccessful && payment.paid !== true) return answer(200);

		return { workflowData: [this.helpers.returnJsonArray([payment])] };
	}
}
