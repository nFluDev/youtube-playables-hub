/**
 * Email Delivery Service for Password Reset & Notifications
 * Uses SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM, APP_BASE_URL
 */
const nodemailer = require('nodemailer');

const SMTP_HOST = process.env.SMTP_HOST;
const SMTP_PORT = parseInt(process.env.SMTP_PORT || '587');
const SMTP_SECURE = process.env.SMTP_SECURE === 'true' || process.env.SMTP_SECURE === '1';
const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASS = process.env.SMTP_PASS;
const MAIL_FROM = process.env.MAIL_FROM || 'Playables Hub <no-reply@gamehost.dev>';
const APP_BASE_URL = process.env.APP_BASE_URL || 'https://gamehost.dev';

let transporter = null;

if (SMTP_HOST && SMTP_USER && SMTP_PASS) {
  try {
    transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_SECURE,
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASS
      }
    });
    console.log(`✓ SMTP mailer configured (${SMTP_HOST}:${SMTP_PORT})`);
  } catch(e) {
    console.warn('[Mailer] Initialization error:', e.message);
  }
} else {
  console.log('ℹ SMTP credentials not fully configured. Password reset links will also be logged to console in dev mode.');
}

async function sendPasswordResetEmail(email, token, username) {
  const resetUrl = `${APP_BASE_URL}/#resetToken=${token}`;

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0b0e14; color: #f0f3f6; margin: 0; padding: 24px; }
        .card { max-width: 500px; margin: 0 auto; background: #161b22; border-radius: 12px; padding: 32px; border: 1px solid rgba(255,255,255,0.1); }
        .logo { font-size: 28px; margin-bottom: 16px; color: #ff0033; font-weight: bold; }
        h2 { font-size: 20px; color: #fff; margin-bottom: 12px; }
        p { font-size: 14px; color: #8b949e; line-height: 1.6; }
        .btn { display: inline-block; background: #ff0033; color: #ffffff !important; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; margin: 24px 0; }
        .code-box { background: #0b0e14; border: 1px solid #30363d; padding: 10px; border-radius: 6px; font-family: monospace; font-size: 13px; color: #58a6ff; word-break: break-all; }
        .footer { font-size: 12px; color: #484f58; margin-top: 24px; text-align: center; }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="logo">🎮 YouTube Playables Hub</div>
        <h2>Şifre Sıfırlama Talebi</h2>
        <p>Merhaba <b>${username || 'Oyuncu'}</b>,</p>
        <p>Hesabınız için bir şifre sıfırlama talebinde bulunuldu. Şifrenizi yenilemek için aşağıdaki butona tıklayabilirsiniz:</p>
        <div style="text-align: center;">
          <a href="${resetUrl}" class="btn">Şifremi Sıfırla</a>
        </div>
        <p>Buton çalışmıyorsa aşağıdaki bağlantıyı tarayıcınıza kopyalayabilirsiniz:</p>
        <div class="code-box">${resetUrl}</div>
        <p style="margin-top: 16px; font-size: 12px;">Bu bağlantı 1 saat boyunca geçerlidir. Talebi siz yapmadıysanız bu e-postayı güvenle yok sayabilirsiniz.</p>
        <div class="footer">YouTube Playables Hub • Güvenli Oyun Sistemi</div>
      </div>
    </body>
    </html>
  `;

  if (transporter) {
    try {
      const info = await transporter.sendMail({
        from: MAIL_FROM,
        to: email,
        subject: 'Şifre Sıfırlama Bağlantınız - YouTube Playables Hub',
        html: html
      });
      console.log(`[Mailer] Reset email successfully sent to ${email} (messageId: ${info.messageId})`);
      return { success: true, messageId: info.messageId };
    } catch(err) {
      console.error(`[Mailer] Error sending reset email to ${email}:`, err.message);
      // Fallback log
      console.log(`[Mailer DEV FALLBACK] Password reset link for ${email}: ${resetUrl}`);
      return { success: false, error: err.message, devUrl: resetUrl };
    }
  } else {
    console.log(`[Mailer DEV FALLBACK - No SMTP] Password reset link for ${email}: ${resetUrl}`);
    return { success: true, devUrl: resetUrl };
  }
}

module.exports = { sendPasswordResetEmail };
