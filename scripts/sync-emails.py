"""Saves every email David has sent as clean page content: data/emails.json, plus small copies of the pictures in assets/emails/.

Reads iContact through the signup Worker's private GET /emails route (EMAILS_URL and EMAILS_TOKEN), or a saved export:
    python3 scripts/sync-emails.py --from export.json
With neither set it keeps the saved copy. Wording is never changed, apart from mail-merge greetings ("Hi [fname],").
"""
from html.parser import HTMLParser
from io import BytesIO
from pathlib import Path
import difflib, html, itertools, json, os, re, sys, unicodedata, urllib.error, urllib.request

ROOT = Path(__file__).resolve().parents[1]
OUT, PICTURES = ROOT / 'data/emails.json', ROOT / 'assets/emails'
# Test lists and sends to a handful of people are not mailings.
FEWEST_PEOPLE = 50
# Message IDs of emails to leave off the site, for example {'467756'}.
LEFT_OUT = set()
# The letterhead on top of each email; the site has its own.
LETTERHEADS = {'328f07c77e07abb2ea65', 'a756fc89c2503f07bd90', '6d6f412824c5be33e9cf', 'df1ea23531a10b8f8307', 'b275d04a50e18017ccc7', 'f74b4c0ec26c3a930858'}
PICTURE_HOST = 'https://staticapp.icpsc.com/'
# Spanish edition -> the English email it translates (iContact message IDs).
SPANISH = {'564661': '564224', '626779': '621620', '628697': '628679', '631352': '631353', '681718': '681711'}
INLINE = {'strong': 'strong', 'b': 'strong', 'em': 'em', 'i': 'em'}
BLOCKS = {'p', 'div', 'td', 'th', 'tr', 'table', 'section', 'center', 'body', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'blockquote'}
VOID = {'img', 'br', 'hr', 'input', 'meta', 'link'}
ZERO = dict.fromkeys(map(ord, '​‌‍﻿⁠'))


class Clean(HTMLParser):
    """Keeps headings, paragraphs, lists, links, bold, italics and pictures. Everything else becomes plain text."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.buf, self.kind, self.open, self.skip, self.lists, self.pictures = [], [], 'p', [], [], [], []

    def flush(self):
        for tag in reversed(self.open):
            self.buf.append(f'</{tag[0]}>')
        text = ''.join(self.buf)
        self.buf = [tag[1] for tag in self.open]
        before = None
        while before != text:
            before, text = text, re.sub(r'<(strong|em|a)(?: [^>]*)?>(\s*)</\1>', r'\2', text)
        text = re.sub(r'\s+', ' ', text)
        text = re.sub(r'(?:\s*<br>\s*)+$|^(?:\s*<br>\s*)+', '', text.strip()).strip()
        text = re.sub(r'</(strong|em)><\1>', '', text)
        if not re.sub(r'<[^>]+>', '', text).strip():
            return
        kind = 'li' if self.lists else self.kind
        self.out.append((kind, text, self.lists[-1] if self.lists else ''))

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if self.skip:
            if tag not in VOID:
                self.skip.append(tag)
            return
        if tag in ('style', 'script', 'title', 'svg', 'button', 'head') or a.get('data-fusion-class') == 'social' or a.get('data-fusion-type') == 'social' or re.search(r'display:\s*none', a.get('style') or ''):
            # Tags with no closing half, such as a hidden tracking pixel, hide only themselves.
            if tag not in VOID:
                self.skip.append(tag)
            return
        if tag == 'img':
            return self.picture(a)
        if tag == 'br':
            self.buf.append('<br>')
        elif tag == 'hr':
            self.flush()
        elif tag in INLINE:
            self.push(INLINE[tag], f'<{INLINE[tag]}>', tag)
        elif tag == 'a':
            url = (a.get('href') or '').strip()
            if re.match(r'https?://[^\s"<>]+$|mailto:|tel:', url) and 'app.icontact.com' not in url:
                outside = ' target="_blank" rel="noreferrer"' if url.startswith('http') else ''
                self.push('a', f'<a href="{html.escape(url, quote=True)}"{outside}>', tag)
            else:
                self.push('', '', tag)
        elif tag in BLOCKS:
            self.flush()
            if tag in ('ul', 'ol'):
                self.lists.append(tag)
            heading = re.search(r'\bh([123])\b', a.get('class') or '') if tag in ('div', 'p') else None
            self.kind = ('h3' if heading.group(1) == '3' else 'h2') if heading else {'h1': 'h2', 'h2': 'h2', 'h3': 'h3', 'h4': 'h3', 'blockquote': 'p'}.get(tag, 'p')

    def push(self, name, start, source):
        if name:
            self.buf.append(start)
        self.open.append((name, start, source))

    def picture(self, a):
        url, link = a.get('src') or '', next((t[1] for t in self.open if t[0] == 'a'), '')
        name = url.rsplit('/', 1)[-1].split('.')[0]
        if not url.startswith(PICTURE_HOST) or name[:20] in LETTERHEADS or 'banner' in (a.get('alt') or '').lower():
            return
        self.flush()
        width = int(a['width']) if str(a.get('width') or '').isdigit() else 0
        self.out.append(('img', json.dumps({'src': url, 'alt': (a.get('alt') or '').strip(), 'width': width, 'link': link}), ''))

    def handle_endtag(self, tag):
        if self.skip:
            if tag in self.skip:
                while self.skip.pop() != tag:
                    pass
            return
        if tag in INLINE or tag == 'a':
            for n in range(len(self.open) - 1, -1, -1):
                if self.open[n][2] == tag:
                    if self.open[n][0]:
                        # Close and reopen anything nested inside, so tags never overlap.
                        inner = self.open[n + 1:]
                        self.buf += [f'</{t[0]}>' for t in reversed(inner) if t[0]] + [f'</{self.open[n][0]}>'] + [t[1] for t in inner]
                    del self.open[n]
                    break
        elif tag in BLOCKS:
            self.flush()
            if tag in ('ul', 'ol') and self.lists:
                self.lists.pop()
            self.kind = 'p'

    def handle_data(self, data):
        if not self.skip:
            self.buf.append(html.escape(data.translate(ZERO).replace('\xa0', ' '), quote=False))

    def blocks(self, source):
        self.feed(source)
        self.close()
        self.flush()
        return self.out


FOOTER = re.compile(r'^(?:view (?:this email )?in (?:web )?browser|click here to opt out|unsubscribe|manage (?:your )?subscriptions?|facebook|instagram|youtube|click here to share this email|drop content blocks here|if you (?:no longer wish|would like to unsubscribe).*)\W*$', re.I)


def clean(source):
    blocks = []
    for kind, value, extra in Clean().blocks(source):
        if kind != 'img':
            text = plain(value)
            if FOOTER.match(text) or (len(text) < 200 and re.search(r'\bunsubscribe\b', text, re.I)) or re.fullmatch(r'(?:https?://app\.icontact\.com/\S*|\[(?:webversionurl|manage_your_subscription_url|Does not exist)\])', text):
                continue
            # A heading that is only bold text does not need to be bold twice.
            if kind in ('h2', 'h3'):
                value = re.sub(r'</?strong>', '', value)
            value = value.replace('[Does not exist]', '').rstrip()
            # An entity escaped twice, and a greeting that lost its name.
            value = value.replace('&amp;#39;', '’').replace('Hi !', 'Hi!')
            value = re.sub(r'\b(Hi|Hello|Dear) \[fname\]', r'\1 neighbor', value)
            value = re.sub(r'^((?:<[^>]+>)*)\[fname\]', r'\1Neighbor', value).replace('[fname]', 'neighbor')
        blocks.append([kind, value, extra])
    return blocks


def download(src):
    try:
        return urllib.request.urlopen(src, timeout=60).read()
    except urllib.error.HTTPError as error:
        # Gone for good; anything else (a timeout, a server error) stops the run instead of dropping the picture.
        if error.code in (403, 404, 410):
            return b''
        raise


def picture(src):
    """Small WebP copy, at most 1400 px wide. Returns its name and size."""
    from PIL import Image, ImageOps
    name = src.rsplit('/', 1)[-1].split('.')[0][:20] + '.webp'
    path = PICTURES / name
    if not path.exists():
        local = os.environ.get('EMAIL_PICTURES')
        saved = Path(local) / src.rsplit('/', 1)[-1] if local else None
        data = saved.read_bytes() if saved and saved.exists() else download(src)
        try:
            image = Image.open(BytesIO(data))
        except OSError:
            print('Picture no longer on iContact, left out:', src)
            return None
        image = ImageOps.exif_transpose(image)
        image = image.convert('RGBA' if 'A' in image.getbands() or 'transparency' in image.info else 'RGB')
        image.thumbnail((1400, 2600))
        PICTURES.mkdir(parents=True, exist_ok=True)
        image.save(path, 'WEBP', quality=80, method=6)
    small = PICTURES / 'small' / name
    with Image.open(path) as image:
        size = image.size
        if not small.exists():
            small.parent.mkdir(exist_ok=True)
            image.thumbnail((440, 600))
            image.save(small, 'WEBP', quality=76, method=6)
    return name, *size


def render(blocks):
    """Blocks to HTML. Pictures point at {base}assets/emails/, filled in when the page is built."""
    out, items, kind_of_list, pictures = [], [], '', []
    def close_list():
        if items:
            out.append(f'<{kind_of_list}>' + ''.join(f'<li>{i}</li>' for i in items) + f'</{kind_of_list}>')
            items.clear()
    for kind, value, extra in blocks:
        if kind == 'li':
            if items and extra != kind_of_list:
                close_list()
            kind_of_list = extra
            items.append(value)
            continue
        close_list()
        if kind == 'img':
            p = json.loads(value)
            saved = picture(p['src'])
            if not saved:
                # A missing picture still keeps its link.
                if p['link']:
                    label = 'Watch the video' if re.search(r'youtu\.?be|wistia|vimeo', p['link']) else 'Open the link'
                    out.append(f'<p>{p["link"]}{label}</a></p>')
                continue
            name, w, h = saved
            pictures.append({'name': name, 'width': w, 'height': h})
            # iContact sets photo rows in narrow columns; here they become a gallery.
            narrow = 0 < p['width'] < 260 and h > 60
            small = '' if narrow else f' style="max-width:min(100%,{p["width"]}px)"' if 0 < p['width'] < 380 else ''
            tag = f'<img src="{{base}}assets/emails/{name}" alt="{html.escape(p["alt"], quote=True)}" width="{w}" height="{h}" loading="lazy" decoding="async"{small}>'
            figure = '<figure>' + ((p['link'] or (f'<a href="{{base}}assets/emails/{name}">' if narrow else '')) + tag + ('</a>' if p['link'] or narrow else '')) + '</figure>'
            out.append(('gallery', figure) if narrow else figure)
        else:
            out.append(f'<{kind}>{value}</{kind}>')
    close_list()
    parts = []
    for is_row, run in itertools.groupby(out, key=lambda part: isinstance(part, tuple)):
        run = list(run)
        if not is_row:
            parts += run
        elif len(run) == 1:
            parts.append(run[0][1].replace('<img ', '<img style="max-width:min(100%,420px)" '))
        else:
            parts.append('<div class="mail-gallery">' + ''.join(figure for _, figure in run) + '</div>')
    return '\n'.join(parts), pictures


def plain(value):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', value.replace('<br>', ' ')))).strip()


def words(blocks):
    return ' '.join(plain(v) for k, v, _ in blocks if k != 'img')


def connect(items, spanish_of, known):
    """iContact short links to David's own older emails open the copy here. Links to files this site no longer has become plain text."""
    home = {i: e for e in items for i in e['ids']}

    def fix(match):
        url, text = html.unescape(match.group(1)), match.group(2)
        own = re.match(r'https?://(?:www\.)?davidsuarezmb\.com/(resources/[^?#]+)', url)
        if own and not (ROOT / own.group(1)).exists():
            print('No such file on the site, link left out:', url)
            return text
        if not url.startswith('https://icont.ac/'):
            return match.group(0)
        # Looked up once, then remembered. If iContact is down, the run stops and the saved copy stays.
        if url not in known:
            request = urllib.request.Request(url, method='HEAD', headers={'User-Agent': 'email-archive'})
            found = re.search(r'[?&]m=(\d+)', urllib.request.urlopen(request, timeout=30).geturl())
            known[url] = found.group(1) if found else ''
        number = known[url]
        target = home.get(spanish_of.get(number, number))
        if not target:
            return match.group(0)
        spanish = ' hreflang="es"' if number in spanish_of else ''
        return f'<a href="{{base}}emails/{target["slug"]}/{"?lang=es" if spanish else ""}"{spanish}>{text}</a>'

    for e in items:
        for part in (e, e.get('es')):
            if part:
                # The page has its own language switch, so the email's link to its Spanish edition would repeat it.
                part['html'] = re.sub(r'<a href="(https://icont\.ac/[^"]+|https?://(?:www\.)?davidsuarezmb\.com/resources/[^"]+)"[^>]*>(.*?)</a>', fix, part['html'], flags=re.S)
                part['html'] = re.sub(r'<p>(?:<strong>)?<a href="\{base\}emails/' + e['slug'] + r'/\?lang=es"[^>]*>[^<]*</a>(?:</strong>)?</p>\n?', '', part['html'])


def summary(blocks, limit=190):
    """The first real paragraph, past the greeting and the good wishes."""
    texts = [plain(value) for kind, value, _ in blocks if kind != 'img']
    # Then anything long enough, for an email that is all greeting or mostly a flyer.
    for text in [plain(value) if kind == 'p' else '' for kind, value, _ in blocks] + [max(texts, key=len, default='') + ' ' * 71]:
        if len(text) > 70 and not re.match(r'(hi|hello|dear|good morning|estimad|hola|political adv|happy )\b', text, re.I):
            text = text.strip()
            return text if len(text) <= limit else text[:limit].rsplit(' ', 1)[0].rstrip(',;:—–- ') + '…'
    return ''


def tidy_subject(subject):
    return re.sub(r'\s+', ' ', html.unescape(subject)).strip()


def slugify(subject):
    plain = unicodedata.normalize('NFKD', re.sub(r'[–—]', ' ', re.sub(r"['’]", '', subject))).encode('ascii', 'ignore').decode().lower()
    slug = re.sub(r'[^a-z0-9]+', '-', plain).strip('-')
    return slug if len(slug) <= 70 else slug[:70].rsplit('-', 1)[0]


NEW_DATE = re.compile(r'^\W*new date\b', re.I)
REMINDER = re.compile(r'^\W*(reminder|tonight|corrected)\b', re.I)


def collect(messages, sends, last=(), known=None):
    """One entry per email. Resends and reminders of the same email share a page that lists every date it went out."""
    by_id = {m['messageId']: m for m in messages}
    mailed = {}
    for s in sends:
        when = s.get('releasedTime') or s.get('scheduledTime') or ''
        if s['messageId'] in by_id and when and int(s.get('recipientCount') or 0) and s.get('status') in ('released', 'unknown'):
            mailed.setdefault(s['messageId'], []).append({'date': when[:10], 'people': int(s['recipientCount']), 'lists': set((s.get('includeListIds') or '').split(',')) - {''}, 'id': s['messageId']})
    groups = []
    for s in sorted((s for k in mailed if k not in SPANISH for s in mailed[k] if s['people'] >= FEWEST_PEOPLE), key=lambda s: (s['date'], s['id'])):
        blocks = clean(by_id[s['id']]['htmlBody'])
        said = words(blocks).lower().split()
        best, home = 0, None
        for g in groups:
            # The same text to other people is one email; a near match counts only if it went to the same people.
            shared = bool(s['lists'] & set().union(*(x['lists'] for x in g['sends']))) or not s['lists'] or s['people'] > 5000 < g['sends'][0]['people']
            for before in g['said']:
                alike = difflib.SequenceMatcher(None, before, said, autojunk=False)
                if alike.real_quick_ratio() > .85 and alike.ratio() > max(best, .85 if shared else .985):
                    best, home = alike.ratio(), g
        # A new date replaces what the first email said, so it is its own email.
        if home and not (NEW_DATE.match(by_id[s['id']]['subject']) and not any(NEW_DATE.match(by_id[x['id']]['subject']) for x in home['sends'])):
            home['sends'].append(s)
            home['said'].append(said)
        else:
            groups.append({'said': [said], 'sends': [s]})
    old = {e['id']: e for e in last}
    items, used = [], set()
    for g in groups:
        ids = [s['id'] for s in g['sends']]
        widest = max(g['sends'], key=lambda s: s['people'])
        named = next((s for s in g['sends'] if not REMINDER.match(by_id[s['id']]['subject'])), widest)
        # The text comes from the widest send, unless that one is only a reminder.
        body = widest if not REMINDER.match(by_id[widest['id']]['subject']) else named
        subject = tidy_subject(by_id[body['id']]['subject'])
        blocks = clean(by_id[body['id']]['htmlBody'])
        content, pictures = render(blocks)
        date = g['sends'][0]['date']
        # A page keeps its address once it has one.
        slug = next((old[i]['slug'] for i in ids if i in old), None) or slugify(subject) or date
        if slug in used:
            slug = f'{slug}-{date}'
        used.add(slug)
        item = {'id': ids[0], 'ids': sorted(set(ids)), 'slug': slug, 'date': date, 'dates': sorted({s['date'] for s in g['sends']}), 'subject': subject, 'summary': summary(blocks), 'html': content, 'pictures': pictures}
        translated = next((es for es, en in SPANISH.items() if en in ids and es in by_id), None)
        if translated:
            es = clean(by_id[translated]['htmlBody'])
            item['es'] = {'subject': tidy_subject(by_id[translated]['subject']), 'summary': summary(es), 'html': render(es)[0]}
        items.append(item)
    connect(items, {es: en for es, en in SPANISH.items() if es in by_id}, {} if known is None else known)
    return sorted(items, key=lambda i: (i['date'], i['id']), reverse=True)


def fetch(url, token):
    request = urllib.request.Request(url, headers={'Authorization': 'Bearer ' + token, 'User-Agent': 'email-archive'})
    return json.loads(urllib.request.urlopen(request, timeout=120).read())


def check(items, last):
    """The same rules as scripts/test-emails.mjs, before anything is saved."""
    problems = []
    lost = {i for e in last for i in e['ids']} - {i for e in items for i in e['ids']} - LEFT_OUT
    if lost or not items:
        problems.append(f'sends missing from the answer: {sorted(lost)}')
    if len({e['slug'] for e in items}) != len(items):
        problems.append('two emails share an address')
    for e in items:
        for source in [e['html']] + ([e['es']['html']] if 'es' in e else []):
            if not e['subject'] or not source:
                problems.append(e['id'] + ' is empty')
            left = re.search(r'\[[fl]name\]|webversionurl|manage_your_subscription|app\.icontact\.com|drop content blocks|&amp;#|<(?:script|style|input|button|iframe|table|span)\b|<[^>]* on\w+=|javascript:', source, re.I)
            if left:
                problems.append(f'{e["id"]} still has {left.group(0)!r}')
            for tag in ('p', 'h2', 'h3', 'ul', 'ol', 'li', 'a', 'strong', 'em', 'figure'):
                if len(re.findall(f'<{tag}[ >]', source)) != source.count(f'</{tag}>'):
                    problems.append(f'{e["id"]}: <{tag}> not closed')
    if problems:
        raise SystemExit('Emails not updated, keeping the saved copy. ' + '; '.join(problems[:10]))


def main():
    saved = json.loads(OUT.read_text()) if OUT.exists() else {'items': []}
    last, links = saved['items'], saved.get('links', {})
    before = set(PICTURES.rglob('*.webp'))
    if '--from' in sys.argv:
        data = json.loads(Path(sys.argv[sys.argv.index('--from') + 1]).read_text())
    elif os.environ.get('EMAILS_URL') and os.environ.get('EMAILS_TOKEN'):
        data = fetch(os.environ['EMAILS_URL'], os.environ['EMAILS_TOKEN'])
    else:
        print('Emails: no iContact connection set, keeping the saved copy.')
        return
    try:
        items = collect([m for m in data['messages'] if m['messageId'] not in LEFT_OUT], data['sends'], last, links)
        # An email that iContact no longer has stays in the archive.
        now = {i for e in items for i in e['ids']}
        items += [e for e in last if not now & set(e['ids']) and not LEFT_OUT & set(e['ids'])]
        items.sort(key=lambda i: (i['date'], i['id']), reverse=True)
        check(items, last)
    except BaseException:
        # Nothing half-finished stays behind for the next step to publish.
        for path in set(PICTURES.rglob('*.webp')) - before:
            path.unlink()
        raise
    OUT.write_text(json.dumps({'links': links, 'items': items}, ensure_ascii=False, indent=1) + '\n')
    kept = {p['name'] for i in items for p in i['pictures']} | set(re.findall(r'assets/emails/([\w.-]+)', OUT.read_text()))
    for path in PICTURES.rglob('*.webp'):
        if path.name not in kept:
            path.unlink()
    print(f'Emails: {len(items)} from {items[-1]["date"]} to {items[0]["date"]}, {len(kept)} pictures.')


if __name__ == '__main__':
    main()
