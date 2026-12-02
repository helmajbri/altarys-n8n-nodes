import { X509Certificate } from 'node:crypto';
import type { ICredentialDataDecryptedObject, IHttpRequestOptions } from 'n8n-workflow';

// The platform CA: a provider whose address presents a certificate from its own certificate
// authority declares that CA in the credential. Only the platform calls of these nodes trust it,
// and only after n8n's default trust has refused the certificate: Node.js replaces its default
// CAs when a request names `ca`, it does not add to them.

/** Node.js X509 codes for a chain that ends at no trusted CA. Others never use the declared CA. */
export const UNTRUSTED_CHAIN_CODES: ReadonlySet<string> = new Set([
	'UNABLE_TO_GET_ISSUER_CERT',
	'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
	'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
	'DEPTH_ZERO_SELF_SIGNED_CERT',
	'SELF_SIGNED_CERT_IN_CHAIN',
	'CERT_UNTRUSTED',
]);

/** True when the error, or an error it wraps, is a certificate chain that no trusted CA ends. */
export function isUntrustedChain(error: unknown): boolean {
	let current: unknown = error;
	for (let depth = 0; depth < 6 && current !== null && typeof current === 'object'; depth++) {
		const code = (current as { code?: unknown }).code;
		if (typeof code === 'string' && UNTRUSTED_CHAIN_CODES.has(code)) return true;
		current = (current as { cause?: unknown }).cause;
	}
	return false;
}

export type PlatformCaReading =
	| { status: 'none' }
	| { status: 'ok'; pem: string }
	| { status: 'privateKey' }
	| { status: 'notCertificate' };

const BLOCK = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g;

/**
 * Reads the credential's CA field: empty, one or more PEM certificates, or something to refuse.
 * Whitespace inside a block may be spaces or a literal \n (a PEM pasted on one line); each
 * certificate is re-wrapped and must parse as X.509. A block of any other type is refused, and
 * so is anything that holds a private key, which is never echoed.
 */
export function readPlatformCa(value: unknown): PlatformCaReading {
	const text = typeof value === 'string' ? value.trim() : '';
	if (text === '') return { status: 'none' };
	if (/PRIVATE KEY/i.test(text)) return { status: 'privateKey' };
	const certificates: string[] = [];
	for (const [, label, body] of text.matchAll(BLOCK)) {
		if (label !== 'CERTIFICATE') return { status: 'notCertificate' };
		const base64 = body.replace(/\\n/g, '').replace(/\s+/g, '');
		if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return { status: 'notCertificate' };
		const pem = `-----BEGIN CERTIFICATE-----\n${(base64.match(/.{1,64}/g) ?? []).join('\n')}\n-----END CERTIFICATE-----\n`;
		try {
			if (new X509Certificate(pem).raw.length === 0) return { status: 'notCertificate' };
		} catch {
			return { status: 'notCertificate' };
		}
		certificates.push(pem);
	}
	if (certificates.length === 0) return { status: 'notCertificate' };
	return { status: 'ok', pem: certificates.join('') };
}

export type PlatformTrust = 'default' | 'declared';

/**
 * Sends with n8n's default trust; only if that refuses the certificate chain, and a CA is
 * declared, sends once more trusting the declared CA alone. Any other outcome of the first
 * attempt, a success or another failure, is final.
 */
export async function withPlatformTrust<T>(
	send: (agentOptions?: { ca: string }) => Promise<T>,
	pem: string | undefined,
): Promise<{ value: T; trust: PlatformTrust }> {
	let refused: unknown;
	try {
		return { value: await send(), trust: 'default' };
	} catch (error) {
		refused = error;
	}
	if (pem === undefined || !isUntrustedChain(refused)) throw refused;
	return { value: await send({ ca: pem }), trust: 'declared' };
}

// The trust the check before a request settled on, for the request it precedes. n8n passes the
// same credentials object to preAuthentication and then to authenticate.
const settled = new WeakMap<object, PlatformTrust>();

export function rememberTrust(credentials: ICredentialDataDecryptedObject, trust: PlatformTrust): void {
	settled.set(credentials, trust);
}

export function settledTrust(credentials: ICredentialDataDecryptedObject): PlatformTrust | undefined {
	return settled.get(credentials);
}

/** True when the request goes to the origin of the credential's URL, as n8n resolves it. */
export function isPlatformRequest(baseUrl: unknown, request: IHttpRequestOptions): boolean {
	try {
		const platform = new URL(String(baseUrl ?? '').trim());
		const target = request.baseURL
			? new URL(request.url ?? '', request.baseURL)
			: new URL(request.url ?? '');
		return platform.protocol === 'https:' && target.origin === platform.origin;
	} catch {
		return false;
	}
}
