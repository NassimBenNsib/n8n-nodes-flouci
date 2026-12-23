import type { INodeProperties } from 'n8n-workflow';
import { paymentCreateDescription } from './create';
import { paymentIdDescription } from './get';
import {
	generatePaymentPreSend,
	getPaymentPreSend,
	refundPaymentPreSend,
	shapePaymentPostReceive,
	unwrapResultPostReceive,
} from './hooks';

const showOnlyForPayments = {
	resource: ['payment'],
};

// HTTP errors are passed to the postReceive hooks so Flouci's own message and
// code reach the user (n8n's generic HTTP error would hide them).
export const paymentDescription: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: showOnlyForPayments },
		options: [
			{
				name: 'Create',
				value: 'create',
				action: 'Create a payment',
				description: 'Create a payment and get a link the payer can use',
				routing: {
					request: { method: 'POST', url: '/generate_payment', ignoreHttpStatusErrors: true },
					send: { preSend: [generatePaymentPreSend] },
					output: { postReceive: [unwrapResultPostReceive] },
				},
			},
			{
				name: 'Get',
				value: 'get',
				action: 'Get a payment',
				description: 'Get the status and details of a payment',
				routing: {
					request: { method: 'GET', url: '/verify_payment', ignoreHttpStatusErrors: true },
					send: { preSend: [getPaymentPreSend] },
					output: { postReceive: [shapePaymentPostReceive] },
				},
			},
			{
				name: 'Refund',
				value: 'refund',
				action: 'Refund a payment',
				description: 'Refund the full amount of a completed payment',
				routing: {
					request: { method: 'POST', url: '/refund_payment', ignoreHttpStatusErrors: true },
					send: { preSend: [refundPaymentPreSend] },
					output: { postReceive: [unwrapResultPostReceive] },
				},
			},
		],
		default: 'create',
	},
	...paymentCreateDescription,
	...paymentIdDescription,
];
