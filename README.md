# n8n-nodes-flouci

![n8n-nodes-flouci: Flouci payments in your n8n workflows](https://raw.githubusercontent.com/NassimBenNsib/n8n-nodes-flouci/main/assets/banner.png)

> **Unofficial — not affiliated with, endorsed by, or supported by Flouci.**
> The Flouci name and logo belong to their owner and are used here only to identify the service this node connects to.

An [n8n](https://n8n.io) community node for [Flouci](https://flouci.com), the Tunisian payment platform. Create payment links, check and refund payments, and start workflows when a payment finishes.

- [Installation](#installation)
- [Credentials](#credentials)
- [Operations](#operations)
- [Trigger](#trigger)
- [Testing](#testing)
- [Limitations](#limitations)
- [Development](#development)

## Installation

Requires a recent n8n (1.x or 2.x) with community nodes enabled.

In n8n, go to **Settings → Community Nodes → Install** and enter `n8n-nodes-flouci`.
See the [n8n community nodes guide](https://docs.n8n.io/integrations/community-nodes/installation/) for details.

## Credentials

1. In the Flouci dashboard, open **Accepter en ligne → API** and copy the **Jeton public** (public key) and **Secret** (private key) of an app.
2. In n8n, create a **Flouci API** credential and paste both keys.

Flouci has one API address for test and live payments: the key pair decides. Use the **TEST APP** keys while testing, and your production app's keys once your account is approved. A wrong key pair fails the connection test with *"Invalid Flouci key pair"*.

## Operations

### Payment → Create

Creates a payment and returns `payment_id`, `link` (send it to the payer) and `developer_tracking_id`.

| Amount In | You type | Sent to Flouci |
|---|---|---|
| TND (default) | `40.3` | `40300` millimes |
| Millimes | `40300` | `40300` (must be a whole number) |

The minimum is **0.100 TND** (100 millimes). Rounding is exact to the millime.

**Success Link** and **Fail Link** are required: Flouci sends the payer there and adds `?payment_id=…`.

Optional fields:
- **Developer Tracking ID:** your own reference, up to 50 characters.
- **Webhook URL:** paste the Flouci Trigger's URL here.
- **Session Timeout:** in seconds, from 1 to 7200 (default 1200).
- **Accept Card:** also allow bank cards.
- **Image URL:** shown on the payment page.

### Payment → Get

Returns the payment and a `paid` flag that is `true` only when Flouci reports success and the status is `SUCCESS`. The payment includes:
- `status`: `SUCCESS`, `PENDING`, `EXPIRED`, `FAILURE`, `PREAUTH_SUCCESS` or `SYSTEM_FAILURE`;
- `type` and `amount`, in millimes;
- `details` and `developer_tracking_id`;
- `settlement_status`.

Flouci rate-limits this call and may block IP addresses that poll it. Call it once per notification or once when the payer returns; don't loop on it.

### Payment → Refund

Refunds the **full amount** of a completed payment. Flouci does not support partial refunds. A payment that is pending or already refunded fails with Flouci's error message, for example `REFUND_NOT_ALLOWED`. Refunds are an exclusive Flouci feature that may need to be enabled on your account.

## Trigger

**Flouci Trigger** starts a workflow when a payment succeeds or fails.

1. Add a **Flouci Trigger** node with your Flouci credential, and copy its **Production URL**.
2. In **Flouci → Payment → Create**, paste it into **Additional Fields → Webhook URL**.
3. Activate the workflow.

For every notification, the trigger:

1. Checks Flouci's `X-Flouci-Signature`: an HMAC-SHA256 made with your private key, no older than 5 minutes. A forged call, or one replayed after 5 minutes, is rejected. Use the **same Flouci app's keys** in the trigger as in the Create node, or genuine notifications fail the check.
2. Verifies the payment with the Flouci API, so the workflow gets Flouci's real status and amount.

| Situation | Response to Flouci | Workflow |
|---|---|---|
| Valid signature, payment found | 200 | Runs with the payment, `paid`, `payment_id` and `webhook_success` |
| `payment_id` missing, or Flouci does not know the payment | 200 | Does not run |
| Signature missing, wrong or older than 5 minutes | 401 | Does not run |
| Flouci API unreachable, rate-limited, erroring, or the key is rejected | 500 | Does not run; Flouci retries up to 5 times. n8n records a failed execution each time |
| **Only Successful Payments** is on and the payment is not `SUCCESS` | 200 | Does not run |

Flouci may deliver the same notification more than once. To act only once, add n8n's **Remove Duplicates** node on `payment_id`. Before you ship an order, also check `amount` and `developer_tracking_id` against your own records.

## Testing

Use the **TEST APP** keys. Test payments are kept by Flouci for 20 minutes and are visible only through the API, not in the dashboard. Test cards:

| Card | Number | Expiry | CVV | Result |
|---|---|---|---|---|
| Visa | 4509 2111 1111 1119 | 12/26 | 748 | Succeeds |
| MasterCard | 5440 2127 1111 1110 | 12/26 | 665 | Succeeds |
| MasterCard | 5471 2511 1111 1116 | 11/23 | 858 | Fails |

## Limitations

- Supported: create, get and refund payment, plus the signed payment webhook (version 1, GET).
- Not supported yet: pre-authorisation, saved cards (bindings), recurring payments, POS, payouts and the JSON (version 2) webhook.

## Development

```bash
npm install
npm run dev     # starts n8n locally with this node loaded
npm test        # unit tests
npm run lint    # n8n community-node rules (strict)
npm run build
```

Releases are published from GitHub Actions with npm provenance (`.github/workflows/publish.yml`), as n8n requires for community nodes. One-time setup: add an npm Trusted Publisher for this repository, or an `NPM_TOKEN` secret. Then run `npm run release`.

## License

[MIT](LICENSE.md)
