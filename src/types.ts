import type { TinkerPayments } from 'tinker-payments-node-sdk';

export type Environment = 'sandbox' | 'live';
export type Gateway = 'mpesa' | 'paystack' | 'stripe';

export interface ShopConfig {
  accessToken?: string;
  environment: Environment;
  publicKey: string;
  secretKey: string;
  gateway: Gateway;
  webhookSecret: string;
}

export interface PaymentRecord {
  shop: string;
  sessionId: string;
  gid: string;
  merchantReference: string;
  gateway: Gateway;
  amount: number;
  currency: string;
  cancelUrl: string;
  authorizationUrl: string;
  paymentReference?: string;
  tinkerPaymentId?: string;
  state: 'pending' | 'resolved' | 'rejected';
  redirectUrl?: string;
}

export interface RefundRecord {
  shop: string;
  id: string;
  gid: string;
  tinkerRefundId: string;
  state: 'pending' | 'resolved' | 'rejected';
}

export interface Store {
  getShop(shop: string): ShopConfig | undefined;
  putShop(shop: string, config: ShopConfig): void;
  getPayment(shop: string, sessionId: string): PaymentRecord | undefined;
  findPayment(shop: string, refs: string[]): PaymentRecord | undefined;
  putPayment(record: PaymentRecord): void;
  getRefund(shop: string, id: string): RefundRecord | undefined;
  getRefundByTinkerId(shop: string, tinkerRefundId: string): RefundRecord | undefined;
  putRefund(record: RefundRecord): void;
  hasEvent(eventId: string): boolean;
  markEvent(eventId: string): void;
}

export type Tinker = Pick<TinkerPayments, 'transactions' | 'webhooks'>;
export type TinkerFactory = (config: ShopConfig) => Tinker;

export interface RejectReason {
  code: string;
  merchantMessage: string;
}

export interface ShopifyApi {
  resolvePayment(shop: string, gid: string): Promise<string | undefined>;
  rejectPayment(shop: string, gid: string, reason: RejectReason): Promise<string | undefined>;
  resolveRefund(shop: string, gid: string): Promise<void>;
  rejectRefund(shop: string, gid: string, reason: RejectReason): Promise<void>;
}

export interface Deps {
  store: Store;
  tinker: TinkerFactory;
  shopify: ShopifyApi;
  appUrl: string;
}
