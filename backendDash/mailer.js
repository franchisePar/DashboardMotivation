// E-mails through the Brevo HTTP API (free plan: 300 e-mails a day).
// Needs BREVO_API_KEY and MAIL_FROM ("Dashboard <noreply@yourdomain.com>"
// or just an address) on the server. Without them the admin side still
// works: invitation and reset links are shown to an admin to pass on.

function sender() {
  const raw = String(process.env.MAIL_FROM || "").trim();
  const m = raw.match(/^(.*)<([^>]+)>$/);
  if (m) return { name: m[1].trim().replace(/^"|"$/g, "") || "Dashboard", email: m[2].trim() };
  return raw ? { name: "Reservations Dashboard", email: raw } : null;
}

const mailConfigured = () => Boolean(process.env.BREVO_API_KEY && sender());

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function layout({ title, intro, button, url, outro }) {
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Inter,Segoe UI,Arial,sans-serif;color:#0f172a">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
    <table role="presentation" width="100%" style="max-width:520px;background:#fff;border-radius:16px;padding:32px" cellpadding="0" cellspacing="0">
      <tr><td style="font-size:20px;font-weight:700;padding-bottom:12px">${esc(title)}</td></tr>
      <tr><td style="font-size:15px;line-height:1.55;color:#334155;padding-bottom:24px">${intro}</td></tr>
      <tr><td><a href="${esc(url)}" style="display:inline-block;background:#244bff;color:#fff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px">${esc(button)}</a></td></tr>
      <tr><td style="font-size:12px;line-height:1.5;color:#64748b;padding-top:24px">${outro}<br><br>If the button does not work, open this address:<br><span style="word-break:break-all">${esc(url)}</span></td></tr>
    </table>
  </td></tr></table></body></html>`;
}

async function send({ to, subject, html }) {
  if (!mailConfigured()) throw new Error("E-mail is not set up on the server (BREVO_API_KEY, MAIL_FROM)");
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": process.env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ sender: sender(), to: [{ email: to }], subject, htmlContent: html }),
  });
  if (!r.ok) {
    const text = await r.text().catch(() => "");
    throw new Error(`Brevo refused the e-mail (${r.status}): ${text.slice(0, 200)}`);
  }
}

const templates = {
  invite: ({ url, inviter }) => ({
    subject: "You are invited to the reservations dashboard admin",
    html: layout({
      title: "Admin invitation",
      intro: `${esc(inviter || "An admin")} invited you to manage the reservations dashboard. Choose your password to activate your account.`,
      button: "Accept invitation", url,
      outro: "The link works for 7 days and only once.",
    }),
  }),
  verify: ({ url }) => ({
    subject: "Confirm your e-mail for the dashboard admin",
    html: layout({
      title: "Confirm your e-mail",
      intro: "Confirm this address to finish setting up your admin account.",
      button: "Confirm e-mail", url,
      outro: "The link works for 2 days. If you did not create this account, ignore this e-mail.",
    }),
  }),
  reset: ({ url }) => ({
    subject: "Reset your dashboard admin password",
    html: layout({
      title: "Reset your password",
      intro: "Someone (hopefully you) asked to reset the password of your dashboard admin account.",
      button: "Choose a new password", url,
      outro: "The link works for 1 hour and only once. If you did not ask for this, ignore this e-mail: your password does not change.",
    }),
  }),
};

async function sendTemplate(name, to, vars) {
  const t = templates[name](vars);
  await send({ to, subject: t.subject, html: t.html });
}

module.exports = { mailConfigured, sendTemplate };
