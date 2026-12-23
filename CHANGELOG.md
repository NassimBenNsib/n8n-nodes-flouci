# Changelog

## 0.1.0

- Flouci API credential (public + private key) with a connection test.
- Flouci node: Payment → Create (amount in TND or millimes, success/fail links, optional tracking ID, webhook, timeout, card payments, image), Get (adds a `paid` flag) and Refund (full refund).
- Flouci Trigger: checks Flouci's webhook signature, verifies the payment with the Flouci API, optional "Only Successful Payments" filter.
