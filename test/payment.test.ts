import { describe, expect, it } from 'vitest';
import { handlePaymentSession, handleReturn } from '../src/payment';
import { SHOP, pendingPayment, setup } from './helpers';

const body = {
  id: 's1',
  gid: 'gid://shopify/PaymentSession/1',
  amount: '10.50',
  currency: 'usd',
  payment_method: { type: 'offsite', data: { cancel_url: 'https://shop/cancel' } },
  customer: { email: 'a@b.co', phone_number: '+254700000000', billing_address: { given_name: 'A', family_name: 'B' } },
};

describe('payment session', () => {
  it('initiates a Tinker payment and returns the authorization url', async () => {
    const { deps, store, transactions } = setup();
    transactions.initiate.mockResolvedValue({ initiationData: { paymentReference: 'TP-1', authorizationUrl: 'https://pay.test/auth' } });

    const res = await handlePaymentSession(deps, SHOP, body);

    expect(res).toEqual({ status: 200, body: { redirect_url: 'https://pay.test/auth' } });
    expect(transactions.initiate).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 10.5,
        currency: 'USD',
        gateway: 'paystack',
        merchantReference: 'shopify-s1',
        returnUrl: `https://app.test/return/${SHOP}/s1`,
        metadata: { shopify_payment_session_id: 's1', shop: SHOP },
      }),
    );
    expect(store.getPayment(SHOP, 's1')?.paymentReference).toBe('TP-1');
  });

  it('falls back to the return url when no authorization url is returned', async () => {
    const { deps, transactions } = setup();
    transactions.initiate.mockResolvedValue({ initiationData: null });
    const res = await handlePaymentSession(deps, SHOP, body);
    expect(res.body).toEqual({ redirect_url: `https://app.test/return/${SHOP}/s1` });
  });

  it('is idempotent for a repeated session id', async () => {
    const { deps, store, transactions } = setup();
    store.putPayment({ ...pendingPayment });
    const res = await handlePaymentSession(deps, SHOP, body);
    expect(res.body).toEqual({ redirect_url: 'https://pay.test/auth' });
    expect(transactions.initiate).not.toHaveBeenCalled();
  });

  it('initiates once for concurrent duplicate sessions', async () => {
    const { deps, transactions } = setup();
    transactions.initiate.mockResolvedValue({ initiationData: { paymentReference: 'TP-1', authorizationUrl: 'https://pay.test/auth' } });
    await Promise.all([handlePaymentSession(deps, SHOP, body), handlePaymentSession(deps, SHOP, body)]);
    expect(transactions.initiate).toHaveBeenCalledTimes(1);
  });

  it('rejects unconfigured shops', async () => {
    const { deps } = setup();
    expect((await handlePaymentSession(deps, 'other.myshopify.com', body)).status).toBe(422);
  });

  it('resolves on return when the query reports success', async () => {
    const { deps, store, transactions, shopify } = setup();
    store.putPayment({ ...pendingPayment });
    transactions.query.mockResolvedValue({ status: 'success' });

    const res = await handleReturn(deps, SHOP, 's1');

    expect(res).toEqual({ status: 302, location: 'https://shop/thanks' });
    expect(shopify.resolvePayment).toHaveBeenCalledWith(SHOP, pendingPayment.gid);
  });

  it('sends the buyer to cancel_url while still pending', async () => {
    const { deps, store, transactions } = setup();
    store.putPayment({ ...pendingPayment });
    transactions.query.mockResolvedValue({ status: 'pending' });
    expect((await handleReturn(deps, SHOP, 's1')).location).toBe('https://shop/cancel');
  });
});
