import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, HelpCircle, Search } from 'lucide-react';

const faqs = [
  { category: 'Design studio', question: 'Can I design before creating an account?', answer: <>Yes. You can browse products and try the customization studio as a guest. Sign in is needed to save or load a design, use AI tools, and place an order. Guest work is not saved between sessions.</> },
  { category: 'Design studio', question: 'How are design layers priced?', answer: <>The first visible, non-empty text or artwork layer adds ₱65 per item. Each additional visible layer adds ₱35 per item. Hidden or empty layers are not counted. Product and print-size charges still apply separately; the store reviews custom-order requests and sends the final quotation.</> },
  { category: 'Design studio', question: 'Does the 3D preview guarantee the exact printed result?', answer: <>The preview helps you check placement, colors, and scale before ordering. The store reviews submitted artwork and confirms the production details in the quotation. Colors can look different across screens and printed materials.</> },
  { category: 'Orders and pricing', question: 'How do I submit a custom order?', answer: <>Add your configured product to the cart, complete checkout, and submit the order request. No payment is collected at this request stage. The store reviews the design and sends a final quote in the order conversation.</> },
  { category: 'Orders and pricing', question: 'When do I pay for a quoted custom order?', answer: <>After you accept the quote, the checkout flow requests a 50% downpayment to begin production. The remaining 50% is due before the order is released, according to the quotation shown in your order conversation.</> },
  { category: 'Orders and pricing', question: 'Where can I see my order status or ask about an order?', answer: <>Open My Orders or Order Tracking while signed in. Your order details include status information and an order conversation for questions to the store.</> },
  { category: 'Delivery', question: 'Where can I check shipping, pickup, and production information?', answer: <>The Shipping &amp; Delivery page shows current coverage, fees, pickup details, and production lead-time options. These details may depend on your destination and selected service.</> },
  { category: 'Accounts and support', question: 'I cannot sign in. What should I do?', answer: <>Use Forgot Password on the sign-in page to request account recovery. If you still need help, send us a message from the <Link className="font-semibold text-blue-800 underline underline-offset-2" to="/contact">Contact Us page</Link>.</> },
  { category: 'Accounts and support', question: 'How do I change or cancel an order?', answer: <>Contact the store as soon as possible and include your order reference. Whether a change or cancellation is possible depends on the order’s current status and the terms confirmed for that order.</> },
];

const categories = ['All questions', ...Array.from(new Set(faqs.map((faq) => faq.category)))];

function getAnswerText(value: React.ReactNode): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(getAnswerText).join(' ');
  if (React.isValidElement<{ children?: React.ReactNode }>(value)) return getAnswerText(value.props.children);
  return '';
}

export function FAQ() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All questions');
  const visibleFaqs = useMemo(() => {
    const search = query.trim().toLowerCase();
    return faqs.filter((faq) => (category === 'All questions' || faq.category === category) &&
      (!search || `${faq.category} ${faq.question} ${getAnswerText(faq.answer)}`.toLowerCase().includes(search)));
  }, [query, category]);

  return (
    <main className="min-h-[70vh] bg-[#f5f5f3] px-4 py-10 sm:py-14">
      <div className="mx-auto max-w-5xl">
        <div className="mx-auto max-w-2xl text-center">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-blue-50 text-blue-800"><HelpCircle className="h-6 w-6" /></div>
          <p className="mt-4 text-xs font-bold uppercase tracking-[.16em] text-blue-700">Help center</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">Frequently asked questions</h1>
          <p className="mt-3 text-base leading-7 text-slate-600">Find clear guidance for designing, ordering, payments, and delivery.</p>
        </div>

        <div className="mx-auto mt-8 max-w-3xl">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
            <span className="sr-only">Search frequently asked questions</span>
            <input value={query} onChange={(e) => setQuery(e.target.value)} className="h-13 w-full rounded-2xl border border-slate-300 bg-white pl-12 pr-4 py-3 text-slate-950 shadow-sm outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100" placeholder="Search questions or topics" />
          </label>
          <div className="mt-4 flex gap-2 overflow-x-auto pb-2" aria-label="Filter FAQs by topic">
            {categories.map((item) => <button key={item} type="button" onClick={() => setCategory(item)} aria-pressed={category === item} className={`shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition ${category === item ? 'border-slate-950 bg-slate-950 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-slate-500'}`}>{item}</button>)}
          </div>
        </div>

        <section className="mx-auto mt-5 max-w-3xl space-y-3" aria-live="polite">
          {visibleFaqs.map((faq) => (
            <details key={faq.question} className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm open:border-blue-200">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-4 text-left font-bold text-slate-950 marker:hidden">
                <span><span className="mb-1 block text-[10px] font-bold uppercase tracking-[.12em] text-blue-700">{faq.category}</span>{faq.question}</span>
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-100 text-lg leading-none text-slate-700 transition group-open:rotate-45" aria-hidden="true">+</span>
              </summary>
              <div className="mt-4 border-t border-slate-100 pt-4 text-sm leading-7 text-slate-600">{faq.answer}</div>
            </details>
          ))}
          {visibleFaqs.length === 0 && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center"><p className="font-bold text-slate-900">No matching answers found</p><p className="mt-1 text-sm text-slate-600">Try another search, or contact our team for help.</p><Link to="/contact" className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-blue-800">Contact Us <ArrowRight className="h-4 w-4" /></Link></div>}
        </section>

        <div className="mx-auto mt-8 flex max-w-3xl flex-col gap-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div><h2 className="font-bold text-slate-950">Still need help?</h2><p className="mt-1 text-sm text-slate-600">Send our team a message and include your order reference if you have one.</p></div>
          <Link to="/contact" className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 text-sm font-bold text-white hover:bg-slate-800">Contact Us <ArrowRight className="h-4 w-4" /></Link>
        </div>
      </div>
    </main>
  );
}
