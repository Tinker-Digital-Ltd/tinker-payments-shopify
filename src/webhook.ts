import type { PaymentEventData, ResourceLifecycleEventData, Refund } from 'tinker-payments-node-sdk';
import type { Deps } from './types';
import { json, type Result } from './result';
import { applyPaymentStatus } from './payment';
import { settleRefund } from './refund';

export async function handleWebhook(deps: Deps, shop: string, rawBody: string): Promise<Result> {
  const config = deps.store.getShop(shop);
  if (!config?.webhookSecret) return json(401, { error: 'Webhook secret not configured' });

  try {
    if ((JSON.parse(rawBody) as { source?: unknown }).source !== 'payment') return json(202, { ignored: true });
  } catch {
    return json(400, { error: 'Invalid payload' });
  }

  const webhooks = deps.tinker(config).webhooks();
  let event;
  try {
    event = webhooks.handle(rawBody);
  } catch {
    return json(400, { error: 'Invalid payload' });
  }
  if (!webhooks.verifySignature(event, config.webhookSecret)) return json(401, { error: 'Invalid signature' });
  if (!event.id) return json(400, { error: 'Missing event id' });
  if (deps.store.hasEvent(event.id)) return json(200, { duplicate: true });

  let handled = false;
  if (event.source === 'payment' && event.type.startsWith('refund.updated.')) {
    const { resource } = event.data as ResourceLifecycleEventData<Refund>;
    const record = deps.store.getRefundByTinkerId(shop, resource.id);
    if (record) {
      await settleRefund(deps, record, resource.status);
      handled = true;
    }
  } else if (event.isPaymentEvent() && !event.type.startsWith('purchase.')) {
    const data = event.data as PaymentEventData;
    const metadata = event.rawData.metadata as { shopify_payment_session_id?: string } | undefined;
    const record =
      (metadata?.shopify_payment_session_id && deps.store.getPayment(shop, metadata.shopify_payment_session_id)) ||
      deps.store.findPayment(shop, [data.reference, data.id]);
    if (record) {
      if (data.id) record.tinkerPaymentId = data.id;
      await applyPaymentStatus(deps, record, data.status);
      deps.store.putPayment(record);
      handled = true;
    }
  }

  deps.store.markEvent(event.id);
  return json(handled ? 200 : 202, handled ? {} : { ignored: true });
}
