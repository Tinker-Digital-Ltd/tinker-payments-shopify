# Tinker Payments for Shopify

Shopify offsite Payments App built on `tinker-payments-node-sdk`. Buyers are redirected to the Tinker authorization URL; results come back via Tinker webhooks (or the return page) and resolve/reject the Shopify payment session. Refunds go through the SDK with a stable idempotency key (`shopify-refund-<refund id>`).

## Flow

1. Shopify POSTs `/sessions/payment` (header `Shopify-Shop-Domain`) -> Tinker `initiate` (`merchantReference = shopify-<session id>`, metadata carries the session id) -> `{ "redirect_url": <authorization url> }`.
2. Tinker POSTs `/webhooks/tinker/<shop>` -> `webhooks().handle` + `verifySignature` -> `paymentSessionResolve` / `paymentSessionReject`. Events are processed once per event id.
3. The buyer returns to `/return/<shop>/<session id>`; a still-pending session is checked with `transactions().query`, then the buyer is sent to Shopify's redirect URL (or `cancel_url` while pending).
4. Shopify POSTs `/sessions/refund` -> `transactions().refund`; `refundSessionResolve` when Tinker reports `refunded`, `refundSessionReject` on `rejected`/`failed`. Refunds under review stay pending and settle on the `refund.updated.*` webhook.

Only `payment` webhook sources are handled; others are acknowledged and ignored.

## Setup

1. Create a Shopify Partner app with the Payments Apps API enabled (requires Shopify approval for the offsite payments extension).
2. Replace the `REPLACE_WITH_*` values in `shopify.app.toml` and `extensions/tinker-payments/shopify.extension.toml` with your public app URL and client id, then `shopify app deploy`.
3. Configure and run the server:

   ```
   npm ci && npm run build
   APP_URL=https://your-app.example SHOPIFY_API_KEY=... SHOPIFY_API_SECRET=... ADMIN_TOKEN=<random> npm start
   ```

   Optional: `PORT` (default 3100), `STORE_PATH` (default `data/store.json`), `SHOPIFY_API_VERSION` (default `2026-01`).
4. Install on a shop: open `https://your-app.example/auth?shop=<shop>.myshopify.com`.
5. Save the shop's Tinker settings:

   ```
   curl -X PUT https://your-app.example/admin/shops/<shop>.myshopify.com \
     -H "Authorization: Bearer $ADMIN_TOKEN" -H 'content-type: application/json' \
     -d '{"environment":"sandbox","gateway":"paystack","publicKey":"pk_test_...","secretKey":"sk_test_...","webhookSecret":"..."}'
   ```

   `environment`: `sandbox` or `live`. `gateway`: `mpesa`, `paystack` or `stripe`.
6. In the Tinker dashboard add the webhook URL `https://your-app.example/webhooks/tinker/<shop>.myshopify.com` and use its signing secret as `webhookSecret`.
7. In Shopify admin, activate the payment method and enable test mode while testing.

## Security

Shopify sends payment and refund session requests over mutual TLS. Terminate TLS in front of this server with Shopify's client certificate required. Without it, anyone who knows a shop domain and a payment ID could send refund session requests.

## Development

```
npm run build && npm run lint && npm test
```

Per-shop state (credentials, sessions, processed events) is a JSON file; swap `JsonStore` for a database-backed `Store` for multi-instance deployments. Shopify does not sign session requests, so only installed, configured shops are served.
