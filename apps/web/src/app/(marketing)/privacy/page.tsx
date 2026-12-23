import Link from 'next/link';

export default function PrivacyPage() {
  return (
    <section className="py-14">
      <div className="container-page max-w-3xl prose-slate">
        <span className="eyebrow">Legal</span>
        <h1 className="mt-4 text-4xl font-extrabold tracking-tight text-ink">Privacy policy</h1>
        <p className="mt-2 text-sm text-slate-500">Last updated: January 2026</p>
        <div className="mt-8 space-y-6 text-sm leading-relaxed text-slate-600">
          <div>
            <h2 className="text-lg font-bold text-ink">1. Information we collect</h2>
            <p className="mt-2">When a business creates a QueueLess workspace we collect account details such as name, email address, phone number and organisation details. When a customer joins a queue we collect the name, phone number and optional email address they provide, together with queue activity such as join time, call time and completion status.</p>
          </div>
          <div>
            <h2 className="text-lg font-bold text-ink">2. How we use information</h2>
            <p className="mt-2">Queue data is used to operate the virtual queue, calculate wait estimates, send transactional notifications you have consented to and produce aggregate analytics for the business running the queue. We do not sell personal data to third parties.</p>
          </div>
          <div>
            <h2 className="text-lg font-bold text-ink">3. Data isolation and security</h2>
            <p className="mt-2">Each business&apos;s data is isolated at the database layer using row-level security. Passwords are stored using industry-standard hashing, access tokens are short lived and customer tickets are protected with per-ticket access keys.</p>
          </div>
          <div>
            <h2 className="text-lg font-bold text-ink">4. Notifications</h2>
            <p className="mt-2">Customers receive queue updates only through the channels the business has configured and, where required, with explicit consent. In test mode all messages are simulated and logged inside the workspace for inspection.</p>
          </div>
          <div>
            <h2 className="text-lg font-bold text-ink">5. Your choices</h2>
            <p className="mt-2">You may request access, correction or deletion of your personal data by contacting the business you joined or writing to us at privacy@queueless.app. We respond to verified requests within 30 days.</p>
          </div>
          <div>
            <h2 className="text-lg font-bold text-ink">6. Contact</h2>
            <p className="mt-2">Questions about this policy? <Link href="/contact" className="font-semibold text-brand-600 hover:underline">Contact us</Link> or email privacy@queueless.app.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
