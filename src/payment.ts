import type { PaymentRecord, Deps } from './types';
import { json, type Result } from './result';
import { serialize } from './lock';

const REJECTION_CODES: Record<string, string> = {
  failed: 'PROCESSING_ERROR',
  cancelled: 'CANCELLED_PAYMENT',
  expired: 'PROCESSING_ERROR',
  blocked: 'FRAUD_SUSPECTED',
  reversed: 'PROCESSING_ERROR',
};

export interface PaymentSessionBody {
  id: string;
  gid: string;
  amount: string;
  currency: string;
  payment_method: { type: string; data?: { cancel_url?: string } };
  customer?: { email?: string; phone_number?: string; billing_address?: { given_name?: string; family_name?: string } };
}

export const returnUrl = (appUrl: string, shop: string, sessionId: string) =>
  `${appUrl}/return/${shop}/${encodeURIComponent(sessionId)}`;

export function handlePaymentSession(deps: Deps, shop: string, body: PaymentSessionBody): Promise<Result> {
  return serialize(`payment:${shop}:${body.id}`, () => startPaymentSession(deps, shop, body));
}

async function startPaymentSession(deps: Deps, shop: string, body: PaymentSessionBody): Promise<Result> {
  const config = deps.store.getShop(shop);
  if (!config?.accessToken || !config.secretKey) return json(422, { error: 'Shop is not configured' });

  const existing = deps.store.getPayment(shop, body.id);
  if (existing) return json(200, { redirect_url: existing.authorizationUrl });

  const backToApp = returnUrl(deps.appUrl, shop, body.id);
  const merchantReference = `shopify-${body.id}`;
  const billing = body.customer?.billing_address;
  const name = [billing?.given_name, billing?.family_name].filter(Boolean).join(' ');

  const tx = await deps.tinker(config).transactions().initiate({
    amount: Number(body.amount),
    currency: body.currency.toUpperCase(),
    gateway: config.gateway,
    merchantReference,
    returnUrl: backToApp,
    customerEmail: body.customer?.email,
    customerPhone: body.customer?.phone_number,
    customerName: name || undefined,
    transactionDesc: `Shopify payment ${body.id}`,
    metadata: { shopify_payment_session_id: body.id, shop },
  });

  const data = tx.initiationData;

  const record: PaymentRecord = {
    shop,
    sessionId: body.id,
    gid: body.gid,
    merchantReference,
    gateway: config.gateway,
    amount: Number(body.amount),
    currency: body.currency,
    cancelUrl: body.payment_method?.data?.cancel_url ?? `https://${shop}`,
    authorizationUrl: String(data?.authorizationUrl || backToApp),
    paymentReference: data?.paymentReference ? String(data.paymentReference) : undefined,
    state: 'pending',
  };
  deps.store.putPayment(record);
  return json(200, { redirect_url: record.authorizationUrl });
}

export const applyPaymentStatus = (deps: Deps, record: PaymentRecord, status: string): Promise<void> =>
  serialize(`payment:${record.shop}:${record.sessionId}`, async () => {
    if (record.state !== 'pending') return;
    if (status === 'success') {
      record.redirectUrl = await deps.shopify.resolvePayment(record.shop, record.gid);
      record.state = 'resolved';
    } else if (status in REJECTION_CODES) {
      record.redirectUrl = await deps.shopify.rejectPayment(record.shop, record.gid, {
        code: REJECTION_CODES[status],
        merchantMessage: `Tinker payment ${status}`,
      });
      record.state = 'rejected';
    } else {
      return;
    }
    deps.store.putPayment(record);
  });

export async function handleReturn(deps: Deps, shop: string, sessionId: string): Promise<Result> {
  const record = deps.store.getPayment(shop, sessionId);
  const config = deps.store.getShop(shop);
  if (!record || !config) return json(404, { error: 'Unknown payment' });

  if (record.state === 'pending') {
    const tx = await deps.tinker(config).transactions().query({
      reference: record.paymentReference ?? record.merchantReference,
      gateway: record.gateway,
    });
    await applyPaymentStatus(deps, record, tx.status);
  }
  return { status: 302, location: record.redirectUrl ?? record.cancelUrl };
}
