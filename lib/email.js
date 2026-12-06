'use strict';

// Uutiskirjeen HTML Custobariin. Rakenne on Stefun (taimenmiesai/sahkoposti) pohjasta:
// Custobarin kirjemoduulit (Header, Text, Title, Hero image, Title + text + button,
// Line divider, Product × 2, Footer) luokkineen ja data-attribuutteineen, jotta
// Custobarin editori tunnistaa lohkot. Värit tulevat syötetyltä sivustolta.

const { esc, md, plain } = require('./util');

const F = 'Helvetica, Arial, sans-serif';

function modul(title, id, utm, bg, pad, inner) {
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" class="cb-module" data-generator-module-id="${id}" data-generator-module-title="${title}" data-utm-content="${utm}">
  <tr>
    <th align="center" valign="top" class="cb-mutable-bg-color padding-on-mobile" data-bg-color-name="Module background colour" bgcolor="${bg}" style="padding: ${pad}; font-weight: normal;">
      <!--[if mso]> <table><tr><th align="center" width="700" style="width: 700px; padding: 0;"> <![endif]-->
      ${inner}
      <!--[if mso]> </th></tr></table> <![endif]-->
    </th>
  </tr>
</table>`;
}

/**
 * @param k   Stefun sisältö (emailSchema) kuvien osoitteet ja UTM-linkit valmiina
 * @param a   asetukset: brandName, siteUrl, tagline, nav[], brand (värit)
 */
function buildEmail(k, a) {
  const c = a.brand;
  // Brändin CTA-väri painikkeessa, jos valkoinen teksti erottuu siitä; muuten pääväri tummennettuna.
  const btn = c.cta && c.onCta === '#FFFFFF' ? c.cta : c.primaryDeep;
  const link = (u) => esc(u);
  const linkStyle = `color: ${c.primaryDeep}; text-decoration: underline; font-weight: bold;`;
  const p = (t, extra = '') =>
    `<p style="margin: 0 0 14px 0; font-family: ${F}; font-size: 16px; line-height: 24px; font-weight: normal; color: ${c.text};${extra}">${md(t, linkStyle)}</p>`;
  const navLinks = (a.nav || [])
    .slice(0, 3)
    .map((n) => `<a href="${link(n.href)}" target="_blank" style="color: ${c.dark}; text-decoration: none; font-weight: bold;">${esc(n.text)}</a>`)
    .join('&nbsp;&nbsp;&nbsp;');
  const logo = a.logo
    ? `<img src="${esc(a.logo)}" alt="${esc(a.brandName)}" height="36" style="display: block; height: 36px; width: auto; border: 0;">`
    : `<span style="display: inline-block; width: 14px; height: 14px; border-radius: 7px; background-color: ${c.primary}; vertical-align: middle; font-size: 1px; line-height: 1px;">&nbsp;</span><span style="font-family: ${F}; font-size: 22px; line-height: 26px; font-weight: 800; color: ${c.dark}; vertical-align: middle;">&nbsp;${esc(a.brandName)}</span>`;

  const header = `<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" class="cb-module" style="border-collapse: collapse; max-width: 790px;" data-generator-module-id="0551c7b1088a5d5416b6a4770522b5d7-0" data-generator-module-title="Header" data-utm-content="header">
  <tr>
    <th align="center" valign="top" class="cb-mutable-bg-color padding-on-mobile" data-bg-color-name="Module background colour" bgcolor="#ffffff" style="padding: 12px 45px 16px 45px; border-bottom: 1px solid #EBEBF3;">
      <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 700px;">
        <tr class="hide"><td colspan="2" align="right" style="padding: 0 0 8px 0;"><a href="--weblink--" target="_blank" style="font-family: ${F}; font-size: 13px; color: #656565; text-decoration: underline;">Avaa selaimessa</a></td></tr>
        <tr>
          <td align="left" valign="middle"><a href="${link(a.homeUrl)}" target="_blank" style="text-decoration: none;">${logo}</a>
            ${a.tagline ? `<div style="font-family: ${F}; font-size: 12px; line-height: 16px; color: #656565; margin-top: 4px;">${esc(a.tagline)}</div>` : ''}</td>
          <td align="right" valign="middle" class="hide-on-mobile" style="font-family: ${F}; font-size: 14px; line-height: 18px;">${navLinks}</td>
        </tr>
      </table>
    </th>
  </tr>
</table>`;

  const title = modul(
    'Title',
    'a3f1b2c4d5e6f708192a3b4c5d6e7f80-0',
    'title',
    '#ffffff',
    '28px 45px 8px 45px',
    `<div class="cb-module-wysiwyg paragraph" style="max-width: 700px; margin: 0 0 8px 0; font-family: ${F}; font-size: 13px; line-height: 18px; font-weight: bold; letter-spacing: 1.5px; text-transform: uppercase; color: ${c.primaryDeep}; text-align: left;">${esc(k.kicker)}</div>
<h1 class="headline cb-module-wysiwyg h1" style="max-width: 700px; margin: 0 0 14px 0; font-family: ${F}; font-size: 28px; line-height: 34px; color: ${c.dark}; font-weight: 800; text-align: left;">${esc(k.headline)}</h1>
<div class="cb-module-wysiwyg paragraph" style="max-width: 700px; margin: 0; font-family: ${F}; font-size: 17px; line-height: 26px; font-weight: normal; color: ${c.text}; text-align: left;">Hei --first_name--! ${md(k.intro, linkStyle)}</div>`
  );

  const hero = `<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" class="cb-module" data-generator-module-id="5c13742a04adc7b1088a5d5416b6a477-0" data-generator-module-title="Hero image" data-utm-content="hero">
  <tr><th align="center" valign="top" style="padding: 16px 0;">
    <a href="${link(k.heroLink)}" target="_blank"><img src="${esc(k.heroUrl)}" width="790" alt="${esc(k.heroAlt)}" border="0" style="display: block; width: 100%; height: auto; font-family: ${F}; font-size: 14px; color: ${c.text};" class="cb-module-image"></a>
  </th></tr>
</table>`;

  const main = modul(
    'Title + text + button',
    '30426db45c13742a04ad731060627b43-0',
    'title-text-button',
    '#ffffff',
    '8px 45px 28px 45px',
    `<div class="cb-module-wysiwyg paragraph" style="max-width: 700px; text-align: left;">
${k.paragraphs.map((t) => p(t)).join('\n')}
<p style="margin: 8px 0 8px 0; font-family: ${F}; font-size: 18px; line-height: 24px; font-weight: 800; color: ${c.dark};">${esc(k.listTitle)}</p>
<ul style="margin: 0 0 16px 0; padding-left: 22px; font-family: ${F}; font-weight: normal; font-size: 16px; line-height: 24px; color: ${c.text};">${k.list
      .map((t) => `<li style="margin: 0 0 6px 0;">${md(t, linkStyle)}</li>`)
      .join('')}</ul>
</div>
<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 700px; margin: 0 0 22px 0;"><tr>
<th bgcolor="${c.light}" class="cb-module-wysiwyg paragraph" style="background-color: ${c.light}; border-left: 6px solid ${c.primary}; padding: 14px 18px; font-family: ${F}; font-size: 16px; line-height: 24px; font-weight: normal; color: ${c.text}; text-align: left;">${md(k.benefit, linkStyle)}</th>
</tr></table>
<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin: 0 auto 0 0;"><tr><td style="border-radius: 6px; background: ${btn};">
<a href="${link(k.ctaLink)}" data-paa-cta="1" data-bg-color-name="Button background colour" class="btn cb-product-link cb-mutable-bg-color" style="padding: 15px 24px; display: inline-block; font-size: 16px; line-height: 18px; font-family: ${F}; font-weight: bold; text-decoration: none; background-color: ${btn}; border-radius: 6px;">&nbsp;<span data-fg-color-name="Button text color" class="btn-txt cb-module-inline cb-mutable-fg-color" data-editor-widget="text-line" data-editor-title="Button link and text" style="color: #ffffff;">${esc(k.ctaText)} &rarr;</span>&nbsp;</a>
</td></tr></table>`
  );

  const divider = modul(
    'Line divider',
    '6cb6dcdc733417c35275041ba5c710d0-1',
    'divider',
    '#ffffff',
    '0 45px',
    `<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 700px;"><tr><td style="border-top: 1px solid #EBEBF3; font-size: 1px; line-height: 1px;">&nbsp;</td></tr></table>`
  );

  const picksTitle = modul(
    'Title',
    'a3f1b2c4d5e6f708192a3b4c5d6e7f80-1',
    'picks-title',
    '#ffffff',
    '24px 45px 4px 45px',
    `<h2 class="headline cb-module-wysiwyg h2" style="max-width: 700px; margin: 0; font-family: ${F}; font-size: 22px; line-height: 28px; color: ${c.dark}; font-weight: 800; text-align: left;">${esc(k.picksTitle)}</h2>`
  );

  const pickCell = (n, i) => `<th class="stack-column" width="50%" valign="top" style="padding: 0;">
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
        <tr><th align="left" style="padding: 15px;"><a href="${link(n.link)}" target="_blank"><img src="${esc(n.imageUrl)}" width="350" alt="${esc(n.imageAlt)}" class="cb-module-image product-image" border="0" style="display: block; width: 100%; max-width: 350px; height: auto; border-radius: 8px;"></a></th></tr>
        <tr><th align="left" style="padding: 0 15px 6px 15px;"><div class="cb-module-wysiwyg paragraph" style="margin: 0; font-family: ${F}; font-size: 12px; line-height: 16px; font-weight: bold; letter-spacing: 1px; text-transform: uppercase; color: ${c.primaryDeep}; text-align: left;">${esc(n.kicker)}</div></th></tr>
        <tr><th align="left" style="padding: 0 15px 8px 15px;"><div class="cb-module-wysiwyg cb-product-title title" style="font-size: 19px; line-height: 24px; font-family: ${F}; font-weight: bold; color: ${c.dark}; text-align: left;">${esc(n.title)}</div></th></tr>
        <tr><th align="left" style="padding: 0 15px 10px 15px;"><div class="cb-module-wysiwyg cb-product-description paragraph" style="margin: 0; font-family: ${F}; font-size: 15px; line-height: 22px; font-weight: normal; color: ${c.text}; text-align: left;">${md(n.text, linkStyle)}</div></th></tr>
        <tr><th align="left" style="padding: 0 15px 15px 15px; text-align: left;"><a href="${link(n.link)}" class="cb-product-link" target="_blank" style="font-family: ${F}; font-size: 16px; line-height: 22px; font-weight: bold; color: ${c.primaryDeep}; text-decoration: underline;"><span class="cb-module-inline" data-editor-widget="text-line" data-editor-title="${i === 0 ? 'Left' : 'Right'} link and text">${esc(n.linkText)} &rarr;</span></a></th></tr>
      </table>
    </th>`;

  const picks = `<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" class="cb-module cb-spec-no-prices" data-generator-module-id="b3b8071aa25101313a6bcd027d55c141-0" data-generator-module-title="Product × 2" data-utm-content="products-x2">
  <tr><th align="center" valign="top" bgcolor="#ffffff" style="padding: 0 30px 10px 30px;">
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 730px;"><tr>
    ${k.picks.map(pickCell).join('\n')}
    </tr></table>
  </th></tr>
</table>`;

  const sign = modul(
    'Text',
    'dc747a021833a44513a75485b137b7d3-0',
    'allekirjoitus',
    '#ffffff',
    '24px 45px 28px 45px',
    `<div class="cb-module-wysiwyg paragraph" style="max-width: 700px; margin: 0; font-family: ${F}; font-size: 16px; line-height: 24px; font-weight: normal; color: ${c.text}; text-align: left;">
  <p style="margin: 0 0 16px 0;"><strong>${esc(k.signature)}</strong></p>
  ${k.ps ? `<p style="margin: 0; font-size: 15px; line-height: 22px;"><strong style="color: ${c.dark};">P.S.</strong> ${md(k.ps, linkStyle)}</p>` : ''}
</div>`
  );

  const footer = `<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" class="cb-module" style="border-collapse: collapse; max-width: 790px;" data-generator-module-id="bd524d400512ca74d141817cd717cd7e-0" data-generator-module-title="Footer" data-utm-content="footer">
  <tr><th align="center" valign="top" class="cb-mutable-bg-color padding-on-mobile" data-bg-color-name="Module background colour" bgcolor="${c.dark}" style="padding: 28px 45px;">
    <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 700px;">
      <tr><td align="left" valign="top" style="border-left: 6px solid ${c.primary}; padding: 2px 0 2px 16px; font-family: ${F};">
        <p style="margin: 0 0 6px 0; font-family: ${F}; font-size: 20px; line-height: 26px; font-weight: 800; color: #ffffff;">${esc(a.brandName)}</p>
        <p style="margin: 0; font-family: ${F}; font-size: 14px; line-height: 21px; color: #E6E6E6;"><a href="${link(a.homeUrl)}" target="_blank" style="color: #ffffff; text-decoration: underline;">${esc(a.domain)}</a></p>
      </td></tr>
      <tr><td align="left" valign="top" style="padding: 16px 0 0 0; font-family: ${F}; font-size: 12px; line-height: 20px; font-weight: normal; color: #DADADA; text-align: left;">
        Saat tämän viestin, koska olet tilannut ${esc(a.brandName)}-uutiskirjeen. Mikäli et halua jatkossa vastaanottaa uutiskirjettä, <a href="--unsubscribe_link--" style="text-decoration: underline; color: #ffffff;">peru tilaus tästä</a>.
        <br>Lähettäjä: CUSTOBAR_LAHETTAJA. <a href="CUSTOBAR_TIETOSUOJASELOSTE" style="text-decoration: underline; color: #ffffff;">Tietosuojaseloste</a>.
      </td></tr>
    </table>
  </th></tr>
</table>`;

  return `<!DOCTYPE html>
<html lang="fi">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<meta name="x-apple-disable-message-reformatting">
<title>${esc(k.subject)}</title>
<style data-premailer="ignore">
th { font-weight: normal; }
html, body { margin: 0 auto !important; padding: 0 !important; width: 100% !important; }
* { -ms-text-size-adjust: 100%; -webkit-text-size-adjust: 100%; }
table, td { mso-table-lspace: 0pt !important; mso-table-rspace: 0pt !important; }
img { -ms-interpolation-mode: bicubic; }
@media screen and (max-width: 600px) {
  .stack-column { display: block !important; width: 100% !important; max-width: 100% !important; }
  .padding-on-mobile { padding-left: 20px !important; padding-right: 20px !important; }
  .hide-on-mobile { display: none !important; }
}
</style>
</head>
<body width="100%" style="margin: 0; padding: 0 !important; background-color: #F4F4F4;">
<div style="max-height: 0; overflow: hidden; mso-hide: all;" aria-hidden="true">${esc(k.preheader)}&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;</div>
<table align="center" cellspacing="0" cellpadding="0" border="0" width="100%" style="width: 100%; border-collapse: collapse; max-width: 790px; background: #ffffff;" class="bg-container">
<tbody><tr><th align="center" style="padding: 0;" class="cb-module-wrapper">
${header}
${title}
${hero}
${main}
${divider}
${picksTitle}
${picks}
${sign}
${footer}
</th></tr></tbody></table>
</body>
</html>`;
}

/** Tekstiversio. */
function buildText(k, a) {
  return [
    k.headline,
    '',
    `Hei --first_name--! ${plain(k.intro)}`,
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
    'Peru tilaus: --unsubscribe_link--',
  ].join('\n');
}

module.exports = { buildEmail, buildText };
