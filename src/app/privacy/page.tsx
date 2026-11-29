import Link from 'next/link'
import { SITE } from '@/lib/site'

export const metadata = {
  title: `Privacy policy — ${SITE.name}`,
  description: 'What we collect, why, who we share it with, how long we keep it, and how to get it back or have it deleted.',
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
  <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: 12, padding: '9px 0', borderBottom: '1px solid #1f2937' }}>
    <div style={{ color: '#9ca3af', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</div>
    <div style={{ color: '#e5e7eb', fontSize: 13, lineHeight: 1.7 }}>{children}</div>
  </div>
)
const link = { color: '#60a5fa' } as const

export default function PrivacyPage() {
  return (
    <main style={{ maxWidth: 820, margin: '0 auto', padding: '32px 18px 70px', fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ fontSize: 22, color: '#f3f4f6', margin: 0 }}>Privacy policy</h1>
      <p style={{ color: '#9ca3af', fontSize: 13, marginTop: 6 }}>
        Version {SITE.policyVersion} · applies to {SITE.name}, its website, API and mobile builds. This is a plain-language summary of the same rules listed at <Link href="/legal" style={link}>/legal</Link>.
      </p>

      <H>1. Who is responsible</H>
      <P>
        {SITE.ownerName}, operating as {SITE.name}, {SITE.country}, is the data controller. Write to{' '}
        <a href={`mailto:${SITE.grievanceEmail}`} style={link}>{SITE.grievanceEmail}</a> with the subject “Grievance” for anything about your data.
        We decide what is collected and why; no third party decides that for us.
      </P>

      <H>2. What we collect</H>
      <Row label="Account">Name, email address, password hash. Passwords are stored hashed and salted — we cannot read them.</Row>
      <Row label="Content">Projects you create, files and folders in them, prompts and messages you send to agents, and the code that gets generated.</Row>
      <Row label="Technical">IP address, device and browser type, timestamps, and the pages or endpoints requested — used for security and to investigate abuse.</Row>
      <Row label="Payments">Plan, amount, currency, status and the gateway order reference. Card and UPI details are entered on the gateway’s page and never reach this application.</Row>
      <Row label="Consent">The choice you made in the cookie banner, with its date and the policy version in force at that moment.</Row>
      <Row label="Optional">Anything you type into a contact or support form, including attachments you choose to send.</Row>
      <P>We do not collect location data, contacts, photos, microphone or camera input. The app asks for none of those permissions.</P>

      <H>3. Why we process it (lawful basis)</H>
      <UL items={[
        <>To create and secure your account, and to run your projects — performance of our contract with you.</>,
        <>To take payment, issue invoices and meet tax and accounting duties — legal obligation in {SITE.country}.</>,
        <>To keep the service safe (rate limits, abuse detection, fraud prevention) — our legitimate interest, balanced against your rights.</>,
        <>To send service messages such as a failed build, a payment receipt or a security alert — contract and legitimate interest.</>,
        <>Analytics and marketing cookies — only with your consent, which you may withdraw at any time.</>,
      ]} />

      <H>4. Who receives your data</H>
      <Row label="Payments">Razorpay, for Indian payments. It receives the order amount and reference, never your project content.</Row>
      <Row label="Edge">Cloudflare, for TLS, tunnel ingress and, if enabled, the fixed-address Worker. Request bodies are not retained by the edge.</Row>
      <Row label="AI providers">The model providers configured in this installation receive the prompt content needed to answer. Which provider is used is shown in the builder.</Row>
      <Row label="Storage">The machine that hosts this installation, and a private object-storage bucket when the vault is enabled.</Row>
      <P>
        We do not sell personal data, do not run advertising networks, and do not build cross-site profiles. Data is shared with a provider only when the feature you use
        actually requires it.
      </P>

      <H>5. Where it is processed</H>
      <P>
        This installation runs on hardware in {SITE.country}. Some processors (edge, payments, AI providers) may process data outside {SITE.country}; they do so under their own contractual
        safeguards, and only the minimum needed for the request is transferred.
      </P>

      <H>6. How long we keep it</H>
      <Row label="Account">Until you delete it. Deletion is immediate.</Row>
      <Row label="Projects">Until deleted, or the account is erased.</Row>
      <Row label="Security logs">30 days.</Row>
      <Row label="Payment records">8 years, as tax law in {SITE.country} requires.</Row>
      <Row label="Consent records">1 year from the choice.</Row>
      <Row label="Backups">Daily rotating snapshots; only the newest seven are kept, and deletion is reflected at the next rotation.</Row>

      <H>7. Your rights</H>
      <UL items={[
        <><strong style={{ color: '#f3f4f6' }}>Access and portability</strong> — download everything as one JSON file from <Link href="/account" style={link}>/account</Link>.</>,
        <><strong style={{ color: '#f3f4f6' }}>Erasure</strong> — delete projects, files, sessions and the identifying parts of your account from <Link href="/account" style={link}>/account</Link>, without contacting us.</>,
        <><strong style={{ color: '#f3f4f6' }}>Correction</strong> — profile fields are editable; anything else, write to the grievance officer.</>,
        <><strong style={{ color: '#f3f4f6' }}>Consent withdrawal</strong> — change or refuse optional cookies at any time; nothing optional runs before you choose.</>,
        <><strong style={{ color: '#f3f4f6' }}>Grievance and escalation</strong> — the officer acknowledges within {SITE.grievanceAck} and resolves within {SITE.grievanceResolve}. If unresolved, you may complain to the Data Protection Board of {SITE.country}.</>,
        <><strong style={{ color: '#f3f4f6' }}>Nomination</strong> — you may nominate someone to exercise these rights on your behalf in case of death or incapacity, by writing to the officer.</>,
      ]} />
      <P>We answer within 30 days. We do not charge for the first request in a year.</P>

      <H>8. Cookies</H>
      <Row label="ca_session">Necessary. Keeps you signed in. Session length, revocable from settings.</Row>
      <Row label="vortex_inbox">Necessary. Device-scoped channel for server messages to a signed-out browser.</Row>
      <Row label="vortex_consent">Necessary. Remembers this choice for 1 year.</Row>
      <Row label="Analytics">Optional, off by default. Only set after you allow analytics.</Row>
      <Row label="Marketing">Optional, off by default. Not used today; if that changes, it needs your consent first.</Row>
      <P>“Necessary only” is offered as prominently as “Allow all”, and refusing does not degrade the service.</P>

      <H>9. Security</H>
      <P>
        TLS on every connection, HSTS, hashed passwords, signed session tokens with a server-side registry so they can be revoked, least-privilege access to the
        database, and no secrets in the browser. If a breach affecting personal data is confirmed, affected users and the Data Protection Board are notified within 72 hours.
      </P>

      <H>10. Children</H>
      <P>The service is for people aged 18 and over. We do not knowingly collect data from children; a parent or guardian may request erasure at the address above.</P>

      <H>11. Grievance officer</H>
      <Row label="Officer">{SITE.ownerName}</Row>
      <Row label="Email"><a href={`mailto:${SITE.grievanceEmail}`} style={link}>{SITE.grievanceEmail}</a> — subject “Grievance”</Row>
      <Row label="Acknowledge">Within {SITE.grievanceAck}</Row>
      <Row label="Resolve">Within {SITE.grievanceResolve}</Row>
      <Row label="Takedown">Unlawful content removed within {SITE.takedownWindow} of a valid order</Row>

      <H>12. Changes</H>
      <P>
        A material change is announced in the app and on this page, with a new version date, at least 7 days before it takes effect. The version you accepted is the one
        recorded with your consent, and the older text stays available on request.
      </P>

      <H>13. Contact</H>
      <P>
        <a href={`mailto:${SITE.supportEmail}`} style={link}>{SITE.supportEmail}</a> · reply time {SITE.responseTime}. Questions about this policy, complaints about how
        it is applied, and requests that the self-service pages cannot handle all go there.
      </P>

      <p style={{ marginTop: 26, fontSize: 12, color: '#6b7280' }}>
        Related: <Link href="/terms" style={link}>Terms of service</Link> · <Link href="/refund" style={link}>Refund policy</Link> ·{' '}
        <Link href="/legal" style={link}>Legal hub</Link>
      </p>
    </main>
  )
}
