// Must match a sender verified in your Brevo account (Senders, Domains &
// Dedicated IPs → Senders) — Brevo rejects sends from unverified addresses.
const SENDER_EMAIL = 'virtuousdave32@gmail.com';
const SENDER_NAME = 'LeadFlow CRM';

export async function sendBrevoEmail(env, { to, name, subject, html }) {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': env.BREVO_API_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({
      sender: { name: SENDER_NAME, email: SENDER_EMAIL },
      to: [{ email: to, name }],
      subject,
      htmlContent: html
    })
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Brevo send failed: ${res.status} ${text}`);
  }
}
