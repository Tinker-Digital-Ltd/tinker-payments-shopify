import type { RejectReason, ShopifyApi, Store } from './types';

const NEXT_ACTION = 'nextAction { context { ... on PaymentSessionActionsRedirect { redirectUrl } } }';

const MUTATIONS = {
  paymentResolve: `mutation($id: ID!) { paymentSessionResolve(id: $id) { paymentSession { id ${NEXT_ACTION} } userErrors { field message } } }`,
  paymentReject: `mutation($id: ID!, $reason: PaymentSessionRejectionReasonInput!) { paymentSessionReject(id: $id, reason: $reason) { paymentSession { id ${NEXT_ACTION} } userErrors { field message } } }`,
  refundResolve: `mutation($id: ID!) { refundSessionResolve(id: $id) { refundSession { id } userErrors { field message } } }`,
  refundReject: `mutation($id: ID!, $reason: RefundSessionRejectionReasonInput!) { refundSessionReject(id: $id, reason: $reason) { refundSession { id } userErrors { field message } } }`,
};

interface Payload {
  paymentSession?: { nextAction?: { context?: { redirectUrl?: string } } };
  userErrors?: { message: string }[];
}

export const isShopDomain = (shop: string) => /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop);

export function createShopifyApi(store: Store, apiVersion: string, fetchImpl: typeof fetch = fetch): ShopifyApi {
  async function call(shop: string, query: string, variables: object, field: string): Promise<Payload> {
    const token = store.getShop(shop)?.accessToken;
    if (!token) throw new Error(`Shop ${shop} is not installed`);
    const res = await fetchImpl(`https://${shop}/payments_apps/api/${apiVersion}/graphql.json`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-shopify-access-token': token },
      body: JSON.stringify({ query, variables }),
    });
    const body = (await res.json()) as { data?: Record<string, Payload>; errors?: { message: string }[] };
    if (!res.ok || body.errors?.length) throw new Error(`Shopify GraphQL failed: ${body.errors?.[0]?.message ?? res.status}`);
    const payload = body.data?.[field] ?? {};
    if (payload.userErrors?.length) throw new Error(`Shopify ${field}: ${payload.userErrors[0].message}`);
    return payload;
  }

  const redirect = (p: Payload) => p.paymentSession?.nextAction?.context?.redirectUrl;
  const reject = (reason: RejectReason) => ({ code: reason.code, merchantMessage: reason.merchantMessage });

  return {
    resolvePayment: async (shop, id) => redirect(await call(shop, MUTATIONS.paymentResolve, { id }, 'paymentSessionResolve')),
    rejectPayment: async (shop, id, reason) =>
      redirect(await call(shop, MUTATIONS.paymentReject, { id, reason: reject(reason) }, 'paymentSessionReject')),
    resolveRefund: async (shop, id) => {
      await call(shop, MUTATIONS.refundResolve, { id }, 'refundSessionResolve');
    },
    rejectRefund: async (shop, id, reason) => {
      await call(shop, MUTATIONS.refundReject, { id, reason: reject(reason) }, 'refundSessionReject');
    },
  };
}
