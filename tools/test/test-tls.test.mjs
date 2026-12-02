// The test certificates of tools/test-tls.mjs: a CA Node.js accepts, a server certificate that
// chains to it and names its hosts, and a request helper that trusts only what it is given.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { httpRequest, makeCa, parseCertificate, startServer } from '../test-tls.mjs';

test('the CA is a CA, and the server certificate chains to it and names its hosts', () => {
	const ca = makeCa('Tools Test CA');
	const server = ca.issueServer({ hosts: ['localhost'], ips: ['127.0.0.1'] });
	const caCert = parseCertificate(ca.cert);
	const leaf = parseCertificate(server.cert);
	assert.equal(caCert.ca, true);
	assert.equal(leaf.ca, false);
	assert.ok(leaf.checkIssued(caCert));
	assert.ok(leaf.verify(caCert.publicKey));
	assert.equal(leaf.checkHost('localhost'), 'localhost');
	assert.equal(leaf.checkIP('127.0.0.1'), '127.0.0.1');
	assert.equal(leaf.checkHost('example.com'), undefined);
});

test('a request reaches the server only when its CA issued the certificate', async (t) => {
	const ca = makeCa('Tools Test CA');
	const other = makeCa('Tools Other CA');
	const server = await startServer(ca.issueServer());
	t.after(server.close);
	assert.deepEqual(await httpRequest({ url: `${server.url()}/x`, agentOptions: { ca: ca.cert } }), { ok: true });
	await assert.rejects(httpRequest({ url: `${server.url()}/y` }), (e) => e.code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE');
	await assert.rejects(httpRequest({ url: `${server.url()}/z`, agentOptions: { ca: other.cert } }), (e) => e.code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE');
	assert.deepEqual(server.received.map((r) => r.url), ['/x']);
});
