import { readFileSync } from 'node:fs';
import { JsonStore } from './store';
import { createShopifyApi } from './shopify';
import { createOAuth } from './oauth';
import { createTinker } from './tinker';
import { createApp } from './server';

const required = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

const appUrl = required('APP_URL').replace(/\/+$/, '');
const store = new JsonStore(process.env.STORE_PATH ?? 'data/store.json');

const [certPath, keyPath, caPath] = [process.env.TLS_CERT, process.env.TLS_KEY, process.env.TLS_CLIENT_CA];
const tls =
  certPath && keyPath && caPath
    ? { cert: readFileSync(certPath, 'utf8'), key: readFileSync(keyPath, 'utf8'), clientCa: readFileSync(caPath, 'utf8') }
    : undefined;
if (!tls && process.env.NODE_ENV === 'production') {
  throw new Error('TLS_CERT, TLS_KEY and TLS_CLIENT_CA (Shopify CA) are required in production');
}

createApp({
  tls,
  store,
  appUrl,
  tinker: createTinker,
  shopify: createShopifyApi(store, process.env.SHOPIFY_API_VERSION ?? '2026-01'),
  adminToken: process.env.ADMIN_TOKEN,
  oauth: createOAuth({ apiKey: required('SHOPIFY_API_KEY'), apiSecret: required('SHOPIFY_API_SECRET'), appUrl, store }),
}).listen(Number(process.env.PORT ?? 3100));
