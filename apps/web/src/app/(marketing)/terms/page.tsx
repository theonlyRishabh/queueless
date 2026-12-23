import Link from 'next/link';

export default function TermsPage() {
  return (
    <section className="py-14">
      <div className="container-page max-w-3xl">
        <span className="eyebrow">Legal</span>
        <h1 className="mt-4 text-4xl font-extrabold tracking-tight text-ink">Terms of service</h1>
        <p className="mt-2 text-sm text-slate-500">Last updated: January 2026</p>
        <div className="mt-8 space-y-6 text-sm leading-relaxed text-slate-600">
          <div>
            <h2 className="text-lg font-bold text-ink">1. Agreement</h2>
            <p className="mt-2">By creating a QueueLess workspace or joining a queue you agree to these terms. Business customers are responsible for the content they publish, the services they offer and the notifications they send through the platform.</p>
          </div>
          <div>
            <h2 className="text-lg font-bold text-ink">2. Acceptable use</h2>
            <p className="mt-2">You may not misuse the service, attempt to access another organisation&apos;s data, interfere with queue operations, send spam or use QueueLess for unlawful activities. We may suspend accounts that violate these rules.</p>
          </div>
          <div>
            <h2 className="text-lg font-bold text-ink">3. Plans and billing</h2>
            <p className="mt-2">Paid plans are billed in advance on a monthly or yearly cycle. Plan limits apply as described on the pricing page. Cancellations take effect at the end of the current billing period unless otherwise stated.</p>
          </div>
          <div>
            <h2 className="text-lg font-bold text-ink">4. Availability</h2>
            <p className="mt-2">We work hard to keep QueueLess available and reliable, but the service is provided on an &quot;as is&quot; basis without warranties of uninterrupted availability. Our liability is limited to the fees paid in the previous three months.</p>
          </div>
          <div>
            <h2 className="text-lg font-bold text-ink">5. Changes</h2>
            <p className="mt-2">We may update these terms from time to time and will notify business owners of material changes by email or inside the dashboard. Continued use after changes means you accept the updated terms.</p>
          </div>
          <div>
            <h2 className="text-lg font-bold text-ink">6. Contact</h2>
            <p className="mt-2">Questions about these terms? <Link href="/contact" className="font-semibold text-brand-600 hover:underline">Get in touch</Link>.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
