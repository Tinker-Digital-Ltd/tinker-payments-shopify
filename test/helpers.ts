import { vi } from 'vitest';
import { JsonStore } from '../src/store';
import type { Deps, ShopConfig } from '../src/types';

export const SHOP = 'demo.myshopify.com';

export const config: ShopConfig = {
  accessToken: 'shpat_x',
  environment: 'sandbox',
  publicKey: 'pk_test_1',
  secretKey: 'sk_test_1',
  gateway: 'paystack',
  webhookSecret: 'whsec',
};

export function setup() {
  const transactions = { initiate: vi.fn(), query: vi.fn(), refund: vi.fn() };
  const webhooks = { handle: vi.fn(), verifySignature: vi.fn() };
  const shopify = {
    resolvePayment: vi.fn().mockResolvedValue('https://shop/thanks'),
    rejectPayment: vi.fn().mockResolvedValue('https://shop/cart'),
    resolveRefund: vi.fn().mockResolvedValue(undefined),
    rejectRefund: vi.fn().mockResolvedValue(undefined),
  };
  const store = new JsonStore();
  store.putShop(SHOP, config);
  const deps = {
    store,
    shopify,
    appUrl: 'https://app.test',
    tinker: () => ({ transactions: () => transactions, webhooks: () => webhooks }),
  } as unknown as Deps;
  return { deps, store, transactions, webhooks, shopify };
}

export const pendingPayment = {
  shop: SHOP,
  sessionId: 's1',
  gid: 'gid://shopify/PaymentSession/1',
  merchantReference: 'shopify-s1',
  gateway: 'paystack' as const,
  amount: 10,
  currency: 'USD',
  cancelUrl: 'https://shop/cancel',
  authorizationUrl: 'https://pay.test/auth',
  paymentReference: 'TP-1',
  state: 'pending' as const,
};
