# LetzBill Trigger node

Use the **LetzBill Trigger** node to start a workflow when LetzBill sends an event, such as a paid invoice or a failed payment.

This page is for cloud providers' staff. It explains how the trigger subscribes to events, what your n8n instance needs, how deliveries are checked, and which events you can choose.

LetzBill must be able to reach your n8n instance. If yours was launched from the LetzCloud catalogue, use the [LetzCloud Trigger](https://github.com/helmajbri/altarys-n8n-nodes/blob/main/packages/letzcloud/docs/trigger.md) instead: see [If n8n was launched from the LetzCloud catalogue](#if-n8n-was-launched-from-the-letzcloud-catalogue).

## Set up the trigger

1. Add the **LetzBill Trigger** node to a new workflow and select your **LetzBill API** credential. The key needs the **Read**, **Write**, and **Delete** modes for webhooks. See [Credentials](credentials.md).
2. In **Event Names or IDs**, choose one or more events. n8n loads the list from your LetzBill account.
3. Add the nodes that should run for each event.
4. Publish the workflow.

When you publish the workflow, the trigger registers a webhook endpoint in LetzBill for the events you chose, at the workflow's production webhook URL. LetzBill then sends each of those events to n8n, and each delivery starts one execution.

When you unpublish the workflow, the trigger removes the endpoint, and LetzBill stops sending events to it. Publishing again doesn't add a second endpoint: the trigger reuses its endpoint, or replaces it when you changed the events.

## What your n8n instance needs

LetzBill must be able to reach your n8n instance at the workflow's production webhook URL. n8n shows it under **Production URL** in the trigger's **Webhook URLs**.

If your self-hosted n8n runs behind a reverse proxy, set the `N8N_WEBHOOK_URL` environment variable to the public address of n8n. The webhook URLs n8n gives LetzBill then point at that address. `WEBHOOK_URL` is the older, deprecated name of the same variable.

### If n8n was launched from the LetzCloud catalogue

LetzBill can't reach an n8n instance launched from the LetzCloud catalogue, so the **LetzBill Trigger** never fires there, even though you can publish the workflow. Use the **LetzCloud Trigger** of the `@altarys/n8n-nodes-letzcloud` package instead:

1. Set **Subscribe As** to **Provider**, with a provider key.
2. Choose `invoice.finalized`, `invoice.payment_failed`, or both. They cover the invoices of all your customers.

The LetzCloud Trigger doesn't offer the other events on this page. Its own page says what the instance needs to receive events: see [LetzCloud Trigger](https://github.com/helmajbri/altarys-n8n-nodes/blob/main/packages/letzcloud/docs/trigger.md).

## Test the trigger before you publish

1. Open the **LetzBill Trigger** node and select **Listen for test event**.
2. n8n registers a temporary webhook endpoint in LetzBill, at the trigger's **Test URL**, and waits up to two minutes for one event.
3. Cause one of the events you chose in LetzBill, for example finalize a draft invoice of a test customer.
4. The event runs the workflow once, so you can check the output of each node. n8n then removes the temporary endpoint.

The **Webhook Endpoint** resource of the **LetzBill** node has a **Send Test** operation, but LetzBill doesn't send a test event yet. Use a real event on test data instead.

## How deliveries are checked

Each delivery is signed with a secret that only LetzBill and this trigger know. The trigger receives the secret when it registers the endpoint, and keeps it in the workflow.

Before a delivery starts the workflow, the trigger checks that:

- the signature matches the delivery, so the content wasn't changed and the sender knows the secret, and
- the time in the delivery is within **Timestamp Tolerance (Seconds)** of the clock of your n8n instance. The default is 300 seconds.

A delivery that fails either check starts no workflow. n8n's log records why, as described in [Troubleshooting](troubleshooting.md#a-delivery-was-dropped).

Anyone who can read the workflow can also read its signing secret. Limit who can open the workflow. To get a new secret, unpublish the workflow and publish it again: the trigger then registers a new endpoint with a new secret.

## Why a repeated delivery is ignored

LetzBill delivers each event at least once, so the same event can arrive twice, for example when LetzBill retries after a network error. The trigger remembers up to 1,000 events it accepted during the timestamp tolerance. It ignores a repeat of one of them: it answers LetzBill, but starts no execution.

A repeat that arrives later than the tolerance, or two copies that arrive at the same moment, can still start a second execution. Where a duplicate would matter, check `metadata.event_id` in your workflow, for example against the IDs your workflow already handled.

## What the trigger outputs

Each delivery becomes one item: the event exactly as LetzBill sent it, with these fields:

| Field | Content |
|---|---|
| `webhook_type` | The event, such as `invoice.paid`. |
| `object_type` | The kind of object the event is about, such as `invoice`. |
| `invoice`, or the field named by `object_type` | The object itself. For example, `{{ $json.invoice.id }}` reads its ID in an expression. |
| `metadata.event_id` | The ID of the event. A retry of the same event has the same ID. |
| `metadata.timestamp` | When LetzBill built the event. |

## Trigger parameters and events

The parameters of the trigger and the events you can choose. The event list is the one LetzBill offered when this version of the package was released. The list in the node is always your account's own.

<!-- BEGIN GENERATED: trigger reference -->
<!-- Generated by tools/generate-docs.mjs from the built trigger and openapi/event-types.json. -->
<!-- vale off -->

### LetzBill Trigger parameters

| Parameter | Type | Required | Details |
|---|---|---|---|
| Event Names or IDs | Options | Yes | Choose from the list, or specify IDs using an [expression](https://docs.n8n.io/code/expressions/). n8n loads the list from your account. |
| Timestamp Tolerance (Seconds) | Number | No | How far the signed delivery time may be from the clock of this n8n instance before the delivery is dropped, from 1 to 900. Default: `300`. |

### Events

| Event | When it is sent |
|---|---|
| `invoice.created` | An invoice was created. |
| `invoice.finalized` | An invoice was finalized. |
| `invoice.paid` | An invoice became paid. |
| `invoice.voided` | An invoice was voided. |
| `invoice.overdue` | An invoice is past its due date and unpaid. |
| `invoice.payment_failed` | A payment attempt on an invoice was refused. |
| `invoice.dispute_lost` | The customer disputed a payment on an invoice with their bank or card issuer, and the dispute was lost. |
| `credit_note.refunded` | A credit note was refunded. |
| `credit_note.voided` | A credit note was voided. |
| `subscription.created` | A subscription was created. |
| `subscription.started` | A subscription became active. |
| `subscription.terminated` | A subscription was terminated. |
| `subscription.plan_changed` | A subscription changed plan. |
| `subscription.paused` | A subscription was paused. |
| `subscription.resumed` | A paused subscription was resumed. |
| `payment.succeeded` | A payment succeeded. |
| `payment.unapplied` | A payment was received but couldn't be matched to an invoice. |
| `payment.unapplied_resolved` | A received payment that couldn't be matched to an invoice was matched or settled. |
| `payment.permanently_failed` | A payment failed, and LetzBill has no retries left for it. |
| `mandate.active` | A customer's payment mandate, such as a direct debit authorization, became active, so payments can be collected. |
| `commitment.true_up_generated` | An invoice was created for the part of a committed amount that the customer didn't use. |
| `commitment.at_risk` | A customer is unlikely to reach the amount their subscription commits them to. |
| `entitlement.updated` | A feature limit or allowance of a subscription changed. |
| `entitlement.override_created` | A feature limit or allowance was changed for one subscription only. |
| `connector.sync.completed` | An e-invoicing connection finished sending or receiving a document. |
| `connector.sync.failed` | An e-invoicing connection couldn't send or receive a document. |
| `payout.fully_approved` | A payout to a partner was approved. |
| `payout.processing` | A payout to a partner started. |
| `payout.paid` | A payout to a partner was paid. |
| `payout.in_transit` | A payout to a partner is on its way to the bank. |
| `payout.failed` | A payout to a partner failed. |
| `payout.rejected` | A payout to a partner was rejected. |
| `payout.cancelled` | A payout to a partner was cancelled. |
| `wallet.transaction.created` | A wallet transaction was recorded. |
| `wallet.balance.low` | A wallet balance fell below its low-balance threshold. |
| `wallet.balance.depleted` | A wallet balance reached zero. |
| `wallet.expired` | A wallet expired. |
| `wallet.recurring_refill.executed` | A wallet was topped up by its recurring top-up. |
| `wallet.recurring_refill.failed` | The recurring top-up of a wallet failed. |
| `usage_alert.triggered` | A customer's usage reached the threshold of a usage alert. |
| `nexus.threshold_approaching` | Sales in a tax region are close to the amount from which you must register for sales tax there. |
| `nexus.threshold_exceeded` | Sales in a tax region passed the amount from which you must register for sales tax there. |
| `nexus.registration_required` | You must register for tax in a region. |
| `customer.vat_validated` | A customer's VAT number was checked and is valid. |
| `customer.vat_invalidated` | A customer's VAT number that was valid is no longer valid. |
| `customer.vat_unavailable` | A customer's VAT number couldn't be checked, even after retries. |
| `organization.lifecycle.trial_started` | Your organization started its trial of LetzBill. |
| `organization.lifecycle.activated` | Your organization's LetzBill account became active. |
| `organization.lifecycle.past_due` | A payment for your organization's LetzBill account is overdue. |
| `organization.lifecycle.payment_recovered` | The overdue payment for your organization's LetzBill account was paid. |
| `organization.lifecycle.suspended` | Your organization's LetzBill account was suspended. |
| `organization.lifecycle.reinstated` | Your organization's suspended LetzBill account was reinstated. |
| `organization.lifecycle.deactivation_requested` | Someone asked to deactivate your organization's LetzBill account. |
| `organization.lifecycle.deactivation_cancelled` | The request to deactivate your organization's LetzBill account was cancelled. |
| `organization.lifecycle.deactivated` | Your organization's LetzBill account was deactivated. |
| `organization.lifecycle.reactivated` | Your organization's deactivated LetzBill account was reactivated. |
| `organization.lifecycle.pending_deletion` | Your organization's LetzBill account is going to be deleted. |
| `organization.lifecycle.deleted` | Your organization's LetzBill account was deleted. |
| `saas.subscription.upgraded` | Your organization's own LetzBill plan was upgraded. |
| `saas.subscription.downgraded` | Your organization's own LetzBill plan was downgraded. |
| `saas.subscription.canceled` | Your organization's own LetzBill plan was canceled. |
| `saas.subscription.reactivated` | Your organization's own LetzBill plan was reactivated. |
| `dunning.started` | LetzBill started sending payment reminders for an unpaid invoice. |
| `dunning.payment_retry_scheduled` | LetzBill scheduled another attempt to collect an unpaid invoice. |
| `dunning.payment_retry_succeeded` | A new attempt to collect an unpaid invoice succeeded. |
| `dunning.payment_retry_failed` | A new attempt to collect an unpaid invoice failed. |
| `dunning.exhausted` | LetzBill made every planned attempt to collect an unpaid invoice, without success. |
| `dunning.threshold_warning` | A subscription has been unpaid long enough to reach a warning step of its payment reminders. |
| `dunning.subscription_suspended` | A subscription was suspended because its invoices stayed unpaid. |
| `dunning.subscription_reactivated` | A subscription suspended for unpaid invoices was reactivated. |
| `partner.suspended` | A reseller partner was suspended. |
| `partner.terminated` | The agreement with a reseller partner ended. |
| `partner.reactivated` | A suspended reseller partner was reactivated. |
| `partner.activated` | A reseller partner was activated. |
| `partner.customer_attributed` | A customer was linked to a reseller partner. |
| `partner.white_label_updated` | A reseller partner's own branding settings were changed. |
| `partner_customer.reassigned` | A customer was moved to another reseller partner. |
| `partner_customer.unassigned` | A customer was unlinked from its reseller partner. |
| `settlement.approved` | A settlement of amounts owed to a reseller partner was approved. |
| `settlement.cancelled` | A settlement of amounts owed to a reseller partner was cancelled. |
| `settlement.paid` | A settlement of amounts owed to a reseller partner was paid. |
| `commission.cancelled` | A reseller partner's commission was cancelled. |

<!-- vale on -->
<!-- END GENERATED: trigger reference -->
