import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { createEventBus } from '../core/event-bus';
import { createLogger } from '../utils/logger';
import type { EnvConfig } from '../types';
import type { SessionStore } from '../storage/session-store';

/** El «escribiendo…» tiene que ir al LID del contacto: mandado al teléfono, no lo ve. */

const testConfig: EnvConfig = {
  instanceName: 'presence-lid-test',
  healthPort: 19981,
  apiPort: 19982,
  logLevel: 'error',
  sessionStore: 'file',
  sessionDir: '/tmp/wacore-calls-test',
  webhookEvents: [],
  webhookRetryCount: 0,
  webhookRetryDelay: 0,
  connectOnStartup: false,
  qrTimeout: 60000,
  pollingEnabled: false, sseEnabled: false, messageBufferSize: 1000, messageBufferTtlMs: 300000,
  sseHeartbeatMs: 30000,
  autoTyping: false, typingDurationMs: 3000, autoRead: false,
  nodeEnv: 'test',
  mediaDir: '/tmp/media',
  mediaAutoDownload: false,
  mediaBaseUrl: 'http://localhost:19982',
};

const logger = createLogger(testConfig);

function createMockSessionStore(): SessionStore {
  let data: { creds: unknown; keys: unknown } | null = null;
  return {
    save: mock(async (creds: unknown, keys: unknown) => { data = { creds, keys }; }),
    load: mock(async () => data),
    delete: mock(async () => { data = null; }),
    exists: mock(async () => data !== null),
    backup: mock(async () => {}),
  };
}

let manejadores: Map<string, Array<(...args: any[]) => void>>;
let sendPresenceUpdate: ReturnType<typeof mock>;
let getLIDForPN: (pn: string) => Promise<string | null>;

function simular(evento: string, ...args: any[]): void {
  for (const h of manejadores?.get(evento) ?? []) h(...args);
}

function crearFabricaSocket() {
  manejadores = new Map();
  sendPresenceUpdate = mock(async () => {});
  return () => ({
    ev: {
      on(evento: string, handler: (...args: any[]) => void) {
        const lista = manejadores.get(evento) ?? [];
        lista.push(handler);
        manejadores.set(evento, lista);
      },
    },
    user: null as { id: string } | null,
    sendMessage: mock(async () => ({ key: { id: 'x' } })),
    sendPresenceUpdate: (...args: unknown[]) => sendPresenceUpdate(...args),
    signalRepository: { lidMapping: { getLIDForPN: (pn: string) => getLIDForPN(pn) } },
    ws: { close: mock(() => {}) },
    logout: mock(async () => {}),
  });
}

mock.module('baileys', () => ({
  makeWASocket: crearFabricaSocket(),
  fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 0], isLatest: true }),
  fetchLatestWaWebVersion: async () => ({ version: [2, 3000, 1], isLatest: true }),
  DisconnectReason: {},
  useMultiFileAuthState: async () => ({ state: {}, saveCreds: async () => {} }),
  isLidUser: (jid?: string) => !!jid?.endsWith('@lid'),
  jidNormalizedUser: (jid: string) => jid,
}));

async function clienteListo(config: EnvConfig = testConfig) {
  manejadores = new Map();
  sendPresenceUpdate = mock(async () => {});
  const { createBaileysClient } = await import('../baileys/client');
  const { createAuthProvider } = await import('../baileys/auth');
  const bus = createEventBus();
  const store = createMockSessionStore();
  const authProvider = await createAuthProvider(store, logger);
  const client = await createBaileysClient(config, bus, authProvider, store, logger);
  await client.start();
  return { bus, client };
}

const TELEFONO = '34600111222@s.whatsapp.net';
const LID = '211617400811648@lid';

describe('a qué chat va el «escribiendo…»', () => {
  beforeEach(() => { getLIDForPN = async (pn) => (pn === TELEFONO ? LID : null); });
  afterEach(() => { manejadores = new Map(); });

  for (const type of ['composing', 'recording', 'paused'] as const) {
    it(`${type} va al LID del contacto`, async () => {
      const { client } = await clienteListo();
      await client.sendPresenceUpdate(TELEFONO, type);
      expect(sendPresenceUpdate.mock.calls).toEqual([[type, LID]]);
      await client.stop();
    });
  }

  it('sin LID conocido, o si la traducción falla, va al teléfono', async () => {
    const { client } = await clienteListo();
    await client.sendPresenceUpdate('34999@s.whatsapp.net', 'composing');
    getLIDForPN = async () => { throw new Error('sin claves'); };
    await client.sendPresenceUpdate(TELEFONO, 'composing');
    expect(sendPresenceUpdate.mock.calls).toEqual([
      ['composing', '34999@s.whatsapp.net'],
      ['composing', TELEFONO],
    ]);
    await client.stop();
  });

  it('si la traducción no contesta, no se queda esperando', async () => {
    const { client } = await clienteListo();
    getLIDForPN = () => new Promise(() => {});
    await client.sendPresenceUpdate(TELEFONO, 'composing');
    expect(sendPresenceUpdate.mock.calls).toEqual([['composing', TELEFONO]]);
    await client.stop();
  });

  it('grupos, LID y la presencia de la línea quedan como están', async () => {
    const { client } = await clienteListo();
    await client.sendPresenceUpdate('123@g.us', 'composing');
    await client.sendPresenceUpdate(LID, 'composing');
    await client.sendPresenceUpdate(TELEFONO, 'available');
    expect(sendPresenceUpdate.mock.calls).toEqual([
      ['composing', '123@g.us'], ['composing', LID], ['available', TELEFONO],
    ]);
    await client.stop();
  });
});
