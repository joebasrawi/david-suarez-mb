"""Builds the email archive: /emails/ and one page per email, from data/emails.json. Run it after build-site.mjs and before the link preview cards."""
from datetime import date
from pathlib import Path
import hashlib, html, json, re, shutil

ROOT = Path(__file__).resolve().parents[1]
SITE = 'https://davidsuarezmb.com/'
items = json.loads((ROOT / 'data/emails.json').read_text())['items']
described = json.loads((ROOT / 'data/email-alt.json').read_text()) if (ROOT / 'data/email-alt.json').exists() else {}
e = lambda text: html.escape(text, quote=True)

# The same header, footer and page head as the rest of the site.
about = (ROOT / 'about/index.html').read_text()
head = about.split('<body')[0]
head = re.sub(r'<script type="application/ld\+json">.*?</script>', '', head, flags=re.S)
head = re.sub(r'<meta (?:name="(?:description|twitter:[^"]*)"|property="og:[^"]*")[^>]*>|<link rel="canonical"[^>]*>', '', head)
header = re.search(r'<header.*?</header>', about, re.S).group().replace(' aria-current="page"', '')
assert header.count('data-current="true"') == 1, 'About and Emails share one menu group'
footer = re.search(r'<footer.*?</footer>', about, re.S).group()


def versioned(name):
    return f'{name}?v={hashlib.sha256((ROOT / name).read_bytes()).hexdigest()[:10]}'


def save(route, title, description, main, kind='website'):
    up = '../' * (route.count('/') + 1)
    page = re.sub(r'<title>.*?</title>', lambda _: f'<title>{e(title)} | David Suarez</title>', head)
    page = page.replace('</head>', f'<meta name="description" content="{e(description)}"><meta property="og:title" content="{e(title)}"><meta property="og:description" content="{e(description)}"><meta property="og:type" content="{kind}"><link rel="stylesheet" href="../{versioned("emails.css")}"></head>')
    here = header.replace('emails/">', 'emails/" aria-current="page">') if route == 'emails' else header
    page += f'<body data-page="emails"><a class="skip-link" href="#main">Skip to main content</a>{here}'
    end = f'{footer}<script type="module" src="../{versioned("pages.js")}"></script><script type="module" src="../{versioned("emails.js")}"></script></body></html>\n'
    if up != '../':
        page, end = page.replace('="../', f'="{up}'), end.replace('="../', f'="{up}')
    target = ROOT / route / 'index.html'
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(page + main + end)


def long_date(day, weekday=False):
    d = date.fromisoformat(day)
    return f'{d:%A, %B} {d.day}, {d.year}' if weekday else f'{d:%B} {d.day}, {d.year}'


def both(item, key, tag='span'):
    """The words as David sent them. Emails with a Spanish edition carry both; emails.css shows the one the reader picked."""
    if 'es' not in item:
        return f'<{tag} translate="no" lang="en">{e(item[key])}</{tag}>'
    return f'<{tag} translate="no" lang="en" data-edition="en">{e(item[key])}</{tag}><{tag} translate="no" lang="es" data-edition="es">{e(item["es"][key])}</{tag}>'


def content(source, up, title):
    def describe(match):
        name = match.group(1)
        return f'assets/emails/{name}" alt="{e(described.get(name, match.group(2) and html.unescape(match.group(2)) or "Picture from this email"))}"'
    source = re.sub(r'assets/emails/([\w.-]+)" alt="([^"]*)"', describe, source)
    source = source.replace('loading="lazy"', 'fetchpriority="high"', 1) if source.startswith('<figure>') else source
    return source.replace('{base}', up)


def picture(item, folder):
    """A wide, good-sized picture for the list, if the email has one."""
    best = next((p for p in item['pictures'] if p['width'] >= 400 and .9 <= p['width'] / p['height'] <= 2.4), None)
    return f'<img src="../assets/emails/{folder}{best["name"]}" alt="" width="{best["width"]}" height="{best["height"]}" loading="lazy" decoding="async">' if best else ''


def row(item):
    return (f'<li class="mail-row" data-slug="{item["slug"]}" data-year="{item["date"][:4]}"{" hidden" if item is items[0] else ""}><a href="{item["slug"]}/"><time datetime="{item["date"]}">{date.fromisoformat(item["date"]):%b} {int(item["date"][8:])}</time>'
            f'<span class="mail-copy"><strong>{both(item, "subject")}</strong><span class="mail-summary">{both(item, "summary")}</span></span><span class="mail-thumb">{picture(item, "small/")}</span></a></li>')


def build_list():
    newest, first = items[0], items[-1]
    years = sorted({i['date'][:4] for i in items}, reverse=True)
    groups = ''.join(f'<section class="mail-year" data-year="{y}" aria-labelledby="y{y}"><h2 id="y{y}">{y}</h2><ol>' + ''.join(row(i) for i in items if i['date'][:4] == y) + '</ol></section>' for y in years)
    chips = '<button type="button" data-year="" aria-pressed="true">All years</button>' + ''.join(f'<button type="button" data-year="{y}" aria-pressed="false">{y}</button>' for y in years)
    main = (f'<main id="main"><section class="page-head mail-head"><div class="container"><div><h1>Emails from David</h1>'
            f'<p>Every email David has sent to residents since {date.fromisoformat(first["date"]):%B %Y}, in his own words.</p></div>'
            f'<a class="hub-button" href="../#stay-informed">Get the next one</a></div></section>'
            f'<section class="page-body"><div class="container">'
            f'<a class="mail-latest" href="{newest["slug"]}/"><span class="mail-latest-copy"><span class="mail-label"><span>Latest email</span> <time datetime="{newest["date"]}">{long_date(newest["date"])}</time></span>'
            f'<strong>{both(newest, "subject")}</strong><span class="mail-summary">{both(newest, "summary")}</span><span class="mail-open">Read the email</span></span>{picture(newest, "")}</a>'
            f'<div class="mail-tools"><label class="hub-field grow"><span>Search every email</span><input id="mail-search" type="search" placeholder="Water bills, Deauville, parking" autocomplete="off"></label>'
            f'<div class="mail-years" role="group" aria-label="Year">{chips}</div></div>'
            f'<p id="mail-count" class="result-meta" role="status">{len(items)} emails</p><div id="mail-list">{groups}</div>'
            f'<p id="mail-none" class="mail-none" hidden>No email matches that. Try a street, a project or a name.</p></div></section></main>')
    save('emails', 'Emails from David', f'Every email Commissioner David Suarez has sent to residents since {date.fromisoformat(first["date"]):%B %Y}.', main)


def build_email(n, item):
    up, es = '../../', item.get('es')
    newer, older = items[n - 1] if n else None, items[n + 1] if n + 1 < len(items) else None
    again = [d for d in item['dates'] if d != item['date']]
    dates = f'<p class="mail-date"><time datetime="{item["date"]}">{long_date(item["date"], True)}</time></p>'
    if again:
        dates += '<p class="mail-again"><span>Sent again</span> ' + ', '.join(f'<time datetime="{d}">{long_date(d)}</time>' for d in again) + '</p>'
    if es:
        dates += '<p class="mail-switch"><a data-edition="en" translate="no" lang="es" href="?lang=es" hreflang="es">Leer en español</a><a data-edition="es" translate="no" lang="en" href="?lang=en" hreflang="en">Read it in English</a></p>'
        body = (f'<div class="mail-body" translate="no" lang="en" data-edition="en">{content(item["html"], up, item["subject"])}</div>'
                f'<div class="mail-body" translate="no" lang="es" data-edition="es">{content(es["html"], up, es["subject"])}</div>')
    else:
        dates += '<p class="mail-again" data-language-note hidden>David sent this email in English.</p>'
        body = f'<div class="mail-body" translate="no" lang="en">{content(item["html"], up, item["subject"])}</div>'
    step = lambda other, label, rel: f'<a rel="{rel}" href="../{other["slug"]}/"><span>{label}</span><strong>{both(other, "subject")}</strong></a>' if other else '<span></span>'
    main = (f'<main id="main"><article class="mail container"><header class="mail-top"><p class="breadcrumb"><a href="../">Emails from David</a></p><h1>{both(item, "subject")}</h1>{dates}</header>'
            f'{body}<footer class="mail-end"><div class="mail-actions"><a class="hub-button" href="{up}#stay-informed">Get David’s emails</a><button class="hub-button secondary" type="button" data-copy-link>Copy link</button></div>'
            f'<nav class="mail-steps" aria-label="More emails">{step(older, "Older", "prev")}{step(newer, "Newer", "next")}</nav></footer></article></main>')
    save('emails/' + item['slug'], item['subject'], item['summary'] or f'Email from Commissioner David Suarez, {long_date(item["date"])}.', main, 'article')


build_list()
for n, item in enumerate(items):
    build_email(n, item)
# Pages for emails that are no longer in the archive.
for folder in (ROOT / 'emails').iterdir():
    if folder.is_dir() and folder.name not in {i['slug'] for i in items}:
        shutil.rmtree(folder)

# The words of every email, loaded only when someone searches.
words = lambda source: re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', source))).strip()
(ROOT / 'data/emails-search.json').write_text(json.dumps({i['slug']: ' '.join([i['subject'], words(i['html'])] + ([i['es']['subject'], words(i['es']['html'])] if 'es' in i else [])) for i in items}, ensure_ascii=False, separators=(',', ':')))

sitemap = ROOT / 'sitemap.xml'
text = re.sub(r'  <url><loc>[^<]*/emails/[^<]*</loc>.*?</url>\n', '', sitemap.read_text())
urls = f'  <url><loc>{SITE}emails/</loc></url>\n' + ''.join(f'  <url><loc>{SITE}emails/{i["slug"]}/</loc><lastmod>{i["dates"][-1]}</lastmod></url>\n' for i in items)
sitemap.write_text(text.replace('</urlset>', urls + '</urlset>'))
print(f'Email archive: {len(items)} pages.')
