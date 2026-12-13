import { errors } from 'tinker-payments-node-sdk';
import { beforeEach, describe, expect, it } from 'vitest';
import { handleRefundSession } from '../src/refund';
import { SHOP, pendingPayment, setup } from './helpers';

const body = { id: 'r1', gid: 'gid://shopify/RefundSession/1', payment_id: 's1', amount: '4.00', currency: 'USD' };

describe('refund session', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
    t.store.putPayment({ ...pendingPayment, state: 'resolved', tinkerPaymentId: 'pay_1' });
  });

  it('refunds via the SDK with a stable idempotency key and resolves', async () => {
    t.transactions.refund.mockResolvedValue({ refund: { id: 'ref_1', status: 'refunded' } });
    await handleRefundSession(t.deps, SHOP, body);
    expect(t.transactions.refund).toHaveBeenCalledWith('pay_1', { amount: 4, reason: 'requested_by_customer' }, 'shopify-refund-r1');
    expect(t.shopify.resolveRefund).toHaveBeenCalledWith(SHOP, body.gid);
  });

  it('keeps the session pending while Tinker reviews', async () => {
    t.transactions.refund.mockResolvedValue({ refund: { id: 'ref_1', status: 'pending_review' } });
    await handleRefundSession(t.deps, SHOP, body);
    expect(t.shopify.resolveRefund).not.toHaveBeenCalled();
    expect(t.store.getRefundByTinkerId(SHOP, 'ref_1')?.state).toBe('pending');
  });

  it('rejects when the original payment is unknown', async () => {
    await handleRefundSession(t.deps, SHOP, { ...body, payment_id: 'nope' });
    expect(t.shopify.rejectRefund).toHaveBeenCalled();
    expect(t.transactions.refund).not.toHaveBeenCalled();
  });

  it('rejects on a confirmed API failure but not on an uncertain one', async () => {
    t.transactions.refund.mockRejectedValueOnce(new Error('boom'));
    await handleRefundSession(t.deps, SHOP, body);
    expect(t.shopify.rejectRefund).toHaveBeenCalledOnce();

    t.transactions.refund.mockRejectedValueOnce(new errors.NetworkError('down', new Error('x')));
    await expect(handleRefundSession(t.deps, SHOP, { ...body, id: 'r2' })).rejects.toThrow();
    expect(t.shopify.rejectRefund).toHaveBeenCalledOnce();
  });

  it('ignores a repeated refund session', async () => {
    t.transactions.refund.mockResolvedValue({ refund: { id: 'ref_1', status: 'refunded' } });
    await handleRefundSession(t.deps, SHOP, body);
    await handleRefundSession(t.deps, SHOP, body);
    expect(t.transactions.refund).toHaveBeenCalledOnce();
  });
});

describe('refund fallback', () => {
  it('queries the payment id by reference when no webhook arrived', async () => {
    const t = setup();
    t.store.putPayment({ ...pendingPayment, state: 'resolved' });
    t.transactions.query.mockResolvedValue({ queryData: { id: 'pay_9' } });
    t.transactions.refund.mockResolvedValue({ refund: { id: 'ref_1', status: 'refunded' } });
    await handleRefundSession(t.deps, SHOP, body);
    expect(t.transactions.query).toHaveBeenCalledWith({ reference: 'TP-1', gateway: 'paystack' });
    expect(t.store.getPayment(SHOP, 's1')?.tinkerPaymentId).toBe('pay_9');
    expect(t.transactions.refund).toHaveBeenCalledWith('pay_9', expect.anything(), 'shopify-refund-r1');
  });

  it('rejects when the query yields no payment id', async () => {
    const t = setup();
    t.store.putPayment({ ...pendingPayment, state: 'resolved' });
    t.transactions.query.mockResolvedValue({ queryData: null });
    await handleRefundSession(t.deps, SHOP, body);
    expect(t.shopify.rejectRefund).toHaveBeenCalled();
    expect(t.transactions.refund).not.toHaveBeenCalled();
  });

  it('refunds once for concurrent duplicate sessions', async () => {
    const t = setup();
    t.store.putPayment({ ...pendingPayment, state: 'resolved', tinkerPaymentId: 'pay_1' });
    t.transactions.refund.mockResolvedValue({ refund: { id: 'ref_1', status: 'refunded' } });
    await Promise.all([handleRefundSession(t.deps, SHOP, body), handleRefundSession(t.deps, SHOP, body)]);
    expect(t.transactions.refund).toHaveBeenCalledOnce();
    expect(t.shopify.resolveRefund).toHaveBeenCalledOnce();
  });
});
