/**
 * E-mail de campanha Black Friday (marketing) — enviado por scripts/send-blackfriday.js.
 */

const SITE_URL = 'https://hrstorept.com';

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function firstName(full) {
  const n = String(full ?? '').trim().split(/\s+/)[0];
  return n || '';
}

/** @param {{ customerName?: string }} payload */
function build({ customerName } = {}) {
  const fn = firstName(customerName);
  const greeting = fn ? `Olá ${fn},` : 'Olá,';

  const subject = 'Black Friday na HR Store: 15% em todo o site + portes grátis';

  const text = `${greeting}

A Black Friday da HR Store já começou e vai até domingo, 29 de novembro!

• 15% de desconto em todo o site
• Portes grátis para Portugal continental

O desconto já é aplicado automaticamente no site, não precisas de código. Só de sexta a domingo, não deixes para a última hora!

Ver as ofertas: ${SITE_URL}

Obrigado por fazeres parte da HR Store.
— HR Store

Não queres receber estes emails? Responde a esta mensagem com "SAIR" e removemos o teu contacto.
`.trim();

  const html = `
<!DOCTYPE html>
<html lang="pt">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"/></head>
<body style="font-family:system-ui,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;background:#fafafa;margin:0;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;border:1px solid #e8e8e8;overflow:hidden">
    <div style="background:#111;color:#fff;text-align:center;padding:32px 24px">
      <div style="font-size:13px;letter-spacing:3px;text-transform:uppercase;color:#bbb">HR Store</div>
      <div style="font-size:34px;font-weight:800;margin-top:6px">BLACK FRIDAY</div>
      <div style="font-size:20px;margin-top:10px"><strong>15% de desconto</strong> em todo o site</div>
      <div style="font-size:16px;margin-top:4px;color:#ddd">+ portes grátis para Portugal continental</div>
      <div style="font-size:13px;margin-top:12px;color:#bbb">De sexta a domingo · até 29 de novembro</div>
    </div>
    <div style="padding:28px">
      <p>${escapeHtml(greeting)}</p>
      <p>A <strong>Black Friday da HR Store já começou</strong> e vai <strong>até domingo, 29 de novembro</strong>! Aproveita:</p>
      <ul style="padding-left:20px;margin:12px 0">
        <li><strong>15% de desconto</strong> em todo o site</li>
        <li><strong>Portes grátis</strong> para Portugal continental</li>
      </ul>
      <p>O desconto já é aplicado automaticamente no site, não precisas de código. Só de sexta a domingo, não deixes para a última hora!</p>
      <p style="text-align:center;margin:28px 0">
        <a href="${SITE_URL}" style="background:#111;color:#fff;text-decoration:none;padding:14px 28px;border-radius:6px;font-weight:600;display:inline-block">Ver as ofertas</a>
      </p>
      <p style="color:#555">Obrigado por fazeres parte da HR Store.</p>
    </div>
    <div style="padding:16px 28px;background:#f4f4f4;font-size:12px;color:#777">
      Não queres receber estes emails? Responde a esta mensagem com "SAIR" e removemos o teu contacto.
    </div>
  </div>
</body>
</html>`.trim();

  return { subject, text, html };
}

module.exports = { build };
