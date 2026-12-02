// Phase 1 of 2, n8n with its default settings: a valid delivery makes one workflow item, a
// replayed, tampered, v1-only or stale one none; deactivating removes the subscription. Phase 1
// does NOT exercise the trigger's duplicate check (see the publish-again test); phase 2 does.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

import { driverClient, listEndpoints, n8nClient, sleep, waitFor } from '../lib/clients.mjs';
import { loadConfig } from '../lib/config.mjs';
import { buildTargets, triggerItems, triggerWorkflow, writeState } from '../lib/targets.mjs';

const config = loadConfig();
const n8n = n8nClient(config.n8n);
const driver = driverClient(config.driverUrl);
const state = { runId: config.runId, targets: {} };

for (const target of buildTargets(config)) {
	const ctx = { webhookId: randomUUID(), nodeId: randomUUID() };
	state.targets[target.name] = ctx;
	const ready = (step) => assert.ok(ctx[step], `an earlier step for ${target.name} failed`);
	const subscriptions = () => listEndpoints(target, ctx.webhookId);
	const executions = () => n8n.executions(ctx.workflowId);
	const deliver = (kind, eventId) =>
		driver.deliver({ realm: target.realm, urlContains: `/${ctx.webhookId}/`, kind, eventId, eventType: target.eventType });

	/** Publishes, waits for a subscription, then lets n8n settle and counts again. */
	async function activateAndCount() {
		await n8n.publish(ctx.workflowId);
		const seen = await waitFor(subscriptions, (l) => l.length > 0, { timeoutMs: config.timeoutMs });
		assert.ok(seen.length > 0, `no subscription within ${config.timeoutMs} ms of publishing`);
		await sleep(config.settleMs);
		return subscriptions();
	}

	const data = { baseUrl: target.url, apiKey: target.key, ...(config.platformCa && { platformCa: config.platformCa }) };

	test(`${target.name}: a credential holds the scoped key for this side`, async () => {
		const credential = await n8n.createCredential(`contract ${config.runId} ${target.name}`, target.credentialType, data);
		assert.ok(credential?.id, 'n8n returned no credential id');
		ctx.credential = { id: credential.id, name: credential.name };
	});

	// n8n trusts no CA of the run (run-docker.sh checks it), so every call below reaches the
	// servers only through Platform CA in the credential.
	test(`${target.name}: the credential test passes with the Platform CA`, async () => {
		ready('credential');
		const result = await n8n.testCredential(ctx.credential, target.credentialType, data);
		assert.equal(result?.status, 'OK', `credential test: ${JSON.stringify(result)}`);
	});

	/** Tests the credential with another Platform CA; returns the result and what reached the server. */
	async function testWithCa(platformCa) {
		const mark = await driver.mark();
		const result = await n8n.testCredential(ctx.credential, target.credentialType, { ...data, platformCa });
		await sleep(1000);
		const service = target.realm === 'letzbill' ? 'letzbill' : 'letzcloud';
		const reached = (await driver.requestsSince(mark)).filter((r) => r.realm.startsWith(service));
		return { result, reached };
	}

	test(`${target.name}: without the Platform CA the credential test fails and nothing reaches the server`, { skip: !config.platformCa && 'the servers have publicly trusted certificates' }, async (t) => {
		ready('credential');
		const { result, reached } = await testWithCa('');
		t.diagnostic(`${target.name} without Platform CA: ${JSON.stringify(result)}`);
		assert.equal(result?.status, 'Error', JSON.stringify(result));
		if (target.credentialType === 'letzCloudApi') assert.match(String(result.message), /isn't publicly trusted/);
		assert.deepEqual(reached, [], 'a request reached the server over a connection that failed verification');
	});

	test(`${target.name}: with a Platform CA that does not match the credential test fails and nothing reaches the server`, { skip: !config.otherCa && 'no second CA configured' }, async (t) => {
		ready('credential');
		const { result, reached } = await testWithCa(config.otherCa);
		t.diagnostic(`${target.name} with another CA: ${JSON.stringify(result)}`);
		assert.equal(result?.status, 'Error', JSON.stringify(result));
		assert.match(String(result.message), /neither publicly trusted nor issued by the CA in Platform CA/);
		assert.deepEqual(reached, [], 'a request reached the server over a connection that failed verification');
	});

	test(`${target.name}: a workflow with the trigger alone is created, with no subscription yet`, async () => {
		ready('credential');
		const created = await n8n.createWorkflow(triggerWorkflow(target, { runId: config.runId, ...ctx }));
		assert.ok(created?.id, 'n8n returned no workflow id');
		ctx.workflowId = created.id;
		assert.equal((await subscriptions()).length, 0);
	});

	test(`${target.name}: the first activation leaves exactly one subscription`, async () => {
		ready('workflowId');
		const after = await activateAndCount();
		assert.equal(after.length, 1, `subscriptions: ${JSON.stringify(after)}`);
		ctx.active = true;
	});

	// NOT evidence for the trigger's duplicate check: at n8n's defaults re-publishing an unchanged
	// workflow calls no trigger method (n8n@2.47.7 workflow-publication-applier.ts:204-224). It
	// only pins n8n's behaviour; phase 2 (start activation) is the evidence for AC-AUT-001.11a/b.
	test(`${target.name}: publishing again leaves exactly one subscription (n8n calls no trigger method; see phase 2)`, async () => {
		ready('active');
		await n8n.publish(ctx.workflowId);
		await sleep(config.settleMs);
		const after = await subscriptions();
		assert.equal(after.length, 1, `subscriptions: ${JSON.stringify(after)}`);
	});

	test(`${target.name}: a valid delivery makes exactly one workflow item`, async () => {
		ready('active');
		assert.equal((await executions()).length, 0, 'executions existed before the first delivery');
		const eventId = randomUUID();
		const started = Date.now();
		const sent = await deliver('valid', eventId);
		assert.equal(sent.status, 200, `n8n answered ${sent.status}: ${sent.text ?? sent.error}`);
		const list = await waitFor(executions, (l) => l.length > 0, { timeoutMs: config.timeoutMs });
		const latency = Date.now() - started;
		assert.equal(list.length, 1, `executions: ${list.length}`);
		const items = triggerItems(list[0]);
		assert.ok(items, `no trigger output in execution ${JSON.stringify(list[0]).slice(0, 800)}`);
		assert.equal(items.length, 1);
		assert.equal(items[0].json?.metadata?.event_id, eventId);
		// A zero below is evidence only if the settle window is well above what a real item took.
		assert.ok(latency * 2 <= config.settleMs, `item took ${latency} ms; settle window ${config.settleMs} ms is too short`);
		console.log(`# ${target.name}: valid delivery became an item in ${latency} ms`);
		ctx.validOk = true;
	});

	test(`${target.name}: a replayed delivery makes no workflow item`, async () => {
		ready('validOk');
		const sent = await deliver('replay');
		assert.equal(sent.status, 200, `n8n answered ${sent.status}: ${sent.text ?? sent.error}`);
		await sleep(config.settleMs);
		assert.equal((await executions()).length, 1);
	});

	// Tampered deliveries carry fresh event IDs: a repeated ID would be dropped as a duplicate
	// and hide a missing signature check.
	test(`${target.name}: a delivery with a tampered signature makes no workflow item`, async () => {
		ready('validOk');
		const sent = await deliver('tamper-signature', randomUUID());
		assert.equal(sent.status, 401, `n8n answered ${sent.status}: ${sent.text ?? sent.error}`);
		await sleep(config.settleMs);
		assert.equal((await executions()).length, 1);
	});

	test(`${target.name}: a delivery with a tampered body makes no workflow item`, async () => {
		ready('validOk');
		const sent = await deliver('tamper-body', randomUUID());
		assert.equal(sent.status, 401, `n8n answered ${sent.status}: ${sent.text ?? sent.error}`);
		await sleep(config.settleMs);
		assert.equal((await executions()).length, 1);
	});

	// Signature guide step 1: a delivery without v2 headers is refused even with a valid v1.
	test(`${target.name}: a delivery with only a valid v1 signature makes no workflow item`, async () => {
		ready('validOk');
		const sent = await deliver('v1-only', randomUUID());
		assert.equal(sent.status, 401, `n8n answered ${sent.status}: ${sent.text ?? sent.error}`);
		await sleep(config.settleMs);
		assert.equal((await executions()).length, 1);
	});

	// Signature guide step 3: a correctly signed delivery outside the tolerance is refused.
	test(`${target.name}: a delivery with a stale timestamp makes no workflow item`, async () => {
		ready('validOk');
		const sent = await deliver('stale-timestamp', randomUUID());
		assert.equal(sent.status, 401, `n8n answered ${sent.status}: ${sent.text ?? sent.error}`);
		await sleep(config.settleMs);
		assert.equal((await executions()).length, 1);
	});

	test(`${target.name}: deactivating removes the subscription`, async () => {
		ready('active');
		await n8n.unpublish(ctx.workflowId);
		const left = await waitFor(subscriptions, (l) => l.length === 0, { timeoutMs: config.timeoutMs });
		assert.equal(left.length, 0, `still subscribed ${config.timeoutMs} ms after deactivating: ${JSON.stringify(left)}`);
	});

	test(`${target.name}: activating after a deactivation leaves exactly one subscription`, async () => {
		ready('active');
		const after = await activateAndCount();
		assert.equal(after.length, 1, `subscriptions: ${JSON.stringify(after)}`);
		ctx.reactivated = true;
	});
}

test('phase 1 state is saved for phase 2', async () => {
	// The mark lets phase 2 prove the start activation ran: it waits for the triggers' own
	// subscription checks after this point instead of trusting a fixed delay.
	writeState(config.stateFile, state);
	state.mark = await driver.mark();
	writeState(config.stateFile, state);
});
