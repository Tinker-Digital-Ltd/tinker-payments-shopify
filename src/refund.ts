import { errors } from 'tinker-payments-node-sdk';
import type { Deps, RefundRecord } from './types';
import { json, type Result } from './result';

export interface RefundSessionBody {
  id: string;
  gid: string;
  payment_id: string;
  amount: string;
  currency: string;
}

const isUncertain = (e: unknown) =>
  e instanceof errors.NetworkError || (e instanceof errors.ApiError && e.outcome !== 'not_applied');

export async function handleRefundSession(deps: Deps, shop: string, body: RefundSessionBody): Promise<Result> {
  const config = deps.store.getShop(shop);
  if (!config?.accessToken || !config.secretKey) return json(422, { error: 'Shop is not configured' });
  if (deps.store.getRefund(shop, body.id)) return json(200);

  const reject = (merchantMessage: string) =>
    deps.shopify.rejectRefund(shop, body.gid, { code: 'PROCESSING_ERROR', merchantMessage });

  const payment = deps.store.getPayment(shop, body.payment_id);
  if (!payment?.tinkerPaymentId) {
    await reject('Original Tinker payment not found');
    return json(200);
  }

  let result;
  try {
    result = await deps.tinker(config).transactions().refund(
      payment.tinkerPaymentId,
      { amount: Number(body.amount), reason: 'requested_by_customer' },
      `shopify-refund-${body.id}`,
    );
  } catch (e) {
    if (isUncertain(e)) throw e;
    await reject(e instanceof Error ? e.message : 'Refund failed');
    return json(200);
  }

  const record: RefundRecord = { shop, id: body.id, gid: body.gid, tinkerRefundId: result.refund.id, state: 'pending' };
  await settleRefund(deps, record, result.refund.status);
  return json(200);
}

export async function settleRefund(deps: Deps, record: RefundRecord, status: string): Promise<void> {
  if (record.state === 'pending' && status === 'refunded') {
    await deps.shopify.resolveRefund(record.shop, record.gid);
    record.state = 'resolved';
  } else if (record.state === 'pending' && (status === 'rejected' || status === 'failed')) {
    await deps.shopify.rejectRefund(record.shop, record.gid, { code: 'PROCESSING_ERROR', merchantMessage: `Tinker refund ${status}` });
    record.state = 'rejected';
  }
  deps.store.putRefund(record);
}
