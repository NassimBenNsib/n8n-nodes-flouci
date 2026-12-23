import type { INodeProperties } from 'n8n-workflow';

const showOnlyForPaymentCreate = {
	operation: ['create'],
	resource: ['payment'],
};

export const paymentCreateDescription: INodeProperties[] = [
	{
		displayName: 'Amount',
		name: 'amount',
		type: 'number',
		required: true,
		typeOptions: { minValue: 0.1, numberPrecision: 3 },
		displayOptions: { show: showOnlyForPaymentCreate },
		default: 1,
		description: 'Amount to charge, in the unit chosen below. Minimum 0.100 TND.',
	},
	{
		displayName: 'Amount In',
		name: 'amountIn',
		type: 'options',
		options: [
			{ name: 'TND (E.g. 40.3)', value: 'tnd', description: 'Converted for you to millimes (×1000)' },
			{ name: 'Millimes (E.g. 40300)', value: 'millimes', description: 'Sent as typed; must be a whole number' },
		],
		displayOptions: { show: showOnlyForPaymentCreate },
		default: 'tnd',
	},
	{
		displayName: 'Success Link',
		name: 'successLink',
		type: 'string',
		required: true,
		placeholder: 'https://example.com/payment/success',
		displayOptions: { show: showOnlyForPaymentCreate },
		default: '',
		description: 'Where the payer is sent after paying. Flouci adds ?payment_id=… to it.',
	},
	{
		displayName: 'Fail Link',
		name: 'failLink',
		type: 'string',
		required: true,
		placeholder: 'https://example.com/payment/failed',
		displayOptions: { show: showOnlyForPaymentCreate },
		default: '',
		description: 'Where the payer is sent if the payment fails. Flouci adds ?payment_id=… to it.',
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		displayOptions: { show: showOnlyForPaymentCreate },
		default: {},
		options: [
			{
				displayName: 'Accept Card',
				name: 'accept_card',
				type: 'boolean',
				default: false,
				description: 'Whether the payer may pay by bank card as well as with the Flouci wallet',
			},
			{
				displayName: 'Developer Tracking ID',
				name: 'developer_tracking_id',
				type: 'string',
				default: '',
				description: 'Your own reference, such as an order ID (up to 50 characters)',
			},
			{
				displayName: 'Image URL',
				name: 'image_url',
				type: 'string',
				default: '',
				description: 'Image shown on the Flouci payment page',
			},
			{
				displayName: 'Session Timeout (Seconds)',
				name: 'session_timeout_secs',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 7200 },
				default: 1200,
				description: 'How long the payment link stays valid (maximum 7200)',
			},
			{
				displayName: 'Webhook URL',
				name: 'webhook',
				type: 'string',
				default: '',
				description: "Paste the Flouci Trigger node's Production URL here to be notified when the payment finishes",
			},
		],
	},
];
