const fs = require('fs');
const path = require('path');

const baileys = path.join(__dirname, '..', 'node_modules', 'baileys', 'lib', 'Utils');

if (!fs.existsSync(baileys)) {
  console.log('baileys not installed, skipping patch');
  process.exit(0);
}

// ─── 1. El JID de descifrado prefiere el teléfono al LID ──────────────────────

patch(
  path.join(baileys, 'decode-wa-message.js'),
  'getPNForLID',
  `export const getDecryptionJid = async (sender, repository) => {
    if (isLidUser(sender) || isHostedLidUser(sender)) {
        return sender;
    }`,
  `export const getDecryptionJid = async (sender, repository) => {
    if (isLidUser(sender) || isHostedLidUser(sender)) {
        const mapped = await repository.lidMapping?.getPNForLID(sender);
        return mapped || sender;
    }`,
  'getDecryptionJid prefers PN over LID',
);

// ─── 2. Se cuentan los registros ilegibles de la agenda ───────────────────────
//
// WhatsApp devuelve snapshots de app-state con registros que este protocolo no sabe decodificar
// («invalid wire type 7», «index out of range»). Baileys ≥ 7.3 ya se los salta sin abandonar la
// colección, pero no dice cuántos. Se cuentan en `globalThis` para que `/api/contacts/resync`
// pueda decir cuántos se perdieron en vez de callarlo.

patch(
  path.join(baileys, 'chat-utils.js'),
  '__wacoreAppStateSkipped',
  `            // decrypted but not a SyncActionData — skip this record like a decrypt failure,`,
  `            globalThis.__wacoreAppStateSkipped = (globalThis.__wacoreAppStateSkipped || 0) + 1;
            // decrypted but not a SyncActionData — skip this record like a decrypt failure,`,
  'app-state snapshot counts unreadable records',
);

function patch(file, marca, original, parcheado, descripcion) {
  if (!fs.existsSync(file)) {
    console.log(`baileys: ${path.basename(file)} not found, skipping patch`);
    return;
  }

  const content = fs.readFileSync(file, 'utf8');

  if (content.includes(marca)) {
    console.log(`baileys already patched: ${descripcion}`);
    return;
  }

  if (!content.includes(original)) {
    console.log(`baileys source format different, patch may need update: ${descripcion}`);
    return;
  }

  fs.writeFileSync(file, content.replace(original, parcheado));
  console.log(`baileys patched: ${descripcion}`);
}
