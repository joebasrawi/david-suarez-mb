// "Save the chapel" letters: the page shows this letter, and the Worker sends it to the two Church
// leaders who decide (Elder Massimo De Feo, over the Southeast; Bishop W. Christopher Waddell, over
// buildings) in the writer's name. Their addresses and the BCC address are Worker secrets, because
// this repo is public. Edit the wording here; the page and the emails both read from it.
// Wording follows Tim and Nicole's advice: peace and refuge for everyone, not the condos. Use the
// Church's full name, not "LDS". The Oaks quotes are word for word from his Christmas 2026 post on X
// (x.com/OaksDallinH/status/2127054994339975488).
export const CHAPEL = 'the Miami Beach chapel';
export const SUBJECT = 'Please preserve the Miami Beach chapel';
export const LETTER = [
  'Dear Elder De Feo and Bishop Waddell,',
  'I’m writing to ask you to preserve the Miami Beach chapel of The Church of Jesus Christ of Latter-day Saints and restore it to full use, rather than demolish it.',
  'In a time of so much division and uncertainty, this chapel is more than a building. It is a place of peace where people can feel God’s love, and a refuge from the noise of the world. For more than 25 years it has brought light and unity to our community, welcoming members, neighbors and visitors from around the world, of every background and belief.',
  'This Christmas season, President Oaks wrote that he and Sister Oaks are “deeply aware of the serious trials and uncertainties that concern many of you,” and invited us to “seek the peace that comes from the Lord.” Here in Miami Beach, this chapel is where so many of us go to find that peace. South Florida has few places like it, and once it is gone, it cannot be replaced.',
  'People across Miami Beach and the surrounding area are asking that it be kept for the use of all, residents and visitors alike. Please preserve it.',
  'Thank you for your service and for considering this request.',
];

// Plain addresses only: no quotes, commas, angle brackets or other characters that mean something in a header or link.
const EMAIL = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const clean = (value, max) => String(value ?? '').replace(CONTROL, '').replace(/\s+/g, ' ').trim().slice(0, max);
// A name needs at least one letter once the characters a From header can't carry are removed.
const realName = value => /[\p{L}\p{N}]/u.test(displayName(value));

// The address with Gmail's dots and everyone's +tags removed, so one person can't write twice
// as ana+1@ and a.na@. Only used to spot repeats; the letter shows what they typed.
export function sameAddress(email) {
  let [user, domain] = email.toLowerCase().split('@');
  user = user.split('+')[0];
  if (domain === 'gmail.com' || domain === 'googlemail.com') { user = user.replace(/\./g, ''); domain = 'gmail.com'; }
  return `${user}@${domain}`;
}

export function validateLetter(body) {
  const letter = {
    firstName: clean(body?.firstName, 60),
    lastName: clean(body?.lastName, 60),
    email: clean(body?.email, 254).toLowerCase(),
    // Keep the writer's own line breaks, but nothing else unusual.
    updates: body?.updates === 'yes' || body?.updates === true,
    note: String(body?.note ?? '').replace(/\r\n?/g, '\n').replace(CONTROL, '').replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1500),
  };
  if (!realName(letter.firstName)) return {error: 'first_name'};
  if (!realName(letter.lastName)) return {error: 'last_name'};
  if (!EMAIL.test(letter.email)) return {error: 'email'};
  return {letter};
}

const html = value => String(value).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'}[c]));
// A display name can't carry quotes, angle brackets or line breaks without breaking the From header.
const displayName = value => value.replace(/["<>\\\r\n]/g, '').trim();

// The Resend request body for one letter. `to` and `bcc` are lists of addresses.
export function buildEmail(letter, {from, to, bcc}) {
  const name = `${letter.firstName} ${letter.lastName}`;
  const [paragraphs, closing] = [LETTER.slice(0, -1), LETTER.at(-1)];
  const note = letter.note ? letter.note.split(/\n{2,}/) : [];
  const footer = `${name} wrote this letter through davidsuarezmb.com. Reply to this email to reach ${letter.firstName} directly.`;
  const text = [...paragraphs, ...note, closing, `Sincerely,\n${name}\n${letter.email}`, '—', footer].join('\n\n');
  const body = [...paragraphs, ...note, closing].map(p => `<p>${html(p).replace(/\n/g, '<br>')}</p>`).join('');
  return {
    from: `"${displayName(name)} via davidsuarezmb.com" <${from}>`,
    to,
    ...(bcc.length ? {bcc} : {}),
    reply_to: letter.email,
    subject: SUBJECT,
    text,
    html: `<div style="font-family:Georgia,serif;font-size:16px;line-height:1.6;color:#1a1a1a;max-width:620px">${body}<p>Sincerely,<br>${html(name)}<br><a href="mailto:${html(letter.email)}">${html(letter.email)}</a></p><hr style="border:0;border-top:1px solid #ddd;margin:24px 0"><p style="font-family:Arial,sans-serif;font-size:12px;color:#666">${html(footer)}</p></div>`,
  };
}
