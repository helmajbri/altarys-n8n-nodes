# Troubleshooting the LetzCloud nodes

This page lists every message the LetzCloud nodes show, what causes it, and how to fix it.

Messages about one item end with `[Item <n>]`, the position of the item in the node's input, counted from 0. Values in angle brackets, such as `<status>`, stand for the value in your message.

## Credential and connection messages

### The address doesn't start with HTTPS

`The LetzCloud URL must start with 'https://'. The API key was not sent: over plain 'http://' it could be read and reused.`

`The LetzCloud credential's URL must start with 'https://'`

**Cause:** the **LetzCloud URL** of the credential starts with `http://` or has no scheme. The nodes never send the key over an unencrypted connection.

**Fix:** open the credential and enter the `https://` address of your LetzCloud console.

### Nothing answers at the address

`No LetzCloud server answered at <address>. Check the LetzCloud URL: it is the address of your cloud console (for example https://cloud.example.com). The API key was not sent.`

**Cause:** n8n couldn't reach the address, or the address doesn't belong to LetzCloud. The key wasn't sent.

**Fix:** check the **LetzCloud URL**: it's the address you open your LetzCloud console at, without `/api/v1`. Check that your n8n server can reach it, for example through your firewall.

### The address's certificate isn't publicly trusted

`The certificate of <address> isn't publicly trusted, so n8n didn't connect. If your cloud provider issues it from its own certificate authority (CA), paste the provider's CA certificate into Platform CA in this credential. The API key was not sent.`

**Cause:** no certificate authority (CA) that n8n trusts issued the certificate of the address, and **Platform CA** in the credential is empty. The key wasn't sent.

**Fix:** ask your cloud provider whether its LetzCloud address uses a certificate from its own CA. If it does, paste that CA certificate into **Platform CA**. See [Private certificate authority](credentials.md#private-certificate-authority). If it doesn't, check the **LetzCloud URL**, and check that nothing between n8n and LetzCloud, such as a proxy, presents another certificate.

### The certificate doesn't match the certificate authority in the credential

`The certificate of <address> is neither publicly trusted nor issued by the CA in Platform CA, so n8n didn't connect. Check that Platform CA holds your cloud provider's CA certificate for this address. The API key was not sent.`

**Cause:** the certificate of the address isn't publicly trusted, and the CA in **Platform CA** didn't issue it either. For example, the field holds the CA of another provider, a CA that your provider replaced, or the address's own certificate instead of the CA that issued it. The key wasn't sent.

**Fix:** ask your cloud provider for the current CA certificate of its LetzCloud address, and paste it into **Platform CA**.

### The certificate authority field is too long

`The Platform CA field is too long. It takes at most 8 certificates and 64 KB: paste only your cloud provider's CA certificates. The API key was not sent.`

**Cause:** **Platform CA** holds more than 8 certificates, or more than 64 KB of text. The credential refuses it before reading it. The key wasn't sent.

**Fix:** keep only the CA certificates your cloud provider gave you for its LetzCloud address.

### The certificate authority field holds a private key

`The Platform CA field holds a private key. Remove it: the field takes only your cloud provider's CA certificate, which is public. The API key was not sent.`

**Cause:** the text in **Platform CA** contains a private key. The credential doesn't use it, and the message doesn't show it. The key wasn't sent.

**Fix:** remove the private key from **Platform CA** and keep only the CA certificate. Tell whoever gave you the private key that it was shared.

### The certificate authority field isn't a certificate

`The Platform CA field doesn't hold a PEM certificate. Paste the CA certificate from -----BEGIN CERTIFICATE----- to -----END CERTIFICATE-----, or leave the field empty. The API key was not sent.`

**Cause:** **Platform CA** holds text that isn't a certificate, such as a public key, or a certificate that was cut off while copying.

**Fix:** paste the whole CA certificate, including the `-----BEGIN CERTIFICATE-----` and `-----END CERTIFICATE-----` lines, or empty the field.

### The address answers, but isn't LetzCloud

`<address> answered, but not as a LetzCloud server. Check the LetzCloud URL. The API key was not sent.`

**Cause:** a server answered at the address, but not as LetzCloud, for example a web page in front of it. The key wasn't sent.

**Fix:** enter the address you open your LetzCloud console at.

### LetzCloud didn't accept the key

`LetzCloud did not accept the API key. Check that it is a LetzCloud service-account key (it starts with bff_sa_) and that it has not been revoked.`

`LetzCloud did not accept the API key`

**Cause:** the key is wrong, was revoked or disabled, or has expired. Only service-account keys work; they start with `bff_sa_`.

**Fix:** paste a valid service-account key into **API Key**. See [Credentials](credentials.md).

### The key can't list instances

`LetzCloud accepted the API key, but the key may not list instances (the 'vm:read' permission). It can still be used for the operations it has permissions for.`

**Cause:** the credential test lists one instance, which needs `vm:read`, and the key doesn't have it.

**Fix:** you can save the credential anyway and use it for the operations the key may run. To pass the test, add `vm:read` to the key's scopes.

### The API key may not do this

`The LetzCloud API key may not do this`

**Cause:** the key lacks the permission this operation needs. When LetzCloud names the permission, the message says which one, for example `vm:read`.

**Fix:** add the permission to the key's **Scopes**, or use a key that has it. See [Choose the permissions](credentials.md#choose-the-permissions).

## Key type messages

### A customer key can't use the operation

`A customer key cannot use this operation`

**Cause:** a customer key can read and manage its instances, read its invoices, usage, and wallet, and manage its webhooks. LetzCloud refuses every other operation for a customer key.

**Fix:** use a provider key for this operation.

### The operation needs a provider key

`Only a provider key can use this operation`

**Cause:** the operation changes something that belongs to the whole provider organization.

**Fix:** use a key issued to the provider organization, not to one of its customers.

### The operation needs a customer key

`Only a customer key can use this operation`

**Cause:** the operation reads or changes what belongs to one customer, such as **Get usage**. A provider key isn't tied to a customer.

**Fix:** use a key issued to that customer. Customers create one under **Configuration** > **API tokens**, as described in [Customer keys](credentials.md#customer-keys).

### The HTTP Request node gets no key

With the LetzCloud credential, n8n's **HTTP Request** node sends its requests without the key, so LetzCloud refuses them as unauthenticated.

**Cause:** since version 0.2.0, the credential adds the key only to requests whose address it reads as the **LetzCloud URL**. The HTTP Request node passes its address in a form the credential doesn't read (`uri`), so the credential treats each of its requests as going to another address, the **LetzCloud URL** included.

**Fix:** use the **LetzCloud** and **LetzCloud Trigger** nodes, which cover the operations of this package.

## Plan and account messages

### Your plan doesn't include the feature

`Your LetzCloud plan does not include this feature`

**Cause:** the operation uses a feature your plan doesn't include. The message names the feature and your current plan.

**Fix:** upgrade the plan with your cloud provider, or ask the owner of your account to.

### You reached a plan limit

`Your LetzCloud plan limit is reached`

**Cause:** your plan allows no more of what the operation creates.

**Fix:** remove resources you no longer use, or upgrade the plan with your cloud provider.

### LetzCloud couldn't read your plan

`LetzCloud could not read your plan just now`

**Cause:** LetzCloud couldn't check your plan at that moment. Nothing was changed.

**Fix:** retry in a few minutes. Turn on **Retry On Fail** in the node's settings to retry on its own. If the message persists, contact your cloud provider.

### Your account is restricted

`The LetzCloud account is restricted`

**Cause:** your account can't use this operation in its current state, for example while a payment is overdue.

**Fix:** contact your cloud provider.

### Your account isn't verified yet

`The LetzCloud account must be verified first`

**Cause:** the operation needs a verified account.

**Fix:** complete the verification in the LetzCloud console.

### Billing isn't set up yet

`Billing is not set up for this LetzCloud account yet`

**Cause:** the account's billing isn't ready, so LetzCloud can't run operations that cost money or read billing data.

**Fix:** ask your cloud provider to finish setting up billing for the account.

## Request messages

### No record has that ID

`LetzCloud found no record with that ID`

**Cause:** no record has this ID, or it belongs to another organization or customer than the key.

**Fix:** check the ID, for example by reading it from a **Get Many** operation.

### The current state doesn't allow the operation

`LetzCloud refused the request in the current state`

**Cause:** the resource isn't in a state that allows the operation, for example stopping an instance that's already stopped.

**Fix:** read the resource again, and run the operation once its state allows it.

### LetzCloud rejected the input

`LetzCloud rejected the input`

**Cause:** one or more fields are missing or have a value LetzCloud doesn't accept. The message names each field and the reason.

**Fix:** correct the fields the message names. The [operations reference](operations.md) lists the fields of each operation.

### Another answer from LetzCloud

`LetzCloud answered with status <status>`

**Cause:** LetzCloud answered with an error the node doesn't recognize, or was unavailable for a moment.

**Fix:** run the node again later, or turn on **Retry On Fail**. If the message persists, contact your cloud provider with the time of the execution.

### An ID isn't a LetzCloud ID

`'<parameter>' must be a LetzCloud ID (a UUID)`

`'VM ID' must be a LetzCloud ID (a UUID)`

**Cause:** the ID field doesn't hold a LetzCloud ID. LetzCloud IDs look like `3f2b8c1e-5d4a-4f6b-9c2d-1a2b3c4d5e6f`.

**Fix:** map the `id` field of an earlier LetzCloud node, such as **Get many instances**.

### An ID has a slash or is empty

`'<parameter>' must be an ID, not empty, '.', '..' or a path`

**Cause:** the ID is empty, is `.` or `..`, or contains a slash or a backslash.

**Fix:** use the ID exactly as LetzCloud shows it.

### A list repeats a page

`LetzCloud returned page <page> with the same items as page <previous>`

**Cause:** with **Return All** on, LetzCloud sent the same page twice, so reading on wouldn't end.

**Fix:** turn off **Return All** and set **Limit**, or narrow the **Filters**.

### A list is too long

`LetzCloud still had full pages after <pages> pages`

**Cause:** with **Return All** on, the list still had more pages after 10,000 pages.

**Fix:** turn off **Return All** and set **Limit**, or narrow the **Filters**.

## Wait messages

These messages come from **Wait for instance state** and **Wait until kubernetes cluster is running**.

### The wait ran out of time

`Still not ready after <seconds> seconds: <detail>`

**Cause:** the resource didn't reach the state in **Time Limit (Seconds)**. The detail says what the last read found, for example `the instance is Starting` or `the create job is still running`.

**Fix:** raise **Time Limit (Seconds)**, or check the resource in the LetzCloud console.

### The execution has waited long enough

`This execution has already waited <seconds> seconds over its items`

**Cause:** one execution waits at most 7,200 seconds over all its items, and that time is used up.

**Fix:** send fewer items to one wait, or wait for them in separate executions.

### The instance won't reach the state

`The instance is <state>, so it will not become <target>`

**Cause:** the instance is in a state it can't leave on its own, such as `Error`, `Destroyed`, or `Expunging`.

**Fix:** check the instance in the LetzCloud console.

### The state to wait for isn't valid

`'State' must be Running or Stopped`

**Cause:** **State** holds another value, for example from an expression.

**Fix:** set **State** to **Running** or **Stopped**.

### The job ID is missing or not valid

`'Job ID' must be the job_id a Create answered with`

**Cause:** **Job ID** is empty or isn't a job ID.

**Fix:** map the `job_id` field of the **Create kubernetes cluster** output into **Job ID**.

### The create job didn't succeed

`The create job <outcome>`

**Cause:** the job that creates the cluster failed or was cancelled. The message includes the reason LetzCloud gave.

**Fix:** check the cluster's settings and your plan, then create the cluster again.

### The create job doesn't name the cluster

`The create job finished but does not name the cluster it made`

**Cause:** the job finished, but its result has no cluster ID, so the wait can't tell which cluster to follow.

**Fix:** find the new cluster with **Get many kubernetes clusters**, then use **Get kubernetes cluster** on its ID.

### LetzCloud answered with another cluster

`LetzCloud answered with another cluster than '<id>'`

**Cause:** the cluster LetzCloud returned isn't the one the job created. The wait stops, so it never reports another cluster as ready.

**Fix:** check the cluster in the LetzCloud console, and run the workflow again.

### The cluster won't become Running

`The cluster is <state>, so it will not become Running`

**Cause:** the cluster is in the `Error`, `Destroying`, or `Destroyed` state.

**Fix:** check the cluster in the LetzCloud console.

## Trigger messages

### The trigger never fires

The workflow shows no message and no execution, although the event happened.

**Cause:** the workflow isn't active, or LetzCloud can't reach your n8n instance.

**Fix:** check these points in order:

1. The workflow is published, so it's active. The trigger receives events only while it's published, or while you test it with **Listen for test event**.
2. **Subscribe As** and **Event Names or IDs** cover the event you expect.
3. If n8n was launched from the LetzCloud catalogue, the provider had set **Addresses events are sent from** under **Settings** > **Application launches** in the console before that instance was launched. The setting applies only to instances launched after that: set the address, then launch a new instance. Customers ask their cloud provider.
4. If you installed n8n yourself, LetzCloud can reach its **Production URL**. See [What your n8n instance needs](trigger.md#what-your-n8n-instance-needs).
5. For an instance event, the change happened at least one minute after you published the trigger, and lasted longer than about 30 seconds. See [When instance events are sent](trigger.md#when-instance-events-are-sent).
6. n8n's log has no dropped delivery. See [A delivery was dropped](#a-delivery-was-dropped).

### n8n's webhook URL isn't HTTPS

`LetzCloud only delivers to 'https://' webhook URLs`

**Cause:** the workflow's webhook URL starts with `http://`. LetzCloud sends events only to `https://` addresses.

**Fix:** serve n8n over HTTPS. Behind a reverse proxy, set `N8N_WEBHOOK_URL` to the public `https://` address of n8n. See [What your n8n instance needs](trigger.md#what-your-n8n-instance-needs).

### Some events aren't offered for the key

`LetzCloud does not send some of the chosen events`

**Cause:** the message names events your key can't subscribe to, for example a customer event with **Subscribe As** set to **Provider**.

**Fix:** choose the events again from the list in **Event Names or IDs**, which shows only the events your key may choose.

### Too many webhook endpoints

`LetzCloud lists more than <count> webhook endpoints`

**Cause:** the trigger looks for its own endpoint among all of your account's webhook endpoints, and there are more than it reads.

**Fix:** remove webhook endpoints that are no longer used, then publish the workflow again.

### The webhook was registered without a secret

`LetzCloud registered the webhook without returning its signing secret`

**Cause:** when you published the workflow, LetzCloud didn't return the secret that signs deliveries. The trigger can't check deliveries without it, so it removed the endpoint again.

**Fix:** publish the workflow again. If the message repeats, contact your cloud provider.

### A delivery was dropped

`LetzCloud Trigger dropped a delivery: <reason>`

This message is in n8n's log, not in an execution: a dropped delivery starts no execution. The reason is one of these:

| Reason | Cause | Fix |
|---|---|---|
| `no_secret` | The trigger has no signing secret, for example after the workflow was copied. | Unpublish the workflow and publish it again. |
| `bad_tolerance` | **Timestamp Tolerance (Seconds)** isn't a number from 1 to 900. | Set a value from 1 to 900. |
| `missing_parameters` | The delivery has no signature or no time. It didn't come from LetzCloud. | No action needed. |
| `bad_timestamp` | The time in the delivery isn't valid. | No action needed if you didn't send it. |
| `timestamp_outside_tolerance` | The delivery is older or newer than the tolerance allows. | Check that your n8n server's clock is right, or raise the tolerance. |
| `signature_mismatch` | The signature doesn't match: the delivery was changed, wasn't sent by LetzCloud, or was signed with an old secret. | If real events are dropped, unpublish the workflow and publish it again. |

## Related pages

- [Credentials](credentials.md)
- [Concepts](concepts.md)
- [LetzCloud Trigger](trigger.md)
