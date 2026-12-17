import React, { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api';
import { ArrowRight, CheckCircle2, HelpCircle, Mail, MessageSquareText, PackageSearch, Send } from 'lucide-react';

const topics = [
  { value: 'order', label: 'Order or quotation' },
  { value: 'design', label: 'Customization or artwork' },
  { value: 'payment', label: 'Payment' },
  { value: 'shipping', label: 'Shipping or pickup' },
  { value: 'account', label: 'Account access' },
  { value: 'other', label: 'Something else' },
];

const emptyForm = { name: '', email: '', topic: 'order', orderReference: '', message: '', website: '' };

export function Contact() {
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest('/contact', { method: 'POST', body: JSON.stringify(form) });
      setSent(true);
      setForm(emptyForm);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'We couldn’t send your message. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-[70vh] bg-[#f5f5f3] px-4 py-10 sm:py-14">
      <div className="mx-auto max-w-6xl">
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[.16em] text-blue-700">CustoMate support</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">How can we help?</h1>
          <p className="mt-3 text-base leading-7 text-slate-600">Send our team a message about a design, order, payment, or delivery. Include your order reference if you have one.</p>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8" aria-labelledby="contact-form-title">
            <div className="mb-6 flex items-start gap-3">
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-blue-50 text-blue-800"><MessageSquareText className="h-5 w-5" /></div>
              <div><h2 id="contact-form-title" className="text-lg font-bold text-slate-950">Send a message</h2><p className="mt-1 text-sm text-slate-600">We’ll use your email to reply to your request.</p></div>
            </div>

            {sent ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5" role="status" aria-live="polite">
                <div className="flex items-start gap-3"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" /><div><h3 className="font-bold text-emerald-950">Your message has been sent</h3><p className="mt-1 text-sm leading-6 text-emerald-900">Thanks for contacting CustoMate. Keep an eye on your inbox for our reply.</p><button type="button" onClick={() => setSent(false)} className="mt-4 text-sm font-bold text-emerald-900 underline underline-offset-4">Send another message</button></div></div>
              </div>
            ) : (
              <form onSubmit={submit} className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-semibold text-slate-800">Full name
                    <input required maxLength={100} autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-950 outline-none transition focus:border-blue-700 focus:ring-2 focus:ring-blue-100" placeholder="Your name" />
                  </label>
                  <label className="block text-sm font-semibold text-slate-800">Email address
                    <input required maxLength={254} type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-950 outline-none transition focus:border-blue-700 focus:ring-2 focus:ring-blue-100" placeholder="you@example.com" />
                  </label>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-semibold text-slate-800">What do you need help with?
                    <select value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-950 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100">
                      {topics.map((topic) => <option key={topic.value} value={topic.value}>{topic.label}</option>)}
                    </select>
                  </label>
                  <label className="block text-sm font-semibold text-slate-800">Order reference <span className="font-normal text-slate-500">(optional)</span>
                    <input maxLength={80} value={form.orderReference} onChange={(e) => setForm({ ...form, orderReference: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-950 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100" placeholder="e.g. order number" />
                  </label>
                </div>
                <label className="block text-sm font-semibold text-slate-800">Message
                  <textarea required minLength={10} maxLength={3000} rows={6} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className="mt-2 w-full resize-y rounded-xl border border-slate-300 bg-white px-3 py-3 text-slate-950 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100" placeholder="Tell us what happened and what you need help with." />
                  <span className="mt-1 block text-right text-xs font-normal text-slate-500">{form.message.length}/3000</span>
                </label>
                <label aria-hidden="true" className="pointer-events-none absolute -left-[10000px] top-auto h-px w-px overflow-hidden">Leave this field empty<input tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} /></label>
                {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">{error}</p>}
                <div className="flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between">
                  <p className="max-w-md text-xs leading-5 text-slate-500">Please don’t include passwords or payment card details. For an existing order, use the order reference above.</p>
                  <button disabled={busy} type="submit" className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-950 px-5 text-sm font-bold text-white transition hover:bg-slate-800 disabled:cursor-wait disabled:opacity-60">{busy ? 'Sending…' : 'Send message'}<Send className="h-4 w-4" /></button>
                </div>
              </form>
            )}
          </section>

          <aside className="space-y-4">
            <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-slate-100 text-slate-800"><PackageSearch className="h-5 w-5" /></div>
              <h2 className="mt-4 font-bold text-slate-950">Need help with an order?</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">Your order page includes status updates and a message thread for order-specific questions.</p>
              <Link to="/orders" className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-blue-800 hover:text-blue-950">View my orders <ArrowRight className="h-4 w-4" /></Link>
            </div>
            <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-slate-100 text-slate-800"><HelpCircle className="h-5 w-5" /></div>
              <h2 className="mt-4 font-bold text-slate-950">Looking for a quick answer?</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">Browse guidance about customization, estimates, payments, and delivery.</p>
              <Link to="/faq" className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-blue-800 hover:text-blue-950">Visit FAQs <ArrowRight className="h-4 w-4" /></Link>
            </div>
            <div className="rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-950"><Mail className="mb-2 h-4 w-4" /><p className="font-semibold">Replies go to the email you enter.</p><p className="mt-1 text-xs leading-5 text-blue-900">Please check your spam folder if you’re expecting a response.</p></div>
          </aside>
        </div>
      </div>
    </main>
  );
}
