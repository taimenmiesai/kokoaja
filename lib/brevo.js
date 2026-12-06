'use strict';

// Uutiskirjeen HTML Brevoon. Rakenne on käyttäjän Brevo-kirjepohjasta (kirjepohja.html ja
// taimenmies.html Drivessa): 600 px leveä taulukko, selainlinkki, ylätunniste logolla ja
// navigaatiolla, pääjuttu kuvalla ja painikkeella, kuva/teksti-palstat ja alatunniste.
// Brevon merkinnät: {{ mirror }}, {{ unsubscribe }}, {{ update_profile }} ja
// {{ contact.FIRSTNAME }}. Värit, fontit ja logo tulevat syötetyltä sivustolta.

const { esc, md, plain } = require('./util');

const F = 'Arial, Helvetica, sans-serif';

function firstFamily(stack) {
  const f = String(stack || '').split(',')[0].trim().replace(/^["']|["']$/g, '');
  return /^[A-Za-z][\w\s-]{1,40}$/.test(f) ? f : null;
}

/**
 * @param k  Stefun sisältö kuvien osoitteet ja UTM-linkit valmiina
 * @param a  asetukset: brandName, homeUrl, domain, tagline, nav[], logo, brand (värit, fontit)
 */
function buildBrevoEmail(k, a) {
  const c = a.brand;
  const btnColor = c.cta ? { bg: c.cta, fg: c.onCta || '#ffffff' } : { bg: c.primaryDeep, fg: c.onPrimary || '#ffffff' };
  const head = firstFamily(c.fontHeading);
  const H = head ? `'${head}', ${F}` : F;
  const linkStyle = `color:${c.primaryDeep};text-decoration:underline;font-weight:bold;`;
  const p = (t, extra = '') => `<p style="margin:0 0 15px 0;font-family:${F};font-size:16px;line-height:1.55;color:${c.text};${extra}">${md(t, linkStyle)}</p>`;
  const nav = (a.nav || [])
    .slice(0, 3)
    .map((n) => `<a href="${esc(n.href)}" style="color:${c.text};">${esc(n.text)}</a>`)
    .join(' &nbsp;·&nbsp; ');
  const logo = a.logo
    ? `<img src="${esc(a.logo)}" alt="${esc(a.brandName)}" height="44" style="display:inline-block;height:44px;width:auto;border:0;">`
    : `<span style="font-family:${H};font-size:28px;font-weight:bold;color:${c.dark};">${esc(a.brandName)}</span>`;
  const btn = (href, text, extra = '') =>
    `<a class="btn" href="${esc(href)}"${extra} style="display:inline-block;background:${btnColor.bg};color:${btnColor.fg} !important;text-decoration:none;font-family:${F};font-size:16px;font-weight:bold;line-height:46px;padding:0 26px;text-align:center;border-radius:8px;">${esc(text)}</a>`;
  const pick = (n, last) => `<div class="col" style="width:285px;${last ? '' : 'padding-right:30px;'}">
    <a href="${esc(n.link)}"><img src="${esc(n.imageUrl)}" alt="${esc(n.imageAlt)}" width="285" style="border-radius:8px;width:100%;display:block;border:0;"></a>
    <p style="margin:15px 0 4px;font-family:${F};font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${c.primaryDeep};">${esc(n.kicker)}</p>
    <h3 style="margin:0 0 6px 0;font-family:${H};font-size:21px;line-height:1.25;color:${c.dark};">${esc(n.title)}</h3>
    ${p(n.text)}
    <p style="margin:0;font-family:${F};font-size:16px;"><a href="${esc(n.link)}" style="${linkStyle}">${esc(n.linkText)} →</a></p>
  </div>`;

  return `<!DOCTYPE html>
<html lang="fi" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<title>${esc(k.subject)}</title>
<!-- Aiherivi: ${esc(k.subject)} -->
<!-- Esikatseluteksti: ${esc(k.preheader)} -->
<style>
  body{margin:0;padding:0;background:${c.light};-webkit-text-size-adjust:100%;}
  table{border-collapse:collapse;}
  img{border:0;display:block;max-width:100%;height:auto;}
  .col{display:inline-block;vertical-align:top;}
  @media only screen and (max-width:600px){
    .wrap{width:100% !important;}
    .col{display:block !important;width:100% !important;padding:0 0 22px 0 !important;}
    .pad{padding-left:18px !important;padding-right:18px !important;}
    h1{font-size:26px !important;}
    .btn{display:block !important;}
  }
</style>
</head>
<body>
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(k.preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<center style="background:${c.light};">
<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" style="width:600px;margin:0 auto;background:#ffffff;">

<!-- 1 · Selainlinkki -->
<tr><td style="background:${c.light};padding:8px 30px;text-align:center;">
  <p style="margin:0;font-family:${F};font-size:12px;color:#858588;">Eikö kirje näy oikein? <a href="{{ mirror }}" style="color:#858588;">Avaa selaimessa</a></p>
</td></tr>

<!-- 2 · Ylätunniste: logo + navigaatio + jakaja -->
<tr><td class="pad" style="padding:24px 30px 0;text-align:center;">
  <a href="${esc(a.homeUrl)}" style="text-decoration:none;">${logo}</a>
  ${a.tagline ? `<p style="margin:8px 0 0;font-family:${F};font-size:12px;letter-spacing:1px;color:${c.primaryDeep};">${esc(a.tagline)}</p>` : ''}
  ${nav ? `<p style="margin:16px 0 0;font-family:${F};font-size:14px;">${nav}</p>` : ''}
  <div style="border-top:3px solid ${c.dark};margin:22px 0 0;"></div>
</td></tr>

<!-- 3 · Pääjuttu: otsikko ja ingressi ennen kuvaa -->
<tr><td class="pad" style="padding:28px 30px 8px;">
  <p style="margin:0 0 8px;font-family:${F};font-size:13px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;color:${c.primaryDeep};">${esc(k.kicker)}</p>
  <h1 style="margin:0 0 14px;font-family:${H};font-size:32px;line-height:1.2;color:${c.dark};">${esc(k.headline)}</h1>
  <p style="margin:0 0 15px 0;font-family:${F};font-size:17px;line-height:1.55;color:${c.text};">Hei {{ contact.FIRSTNAME | default : '' }}! ${md(k.intro, linkStyle)}</p>
</td></tr>

<!-- 4 · Pääkuva -->
<tr><td class="pad" style="padding:8px 30px;">
  <a href="${esc(k.heroLink)}"><img src="${esc(k.heroUrl)}" width="540" alt="${esc(k.heroAlt)}" style="border-radius:8px;width:100%;display:block;border:0;"></a>
</td></tr>

<!-- 5 · Teksti, lista, hyötylaatikko ja pää-CTA -->
<tr><td class="pad" style="padding:20px 30px 28px;">
  ${k.paragraphs.map((t) => p(t)).join('\n  ')}
  <h4 style="margin:8px 0 10px;font-family:${F};font-size:18px;color:${c.dark};">${esc(k.listTitle)}</h4>
  <ul style="margin:0 0 18px;padding-left:22px;font-family:${F};font-size:16px;line-height:1.5;color:${c.text};">${k.list.map((t) => `<li style="margin:0 0 6px;">${md(t, linkStyle)}</li>`).join('')}</ul>
  <div style="background:${c.light};border-left:6px solid ${c.primary};padding:14px 18px;margin:0 0 22px;">${p(k.benefit, 'margin:0;')}</div>
  <div style="text-align:center;">${btn(k.ctaLink, k.ctaText, ' data-paa-cta="1"')}</div>
</td></tr>

<!-- 6 · Kaksi nostoa 6-6 -->
<tr><td class="pad" style="padding:10px 30px 20px;border-top:1px solid #EBEBF3;">
  <h2 style="margin:20px 0 16px;font-family:${H};font-size:24px;line-height:1.2;color:${c.dark};">${esc(k.picksTitle)}</h2>
  ${k.picks.map((n, i) => pick(n, i === k.picks.length - 1)).join('')}
</td></tr>

<!-- 7 · Allekirjoitus -->
<tr><td class="pad" style="padding:10px 30px 28px;">
  ${p(`**${k.signature}**`)}
  ${k.ps ? p(`**P.S.** ${k.ps}`, 'font-size:15px;') : ''}
</td></tr>

<!-- 8 · Alatunniste -->
<tr><td style="background:${c.dark};padding:26px 20px;text-align:center;">
  <h4 style="margin:0 0 4px;font-family:${H};color:#ffffff;font-size:18px;">${esc(a.brandName)}</h4>
  <p style="margin:0 0 12px;font-family:${F};font-size:14px;"><a href="${esc(a.homeUrl)}" style="color:#ffffff;">${esc(a.domain)}</a></p>
  <p style="margin:0 0 8px;font-family:${F};font-size:13px;color:#DADADA;">[Yrityksen osoite]</p>
  <p style="margin:0 0 8px;font-family:${F};font-size:13px;color:#DADADA;">Saat tämän viestin, koska tilasit ${esc(a.brandName)}-uutiskirjeen.</p>
  <p style="margin:0;font-family:${F};font-size:13px;"><a href="{{ unsubscribe }}" target="_blank" style="color:#ffffff;">Peru tilaus</a> &nbsp;·&nbsp; <a href="{{ update_profile }}" target="_blank" style="color:#ffffff;">Päivitä tietosi</a></p>
</td></tr>

</table>
</center>
</body>
</html>`;
}

/** Tekstiversio Brevoon. */
function buildBrevoText(k, a) {
  return [
    k.headline,
    '',
    `Hei {{ contact.FIRSTNAME | default : '' }}! ${plain(k.intro)}`,
    '',
    ...k.paragraphs.map((t) => plain(t) + '\n'),
    k.listTitle,
    ...k.list.map((t) => '- ' + plain(t)),
    '',
    plain(k.benefit),
    '',
    `${k.ctaText}: ${k.ctaLink}`,
    '',
    k.picksTitle,
    ...k.picks.map((n) => `- ${n.title}: ${plain(n.text)} ${n.link}`),
    '',
    k.signature,
    k.ps ? `\nP.S. ${plain(k.ps)}` : '',
    '',
    '---',
    `${a.brandName} · ${a.homeUrl}`,
    'Peru tilaus: {{ unsubscribe }}',
  ].join('\n');
}

/** Mitä Brevon kampanjarajapintaan (POST /v3/emailCampaigns) lähetettäisiin (ei lähetetä). */
function brevoApiPreview(k, { brandName, sendAt, campaignName }) {
  return {
    name: campaignName,
    subject: k.subject,
    previewText: k.preheader,
    sender: { name: brandName, email: 'BREVO_LAHETTAJA@esimerkki.fi' },
    htmlContent: '(uutiskirje-brevo.html)',
    recipients: { listIds: ['BREVO_LISTA_ID'] },
    ...(sendAt ? { scheduledAt: sendAt } : {}),
    inlineImageActivation: false,
    mirrorActive: true,
  };
}

module.exports = { buildBrevoEmail, buildBrevoText, brevoApiPreview };
