# Changelog

All notable changes to `@altarys/n8n-nodes-letzcloud` are listed here. Each release lists what was added, changed, and fixed, and what it means for compatibility.

## 0.2.1 (2026-12-27)

### Added

- Documentation: `invoice.finalized` and `invoice.payment_failed` are now in the list of [events for a provider key](docs/trigger.md#events-for-a-provider-key). A provider receives them for all its customers.
- Documentation: what an n8n instance launched from the LetzCloud catalogue needs to receive events, and what to check when [the trigger never fires](docs/troubleshooting.md#the-trigger-never-fires).
- Documentation: [when instance events are sent](docs/trigger.md#when-instance-events-are-sent), and how long to wait before you test one.

### Changed

- In the **LetzCloud Trigger**, the description of **Subscribe As** > **Provider** says that it includes the invoices of all the provider's customers.

### Compatibility

- The node works as in 0.2.0: it already loaded the event list from your account. The invoice events appear for a provider key when your LetzCloud offers them.

## 0.2.0 (2026-12-02)

### Added

- **Platform CA** in the **LetzCloud API** credential: the certificate authority (CA) certificate for a LetzCloud address whose certificate your cloud provider issues from its own CA. The nodes trust it only for that address, and only when n8n's default trust doesn't verify the certificate. See [Private certificate authority](docs/credentials.md#private-certificate-authority).
- Messages that say when the address's certificate isn't publicly trusted, when it doesn't match **Platform CA**, and when **Platform CA** holds something other than a certificate.

### Changed

- The credential adds the key only to requests whose address it reads as the **LetzCloud URL**, and **Platform CA** only to those that need it. Before, it added the key to any request made with it.
- n8n's **HTTP Request** node no longer gets the key from this credential at all, not even for the **LetzCloud URL** itself. That node passes its address as `uri`, which the credential doesn't read, so it treats every such request as going elsewhere. Use the **LetzCloud** and **LetzCloud Trigger** nodes instead. See [Troubleshooting](docs/troubleshooting.md#the-http-request-node-gets-no-key).
- With **Platform CA** set, a request made with it follows no redirect, and the key is added only after the check without the key has run for that request.

### Compatibility

- With **Platform CA** empty, the nodes send the same requests to LetzCloud as in 0.1.1, and existing credentials keep working unchanged. Needs n8n 2.47.7 or later.

## 0.1.1 (2026-11-17)

### Changed

- The installation steps no longer say that the package isn't on npm. Install it as described in [Installation](README.md#installation).

### Compatibility

- No changes to the nodes or the credential. Needs n8n 2.47.7 or later.

## 0.1.0 (2026-11-16)

### Added

- **LetzCloud** node: instances, volumes, snapshots, networks, Kubernetes clusters, containers, databases, DNS zones, and DNS records. It also reads the invoices, usage, and wallet of the customer a key belongs to. n8n's AI agents can use it as a tool.
- **Wait for State** for instances and **Wait Until Running** for Kubernetes clusters, which wait up to 7,200 seconds per execution.
- **LetzCloud Trigger** node: starts a workflow when LetzCloud sends an event, for a provider key or a customer key. It checks the signature and the time of each delivery, and ignores a repeated delivery.
- **LetzCloud API** credential. It sends the key only to an `https://` address that answers as LetzCloud.
- User documentation: getting started, credentials, operations reference, trigger, concepts, troubleshooting, and three example workflows.

### Compatibility

- Needs n8n 2.47.7 or later.
