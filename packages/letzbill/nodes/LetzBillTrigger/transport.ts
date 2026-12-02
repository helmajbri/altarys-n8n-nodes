import type {
	IDataObject,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IN8nHttpFullResponse,
	INode,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

import { isUntrustedChain, readPlatformCa } from '../LetzBill/shared/platformCa';
import { describeLetzBillRefusal, parseResponseBody } from '../LetzBill/shared/refusal';
import { assertHttpsBaseUrl } from '../LetzBill/shared/runtime';

export const CREDENTIAL_TYPE = 'letzBillApi';

/** The API URL's certificate chain ends at no CA this credential trusts. */
export function untrustedCertificate(node: INode, credentials: { baseUrl: string; platformCa?: string }): NodeOperationError {
	const address = String(credentials.baseUrl).trim().replace(/\/+$/, '');
	if (readPlatformCa(credentials.platformCa).status === 'ok') {
		return new NodeOperationError(
			node,
			`The certificate of ${address} is neither publicly trusted nor issued by the CA in Platform CA, so n8n didn't connect`,
			{ description: 'Check that Platform CA in the LetzBill credential holds the CA certificate for this address.' },
		);
	}
	return new NodeOperationError(node, `The certificate of ${address} isn't publicly trusted, so n8n didn't connect`, {
		description:
			"If the API URL uses a certificate from a private certificate authority (CA), paste that CA's certificate into Platform CA in the LetzBill credential.",
	});
}

export interface LetzBillAnswer {
	statusCode: number;
	body: unknown;
}

/** One authenticated call to LetzBill; refusals become readable node errors unless allowed. */
export async function letzBillRequest(
	this: IHookFunctions | ILoadOptionsFunctions,
	method: IHttpRequestMethods,
	url: string,
	options: { qs?: IDataObject; body?: IDataObject; allowStatus?: number[] } = {},
): Promise<LetzBillAnswer> {
	const credentials = await this.getCredentials<{ baseUrl: string; platformCa?: string }>(CREDENTIAL_TYPE);
	assertHttpsBaseUrl(credentials.baseUrl, this.getNode());
	const request: IHttpRequestOptions = {
		method,
		baseURL: credentials.baseUrl,
		url,
		qs: options.qs,
		body: options.body,
		json: true,
		headers: { Accept: 'application/json' },
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	};
	let response: IN8nHttpFullResponse;
	try {
		response = (await this.helpers.httpRequestWithAuthentication.call(
			this,
			CREDENTIAL_TYPE,
			request,
		)) as IN8nHttpFullResponse;
	} catch (error) {
		if (isUntrustedChain(error)) throw untrustedCertificate(this.getNode(), credentials);
		throw new NodeApiError(this.getNode(), error as JsonObject);
	}
	const body = parseResponseBody(response.body);
	const allowed = options.allowStatus ?? [];
	if (response.statusCode >= 400 && !allowed.includes(response.statusCode)) {
		const refusal = describeLetzBillRefusal(response.statusCode, body);
		const payload: JsonObject =
			body !== null && typeof body === 'object' && !Array.isArray(body)
				? (body as JsonObject)
				: { body: typeof body === 'string' ? body : '' };
		throw new NodeApiError(this.getNode(), payload, {
			message: refusal.message,
			description: refusal.description,
			httpCode: String(response.statusCode),
		});
	}
	return { statusCode: response.statusCode, body };
}

/** The `data` member of a LetzBill envelope, or undefined. */
export function dataOf(body: unknown): unknown {
	return body !== null && typeof body === 'object' && !Array.isArray(body)
		? (body as IDataObject).data
		: undefined;
}
