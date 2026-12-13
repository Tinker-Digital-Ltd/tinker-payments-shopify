import { beforeEach, describe, expect, it } from 'vitest';
import { handleWebhook } from '../src/webhook';
import { SHOP, pendingPayment, setup } from './helpers';

const paymentEvent = (status: string, id = 'evt1') => ({
  id,
  type: `payment.${status}`,
  source: 'payment',
  isPaymentEvent: () => true,
  rawData: { metadata: { shopify_payment_session_id: 's1' } },
  data: { id: 'pay_1', status, reference: 'TP-1' },
});
const raw = JSON.stringify({ source: 'payment' });

describe('webhook', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
    t.store.putPayment({ ...pendingPayment });
    t.webhooks.verifySignature.mockReturnValue(true);
  });

  it('resolves the session on success and stores the Tinker payment id', async () => {
    t.webhooks.handle.mockReturnValue(paymentEvent('success'));
    expect((await handleWebhook(t.deps, SHOP, raw)).status).toBe(200);
    expect(t.shopify.resolvePayment).toHaveBeenCalledOnce();
    expect(t.store.getPayment(SHOP, 's1')).toMatchObject({ state: 'resolved', tinkerPaymentId: 'pay_1' });
  });

  it('rejects the session on failure', async () => {
    t.webhooks.handle.mockReturnValue(paymentEvent('failed'));
    await handleWebhook(t.deps, SHOP, raw);
    expect(t.shopify.rejectPayment).toHaveBeenCalledOnce();
  });

  it('processes each event id once', async () => {
    t.webhooks.handle.mockReturnValue(paymentEvent('success'));
    await handleWebhook(t.deps, SHOP, raw);
    const res = await handleWebhook(t.deps, SHOP, raw);
    expect(res.body).toEqual({ duplicate: true });
    expect(t.shopify.resolvePayment).toHaveBeenCalledOnce();
  });

  it('rejects an invalid signature', async () => {
    t.webhooks.handle.mockReturnValue(paymentEvent('success'));
    t.webhooks.verifySignature.mockReturnValue(false);
    expect((await handleWebhook(t.deps, SHOP, raw)).status).toBe(401);
    expect(t.shopify.resolvePayment).not.toHaveBeenCalled();
  });

  it('ignores non-payment sources and purchase events', async () => {
    expect((await handleWebhook(t.deps, SHOP, JSON.stringify({ source: 'customer' }))).status).toBe(202);
    t.webhooks.handle.mockReturnValue({ ...paymentEvent('success'), type: 'purchase.completed' });
    expect((await handleWebhook(t.deps, SHOP, raw)).status).toBe(202);
    expect(t.shopify.resolvePayment).not.toHaveBeenCalled();
  });

  it('settles a pending refund from a refund.updated event', async () => {
    t.store.putRefund({ shop: SHOP, id: 'r1', gid: 'gid://r1', tinkerRefundId: 'ref_1', state: 'pending' });
    t.webhooks.handle.mockReturnValue({
      id: 'evt2',
      type: 'refund.updated.refunded',
      source: 'payment',
      isPaymentEvent: () => true,
      rawData: {},
      data: { resource: { id: 'ref_1', status: 'refunded' } },
    });
    await handleWebhook(t.deps, SHOP, raw);
    expect(t.shopify.resolveRefund).toHaveBeenCalledWith(SHOP, 'gid://r1');
  });

  it('applies concurrent duplicate deliveries once', async () => {
    t.webhooks.handle.mockReturnValue(paymentEvent('success'));
    await Promise.all([handleWebhook(t.deps, SHOP, raw), handleWebhook(t.deps, SHOP, raw)]);
    expect(t.shopify.resolvePayment).toHaveBeenCalledOnce();
  });

  it.each([
    ['cancelled', 'CANCELLED_PAYMENT'],
    ['blocked', 'FRAUD_SUSPECTED'],
    ['failed', 'PROCESSING_ERROR'],
  ])('rejects a %s payment with %s', async (status, code) => {
    t.webhooks.handle.mockReturnValue(paymentEvent(status));
    await handleWebhook(t.deps, SHOP, raw);
    expect(t.shopify.rejectPayment).toHaveBeenCalledWith(SHOP, expect.any(String), expect.objectContaining({ code }));
  });
});
