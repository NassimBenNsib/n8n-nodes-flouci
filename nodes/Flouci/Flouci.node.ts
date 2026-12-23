import { NodeConnectionTypes, type INodeType, type INodeTypeDescription } from 'n8n-workflow';
import { BASE_URL } from './GenericFunctions';
import { paymentDescription } from './resources/payment';

export class Flouci implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Flouci',
		name: 'flouci',
		icon: { light: 'file:flouci.svg', dark: 'file:flouci.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + " payment"}}',
		description: 'Create, check and refund payments with Flouci (unofficial)',
		defaults: {
			name: 'Flouci',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'flouciApi', required: true }],
		requestDefaults: {
			baseURL: BASE_URL,
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/json',
			},
		},
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [{ name: 'Payment', value: 'payment' }],
				default: 'payment',
			},
			...paymentDescription,
		],
	};
}
