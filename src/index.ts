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

createApp({
  store,
  appUrl,
  tinker: createTinker,
  shopify: createShopifyApi(store, process.env.SHOPIFY_API_VERSION ?? '2026-01'),
  adminToken: process.env.ADMIN_TOKEN,
  oauth: createOAuth({ apiKey: required('SHOPIFY_API_KEY'), apiSecret: required('SHOPIFY_API_SECRET'), appUrl, store }),
}).listen(Number(process.env.PORT ?? 3100));
