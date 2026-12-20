const nodemailer = require('nodemailer');

const FROM_NAME = process.env.MAIL_FROM_NAME || 'Treasure Hunt';
let gmail = null;

async function sendZepto(mail) {
  const token = process.env.ZEPTOMAIL_TOKEN.startsWith('Zoho-enczapikey') ? process.env.ZEPTOMAIL_TOKEN : `Zoho-enczapikey ${process.env.ZEPTOMAIL_TOKEN}`;
  const res = await fetch(`https://${process.env.ZEPTOMAIL_HOST || 'api.zeptomail.in'}/v1.1/email`, {
    method: 'POST',
    headers: { authorization: token, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      from: { address: process.env.ZEPTOMAIL_FROM, name: FROM_NAME },
      to: [{ email_address: { address: mail.to } }],
      subject: mail.subject,
      htmlbody: mail.html,
      textbody: mail.text,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`status ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
}

async function sendBrevo(mail) {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { name: FROM_NAME, email: process.env.BREVO_SENDER },
      to: [{ email: mail.to }],
      subject: mail.subject,
      htmlContent: mail.html,
      textContent: mail.text,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`status ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
}

async function sendGmail(mail) {
  if (!gmail) {
    gmail = nodemailer.createTransport({
      service: 'gmail',
      pool: true,
      maxConnections: 3,
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s/g, '') },
    });
  }
  await gmail.sendMail({ from: `"${FROM_NAME}" <${process.env.GMAIL_USER}>`, to: mail.to, subject: mail.subject, html: mail.html, text: mail.text });
}

function senders() {
  const list = [];
  if (process.env.ZEPTOMAIL_TOKEN && process.env.ZEPTOMAIL_FROM) list.push(['ZeptoMail', sendZepto]);
  if (process.env.BREVO_API_KEY && process.env.BREVO_SENDER) list.push(['Brevo', sendBrevo]);
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) list.push(['Gmail', sendGmail]);
  return list;
}

async function sendMail(mail) {
  const list = senders();
  if (!list.length) {
    if (process.env.NODE_ENV === 'production') throw new Error('No email service is set up.');
    console.log(`[email not set up] To ${mail.to}: ${mail.subject}`);
    return 'console';
  }
  for (const [name, send] of list) {
    try {
      await send(mail);
      return name;
    } catch (err) {
      console.error(`${name} could not send to ${mail.to}:`, err.message);
    }
  }
  throw new Error('Every email service failed.');
}

function codeMail(to, teamName, code) {
  const subject = `${code} is your Treasure Hunt login code`;
  const text = `Hi ${teamName},\n\nYour login code is ${code}\n\nKeep this email. The same code works for 24 hours, so you can use it again if you log out or change phones. If you did not ask for this code, you can ignore this email.\n\nTreasure Hunt`;
  const html = `<div style="font-family:Segoe UI,Roboto,Arial,sans-serif;background:#05070d;padding:32px 16px">
  <div style="max-width:420px;margin:0 auto;background:#0f172a;border:1px solid #1e293b;border-radius:16px;padding:28px;color:#e2e8f0">
    <div style="font-weight:900;letter-spacing:2px;color:#67e8f9">TREASURE HUNT</div>
    <p style="margin:18px 0 6px">Hi ${teamName.replace(/[<>&"]/g, '')},</p>
    <p style="margin:0 0 18px;color:#94a3b8">Here is your login code:</p>
    <div style="font:900 34px/1 Consolas,Menlo,monospace;letter-spacing:10px;color:#ffffff;background:#020617;border:1px solid #334155;border-radius:12px;padding:18px;text-align:center">${code}</div>
    <p style="margin:18px 0 0;color:#94a3b8;font-size:13px">Keep this email. The same code works for 24 hours, so you can use it again if you log out or change phones. If you did not ask for this code, you can ignore this email.</p>
  </div>
</div>`;
  return { to, subject, text, html };
}

function mailServices() {
  return senders().map(([name]) => name);
}

module.exports = { sendMail, codeMail, mailServices };
