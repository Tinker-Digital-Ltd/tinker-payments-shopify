import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { PaymentRecord, RefundRecord, ShopConfig, Store } from './types';

interface Data {
  shops: Record<string, ShopConfig>;
  payments: Record<string, PaymentRecord>;
  refunds: Record<string, RefundRecord>;
  events: string[];
}

export class JsonStore implements Store {
  private data: Data = { shops: {}, payments: {}, refunds: {}, events: [] };

  constructor(private path?: string) {
    if (path && existsSync(path)) this.data = JSON.parse(readFileSync(path, 'utf8'));
  }

  private save(): void {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
    renameSync(tmp, this.path);
  }

  getShop(shop: string) {
    return this.data.shops[shop];
  }

  putShop(shop: string, config: ShopConfig) {
    this.data.shops[shop] = config;
    this.save();
  }

  getPayment(shop: string, sessionId: string) {
    return this.data.payments[`${shop}:${sessionId}`];
  }

  findPayment(shop: string, refs: string[]) {
    return Object.values(this.data.payments).find(
      (p) =>
        p.shop === shop &&
        refs.some((r) => r && (r === p.merchantReference || r === p.paymentReference || r === p.tinkerPaymentId)),
    );
  }

  putPayment(record: PaymentRecord) {
    this.data.payments[`${record.shop}:${record.sessionId}`] = record;
    this.save();
  }

  getRefund(shop: string, id: string) {
    return this.data.refunds[`${shop}:${id}`];
  }

  getRefundByTinkerId(shop: string, tinkerRefundId: string) {
    return Object.values(this.data.refunds).find((r) => r.shop === shop && r.tinkerRefundId === tinkerRefundId);
  }

  putRefund(record: RefundRecord) {
    this.data.refunds[`${record.shop}:${record.id}`] = record;
    this.save();
  }

  hasEvent(eventId: string) {
    return this.data.events.includes(eventId);
  }

  markEvent(eventId: string) {
    if (this.hasEvent(eventId)) return;
    this.data.events.push(eventId);
    this.save();
  }
}
