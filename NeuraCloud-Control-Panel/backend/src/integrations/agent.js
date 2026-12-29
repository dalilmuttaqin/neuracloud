import { WingsClient } from './wings/client.js';

const drivers = { wings: WingsClient };

/** Titik tunggal pembuatan agent node. Ganti driver di sini untuk memakai node agent lain. */
export const agentFor = (node, driver = 'wings') => new drivers[driver](node);
