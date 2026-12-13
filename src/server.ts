import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import type { TLSSocket } from 'node:tls';
import { createHash, timingSafeEqual } from 'node:crypto';
import { handlePaymentSession, handleReturn, type PaymentSessionBody } from './payment';
import { handleRefundSession, type RefundSessionBody } from './refund';
import { handleWebhook } from './webhook';
import { isShopDomain } from './shopify';
import { json, type Result } from './result';
import type { Deps, Environment, Gateway, ShopConfig } from './types';

export interface TlsOptions {
  cert: string;
  key: string;
  clientCa: string;
}

export interface ServerOptions extends Deps {
  adminToken?: string;
  tls?: TlsOptions;
  oauth: {
    begin(shop: string | null): string | undefined;
    callback(params: URLSearchParams): Promise<boolean>;
  };
}

const GATEWAYS: Gateway[] = ['mpesa', 'paystack', 'stripe'];
const ENVIRONMENTS: Environment[] = ['sandbox', 'live'];

const readBody = async (req: IncomingMessage) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
};

const sendResult = (res: ServerResponse, r: Result) => {
  if (r.location) {
    res.writeHead(r.status, { location: r.location }).end();
  } else {
    res.writeHead(r.status, { 'content-type': 'application/json' }).end(r.body ? JSON.stringify(r.body) : '{}');
  }
};

const authorised = (header: string | undefined, token: string | undefined) => {
  if (!token || !header) return false;
  const digest = (v: string) => createHash('sha256').update(v).digest();
  return timingSafeEqual(digest(header.replace(/^Bearer /, '')), digest(token));
};

export function createApp(opts: ServerOptions): Server {
  const mtls = Boolean(opts.tls);
  const route = async (req: IncomingMessage): Promise<Result> => {
    const url = new URL(req.url ?? '/', opts.appUrl);
    const path = url.pathname;
    const method = req.method;
    const sessionShop = String(req.headers['shopify-shop-domain'] ?? '');

    if (method === 'GET' && path === '/health') return json(200, { ok: true });

    if (method === 'GET' && path === '/auth') {
      const location = opts.oauth.begin(url.searchParams.get('shop'));
      return location ? { status: 302, location } : json(400, { error: 'Invalid shop' });
    }
    if (method === 'GET' && path === '/auth/callback') {
      return (await opts.oauth.callback(url.searchParams)) ? json(200, { installed: true }) : json(400, { error: 'OAuth failed' });
    }

    if (method === 'POST' && path.startsWith('/sessions/') && mtls && (req.socket as TLSSocket).authorized !== true) {
      return json(401, { error: 'Client certificate required' });
    }

    if (method === 'POST' && path === '/sessions/payment') {
      if (!isShopDomain(sessionShop)) return json(400, { error: 'Invalid shop' });
      return handlePaymentSession(opts, sessionShop, JSON.parse(await readBody(req)) as PaymentSessionBody);
    }
    if (method === 'POST' && path === '/sessions/refund') {
      if (!isShopDomain(sessionShop)) return json(400, { error: 'Invalid shop' });
      const body = JSON.parse(await readBody(req)) as RefundSessionBody;
      handleRefundSession(opts, sessionShop, body).catch((e) => console.error('refund session failed', e));
      return json(200);
    }

    let m = path.match(/^\/return\/([^/]+)\/([^/]+)$/);
    if (method === 'GET' && m) return handleReturn(opts, m[1], decodeURIComponent(m[2]));

    m = path.match(/^\/webhooks\/tinker\/([^/]+)$/);
    if (method === 'POST' && m) return handleWebhook(opts, m[1], await readBody(req));

    m = path.match(/^\/admin\/shops\/([^/]+)$/);
    if (method === 'PUT' && m) {
      if (!authorised(req.headers.authorization, opts.adminToken)) return json(401, { error: 'Unauthorised' });
      const shop = m[1];
      const existing = opts.store.getShop(shop);
      if (!isShopDomain(shop) || !existing) return json(404, { error: 'Shop not installed' });
      const b = JSON.parse(await readBody(req)) as Partial<ShopConfig>;
      if (!ENVIRONMENTS.includes(b.environment as Environment) || !GATEWAYS.includes(b.gateway as Gateway)) {
        return json(400, { error: 'Invalid environment or gateway' });
      }
      if (!b.publicKey || !b.secretKey || !b.webhookSecret) return json(400, { error: 'Keys and webhook secret required' });
      opts.store.putShop(shop, {
        accessToken: existing.accessToken,
        environment: b.environment!,
        gateway: b.gateway!,
        publicKey: b.publicKey,
        secretKey: b.secretKey,
        webhookSecret: b.webhookSecret,
      });
      return json(200);
    }

    return json(404, { error: 'Not found' });
  };

  const handler = (req: IncomingMessage, res: ServerResponse) => {
    route(req).then(
      (r) => sendResult(res, r),
      (e) => {
        console.error(e);
        sendResult(res, json(500, { error: 'Internal error' }));
      },
    );
  };
  return opts.tls
    ? createSecureServer({ ...opts.tls, ca: opts.tls.clientCa, requestCert: true, rejectUnauthorized: false }, handler)
    : createServer(handler);
}
