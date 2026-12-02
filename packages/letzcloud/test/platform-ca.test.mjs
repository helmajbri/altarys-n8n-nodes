// The Platform CA: a LetzCloud address whose certificate a private CA issued. Real HTTPS servers
// on 127.0.0.1 with certificates made at run time; requests go through a helper that builds its
// TLS agent the way n8n does (tools/test-tls.mjs). Runs against dist/.
import assert from 'node:assert/strict';
import { X509Certificate as X509 } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import tls from 'node:tls';

import { httpRequest, makeCa, makePrivateKeyPem, startServer } from '../../../tools/test-tls.mjs';

const require = createRequire(import.meta.url);
const { LetzCloudApi, DISCOVERY_PATH } = require('../dist/credentials/LetzCloudApi.credentials.js');
const {
	readPlatformCa,
	isUntrustedChain,
	UNTRUSTED_CHAIN_CODES,
	MAX_PLATFORM_CA_LENGTH,
	MAX_PLATFORM_CA_BLOCKS,
} = require('../dist/nodes/LetzCloud/shared/platformCa.js');

const credential = new LetzCloudApi();
const KEY = 'bff_sa_platform_ca_test';
const DESCRIPTOR = { appliance_public_key: 'key', fingerprint: 'sha256:ab12' };

const providerCa = makeCa('Provider CA');
const otherCa = makeCa('Other CA');
// Stands for a CA in the system trust store: the test process adds it to Node's default CAs.
const publicCa = makeCa('Public CA');
tls.setDefaultCACertificates([...tls.getCACertificates('default'), publicCa.cert]);

/** LetzCloud as the nodes see it: discovery without a key, the instance list with this key. */
function letzcloud(req) {
	if (req.url === DISCOVERY_PATH) return { status: 200, body: DESCRIPTOR };
	if (req.headers.authorization !== `Bearer ${KEY}`) return { status: 401, body: { detail: 'no key' } };
	return { status: 200, body: { items: [] } };
}

/** n8n's httpRequestWithAuthentication: preAuthentication, then authenticate, then the request. */
function n8n({ wrap = (send) => send } = {}) {
	const discovery = [];
	const send = wrap(async (options) => {
		discovery.push(options);
		return await httpRequest(options);
	});
	return {
		discovery,
		async authenticated(credentials, options) {
			await credential.preAuthentication.call({ helpers: { httpRequest: send } }, credentials);
			const request = await credential.authenticate(credentials, structuredClone(options));
			return { request, response: await httpRequest(request) };
		},
	};
}

const vms = (baseUrl) => ({ method: 'GET', baseURL: baseUrl, url: '/api/v1/vms', json: true, returnFullResponse: true });
const creds = (baseUrl, platformCa = '') => ({ baseUrl, apiKey: KEY, applianceCheck: '', platformCa });

test('Platform CA is an optional multi-line field for public material, after the key', () => {
	const names = credential.properties.map((p) => p.name);
	assert.deepEqual(names, ['baseUrl', 'apiKey', 'platformCa', 'applianceCheck']);
	const field = credential.properties.find((p) => p.name === 'platformCa');
	assert.equal(field.type, 'string');
	assert.equal(field.default, '');
	assert.equal(field.required, undefined);
	assert.equal(field.typeOptions.password, undefined);
	assert.ok(field.typeOptions.rows >= 2);
});

test('the field takes one or more PEM certificates, also pasted on one line', () => {
	assert.deepEqual(readPlatformCa(''), { status: 'none' });
	assert.deepEqual(readPlatformCa('  \n '), { status: 'none' });
	assert.deepEqual(readPlatformCa(undefined), { status: 'none' });
	const one = readPlatformCa(providerCa.cert);
	assert.equal(one.status, 'ok');
	assert.equal(new X509(one.pem).fingerprint256, new X509(providerCa.cert).fingerprint256);
	const two = readPlatformCa(`${providerCa.cert}\n${otherCa.cert}`);
	assert.equal(two.status, 'ok');
	assert.equal(two.pem.match(/BEGIN CERTIFICATE/g).length, 2);
	const spaced = providerCa.cert.replace(/\n/g, ' ');
	assert.equal(readPlatformCa(spaced).pem, one.pem);
	const escaped = providerCa.cert.replace(/\n/g, '\\n');
	assert.equal(readPlatformCa(escaped).pem, one.pem);
});

test('anything else is refused: a key, a public key, a broken or truncated block, plain text', () => {
	assert.deepEqual(readPlatformCa(makePrivateKeyPem()), { status: 'privateKey' });
	assert.deepEqual(readPlatformCa(`${providerCa.cert}${makePrivateKeyPem()}`), { status: 'privateKey' });
	const begin = '-----BEGIN ';
	const end = '-----END ';
	for (const value of [
		`${begin}PUBLIC KEY-----\nMCowBQYDK2VwAyEA\n${end}PUBLIC KEY-----`,
		`${begin}CERTIFICATE-----\nbm90IGEgY2VydGlmaWNhdGU=\n${end}CERTIFICATE-----`,
		`${begin}CERTIFICATE-----\n%%%\n${end}CERTIFICATE-----`,
		providerCa.cert.slice(0, 200),
		'my provider CA',
		`${providerCa.cert}${begin}PUBLIC KEY-----\nMCowBQYDK2VwAyEA\n${end}PUBLIC KEY-----`,
	]) {
		assert.deepEqual(readPlatformCa(value), { status: 'notCertificate' }, value.slice(0, 40));
	}
});

test('a private key in the field stops before any request, and the message does not show it', async () => {
	const keyPem = makePrivateKeyPem();
	const { discovery, authenticated } = n8n();
	await assert.rejects(authenticated(creds('https://cloud.example.com', keyPem), vms('https://cloud.example.com')), (e) => {
		assert.match(e.message, /Platform CA field holds a private key/);
		assert.match(e.message, /key was not sent/);
		assert.doesNotMatch(e.message, /PRIVATE KEY|BEGIN|-----/);
		const body = keyPem.split('\n')[1];
		assert.equal(e.message.includes(body.slice(0, 16)), false);
		return true;
	});
	assert.equal(discovery.length, 0);
});

test('a field that is not a certificate stops before any request', async () => {
	const { discovery, authenticated } = n8n();
	await assert.rejects(
		authenticated(creds('https://cloud.example.com', 'my provider CA'), vms('https://cloud.example.com')),
		/doesn't hold a PEM certificate[\s\S]*key was not sent/,
	);
	assert.equal(discovery.length, 0);
});

test('private CA, no Platform CA: refused with what to do, and nothing reaches the server', async (t) => {
	const server = await startServer({ ...providerCa.issueServer(), answer: letzcloud });
	t.after(server.close);
	const { discovery, authenticated } = n8n();
	await assert.rejects(authenticated(creds(server.url()), vms(server.url())), (e) => {
		assert.match(e.message, /isn't publicly trusted/);
		assert.match(e.message, /paste the provider's CA certificate into Platform CA/);
		assert.match(e.message, /key was not sent/);
		assert.doesNotMatch(e.message, /\b(error|problem|failure|mistake)\b/i);
		return true;
	});
	assert.equal(discovery.length, 1, 'one attempt, with the default trust');
	assert.equal(discovery[0].agentOptions, undefined);
	assert.deepEqual(server.received, []);
});

test('private CA, the right Platform CA: discovery without the key, then the request with it', async (t) => {
	const server = await startServer({ ...providerCa.issueServer(), answer: letzcloud });
	t.after(server.close);
	const { discovery, authenticated } = n8n();
	const { request, response } = await authenticated(creds(server.url(), providerCa.cert), vms(server.url()));
	assert.equal(response.statusCode, 200);
	assert.equal(discovery.length, 2, 'default trust first, then the Platform CA');
	assert.equal(discovery[0].agentOptions, undefined);
	assert.equal(discovery[1].agentOptions.ca, readPlatformCa(providerCa.cert).pem);
	assert.equal(request.agentOptions.ca, readPlatformCa(providerCa.cert).pem);
	assert.equal(discovery[1].disableFollowRedirect, true, 'a request that trusts the declared CA follows no redirect');
	assert.equal(request.disableFollowRedirect, true);
	assert.deepEqual(server.received, [
		{ method: 'GET', url: DISCOVERY_PATH, authorization: undefined },
		{ method: 'GET', url: '/api/v1/vms', authorization: `Bearer ${KEY}` },
	]);
});

test('private CA, a Platform CA that does not match: refused, and nothing reaches the server', async (t) => {
	const server = await startServer({ ...providerCa.issueServer(), answer: letzcloud });
	t.after(server.close);
	const { discovery, authenticated } = n8n();
	await assert.rejects(authenticated(creds(server.url(), otherCa.cert), vms(server.url())), (e) => {
		assert.match(e.message, /neither publicly trusted nor issued by the CA in Platform CA/);
		assert.match(e.message, /key was not sent/);
		return true;
	});
	assert.equal(discovery.length, 2);
	assert.deepEqual(server.received, []);
});

test('a publicly trusted address keeps working with a Platform CA declared, without using it', async (t) => {
	const server = await startServer({ ...publicCa.issueServer(), answer: letzcloud });
	t.after(server.close);
	const { discovery, authenticated } = n8n();
	const { request, response } = await authenticated(creds(server.url(), providerCa.cert), vms(server.url()));
	assert.equal(response.statusCode, 200);
	assert.equal(discovery.length, 1, 'the default trust worked, so no second attempt');
	assert.equal(request.agentOptions, undefined, 'the declared CA would have replaced the default CAs');
	assert.equal(server.received.length, 2);
});

test('with the field empty, requests are exactly what they were before', async (t) => {
	const server = await startServer({ ...publicCa.issueServer(), answer: letzcloud });
	t.after(server.close);
	const { discovery, authenticated } = n8n();
	const { request } = await authenticated(creds(server.url()), vms(server.url()));
	assert.deepEqual(discovery, [
		{ method: 'GET', url: `${server.url()}${DISCOVERY_PATH}`, headers: { Accept: 'application/json' }, json: true },
	]);
	assert.deepEqual(request, { ...vms(server.url()), headers: { Authorization: `Bearer ${KEY}` } });
});

test('the second attempt follows only a certificate chain no trusted CA ends', async () => {
	const failWith = (code) => async () => {
		throw Object.assign(new Error(code), { cause: Object.assign(new Error(code), { code }) });
	};
	const others = ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_HAS_EXPIRED', 'CERT_NOT_YET_VALID', 'CERT_REVOKED', 'EPROTO'];
	for (const code of others) {
		const sent = [];
		const ctx = { helpers: { httpRequest: async (o) => (sent.push(o), failWith(code)()) } };
		await assert.rejects(credential.preAuthentication.call(ctx, creds('https://cloud.example.com', providerCa.cert)), /No LetzCloud server answered/, code);
		assert.equal(sent.length, 1, code);
	}
	const notFound = Object.assign(new Error('Request failed with status code 404'), { response: { status: 404 } });
	const sent = [];
	await assert.rejects(
		credential.preAuthentication.call({ helpers: { httpRequest: async (o) => (sent.push(o), Promise.reject(notFound)) } }, creds('https://cloud.example.com', providerCa.cert)),
	);
	assert.equal(sent.length, 1, 'an HTTP answer is not a certificate refusal');
	for (const code of UNTRUSTED_CHAIN_CODES) {
		const tries = [];
		const ctx = { helpers: { httpRequest: async (o) => (tries.push(o), tries.length === 1 ? failWith(code)() : DESCRIPTOR) } };
		assert.deepEqual(await credential.preAuthentication.call(ctx, creds('https://cloud.example.com', providerCa.cert)), {});
		assert.equal(tries.length, 2, code);
		assert.ok(tries[1].agentOptions.ca, code);
		const once = [];
		const noCa = { helpers: { httpRequest: async (o) => (once.push(o), failWith(code)()) } };
		await assert.rejects(credential.preAuthentication.call(noCa, creds('https://cloud.example.com')), /isn't publicly trusted/);
		assert.equal(once.length, 1, `${code} without a Platform CA`);
	}
	assert.equal(isUntrustedChain(Object.assign(new Error('x'), { code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' })), true);
	assert.equal(isUntrustedChain(new Error('unable to verify the first certificate')), false);
});

test('a real hostname mismatch is not retried with the Platform CA', async (t) => {
	const server = await startServer({ ...publicCa.issueServer({ hosts: ['other.example.com'], ips: [] }), answer: letzcloud });
	t.after(server.close);
	const { discovery, authenticated } = n8n();
	await assert.rejects(authenticated(creds(server.url(), providerCa.cert), vms(server.url())), /No LetzCloud server answered/);
	assert.equal(discovery.length, 1);
	assert.deepEqual(server.received, []);
});

test('the key never reaches a server whose certificate fails verification', async (t) => {
	const server = await startServer({ ...providerCa.issueServer(), answer: letzcloud });
	t.after(server.close);
	for (const agentOptions of [undefined, { ca: otherCa.cert }]) {
		await assert.rejects(
			httpRequest({ ...vms(server.url()), headers: { Authorization: `Bearer ${KEY}` }, ...(agentOptions && { agentOptions }) }),
			(e) => isUntrustedChain(e),
		);
	}
	assert.deepEqual(server.received, []);
});

test('neither the key nor the Platform CA joins a request for another origin', async () => {
	const credentials = creds('https://cloud.example.com', providerCa.cert);
	for (const options of [
		{ url: 'https://other.example.com/api/v1/vms' },
		{ baseURL: 'https://other.example.com', url: '/api/v1/vms' },
		{ baseURL: 'https://cloud.example.com', url: 'https://other.example.com/x' },
		{ baseURL: 'https://cloud.example.com', url: '//other.example.com/x' },
		{ url: 'http://cloud.example.com/api/v1/vms' },
		{ baseURL: 'https://cloud.example.com:8443', url: '/api/v1/vms' },
		{ url: '/api/v1/vms' },
	]) {
		const request = await credential.authenticate(credentials, { method: 'GET', ...options });
		assert.equal(request.headers.Authorization, '', JSON.stringify(options));
		assert.equal(request.agentOptions, undefined, JSON.stringify(options));
	}
});

test('with a Platform CA and no keyless check for this request, the key and the CA are withheld', async () => {
	const own = { baseURL: 'https://cloud.example.com/', url: '/api/v1/vms' };
	const declared = await credential.authenticate(creds('https://cloud.example.com/', providerCa.cert), { ...own });
	assert.equal(declared.headers.Authorization, '');
	assert.equal(declared.agentOptions, undefined);
	const broken = await credential.authenticate(creds('https://cloud.example.com/', 'not a CA'), { ...own });
	assert.equal(broken.headers.Authorization, '');
	const empty = await credential.authenticate(creds('https://cloud.example.com/'), { ...own });
	assert.equal(empty.headers.Authorization, `Bearer ${KEY}`, 'without a Platform CA, as in 0.1.1');
	// A check that fails leaves no result behind for a later request on the same credentials.
	const credentials = creds('https://cloud.example.com/', providerCa.cert);
	await credential.preAuthentication.call({ helpers: { httpRequest: async () => ({ appliance_public_key: 'k', fingerprint: 'f' }) } }, credentials);
	assert.equal((await credential.authenticate(credentials, { ...own })).headers.Authorization, `Bearer ${KEY}`);
	await assert.rejects(
		credential.preAuthentication.call({ helpers: { httpRequest: async () => Promise.reject(Object.assign(new Error('x'), { code: 'ECONNREFUSED' })) } }, credentials),
	);
	assert.equal((await credential.authenticate(credentials, { ...own })).headers.Authorization, '');
});

test('a set address check withholds the key, as before', async () => {
	const request = await credential.authenticate({ ...creds('https://cloud.example.com'), applianceCheck: 'x' }, { baseURL: 'https://cloud.example.com', url: '/api/v1/vms' });
	assert.equal(request.headers.Authorization, '');
});

test('the field is bounded before it is parsed: 64 KB and 8 certificates', async () => {
	assert.equal(MAX_PLATFORM_CA_LENGTH, 65536);
	assert.equal(MAX_PLATFORM_CA_BLOCKS, 8);
	const eight = Array.from({ length: 8 }, (_, i) => makeCa(`CA ${i}`).cert).join('');
	assert.equal(readPlatformCa(eight).status, 'ok');
	assert.deepEqual(readPlatformCa(`${eight}${providerCa.cert}`), { status: 'tooLarge' });
	assert.deepEqual(readPlatformCa(`${providerCa.cert}${' '.repeat(MAX_PLATFORM_CA_LENGTH)}`), { status: 'tooLarge' });
	const { discovery, authenticated } = n8n();
	await assert.rejects(authenticated(creds('https://cloud.example.com', `${eight}${providerCa.cert}`), vms('https://cloud.example.com')), (e) => {
		assert.equal(
			e.message,
			"The Platform CA field is too long. It takes at most 8 certificates and 64 KB: paste only your cloud provider's CA certificates. The API key was not sent.",
		);
		return true;
	});
	assert.equal(discovery.length, 0);
});

test('a pathological field is refused fast', () => {
	// Headers without an end make a lazy, back-referencing block pattern rescan the rest of the
	// text from each one; the bounds refuse these before any pattern runs.
	const begin = '-----BEGIN ';
	const inputs = [
		`${begin}X-----\n`.repeat(6000),
		`${begin}X-----\n`.repeat(9) + 'A'.repeat(60000),
		'A'.repeat(10_000_000),
	];
	for (const input of inputs) {
		const started = performance.now();
		for (let i = 0; i < 20; i++) assert.deepEqual(readPlatformCa(input), { status: 'tooLarge' });
		assert.ok(performance.now() - started < 2000, `${input.length} characters took ${performance.now() - started} ms`);
	}
	// Within the bounds the worst case stays small too: 8 open headers and 64 KB of text.
	const inside = `${begin}X-----\n`.repeat(8) + 'A'.repeat(MAX_PLATFORM_CA_LENGTH - 200);
	const started = performance.now();
	for (let i = 0; i < 20; i++) assert.deepEqual(readPlatformCa(inside), { status: 'notCertificate' });
	assert.ok(performance.now() - started < 2000, `${performance.now() - started} ms`);
});

test('a request that trusts the Platform CA follows no redirect to another origin', async (t) => {
	// Both servers have certificates from the declared CA; only the second origin is elsewhere.
	const elsewhere = await startServer({ ...providerCa.issueServer(), answer: letzcloud });
	t.after(elsewhere.close);
	const redirect = (req) =>
		req.url === DISCOVERY_PATH || req.url === '/api/v1/vms'
			? { status: 302, body: {}, headers: { location: `${elsewhere.url('127.0.0.1')}${req.url}` } }
			: letzcloud(req);
	const platform = await startServer({ ...providerCa.issueServer(), answer: redirect });
	t.after(platform.close);
	const { authenticated } = n8n();
	await assert.rejects(authenticated(creds(platform.url(), providerCa.cert), vms(platform.url())), /No LetzCloud server answered/);
	assert.equal(platform.received.length, 1, 'the discovery read on the declared CA');
	assert.deepEqual(elsewhere.received, []);
	// The keyed request too: the discovery answers, the instance list redirects.
	const listOnly = await startServer({ ...providerCa.issueServer(), answer: (req) => (req.url === DISCOVERY_PATH ? letzcloud(req) : redirect(req)) });
	t.after(listOnly.close);
	await assert.rejects(authenticated(creds(listOnly.url(), providerCa.cert), vms(listOnly.url())), /status code 302/);
	assert.deepEqual(elsewhere.received, []);
	// Control: the same request with the CA but redirects allowed reaches the other origin.
	await httpRequest({ url: `${platform.url()}${DISCOVERY_PATH}`, agentOptions: { ca: providerCa.cert } });
	assert.equal(elsewhere.received.length, 1);
});

test('a certificate from the Platform CA for another name is refused and not retried', async (t) => {
	const server = await startServer({ ...providerCa.issueServer({ hosts: ['other.example.com'], ips: [] }), answer: letzcloud });
	t.after(server.close);
	const { discovery, authenticated } = n8n();
	await assert.rejects(authenticated(creds(server.url(), providerCa.cert), vms(server.url())), /No LetzCloud server answered/);
	assert.equal(discovery.length, 2, 'default trust, then the Platform CA, then nothing more');
	assert.ok(discovery[1].agentOptions.ca);
	assert.deepEqual(server.received, []);
});
