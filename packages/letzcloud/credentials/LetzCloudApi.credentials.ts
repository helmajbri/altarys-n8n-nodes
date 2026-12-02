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
} from '../nodes/LetzCloud/shared/platformCa';

/** The appliance's identity descriptor, served without a key. */
export const DISCOVERY_PATH = '/.well-known/letzcloud-appliance';

function isApplianceDescriptor(value: unknown): boolean {
	if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
	const record = value as IDataObject;
	return (
		typeof record.appliance_public_key === 'string' &&
		record.appliance_public_key.trim() !== '' &&
		typeof record.fingerprint === 'string' &&
		record.fingerprint.trim() !== ''
	);
}

export class LetzCloudApi implements ICredentialType {
	name = 'letzCloudApi';

	displayName = 'LetzCloud API';

	icon: Icon = { light: 'file:../icons/letzcloud.svg', dark: 'file:../icons/letzcloud.dark.svg' };

	documentationUrl = 'https://github.com/helmajbri/altarys-n8n-nodes/blob/main/packages/letzcloud/docs/credentials.md';

	properties: INodeProperties[] = [
		{
			displayName: 'LetzCloud URL',
			name: 'baseUrl',
			type: 'string',
			default: '',
			placeholder: 'e.g. https://cloud.example.com',
			description:
				'The address you open your LetzCloud console at, without the /api/v1 path. It must use HTTPS: the key is never sent over plain HTTP.',
			required: true,
		},
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			description:
				'A LetzCloud service-account key; it starts with bff_sa_. A provider key manages the whole organization; a customer key only what belongs to that customer. n8n sends the key only to an HTTPS address that answers as LetzCloud.',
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
				"Leave empty unless your cloud provider gives you a CA certificate for its LetzCloud address. Paste it in PEM format, one or more certificates. n8n trusts it only for this address, and only when the address's certificate isn't publicly trusted.",
		},
		{
			// Never set. An empty expirable field makes n8n run preAuthentication before every
			// request it authenticates with this credential, the credential test included. n8n
			// fills a missing value with this default before it reads it.
			displayName: 'Address Check',
			name: 'applianceCheck',
			type: 'hidden',
			typeOptions: { expirable: true },
			default: '',
		},
	];

	// Runs before the key is added to a request. It refuses a URL that is not HTTPS, then reads
	// the appliance's discovery route, which needs no key: only an address that answers as a
	// LetzCloud appliance is sent the key. The credential test runs it before its request too.
	// The discovery read is also the TLS check: with n8n's default trust first and, only if that
	// refuses the certificate chain, with the Platform CA. The request that follows uses the trust
	// that worked, so the key never travels on a connection that no keyless read has verified.
	async preAuthentication(
		this: IHttpRequestHelper,
		credentials: ICredentialDataDecryptedObject,
	): Promise<IDataObject> {
		const baseUrl = String(credentials.baseUrl ?? '')
			.trim()
			.replace(/\/+$/, '');
		if (!/^https:\/\/[^/]/i.test(baseUrl)) {
			throw new Error(
				"The LetzCloud URL must start with 'https://'. The API key was not sent: over plain 'http://' it could be read and reused.",
			);
		}
		const ca = readPlatformCa(credentials.platformCa);
		if (ca.status === 'privateKey') {
			throw new Error(
				"The Platform CA field holds a private key. Remove it: the field takes only your cloud provider's CA certificate, which is public. The API key was not sent.",
			);
		}
		if (ca.status === 'notCertificate') {
			throw new Error(
				"The Platform CA field doesn't hold a PEM certificate. Paste the CA certificate from -----BEGIN CERTIFICATE----- to -----END CERTIFICATE-----, or leave the field empty. The API key was not sent.",
			);
		}
		const pem = ca.status === 'ok' ? ca.pem : undefined;
		let descriptor: unknown;
		try {
			const answer = await withPlatformTrust(
				async (agentOptions) =>
					await this.helpers.httpRequest({
						method: 'GET',
						url: `${baseUrl}${DISCOVERY_PATH}`,
						headers: { Accept: 'application/json' },
						json: true,
						...(agentOptions && { agentOptions }),
					}),
				pem,
			);
			descriptor = answer.value;
			rememberTrust(credentials, answer.trust);
		} catch (error) {
			if (isUntrustedChain(error) && pem === undefined) {
				throw new Error(
					`The certificate of ${baseUrl} isn't publicly trusted, so n8n didn't connect. If your cloud provider issues it from its own certificate authority (CA), paste the provider's CA certificate into Platform CA in this credential. The API key was not sent.`,
				);
			}
			if (isUntrustedChain(error)) {
				throw new Error(
					`The certificate of ${baseUrl} is neither publicly trusted nor issued by the CA in Platform CA, so n8n didn't connect. Check that Platform CA holds your cloud provider's CA certificate for this address. The API key was not sent.`,
				);
			}
			throw new Error(
				`No LetzCloud server answered at ${baseUrl}. Check the LetzCloud URL: it is the address of your cloud console (for example https://cloud.example.com). The API key was not sent.`,
			);
		}
		if (!isApplianceDescriptor(descriptor)) {
			throw new Error(
				`${baseUrl} answered, but not as a LetzCloud server. Check the LetzCloud URL. The API key was not sent.`,
			);
		}
		return {};
	}

	// The key is added only while 'applianceCheck' is empty, which is exactly when n8n runs
	// preAuthentication above, and only to a request for the origin of the LetzCloud URL. A value
	// set in the stored credential (it is never shown in the form) would skip that check, so it
	// also withholds the key: the request goes out without it. The Platform CA joins only a
	// request for that origin, and not when the check above found the certificate publicly trusted.
	authenticate: IAuthenticate = async (credentials, requestOptions) => {
		const onPlatform = isPlatformRequest(credentials.baseUrl, requestOptions);
		requestOptions.headers ??= {};
		requestOptions.headers.Authorization =
			credentials.applianceCheck === '' && onPlatform ? `Bearer ${String(credentials.apiKey)}` : '';
		const ca = readPlatformCa(credentials.platformCa);
		if (ca.status === 'ok' && onPlatform && settledTrust(credentials) !== 'default') {
			requestOptions.agentOptions = { ...requestOptions.agentOptions, ca: ca.pem };
		}
		return requestOptions;
	};

	// After the discovery check above, one read-only call with the key: the first instance of
	// the organization or customer. It needs the vm:read permission, which provider and customer
	// keys can both hold; a key without it fails this test but can still be saved.
	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/api/v1/vms',
			method: 'GET',
			qs: { page: 1, page_size: 1 },
		},
		rules: [
			{
				type: 'responseCode',
				properties: {
					value: 401,
					message:
						'LetzCloud did not accept the API key. Check that it is a LetzCloud service-account key (it starts with bff_sa_) and that it has not been revoked.',
				},
			},
			{
				type: 'responseCode',
				properties: {
					value: 403,
					message:
						"LetzCloud accepted the API key, but the key may not list instances (the 'vm:read' permission). It can still be used for the operations it has permissions for.",
				},
			},
		],
	};
}
