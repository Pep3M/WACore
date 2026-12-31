import { describe, expect, it } from 'bun:test';
import { normalizeMessage } from '../core/normalize-message';

const YO = ['34600000001:7@s.whatsapp.net', '999000:7@lid'];

function deGrupo(message: Record<string, unknown>, key: Record<string, unknown> = {}) {
  return {
    key: {
      id: 'G1',
      remoteJid: '120363000000000001@g.us',
      fromMe: false,
      participant: '111222:3@lid',
      participantAlt: '34600111222@s.whatsapp.net',
      ...key,
    },
    messageTimestamp: 1_700_000_000,
    pushName: 'Ana',
    message,
    _me: YO,
  };
}
const texto = (contextInfo?: Record<string, unknown>) => ({
  extendedTextMessage: { text: 'hola', contextInfo },
});

describe('mensajes de grupo', () => {
  it('dice quién escribe, por teléfono si se conoce y si no por LID', () => {
    expect(normalizeMessage(deGrupo({ conversation: 'hola' }))).toMatchObject({
      sender: '34600111222@s.whatsapp.net', mentions: [], addressedToMe: false,
    });
    expect(normalizeMessage(deGrupo({ conversation: 'hola' }, { participantAlt: undefined }))?.sender).toBe('111222@lid');
  });

  it('reconoce a la línea mencionada por teléfono o por LID', () => {
    for (const jid of ['34600000001@s.whatsapp.net', '999000@lid']) {
      const n = normalizeMessage(deGrupo(texto({ mentionedJid: [jid] })));
      expect(n?.mentions).toEqual([jid]);
      expect(n?.addressedToMe).toBe(true);
    }
    expect(normalizeMessage(deGrupo(texto({ mentionedJid: ['34600999999@s.whatsapp.net'] })))?.addressedToMe).toBe(false);
  });

  it('reconoce que citan a la línea, también con una nota de voz', () => {
    const cita = { stanzaId: 'M0', participant: '999000@lid', quotedMessage: { conversation: 'antes' } };
    expect(normalizeMessage(deGrupo(texto(cita)))?.addressedToMe).toBe(true);
    const audio = normalizeMessage(deGrupo({ audioMessage: { ptt: true, contextInfo: cita } }));
    expect(audio?.addressedToMe).toBe(true);
    expect(audio?.quotedMessage?.id).toBe('M0');
    expect(normalizeMessage(deGrupo(texto({ ...cita, participant: '777@lid' })))?.addressedToMe).toBe(false);
  });

  it('sin saber quién es la línea no se da por aludida', () => {
    const raw = { ...deGrupo(texto({ mentionedJid: ['999000@lid'] })), _me: undefined };
    expect(normalizeMessage(raw)?.addressedToMe).toBe(false);
  });

  it('en un uno a uno no añade nada', () => {
    const n = normalizeMessage(deGrupo({ conversation: 'hola' }, { remoteJid: '34600111222@s.whatsapp.net' }));
    expect(n).not.toHaveProperty('sender');
    expect(n).not.toHaveProperty('addressedToMe');
  });
});
