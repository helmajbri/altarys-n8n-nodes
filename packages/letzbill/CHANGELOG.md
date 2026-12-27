# Changelog

All notable changes to `@altarys/n8n-nodes-letzbill` are listed here. Each release lists what was added, changed, and fixed, and what it means for compatibility.

## 0.2.1 (2026-12-27)

### Added

- A note in the **LetzBill Trigger** node: LetzBill must be able to reach n8n, and an n8n instance launched from the LetzCloud catalogue uses the LetzCloud Trigger instead.
- Documentation: which trigger to use [in an instance launched from the LetzCloud catalogue](docs/trigger.md#if-n8n-was-launched-from-the-letzcloud-catalogue), and what to check when [the trigger never fires](docs/troubleshooting.md#the-trigger-never-fires).

### Removed

- Documentation: `commission.recalculated` is no longer in the [event list](docs/trigger.md#events), because LetzBill no longer offers it.

### Compatibility

- The nodes work as in 0.2.0, and existing workflows keep working unchanged.

## 0.2.0 (2026-12-02)

### Added

- **Platform CA** in the **LetzBill API** credential: the certificate authority (CA) certificate for an API URL whose certificate comes from a private CA. The nodes trust it only for that address, and only when n8n's default trust doesn't verify the certificate. With the field set, the credential reads the API URL once without the key before each request, to check the certificate. See [Private certificate authority](docs/credentials.md#private-certificate-authority).
- Messages that say when the certificate of the API URL isn't publicly trusted, when it doesn't match **Platform CA**, and when **Platform CA** holds something other than a certificate.

### Changed

- The credential adds the key only to requests whose address it reads as the **API URL**, and **Platform CA** only to those that need it. Before, it added the key to any request made with it.
- n8n's **HTTP Request** node no longer gets the key from this credential at all, not even for the **API URL** itself. That node passes its address as `uri`, which the credential doesn't read, so it treats every such request as going elsewhere. Use the **LetzBill** and **LetzBill Trigger** nodes instead. See [Troubleshooting](docs/troubleshooting.md#the-http-request-node-gets-no-key).
- With **Platform CA** set, a request made with it follows no redirect, and the key is added only after the check without the key has run for that request.

### Compatibility

- With **Platform CA** empty, the nodes send the same requests to LetzBill as in 0.1.1, and existing credentials keep working unchanged. Needs n8n 2.47.7 or later.

## 0.1.1 (2026-11-17)

### Changed

- The installation steps no longer say that the package isn't on npm. Install it as described in [Installation](README.md#installation).

### Compatibility

- No changes to the nodes or the credential. Needs n8n 2.47.7 or later.

## 0.1.0 (2026-11-16)

### Added

- **LetzBill** node: customers, subscriptions, invoices, credit notes, payments, wallets, usage events, and webhook endpoints. n8n's AI agents can use it as a tool.
- **LetzBill Trigger** node: starts a workflow when LetzBill sends an event. It checks the signature and the time of each delivery, and ignores a repeated delivery.
- **LetzBill API** credential, tested by reading the list of LetzBill events.
- User documentation: getting started, credentials, operations reference, trigger, concepts, troubleshooting, and three example workflows.

### Compatibility

- Needs n8n 2.47.7 or later.
