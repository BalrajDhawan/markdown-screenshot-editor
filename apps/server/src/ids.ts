import { customAlphabet } from 'nanoid';
import { ID_PREFIX } from '@mse/shared';

const alphabet = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const random = customAlphabet(alphabet, 14);

export const newId = (kind: keyof typeof ID_PREFIX) => `${ID_PREFIX[kind]}${random()}`;

export const nowIso = () => new Date().toISOString();
