// Test support for the platform CA: certificate authorities and server certificates made at run
// time, an HTTPS server on 127.0.0.1 that records what reaches it, and a request helper that
// builds its TLS agent the way n8n does. No key or certificate is ever written to a file.
//
// Node.js has no API that issues certificates, so this file encodes the few X.509 structures it
// needs in DER (RFC 5280) and signs them with node:crypto. ECDSA P-256 with SHA-256.
import { generateKeyPairSync, randomBytes, sign, X509Certificate } from 'node:crypto';
import https from 'node:https';

function length(n) {
	if (n < 0x80) return Buffer.from([n]);
	if (n < 0x100) return Buffer.from([0x81, n]);
	return Buffer.from([0x82, n >> 8, n & 0xff]);
}
const tlv = (tag, ...parts) => {
	const body = Buffer.concat(parts);
	return Buffer.concat([Buffer.from([tag]), length(body.length), body]);
};
const sequence = (...parts) => tlv(0x30, ...parts);
const set = (...parts) => tlv(0x31, ...parts);
const octets = (...parts) => tlv(0x04, ...parts);
const bool = () => tlv(0x01, Buffer.from([0xff]));
const integer = (buf) => tlv(0x02, buf[0] & 0x80 ? Buffer.concat([Buffer.from([0]), buf]) : buf);
const utcTime = (date) => tlv(0x17, Buffer.from(`${date.toISOString().replace(/[-:T]/g, '').slice(2, 14)}Z`));
function oid(dotted) {
	const [a, b, ...rest] = dotted.split('.').map(Number);
	const bytes = [40 * a + b];
	for (const n of rest) {
		const chunk = [n & 0x7f];
		for (let v = n >>> 7; v > 0; v >>>= 7) chunk.unshift((v & 0x7f) | 0x80);
		bytes.push(...chunk);
	}
	return tlv(0x06, Buffer.from(bytes));
}
const name = (cn) => sequence(set(sequence(oid('2.5.4.3'), tlv(0x0c, Buffer.from(cn, 'utf8')))));
const ECDSA_SHA256 = sequence(oid('1.2.840.10045.4.3.2'));
const extension = (id, critical, value) => sequence(oid(id), ...(critical ? [bool()] : []), octets(value));

function toPem(der) {
	const body = der.toString('base64').match(/.{1,64}/g).join('\n');
	return `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----\n`;
}

function issue({ subject, issuer, publicKey, signingKey, isCa, keyId, issuerKeyId, hosts = [], ips = [], days = 2 }) {
	const now = Date.now();
	const extensions = [extension('2.5.29.14', false, octets(keyId))];
	if (issuerKeyId) extensions.push(extension('2.5.29.35', false, sequence(tlv(0x80, issuerKeyId))));
	if (isCa) {
		extensions.push(extension('2.5.29.19', true, sequence(bool())));
		extensions.push(extension('2.5.29.15', true, tlv(0x03, Buffer.from([0x01, 0x06]))));
	} else {
		extensions.push(extension('2.5.29.19', true, sequence()));
		extensions.push(extension('2.5.29.15', true, tlv(0x03, Buffer.from([0x07, 0x80]))));
		extensions.push(extension('2.5.29.37', false, sequence(oid('1.3.6.1.5.5.7.3.1'))));
		const names = [
			...hosts.map((h) => tlv(0x82, Buffer.from(h, 'ascii'))),
			...ips.map((ip) => tlv(0x87, Buffer.from(ip.split('.').map(Number)))),
		];
		extensions.push(extension('2.5.29.17', false, sequence(...names)));
	}
	const tbs = sequence(
		tlv(0xa0, integer(Buffer.from([2]))),
		integer(randomBytes(16)),
		ECDSA_SHA256,
		name(issuer),
		sequence(utcTime(new Date(now - 3600_000)), utcTime(new Date(now + days * 86400_000))),
		name(subject),
		publicKey.export({ type: 'spki', format: 'der' }),
		tlv(0xa3, sequence(...extensions)),
	);
	const signature = sign('sha256', tbs, signingKey);
	return toPem(sequence(tbs, ECDSA_SHA256, tlv(0x03, Buffer.from([0]), signature)));
}

/** A certificate authority whose key lives only in this process. */
export function makeCa(commonName) {
	const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
	const keyId = randomBytes(20);
	const cert = issue({ subject: commonName, issuer: commonName, publicKey, signingKey: privateKey, isCa: true, keyId });
	return {
		cert,
		/** A server certificate for `hosts` and `ips`, issued by this CA, with its key. */
		issueServer({ hosts = ['localhost'], ips = ['127.0.0.1'] } = {}) {
			const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
			const serverCert = issue({
				subject: hosts[0] ?? ips[0],
				issuer: commonName,
				publicKey: pair.publicKey,
				signingKey: privateKey,
				isCa: false,
				keyId: randomBytes(20),
				issuerKeyId: keyId,
				hosts,
				ips,
			});
			return { cert: serverCert, key: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) };
		},
	};
}

/** A private key in PEM, made at run time, for the tests that check such a key is refused. */
export function makePrivateKeyPem() {
	return generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' });
}

/** Parses a PEM certificate; throws if it is not one. */
export const parseCertificate = (pem) => new X509Certificate(pem);

/**
 * An HTTPS server on 127.0.0.1 with the given certificate. `received` lists every HTTP request
 * that reached it (a request the TLS handshake stopped never does); `handshakes` counts the TLS
 * sessions it completed.
 */
export async function startServer({ cert, key, chain = [], answer = () => ({ status: 200, body: { ok: true } }) }) {
	const received = [];
	let handshakes = 0;
	const server = https.createServer({ cert: [cert, ...chain].join(''), key }, (req, res) => {
		received.push({ method: req.method, url: req.url, authorization: req.headers.authorization });
		const { status, body, headers = {} } = answer(req);
		const text = JSON.stringify(body);
		res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text), ...headers });
		res.end(text);
	});
	server.on('secureConnection', () => {
		handshakes += 1;
	});
	server.on('tlsClientError', () => {});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address();
	return {
		received,
		handshakes: () => handshakes,
		url: (host = 'localhost') => `https://${host}:${port}`,
		close: () =>
			new Promise((resolve) => {
				server.closeAllConnections();
				server.close(resolve);
			}),
	};
}

/**
 * helpers.httpRequest as n8n 2.47.7 runs it, for what matters here: the target is
 * new URL(url, baseURL) (@n8n/backend-network http/axios/utils.ts buildTargetUrl), and each
 * request gets its own https.Agent built from the request's `agentOptions` (http/node-agents.ts
 * buildNodeAgents). Redirects are followed unless disableFollowRedirect is set, and each hop gets
 * an agent from the same `agentOptions`, whatever its origin (http/axios/utils.ts
 * getBeforeRedirectFn); the Authorization header is dropped on a hop to another origin. A
 * transport failure rejects with an error that carries Node's `code`, as axios's
 * AxiosError.from does. A status outside 2xx rejects unless ignoreHttpStatusErrors is set, as
 * axios's default validateStatus does.
 */
export async function httpRequest(options) {
	let target = new URL(options.url ?? '', options.baseURL);
	const headers = { ...(options.headers ?? {}) };
	for (let hop = 0; ; hop++) {
		const answer = await send(target, headers, options);
		const location = answer.headers.location;
		if (answer.statusCode >= 300 && answer.statusCode < 400 && location && !options.disableFollowRedirect && hop < 5) {
			const next = new URL(location, target);
			if (next.origin !== target.origin) delete headers.Authorization;
			target = next;
			continue;
		}
		const ok = answer.statusCode >= 200 && answer.statusCode < 300;
		if (!ok && !options.ignoreHttpStatusErrors) {
			throw Object.assign(new Error(`Request failed with status code ${answer.statusCode}`), { response: { status: answer.statusCode } });
		}
		return options.returnFullResponse ? answer : answer.body;
	}
}

async function send(target, headers, options) {
	const agent = new https.Agent({ ...(options.agentOptions ?? {}), keepAlive: false });
	try {
		return await new Promise((resolve, reject) => {
			const req = https.request(target, { method: options.method ?? 'GET', headers, agent }, (res) => {
				const chunks = [];
				res.on('data', (c) => chunks.push(c));
				res.on('end', () => {
					const text = Buffer.concat(chunks).toString('utf8');
					let body = text;
					try {
						body = JSON.parse(text);
					} catch {
						// a body that is not JSON stays text
					}
					resolve({ statusCode: res.statusCode, headers: res.headers, body });
				});
			});
			req.on('error', (error) => reject(Object.assign(new Error(error.message), { code: error.code, cause: error })));
			if (options.body !== undefined) req.write(JSON.stringify(options.body));
			req.end();
		});
	} finally {
		agent.destroy();
	}
}
