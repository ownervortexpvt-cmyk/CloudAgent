import Link from 'next/link'
import { SITE } from '@/lib/site'

export const metadata = {
  title: `Terms of service — ${SITE.name}`,
  description: 'The agreement between you and the operator of this installation: what you may build, what we owe you, and the limits on both.',
}

const H = ({ children }: { children: React.ReactNode }) => (
  <h2 style={{ fontSize: 15, color: '#f3f4f6', margin: '26px 0 8px' }}>{children}</h2>
)
const P = ({ children }: { children: React.ReactNode }) => (
  <p style={{ fontSize: 13, color: '#d1d5db', lineHeight: 1.8, margin: '0 0 8px' }}>{children}</p>
)
const UL = ({ items }: { items: React.ReactNode[] }) => (
  <ul style={{ margin: '0 0 8px', paddingLeft: 20, fontSize: 13, color: '#d1d5db', lineHeight: 1.9 }}>
    {items.map((it, i) => <li key={i}>{it}</li>)}
  </ul>
)
const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div style={{ display: 'grid', gridTemplateColumns: '160px 1fr', gap: 12, padding: '9px 0', borderBottom: '1px solid #1f2937' }}>
    <div style={{ color: '#9ca3af', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</div>
    <div style={{ color: '#e5e7eb', fontSize: 13, lineHeight: 1.7 }}>{children}</div>
  </div>
)
const link = { color: '#60a5fa' } as const
const B = ({ children }: { children: React.ReactNode }) => <strong style={{ color: '#f3f4f6' }}>{children}</strong>

export default function TermsPage() {
  return (
    <main style={{ maxWidth: 820, margin: '0 auto', padding: '32px 18px 70px', fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ fontSize: 22, color: '#f3f4f6', margin: 0 }}>Terms of service</h1>
      <p style={{ color: '#9ca3af', fontSize: 13, marginTop: 6 }}>
        Version {SITE.policyVersion} · between you and {SITE.ownerName}, operating as {SITE.name}, {SITE.country} (“we”). By creating an account or using the service you accept these terms.
      </p>

      <H>1. What this service is</H>
      <P>
        {SITE.name} is an AI-assisted app builder: you describe software, agents write and run code in a workspace, and you can deploy the result. The software runs on
        hardware chosen by the operator — not on a third-party host — and each installation keeps its own database and project files.
      </P>
      <Row label="Not a host">Cloudflare, when used, is a front door: TLS, DNS and tunnel ingress. It forwards requests to the machine running this installation; it does not execute the application. If that machine is off, the service is off.</Row>
      <Row label="Your data lives here">Projects are stored in this installation’s database and on its disk. Keep an export if the content matters to you.</Row>

      <H>2. Who may use it</H>
      <UL items={[
        <>You must be at least 18 and able to enter a contract.</>,
        <>One account per person. You are responsible for what happens under your credentials; tell us immediately if they are compromised.</>,
        <>If you use the service for a company, you confirm you may bind that company to these terms.</>,
      ]} />

      <H>3. Your content</H>
      <P>
        You keep ownership of the code, files, prompts and assets you create. You grant us a limited licence to store, copy, build, run and transmit that content{' '}
        <B>only to operate the service for you</B> — including sending the parts a model needs to the configured AI provider to answer your request.
      </P>
      <UL items={[
        <>You are responsible for the legality of what you build and for having the rights to any code, data or assets you upload.</>,
        <>Do not upload other people’s personal data without a lawful basis, or material you have no licence to use.</>,
        <>We do not use your private code to train models for other customers.</>,
      ]} />

      <H>4. AI output is not guaranteed</H>
      <P>
        Agents produce code that can be wrong, insecure or incomplete. Output is a draft, not a professional opinion. <B>Review and test anything you ship.</B> Do not rely on
        the service for legal, medical, financial or safety-critical decisions, and do not deploy generated code to production without your own review. We do not warrant
        that output is original, non-infringing or fit for a particular purpose.
      </P>

      <H>5. Acceptable use</H>
      <P>You must not use the service to:</P>
      <UL items={[
        <>break the law, infringe intellectual property, or host content that is unlawful in {SITE.country};</>,
        <>build or distribute malware, phishing pages, ransomware, or tools for unauthorised access;</>,
        <>mine cryptocurrency, or run workloads whose purpose is resource consumption rather than your application;</>,
        <>send spam, scrape others at scale, or attempt denial of service against any system;</>,
        <>probe or bypass rate limits, authentication or billing, or access another user’s projects;</>,
        <>impersonate a person or organisation, or misrepresent generated content as human-made where the law requires disclosure;</>,
      ]} />
      <P>
        On a credible report of a violation we may suspend the affected project while we investigate, and we will tell you why. Unlawful content is removed within{' '}
        {SITE.takedownWindow} of a valid order. Repeated violations end the account.
      </P>

      <H>6. Plans, payment and refunds</H>
      <P>
        Paid plans are billed through Razorpay in Indian Rupees. Prices include applicable taxes where stated. A subscription renews for the period you chose until cancelled;
        cancelling stops the next renewal and the current period runs to its end. Refunds follow the <Link href="/refund" style={link}>refund policy</Link>. Failed payments may
        suspend paid features after a grace period, with notice.
      </P>

      <H>7. Availability and support</H>
      <P>
        The service is provided on a best-effort basis. There is no uptime guarantee: maintenance, hardware failure, network trouble or an exhausted free quota can interrupt
        it. We aim to warn before planned work and to keep backups current, but <B>you are responsible for exporting anything you cannot afford to lose</B>. Support is at{' '}
        <a href={`mailto:${SITE.supportEmail}`} style={link}>{SITE.supportEmail}</a>, reply time {SITE.responseTime}.
      </P>

      <H>8. Ending the agreement</H>
      <P>
        You may stop at any time by deleting your account at <Link href="/account" style={link}>/account</Link>; data is erased as described in the{' '}
        <Link href="/privacy" style={link}>privacy policy</Link>. We may suspend or end access for a material breach, for non-payment, or where the law requires it, with notice
        and a reasonable chance to fix the issue, except where the risk to others is immediate.
      </P>

      <H>9. Our intellectual property</H>
      <P>
        The platform — its code, design, name and documentation — belongs to us and is licensed to you for use within the service. These terms do not transfer ownership of
        the software itself. Third-party components remain under their own licences.
      </P>

      <H>10. Disclaimers and liability</H>
      <P>
        The service is provided “as is” and “as available”, without warranties beyond those that {SITE.country} law does not allow us to exclude. To the extent the law permits,
        we are not liable for indirect or consequential loss, lost profit, lost data or business interruption. Our total liability for any claim is limited to the amount you
        paid us in the three months before the event, or ₹1,000, whichever is greater. Nothing here limits liability for fraud, wilful misconduct, or anything that cannot be
        limited by law.
      </P>

      <H>11. Indemnity</H>
      <P>
        If a third party claims against us because of content you uploaded or software you deployed in breach of these terms, you will cover the resulting loss and reasonable
        legal costs, provided we tell you promptly and let you participate in the defence.
      </P>

      <H>12. Governing law</H>
      <P>
        These terms are governed by the laws of {SITE.country}. Disputes go first to the grievance officer; unresolved matters are subject to the exclusive jurisdiction of the
        courts of {SITE.country}.
      </P>

      <H>13. Changes</H>
      <P>
        We may update these terms as the service or the law changes. A material change is announced in the app and on this page at least 7 days before it takes effect.
        Continuing to use the service after that date means you accept the new version; if you do not, delete your account.
      </P>

      <H>14. Contact and grievance</H>
      <Row label="Support"><a href={`mailto:${SITE.supportEmail}`} style={link}>{SITE.supportEmail}</a></Row>
      <Row label="Grievance officer">{SITE.ownerName} — <a href={`mailto:${SITE.grievanceEmail}`} style={link}>{SITE.grievanceEmail}</a></Row>
      <Row label="Timelines">Acknowledged within {SITE.grievanceAck}; resolved within {SITE.grievanceResolve}</Row>

      <p style={{ marginTop: 26, fontSize: 12, color: '#6b7280' }}>
        Related: <Link href="/privacy" style={link}>Privacy policy</Link> · <Link href="/refund" style={link}>Refund policy</Link> ·{' '}
        <Link href="/legal" style={link}>Legal hub</Link>
      </p>
    </main>
  )
}
