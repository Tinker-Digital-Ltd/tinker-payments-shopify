import { TinkerPayments } from 'tinker-payments-node-sdk';
import type { TinkerFactory } from './types';

const BASE_URLS = {
  sandbox: 'https://sandbox-api.tinkerpayments.com',
  live: 'https://api.tinkerpayments.com',
};

export const createTinker: TinkerFactory = (config) =>
  new TinkerPayments(config.publicKey, config.secretKey, { baseUrl: BASE_URLS[config.environment] });
