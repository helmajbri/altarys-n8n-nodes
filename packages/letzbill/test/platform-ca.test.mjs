// The Platform CA: a LetzBill API URL whose certificate a private CA issued. Real HTTPS servers
// on 127.0.0.1 with certificates made at run time; requests go through a helper that builds its
// TLS agent the way n8n does (tools/test-tls.mjs). Runs against dist/.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import tls from 'node:tls';

import { httpRequest, makeCa, makePrivateKeyPem, startServer } from '../../../tools/test-tls.mjs';

const require = createRequire(import.meta.url);
const { LetzBillApi } = require('../dist/credentials/LetzBillApi.credentials.js');
const { readPlatformCa, UNTRUSTED_CHAIN_CODES } = require('../dist/nodes/LetzBill/shared/platformCa.js');
const { letzBillRequest } = require('../dist/nodes/LetzBillTrigger/transport.js');

const credential = new LetzBillApi();
const KEY = 'fb_platform_ca_test';

const providerCa = makeCa('Provider CA');
const otherCa = makeCa('Other CA');
// Stands for a CA in the system trust store: the test process adds it to Node's default CAs.
const publicCa = makeCa('Public CA');
tls.setDefaultCACertificates([...tls.getCACertificates('default'), publicCa.cert]);

/** LetzBill as the nodes see it: any path answers; the API wants this key. */
function letzbill(req) {
	if (req.headers.authorization !== `Bearer ${KEY}`) return { status: 401, body: { detail: 'Invalid or missing API key' } };
	return { status: 200, body: { success: true, data: [] } };
}

/** n8n's httpRequestWithAuthentication: preAuthentication, then authenticate, then the request. */
function n8n() {
	const checks = [];
	const send = async (options) => {
		checks.push(options);
		return await httpRequest(options);
	};
	return {
		checks,
		async authenticated(credentials, options) {
			await credential.preAuthentication.call({ helpers: { httpRequest: send } }, credentials);
			const request = await credential.authenticate(credentials, structuredClone(options));
			return { request, response: await httpRequest(request) };
		},
	};
}

const eventTypes = (baseUrl) => ({ method: 'GET', baseURL: baseUrl, url: '/api/v1/webhooks/event_types', json: true, returnFullResponse: true });
const creds = (baseUrl, platformCa = '') => ({ baseUrl, apiKey: KEY, httpsCheck: '', platformCa });

test('Platform CA is an optional multi-line field for public material, after the key', () => {
	assert.deepEqual(credential.properties.map((p) => p.name), ['baseUrl', 'apiKey', 'platformCa', 'httpsCheck']);
	const field = credential.properties.find((p) => p.name === 'platformCa');
	assert.equal(field.type, 'string');
	assert.equal(field.default, '');
	assert.equal(field.required, undefined);
	assert.equal(field.typeOptions.password, undefined);
	assert.ok(field.typeOptions.rows >= 2);
});

test('the field is read the same way as in the LetzCloud package', () => {
	assert.equal(readPlatformCa(providerCa.cert).status, 'ok');
	assert.equal(readPlatformCa(providerCa.cert.replace(/\n/g, ' ')).status, 'ok');
	assert.deepEqual(readPlatformCa(makePrivateKeyPem()), { status: 'privateKey' });
	assert.deepEqual(readPlatformCa('my CA'), { status: 'notCertificate' });
	assert.deepEqual(readPlatformCa(''), { status: 'none' });
});

test('a private key or a non-certificate in the field stops before any request', async () => {
	const keyPem = makePrivateKeyPem();
	const { checks, authenticated } = n8n();
	await assert.rejects(authenticated(creds('https://billing.example.com', keyPem), eventTypes('https://billing.example.com')), (e) => {
		assert.match(e.message, /Platform CA field holds a private key[\s\S]*key was not sent/);
		assert.doesNotMatch(e.message, /PRIVATE KEY|BEGIN|-----/);
		assert.equal(e.message.includes(keyPem.split('\n')[1].slice(0, 16)), false);
		return true;
	});
	await assert.rejects(
		authenticated(creds('https://billing.example.com', 'my CA'), eventTypes('https://billing.example.com')),
		/doesn't hold a PEM certificate[\s\S]*key was not sent/,
	);
	assert.equal(checks.length, 0);
});

test('with the field empty, nothing extra is sent and requests are exactly what they were before', async (t) => {
	const server = await startServer({ ...publicCa.issueServer(), answer: letzbill });
	t.after(server.close);
	const { checks, authenticated } = n8n();
	const { request, response } = await authenticated(creds(server.url()), eventTypes(server.url()));
	assert.equal(response.statusCode, 200);
	assert.equal(checks.length, 0, 'no keyless check without a Platform CA');
	assert.deepEqual(request, { ...eventTypes(server.url()), headers: { Authorization: `Bearer ${KEY}` } });
	assert.deepEqual(server.received, [{ method: 'GET', url: '/api/v1/webhooks/event_types', authorization: `Bearer ${KEY}` }]);
});

test('private CA, no Platform CA: the request is refused and the key never reaches the server', async (t) => {
	const server = await startServer({ ...providerCa.issueServer(), answer: letzbill });
	t.after(server.close);
	const { authenticated } = n8n();
	await assert.rejects(authenticated(creds(server.url()), eventTypes(server.url())), (e) => UNTRUSTED_CHAIN_CODES.has(e.code));
	assert.deepEqual(server.received, []);
});

test('private CA, the right Platform CA: a keyless read of the API URL, then the request with the key', async (t) => {
	const server = await startServer({ ...providerCa.issueServer(), answer: letzbill });
	t.after(server.close);
	const { checks, authenticated } = n8n();
	const { request, response } = await authenticated(creds(`${server.url()}/`, providerCa.cert), eventTypes(`${server.url()}/`));
	assert.equal(response.statusCode, 200);
	assert.equal(checks.length, 2, 'default trust first, then the Platform CA');
	assert.equal(checks[0].agentOptions, undefined);
	assert.equal(checks[0].url, `${server.url()}/`);
	assert.equal(checks[0].disableFollowRedirect, true);
	assert.equal(checks[0].headers, undefined);
	assert.equal(checks[1].agentOptions.ca, readPlatformCa(providerCa.cert).pem);
	assert.equal(request.agentOptions.ca, readPlatformCa(providerCa.cert).pem);
	assert.deepEqual(server.received, [
		{ method: 'GET', url: '/', authorization: undefined },
		{ method: 'GET', url: '/api/v1/webhooks/event_types', authorization: `Bearer ${KEY}` },
	]);
});

test('private CA, a Platform CA that does not match: refused, and nothing reaches the server', async (t) => {
	const server = await startServer({ ...providerCa.issueServer(), answer: letzbill });
	t.after(server.close);
	const { checks, authenticated } = n8n();
	await assert.rejects(authenticated(creds(server.url(), otherCa.cert), eventTypes(server.url())), (e) => {
		assert.match(e.message, /neither publicly trusted nor issued by the CA in Platform CA/);
		assert.match(e.message, /key was not sent/);
		assert.doesNotMatch(e.message, /\b(error|problem|failure|mistake)\b/i);
		return true;
	});
	assert.equal(checks.length, 2);
	assert.deepEqual(server.received, []);
});

test('a publicly trusted API URL keeps working with a Platform CA declared, without using it', async (t) => {
	const server = await startServer({ ...publicCa.issueServer(), answer: letzbill });
	t.after(server.close);
	const { checks, authenticated } = n8n();
	const { request, response } = await authenticated(creds(server.url(), providerCa.cert), eventTypes(server.url()));
	assert.equal(response.statusCode, 200);
	assert.equal(checks.length, 1);
	assert.equal(request.agentOptions, undefined);
	assert.equal(server.received.length, 2);
});

test('the second attempt follows only a certificate chain no trusted CA ends', async () => {
	const failWith = (code) => async () => {
		throw Object.assign(new Error(code), { code });
	};
	for (const code of ['ECONNREFUSED', 'ENOTFOUND', 'ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_HAS_EXPIRED', 'EPROTO']) {
		const sent = [];
		const ctx = { helpers: { httpRequest: async (o) => (sent.push(o), failWith(code)()) } };
		await assert.rejects(credential.preAuthentication.call(ctx, creds('https://billing.example.com', providerCa.cert)), /Nothing answered at https:\/\/billing\.example\.com/, code);
		assert.equal(sent.length, 1, code);
	}
	for (const code of UNTRUSTED_CHAIN_CODES) {
		const tries = [];
		const ctx = { helpers: { httpRequest: async (o) => (tries.push(o), tries.length === 1 ? failWith(code)() : { statusCode: 404 }) } };
		assert.deepEqual(await credential.preAuthentication.call(ctx, creds('https://billing.example.com', providerCa.cert)), {});
		assert.equal(tries.length, 2, code);
	}
});

test('neither the key nor the Platform CA joins a request for another origin', async () => {
	for (const options of [
		{ url: 'https://other.example.com/api/v1/customers' },
		{ baseURL: 'https://other.example.com', url: '/api/v1/customers' },
		{ baseURL: 'https://billing.example.com', url: 'https://other.example.com/x' },
		{ url: '/api/v1/customers' },
	]) {
		const request = await credential.authenticate(creds('https://billing.example.com', providerCa.cert), { method: 'GET', ...options });
		assert.equal(request.headers.Authorization, '', JSON.stringify(options));
		assert.equal(request.agentOptions, undefined, JSON.stringify(options));
	}
});

/** The trigger's this: getCredentials, getNode and an httpRequestWithAuthentication that throws. */
function triggerContext(platformCa, thrown) {
	return {
		getNode: () => ({ name: 'LetzBill Trigger', type: 'letzBillTrigger', typeVersion: 1, parameters: {} }),
		getCredentials: async () => ({ baseUrl: 'https://billing.example.com/', apiKey: KEY, platformCa }),
		helpers: {
			httpRequestWithAuthentication: async () => {
				throw thrown;
			},
		},
	};
}

test('the trigger says what to do when the certificate is not trusted', async () => {
	const untrusted = Object.assign(new Error('NodeApiError'), { cause: Object.assign(new Error('unable to verify'), { code: 'SELF_SIGNED_CERT_IN_CHAIN' }) });
	await assert.rejects(letzBillRequest.call(triggerContext('', untrusted), 'GET', '/api/v1/webhooks/endpoints'), (e) => {
		assert.equal(e.message, "The certificate of https://billing.example.com isn't publicly trusted, so n8n didn't connect");
		assert.match(e.description, /paste that CA's certificate into Platform CA in the LetzBill credential/);
		return true;
	});
	await assert.rejects(letzBillRequest.call(triggerContext(providerCa.cert, untrusted), 'GET', '/api/v1/webhooks/endpoints'), (e) => {
		assert.match(e.message, /neither publicly trusted nor issued by the CA in Platform CA/);
		return true;
	});
	const refused = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
	await assert.rejects(letzBillRequest.call(triggerContext('', refused), 'GET', '/api/v1/webhooks/endpoints'), (e) => {
		assert.doesNotMatch(e.message, /certificate/);
		return true;
	});
});

test('the field is bounded before it is parsed, with its own message', async () => {
	const nine = Array.from({ length: 9 }, (_, i) => makeCa(`CA ${i}`).cert).join('');
	const { checks, authenticated } = n8n();
	await assert.rejects(authenticated(creds('https://billing.example.com', nine), eventTypes('https://billing.example.com')), (e) => {
		assert.equal(
			e.message,
			'The Platform CA field is too long. It takes at most 8 certificates and 64 KB: paste only the CA certificates of the API URL. The API key was not sent.',
		);
		return true;
	});
	assert.equal(checks.length, 0);
	const started = performance.now();
	assert.deepEqual(readPlatformCa('-----BEGIN X-----\n'.repeat(6000)), { status: 'tooLarge' });
	assert.ok(performance.now() - started < 2000);
});

test('with a Platform CA and no keyless check for this request, the key and the CA are withheld', async () => {
	const own = { baseURL: 'https://billing.example.com', url: '/api/v1/customers' };
	const declared = await credential.authenticate(creds('https://billing.example.com', providerCa.cert), { ...own });
	assert.equal(declared.headers.Authorization, '');
	assert.equal(declared.agentOptions, undefined);
	const empty = await credential.authenticate(creds('https://billing.example.com'), { ...own });
	assert.equal(empty.headers.Authorization, `Bearer ${KEY}`, 'without a Platform CA, as in 0.1.1');
});

test('a keyed request that trusts the Platform CA follows no redirect to another origin', async (t) => {
	const elsewhere = await startServer({ ...providerCa.issueServer(), answer: letzbill });
	t.after(elsewhere.close);
	const server = await startServer({
		...providerCa.issueServer(),
		answer: (req) => (req.url === '/' ? letzbill(req) : { status: 307, body: {}, headers: { location: `${elsewhere.url('127.0.0.1')}${req.url}` } }),
	});
	t.after(server.close);
	const { authenticated } = n8n();
	const { request, response } = await authenticated(creds(server.url(), providerCa.cert), { ...eventTypes(server.url()), ignoreHttpStatusErrors: true });
	assert.equal(request.disableFollowRedirect, true);
	assert.equal(response.statusCode, 307);
	assert.deepEqual(elsewhere.received, []);
});

test('a certificate from the Platform CA for another name is refused and not retried', async (t) => {
	const server = await startServer({ ...providerCa.issueServer({ hosts: ['other.example.com'], ips: [] }), answer: letzbill });
	t.after(server.close);
	const { checks, authenticated } = n8n();
	await assert.rejects(authenticated(creds(server.url(), providerCa.cert), eventTypes(server.url())), /Nothing answered at/);
	assert.equal(checks.length, 2);
	assert.deepEqual(server.received, []);
});
