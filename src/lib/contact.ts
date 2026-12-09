/**
 * Same rule as the server's has_contact_details(): first letters to strangers may not carry links,
 * emails, social handles or phone numbers (9+ digits). Checked here too so people get told before sending.
 */
const LINKS = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|me|gg|ly|app|xyz)\b|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|\b(insta|ig|snap|snapchat|telegram|whatsapp|discord|tiktok)\s*[:@])/i;

export function hasContactDetails(t: string): boolean {
  if (LINKS.test(t)) return true;
  for (const m of t.match(/\+?\d[\d\s().-]{6,}\d/g) ?? []) if (m.replace(/\D/g, '').length >= 9) return true;
  return false;
}
