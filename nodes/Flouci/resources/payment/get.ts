import type { INodeProperties } from 'n8n-workflow';

export const paymentIdDescription: INodeProperties[] = [
	{
		displayName: 'Payment ID',
		name: 'paymentId',
		type: 'string',
		required: true,
		displayOptions: { show: { operation: ['get', 'refund'], resource: ['payment'] } },
		default: '',
		description: 'The payment_id returned by Create, or received by the Flouci Trigger',
	},
];
