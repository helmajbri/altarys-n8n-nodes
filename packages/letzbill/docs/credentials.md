# LetzBill credentials

Use the **LetzBill API** credential to connect the **LetzBill** and **LetzBill Trigger** nodes to your LetzBill account.

This page is for cloud providers' staff. Customers of a cloud provider don't use LetzBill API keys: they use the LetzCloud package instead.

## Prerequisites

- Access to the LetzBill pages of your console, with the right to create API keys. If the **API keys** page says that you don't have access, ask your administrator.
- A self-hosted n8n instance with the `@altarys/n8n-nodes-letzbill` package installed.

## Supported authentication methods

- API key. The nodes send it as a bearer token in the `Authorization` header of each request.

## Credential fields

| Field | What to enter |
|---|---|
| **API URL** | The address of the LetzBill API, without `/api/v1`, for example `https://billing.example.com`. It must start with `https://`. |
| **API Key** | A LetzBill API key. It starts with `fb_`. |
| **Platform CA** | Optional. Leave it empty unless your LetzBill account contact gives you a certificate authority (CA) certificate for the API URL. See [Private certificate authority](#private-certificate-authority). |

## Create a LetzBill API key

1. In the console, open **Billing**.
2. In the sidebar, under **Developers**, select **API keys**.
3. Select **Create API key**.
4. In **Name**, enter a name that tells you where the key is used, such as `n8n billing workflows`.
5. Optional: in **Expires on**, pick the last day the key works. Without a date, the key doesn't expire.
6. Under **Permissions**, choose what the key may do. Either turn on **Full access**, or turn on the modes, such as **Read**, **Write**, **Create**, or **Delete**, for each resource your workflows use. The [permissions section](#choose-the-permissions) lists what each node needs.
7. Select **Create**.
8. Select **Copy key** and store the key in a safe place. Tick **I have copied and stored this key securely.** and select **Done**. The console shows the key only once.

## Find the API URL

The console shows the address of the LetzBill API on the **API keys** page, as **API address**.

1. In the console, open **Billing**.
2. In the sidebar, under **Developers**, select **API keys**.
3. Under **API address**, select **Copy API address**.
4. Paste the address into the **API URL** field of the credential. If it ends with `/api/v1`, leave that part out.

The address must start with `https://`, for example `https://billing.example.com`.

### If the address isn't published yet

Instead of the address, the page can show **API address not published**. LetzBill's own administrators publish the address, and until they do, the page has nothing to show. Meanwhile, ask your LetzBill account contact for the address, and enter it in **API URL** the same way.

## Add the credential in n8n

1. In a **LetzBill** or **LetzBill Trigger** node, select **Create new credential** in the credential field.
2. Enter the **API URL** and the **API Key**.
3. Save the credential. n8n tests it by reading the list of LetzBill webhook events, and shows **Connection tested successfully** when the key works.

The test needs the **Read** mode for webhooks. A key without it fails the test, but you can still save the credential and use it for the operations the key may run.

The credential refuses an **API URL** that starts with `http://`, before anything is sent, because the key travels with every request and could be read on the way.

## Private certificate authority

The LetzBill API can be served with a certificate from a private certificate authority (CA) instead of a publicly trusted one. n8n can't verify such an address and doesn't connect to it. Your LetzBill account contact then gives you the CA certificate, and you add it to the credential:

1. Open the credential.
2. In **Platform CA**, paste the CA certificate as text, from `-----BEGIN CERTIFICATE-----` to `-----END CERTIFICATE-----`. If you get more than one certificate, paste them one after the other, up to 8 certificates and 64 KB in all.
3. Save the credential. n8n tests it as described in [Add the credential in n8n](#add-the-credential-in-n8n).

How the nodes use it:

- With **Platform CA** set, the credential first reads the **API URL** without the key. It checks the certificate against the certificate authorities that n8n trusts by default, and only when no trusted CA issued it, against **Platform CA**. An address with a publicly trusted certificate keeps working when the field holds a CA.
- The key then goes only with requests that use the trust that worked.
- The nodes trust **Platform CA** only for requests to the **API URL** of this credential. The rest of n8n, and every other credential and workflow, don't trust it.
- A CA certificate is public, so the field isn't hidden. The credential refuses a private key, and its message doesn't show the key.

With the field empty, the credential sends nothing before its requests, as in earlier versions.

## Choose the permissions

Give a key only the permissions your workflows need.

- **LetzBill node:** each operation needs the permission for its resource and action. For example, **Get many invoices** needs **Read** for invoices, and **Send invoice** needs **Send** for invoices. When a key lacks a permission, the node names it in its message. See [Troubleshooting](troubleshooting.md#the-api-key-may-not-do-this).
- **LetzBill Trigger node:** the **Read**, **Write**, and **Delete** modes for webhooks. The trigger uses them to register its webhook endpoint when you publish the workflow and to remove it when you unpublish it.

## Replace a key

Replace a key before it expires, or at once if it might have been seen by someone else.

1. On the **API keys** page, open the actions of the key and select **Rotate**. During the **Grace period (hours)** that you set, both the old and the new key work.
2. Copy the new key, then open the credential in n8n and paste it into **API Key**.
3. Save the credential.

To stop a key at once, select **Revoke** in its actions. Every workflow that uses it stops working until you give its credential a new key.

## Related resources

- [Getting started](getting-started.md)
- [LetzBill Trigger](trigger.md): how deliveries are signed and checked
- [n8n credentials documentation](https://docs.n8n.io/credentials/)
