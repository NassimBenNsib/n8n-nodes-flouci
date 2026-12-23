import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';
import { BASE_URL } from '../nodes/Flouci/GenericFunctions';

export class FlouciApi implements ICredentialType {
	name = 'flouciApi';

	displayName = 'Flouci API';

	icon: Icon = { light: 'file:../nodes/Flouci/flouci.svg', dark: 'file:../nodes/Flouci/flouci.dark.svg' };

	documentationUrl = 'https://github.com/NassimBenNsib/n8n-nodes-flouci?tab=readme-ov-file#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'Public Key',
			name: 'publicKey',
			type: 'string',
			required: true,
			default: '',
			description: 'The "Jeton public" of your Flouci app (Accepter en ligne → API). Use the TEST APP keys for test payments.',
		},
		{
			displayName: 'Private Key',
			name: 'privateKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description: 'The "Secret" of the same Flouci app. Also used to check webhook signatures.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.publicKey}}:{{$credentials.privateKey}}',
			},
		},
	};

	// Flouci answers a missing or wrong key pair with HTTP 403 and
	// {"detail":"Authentication credentials were not provided."}. n8n evaluates
	// responseCode rules only for thrown errors, so with ignoreHttpStatusErrors the
	// rejected key is detected from the body. A Flouci outage therefore reports OK.
	test: ICredentialTestRequest = {
		request: {
			baseURL: BASE_URL,
			url: '/verify_payment/credential-test',
			method: 'GET',
			ignoreHttpStatusErrors: true,
		},
		rules: [
			{
				type: 'responseSuccessBody',
				properties: {
					key: 'detail',
					value: 'Authentication credentials were not provided.',
					message: 'Invalid Flouci key pair (check the public key and private key of the same app)',
				},
			},
		],
	};
}
