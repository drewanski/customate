import express from 'express';
import rateLimit from 'express-rate-limit';
import { sendMail } from '../services/mailer.js';

const router = express.Router();
const topics = new Map([
  ['order', 'Order or quotation'],
  ['design', 'Customization or artwork'],
  ['payment', 'Payment'],
  ['shipping', 'Shipping or pickup'],
  ['account', 'Account access'],
  ['other', 'Something else'],
]);
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many messages have been sent. Please try again in a little while.' },
});

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));

router.post('/', limiter, async (req, res) => {
  const { name, email, topic, orderReference = '', message, website = '' } = req.body || {};

  // Quietly accept honeypot submissions to avoid teaching bots which field caught them.
  if (typeof website === 'string' && website.trim()) return res.json({ message: 'Your message has been sent.' });

  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanEmail = typeof email === 'string' ? email.trim() : '';
  const cleanTopic = typeof topic === 'string' ? topic : '';
  const cleanReference = typeof orderReference === 'string' ? orderReference.trim() : '';
  const cleanMessage = typeof message === 'string' ? message.trim() : '';

  if (!cleanName || cleanName.length > 100) return res.status(400).json({ message: 'Enter your name (up to 100 characters).' });
  if (cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return res.status(400).json({ message: 'Enter a valid email address.' });
  if (!topics.has(cleanTopic)) return res.status(400).json({ message: 'Choose a message topic.' });
  if (cleanReference.length > 80) return res.status(400).json({ message: 'Order reference must be 80 characters or fewer.' });
  if (cleanMessage.length < 10 || cleanMessage.length > 3000) return res.status(400).json({ message: 'Message must be between 10 and 3,000 characters.' });

  const recipient = process.env.SUPPORT_EMAIL || process.env.SMTP_USER;
  if (!recipient) {
    return res.status(503).json({ message: 'The contact form is temporarily unavailable. Please try again later.' });
  }

  const subject = `[CustoMate Contact] ${topics.get(cleanTopic)}`;
  const safeName = escapeHtml(cleanName);
  const safeEmail = escapeHtml(cleanEmail);
  const safeReference = escapeHtml(cleanReference || 'Not provided');
  const safeMessage = escapeHtml(cleanMessage).replace(/\r?\n/g, '<br>');
  const text = [
    'New message from the CustoMate contact form',
    `Name: ${cleanName}`,
    `Email: ${cleanEmail}`,
    `Topic: ${topics.get(cleanTopic)}`,
    `Order reference: ${cleanReference || 'Not provided'}`,
    '', cleanMessage,
  ].join('\n');
  const html = `<h2>New CustoMate support message</h2><p><strong>Name:</strong> ${safeName}</p><p><strong>Email:</strong> ${safeEmail}</p><p><strong>Topic:</strong> ${escapeHtml(topics.get(cleanTopic))}</p><p><strong>Order reference:</strong> ${safeReference}</p><hr><p>${safeMessage}</p>`;

  try {
    await sendMail({ to: recipient, subject, html, text, replyTo: cleanEmail });
    return res.json({ message: 'Your message has been sent.' });
  } catch (error) {
    console.error('[contact] Message delivery failed:', error?.message || 'Unknown mail error');
    return res.status(502).json({ message: 'We could not deliver your message right now. Please try again later.' });
  }
});

export default router;
