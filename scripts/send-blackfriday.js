/**
 * Campanha Black Friday.
 *   node scripts/send-blackfriday.js                 -> dry-run (só conta, não envia)
 *   node scripts/send-blackfriday.js --test a@b.pt   -> envia 1 email de teste
 *   node scripts/send-blackfriday.js --send          -> envia a todos os clientes com email
 * Envia 1 email por destinatário (nunca expõe a lista), com pausa entre envios.
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '..', '.env') });
const db = require('../src/config/db');
const emailService = require('../src/services/emailService');
const tpl = require('../src/templates/email/blackFriday');

const DELAY_MS = Number(process.env.CAMPAIGN_DELAY_MS) || 1500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function main() {
  const args = process.argv.slice(2);
  const testIdx = args.indexOf('--test');
  const send = args.includes('--send');

  if (testIdx >= 0) {
    const to = args[testIdx + 1];
    if (!to || !RE.test(to)) throw new Error('Uso: --test email@dominio.pt');
    const { subject, text, html } = tpl.build({ customerName: 'Teste' });
    await emailService.sendMail({ to, subject, text, html });
    console.log('Teste enviado para', to);
    return;
  }

  const { rows } = await db.query(
    `SELECT DISTINCT ON (lower(trim(email))) full_name, lower(trim(email)) AS email
       FROM customers WHERE email IS NOT NULL AND trim(email) <> '' ORDER BY lower(trim(email)), id`,
  );
  const list = rows.filter((r) => RE.test(r.email));
  console.log(`Destinatários: ${list.length}`);
  if (!send) { console.log('Dry-run: nada enviado. Usa --send para enviar.'); return; }

  let ok = 0; const fail = [];
  for (const [i, c] of list.entries()) {
    try {
      const { subject, text, html } = tpl.build({ customerName: c.full_name });
      await emailService.sendMail({ to: c.email, subject, text, html });
      ok++;
    } catch (e) {
      fail.push(`${c.email}: ${e.message}`);
    }
    if ((i + 1) % 25 === 0) console.log(`${i + 1}/${list.length} (ok=${ok}, falhas=${fail.length})`);
    await sleep(DELAY_MS);
  }
  console.log(`Concluído. Enviados=${ok}, falhas=${fail.length}`);
  if (fail.length) console.log(fail.join('\n'));
}

main().then(() => process.exit(0)).catch((e) => { console.error(e.message); process.exit(1); });
