import Link from 'next/link'
import { SITE } from '@/lib/site'

export const metadata = {
  title: 'Legal, privacy and grievance — Vortex Cloud Agent',
  description: 'Every policy, every right, and how to exercise it.',
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '170px 1fr', gap: 12, padding: '10px 0', borderBottom: '1px solid #1f2937' }}>
      <div style={{ color: '#9ca3af', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.6 }}>{label}</div>
      <div style={{ color: '#e5e7eb', fontSize: 13, lineHeight: 1.7 }}>{children}</div>
    </div>
  )
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section style={{ marginTop: 24 }}>
    <h2 style={{ fontSize: 15, color: '#f3f4f6', margin: '0 0 8px' }}>{title}</h2>
    {children}
  </section>
)

const link = { color: '#60a5fa' } as const

export default function LegalPage() {
  return (
    <main style={{ maxWidth: 860, margin: '0 auto', padding: '32px 18px 70px', fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ fontSize: 22, color: '#f3f4f6', margin: 0 }}>Legal, privacy and grievance</h1>
      <p style={{ color: '#9ca3af', fontSize: 13, marginTop: 6 }}>
        Last updated 29 November 2026 · applies to Vortex Cloud Agent, its web app, its API and its mobile builds.
      </p>

      <Section title="Policies">
        <ul style={{ margin: 0, paddingLeft: 18, color: '#93c5fd', fontSize: 13, lineHeight: 2 }}>
          <li><Link href="/privacy">Privacy policy</Link></li>
          <li><Link href="/terms">Terms of service</Link></li>
          <li><Link href="/refund">Refund and cancellation</Link></li>
          <li><Link href="/contact">Contact</Link></li>
        </ul>
      </Section>

      <Section title="Your rights, and where to use them">
        <Row label="Access">Download every record we hold from <Link href="/account" style={link}>/account</Link> → “Download my data”. One JSON file.</Row>
        <Row label="Erasure"><Link href="/account" style={link}>/account</Link> → “Delete my account”. Projects, files and sessions are removed and the account is anonymised — the Google Play account-deletion requirement, in-app and on the web, with no support ticket.</Row>
        <Row label="Consent">Analytics and marketing cookies are off by default. Your choice is stored with its date and policy version and can be changed at any time.</Row>
        <Row label="Portability">The export is machine readable: projects, sessions, payment history.</Row>
        <Row label="Correction">Profile fields are editable; anything else, write to the grievance officer below.</Row>
      </Section>

      <Section title="Who processes your data">
        <Row label="Controller">{SITE.ownerName}, owner of {SITE.name}, {SITE.country}.</Row>
        <Row label="Hosting">Hardware chosen by the owner. Project files live on that machine and, when the vault is on, in a private bucket.</Row>
        <Row label="Edge">Cloudflare for TLS and tunnel ingress; no request bodies retained.</Row>
        <Row label="Payments">Razorpay. Card and UPI details never reach this app — only the order reference and status.</Row>
        <Row label="AI providers">Configured model providers receive only the prompt content needed to answer.</Row>
        <Row label="Analytics">None by default. If allowed, events stay in this installation’s database.</Row>
      </Section>

      <Section title="Retention">
        <Row label="Account">Until deletion. Deletion is immediate and irreversible.</Row>
        <Row label="Projects">Until deleted or the account is erased.</Row>
        <Row label="Sessions">Device and IP metadata 30 days, for abuse investigation.</Row>
        <Row label="Payments">8 years as Indian tax law requires, then deleted.</Row>
        <Row label="Backups">Daily rotating snapshots, newest seven kept.</Row>
      </Section>

      <Section title="Grievance officer — IT Rules 2021 & DPDP Act 2023">
        <Row label="Officer">{SITE.ownerName}</Row>
        <Row label="Email">{SITE.grievanceEmail} — subject “Grievance”</Row>
        <Row label="Acknowledge">Within {SITE.grievanceAck}</Row>
        <Row label="Resolve">Within {SITE.grievanceResolve}</Row>
        <Row label="Escalation">Reply “ESCALATE” on the same thread after 15 days.</Row>
        <Row label="Takedown">Unlawful content removed within {SITE.takedownWindow} of a valid order.</Row>
      </Section>

      <Section title="Children">
        <Row label="Minimum age">18. Not directed to children; a parent may request erasure at the address above.</Row>
      </Section>

      <Section title="Security">
        <Row label="Transit">TLS everywhere, HSTS one year.</Row>
        <Row label="At rest">Passwords hashed and salted; sessions are signed tokens with a revocable server-side registry.</Row>
        <Row label="Headers">No sniffing, no framing, no referrer leakage.</Row>
        <Row label="Breach">Users and the Data Protection Board notified within 72 hours of confirmation.</Row>
      </Section>

      <Section title="Accessibility">
        <Row label="Target">WCAG 2.2 AA across builder, dashboards and public pages.</Row>
        <Row label="Keyboard">Everything reachable, visible focus, no traps.</Row>
        <Row label="Report">Email the grievance officer; a barrier is a bug, not a request.</Row>
      </Section>

      <Section title="Store disclosures">
        <Row label="Google Play">Account deletion in-app and on the web at <Link href="/account" style={link}>/account</Link>; Data Safety answers match this page.</Row>
        <Row label="Apple">No cross-company tracking, so no ATT prompt is needed; a privacy manifest ships with any iOS build.</Row>
        <Row label="Payments">Web checkout via Razorpay; store billing where the store requires it for digital goods.</Row>
      </Section>

      <p style={{ marginTop: 28, fontSize: 12, color: '#6b7280' }}>
        If a right described here cannot be exercised in the product, that is a defect and will be fixed.
      </p>
    </main>
  )
}
