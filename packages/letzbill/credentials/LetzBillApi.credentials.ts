import type {
	IAuthenticate,
	Icon,
	ICredentialDataDecryptedObject,
	ICredentialTestRequest,
	ICredentialType,
	IDataObject,
	IHttpRequestHelper,
	INodeProperties,
} from 'n8n-workflow';

import {
	isPlatformRequest,
	isUntrustedChain,
	readPlatformCa,
	rememberTrust,
	settledTrust,
	withPlatformTrust,
} from '../nodes/LetzBill/shared/platformCa';

export class LetzBillApi implements ICredentialType {
	name = 'letzBillApi';

	displayName = 'LetzBill API';

	icon: Icon = { light: 'file:../icons/letzbill.svg', dark: 'file:../icons/letzbill.dark.svg' };

	documentationUrl = 'https://github.com/helmajbri/altarys-n8n-nodes/blob/main/packages/letzbill/docs/credentials.md';

	properties: INodeProperties[] = [
		{
			displayName: 'API URL',
			name: 'baseUrl',
			type: 'string',
			default: '',
			placeholder: 'e.g. https://billing.example.com',
			description:
				'Address of the LetzBill API, without the /api/v1 path. It must use HTTPS: the nodes refuse plain HTTP because the API key would cross the network unencrypted.',
			required: true,
		},
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			description:
				'A LetzBill API key; it starts with fb_. n8n sends it only to an HTTPS API URL.',
			required: true,
		},
		{
			displayName: 'Platform CA',
			name: 'platformCa',
			type: 'string',
			typeOptions: { rows: 4 },
			default: '',
			placeholder: '-----BEGIN CERTIFICATE-----',
			description:
				"Leave empty unless your LetzBill account contact gives you a CA certificate for the API URL. Paste it in PEM format, one or more certificates. n8n trusts it only for this address, and only when the address's certificate isn't publicly trusted.",
		},
		{
			// Never set. An empty expirable field makes n8n run preAuthentication before every
			// request it authenticates with this credential, the credential test included. n8n
			// fills a missing value with this default before it reads it.
			displayName: 'HTTPS Check',
			name: 'httpsCheck',
			type: 'hidden',
			typeOptions: { expirable: true },
			default: '',
		},
	];

	// Runs before the key is added to a request: an http:// API URL stops here, before anything
	// is sent, so neither the credential test nor a node sends the key unencrypted.
	// With a Platform CA, it then reads the API URL without the key: with n8n's default trust
	// first and, only if that refuses the certificate chain, with the Platform CA. The request
	// that follows uses the trust that worked. With the field empty, it sends nothing.
	async preAuthentication(
		this: IHttpRequestHelper,
		credentials: ICredentialDataDecryptedObject,
	): Promise<IDataObject> {
		if (!/^https:\/\//i.test(String(credentials.baseUrl ?? '').trim())) {
			throw new Error(
				"The LetzBill API URL must start with 'https://'. The API key was not sent: over plain 'http://' it could be read and reused. Use the 'https://' address of the LetzBill API.",
			);
		}
		const ca = readPlatformCa(credentials.platformCa);
		if (ca.status === 'privateKey') {
			throw new Error(
				'The Platform CA field holds a private key. Remove it: the field takes only the CA certificate of the API URL, which is public. The API key was not sent.',
			);
		}
		if (ca.status === 'notCertificate') {
			throw new Error(
				"The Platform CA field doesn't hold a PEM certificate. Paste the CA certificate from -----BEGIN CERTIFICATE----- to -----END CERTIFICATE-----, or leave the field empty. The API key was not sent.",
			);
		}
		if (ca.status !== 'ok') return {};
		const baseUrl = String(credentials.baseUrl).trim().replace(/\/+$/, '');
		try {
			const answer = await withPlatformTrust(
				async (agentOptions) =>
					await this.helpers.httpRequest({
						method: 'GET',
						url: `${baseUrl}/`,
						returnFullResponse: true,
						ignoreHttpStatusErrors: true,
						disableFollowRedirect: true,
						...(agentOptions && { agentOptions }),
					}),
				ca.pem,
			);
			rememberTrust(credentials, answer.trust);
		} catch (error) {
			if (isUntrustedChain(error)) {
				throw new Error(
					`The certificate of ${baseUrl} is neither publicly trusted nor issued by the CA in Platform CA, so n8n didn't connect. Check that Platform CA holds the CA certificate for this address. The API key was not sent.`,
				);
			}
			throw new Error(`Nothing answered at ${baseUrl}. Check the API URL. The API key was not sent.`);
		}
		return {};
	}

	// The key is added only while 'httpsCheck' is empty, which is exactly when n8n runs
	// preAuthentication above, and only to a request for the origin of the API URL. A value set
	// in the stored credential (it is never shown in the form) would skip that check, so it also
	// withholds the key: the request goes out without it. The Platform CA joins only a request for
	// that origin, and not when the check above found the certificate publicly trusted.
	authenticate: IAuthenticate = async (credentials, requestOptions) => {
		const onPlatform = isPlatformRequest(credentials.baseUrl, requestOptions);
		requestOptions.headers ??= {};
		requestOptions.headers.Authorization =
			credentials.httpsCheck === '' && onPlatform ? `Bearer ${String(credentials.apiKey)}` : '';
		const ca = readPlatformCa(credentials.platformCa);
		if (ca.status === 'ok' && onPlatform && settledTrust(credentials) !== 'default') {
			requestOptions.agentOptions = { ...requestOptions.agentOptions, ca: ca.pem };
		}
		return requestOptions;
	};

	// Reads the webhook event catalogue: read-only and the same for every organization. It needs
	// the webhook:read permission; a key without it fails this test but can still be saved.
	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/api/v1/webhooks/event_types',
			method: 'GET',
		},
	};
}
