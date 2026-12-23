import { describe, expect, it } from 'vitest';
import { FlouciApi } from '../credentials/FlouciApi.credentials';

describe('FlouciApi credential', () => {
	const credential = new FlouciApi();

	it('sends both keys in one Bearer header', () => {
		expect(credential.authenticate).toEqual({
			type: 'generic',
			properties: { headers: { Authorization: '=Bearer {{$credentials.publicKey}}:{{$credentials.privateKey}}' } },
		});
	});

	// Flouci answers a missing or wrong key with HTTP 403 and this detail. n8n checks
	// responseCode rules only for thrown errors, so the body is checked instead.
	it('detects a rejected key from the response body', () => {
		expect(credential.test.request).toMatchObject({ method: 'GET', ignoreHttpStatusErrors: true });
		expect(credential.test.rules).toEqual([
			{
				type: 'responseSuccessBody',
				properties: {
					key: 'detail',
					value: 'Authentication credentials were not provided.',
					message: expect.stringMatching(/invalid.*key/i),
				},
			},
		]);
	});
});
