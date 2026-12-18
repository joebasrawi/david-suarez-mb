// Static page assembly: shared navigation, accessible fallbacks and page metadata.
import {readFile, writeFile, mkdir, readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pixelNotice, withMetaPixel} from './meta-pixel.mjs';
import {addLoadingShells} from './ui-shells.mjs';
import {homeLayout} from './home-layout.mjs';
import {aboutLayout, commissionLayout, directoryLayout, projectsLayout} from './editorial-layouts.mjs';
import {SUBJECT, LETTER} from '../worker/src/letter.js';
// The letter route of the signup Worker. Empty until the Worker with POST /letter is deployed:
// the old Worker would treat a letter as a Stay informed signup. Until then the form says letters aren’t connected yet.
export const LETTER_ENDPOINT = 'https://davidsuarezmb-signup.davidsuarezmb.workers.dev/letter';
// Cloudflare Turnstile "are you human" check (widget "davidsuarezmb.com letters" on Joe's account; the secret is on the Worker).
export const TURNSTILE_SITEKEY = '0x4AAAAAAGYkj--5WT0bfr2A';
const root = new URL('../',import.meta.url);
const SITE = 'https://davidsuarezmb.com/';
const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
function header(route) {
 const b=route?'../':'./';
 const link=(slug,label)=>`<a href="${b}${slug}/"${route===slug?' aria-current="page"':''}>${label}</a>`;
 const city=['meetings','commission-agenda','commission-actions','legislation','news','commission'].includes(route);
 return `<header class="hub-header"><div class="container hub-top"><a class="brand" href="${b}" aria-label="David Suarez resident hub home"><span class="brand-first">David</span><span class="brand-last">Suarez</span><span class="brand-office">Miami Beach Commissioner</span></a><nav id="hub-nav" class="hub-nav" aria-label="Primary navigation"><details class="nav-group"${['resident-guide','my-block'].includes(route)?' data-current="true"':''}><summary>Residents</summary><div class="nav-dropdown">${link('my-block','My block')}${link('resident-guide','Resident services')}${link('app','Report an issue')}</div></details><details class="nav-group"${city?' data-current="true"':''}><summary>City Hall</summary><div class="nav-dropdown">${link('commission-agenda','Commission agenda')}${link('commission-actions','Decisions & votes')}${link('meetings','Meetings & participation')}${link('legislation','Ordinances & resolutions')}${link('news','Miami Beach Today')}${link('commission','Mayor & commission')}</div></details>${link('active-projects','Projects')}${link('map','Map')}${link('events','Events')}${link('media','Watch')}<details class="nav-group"${['about','emails'].includes(route)?' data-current="true"':''}><summary>David</summary><div class="nav-dropdown">${link('about','About David')}${link('emails','Emails from David')}</div></details><a class="nav-signup" href="${b}#stay-informed" data-signup-open>Stay informed</a></nav><button class="language-toggle" type="button" data-language-toggle aria-label="Cambiar a español" title="Cambiar a español" aria-pressed="false"><span data-lang-es lang="es">ES</span><span aria-hidden="true">/</span><span data-lang-en lang="en" class="is-current">EN</span></button><button class="theme-toggle" type="button" data-theme-toggle aria-label="Switch to light mode" title="Switch to light mode"><span aria-hidden="true">◐</span> Display</button><button type="button" class="hub-menu" data-menu aria-expanded="false" aria-controls="hub-nav">Menu</button></div></header>`;
}
function footer(route) {
  const b = route ? '../' : './';
  return `<footer class="hub-footer"><div class="container"><div class="hub-footer-top"><div><strong class="footer-name">David Suarez</strong><p>Commissioner · Miami Beach Group 5</p><p>Not the official City website.</p></div><nav aria-label="Resident resources"><strong>For residents</strong><a href="${b}my-block/">Look up your block</a><a href="${b}resident-guide/">Find a city service</a><a href="${b}news/">Miami Beach Today</a><a href="${b}meetings/">Attend a meeting</a><a href="${b}commission-actions/">Look up a decision</a><a href="${b}active-projects/">Explore city projects</a></nav><nav aria-label="Connect"><strong>Stay connected</strong><a href="${b}emails/">Emails from David</a><a href="https://www.instagram.com/davidsuarezmb/" target="_blank" rel="noreferrer">David on Instagram</a><a href="https://www.instagram.com/suarezsoundoff/" target="_blank" rel="noreferrer">Suarez Sound Off on Instagram</a><a href="https://www.tiktok.com/@suarezsoundoff" target="_blank" rel="noreferrer">Suarez Sound Off on TikTok</a><a href="https://www.youtube.com/@CommissionerDavidSuarez" target="_blank" rel="noreferrer">YouTube channel</a></nav></div><div class="hub-footer-bottom"><p>Official City records remain authoritative.</p><p data-language-note lang="es" hidden>Los títulos y textos de documentos oficiales, noticias y videos se conservan en su idioma original. Los enlaces externos pueden estar en inglés.</p><a href="${b}privacy/">Privacy</a><a href="mailto:david@miamibeachfl.gov">Contact the office</a></div></div></footer>`;
}
function page(route,title,description,body,{css='',script='pages.js'}={}) {
 return `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} | David Suarez</title><meta name="description" content="${esc(description)}"><meta name="theme-color" content="#062c4a"><meta property="og:title" content="${esc(title)} | David Suarez"><meta property="og:description" content="${esc(description)}"><meta property="og:type" content="website"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Anton&family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet"><link rel="stylesheet" href="../styles.css">${css}<link rel="stylesheet" href="../site.css"><link rel="stylesheet" href="../calm.css"></head><body data-page="${route}"><a class="skip-link" href="#main">Skip to main content</a>${header(route)}<main id="main">${body}</main>${footer(route)}<script type="module" src="../${script}"></script></body></html>`;
}
function head(title,description) {return `<section class="page-head"><div class="container"><p class="breadcrumb"><a href="../">Resident hub</a></p><h1>${title}</h1>${description?`<p>${description}</p>`:''}</div></section>`;}
const loading = '<p class="source-note" role="status">Loading the latest saved city records…</p><noscript><p>Enable JavaScript to search these records, or visit <a href="https://www.miamibeachfl.gov/">the official City website</a>.</p></noscript>';
const guide = JSON.parse(await readFile(new URL('data/resident-guide.json',root)));
const servicePaths = {
 report:'<path d="M21 11a8 8 0 0 1-8 8H7l-4 3V11a9 9 0 0 1 18 0Z"/><path d="M12 7v5m0 3h.01"/>',
 parking:'<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M9 17V7h4a3 3 0 0 1 0 6H9"/>',
 sanitation:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
 trolley:'<rect x="5" y="3" width="14" height="16" rx="3"/><path d="M5 12h14M9 3v9M7 19v2m10-2v2M8 16h1m6 0h1"/>',
 permits:'<path d="m3 10 9-7 9 7M5 9v12h14V9M10 21v-7h4v7"/>',
 flooding:'<path d="M3 17q3-3 6 0t6 0t6 0M3 21q3-3 6 0t6 0t6 0M12 2s-5 6-5 9a5 5 0 0 0 10 0c0-3-5-9-5-9Z"/>',
 housing:'<path d="m3 10 9-7 9 7M5 9v12h14V9M9 14q3-4 6 0c0 3-3 4-3 4s-3-1-3-4Z"/>',
 'customer-service':'<path d="M4 14V10a8 8 0 0 1 16 0v7a4 4 0 0 1-4 4h-3"/><rect x="2" y="10" width="4" height="7" rx="2"/><rect x="18" y="10" width="4" height="7" rx="2"/>',
 records:'<path d="M14 2H5v20h14V7l-5-5v5h5M8 11h8M8 15h8M8 19h5"/>',
 participate:'<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/>',
 alerts:'<path d="M18 8a6 6 0 0 0-12 0c0 8-3 8-3 9h18c0-1-3-1-3-9M10 21h4"/>',
 parks:'<path d="m12 2-6 8h3l-5 7h16l-5-7h3l-6-8Zm0 15v5M7 22h10"/>'
};
function serviceIcon(id) { return `<span class="service-icon" aria-hidden="true"><svg viewBox="0 0 24 24">${servicePaths[id] || servicePaths.records}</svg></span>`; }
const pages = {
 'resident-guide': page('resident-guide','Your Miami Beach resident guide','Find resident parking, garbage pickup, permits, trolley routes, public records and help from the right City office.',head('Resident services','')+`<section class="page-body"><div class="container"><div class="hub-toolbar"><label class="hub-field grow"><span class="sr-only">Find a service</span><input id="guide-search" type="search" placeholder="Search services"></label><label class="hub-field">Category<select id="guide-category"><option value="all">All services</option>${[...new Set(guide.items.map(i=>i.category))].map(c=>`<option>${c}</option>`).join('')}</select></label></div><p class="result-meta" hidden id="guide-count" aria-live="polite">${guide.items.length} resident resources</p><div class="topic-grid" id="guide-list">${guide.items.map(i=>`<details class="topic-card" name="resident-service" id="${i.id}" data-category="${esc(i.category)}" data-search="${esc([i.title,i.description,i.keywords].join(' '))}"><summary><h2>${i.title}</h2></summary><div class="service-detail"><p>${i.description}</p><h3>Before you start</h3><p>${i.prepare}</p><a href="${i.url}" target="_blank" rel="noreferrer">${i.linkLabel} ↗</a></div></details>`).join('')}</div><p id="guide-empty" class="empty-state" hidden>No services match. Try a broader search or choose all services.</p><p class="source-note">Emergencies: call 911. Confirm current requirements with the City.</p><p class="source-note">Reviewed September 4, 2026</p></div></section>`),
 'search': page('search','Explore Miami Beach','Find the right section of the Miami Beach resident hub.',directoryLayout),
 'meetings': page('meetings','Meetings & participation','See upcoming Miami Beach public meetings, read the commission agenda, participate and find approved meeting outcomes.',head('Meetings & participation','')+`<section class="page-body"><div class="container"><div id="next-meeting">${loading}</div><div class="two-column"><section><div class="section-heading"><h2>Coming up</h2><a href="https://events.miamibeachfl.gov/City%20Meetings/" target="_blank" rel="noreferrer">Full city calendar ↗</a></div><div id="upcoming-meetings">${loading}</div></section><aside><details class="help-box disclosure"><summary>How to participate</summary><ol><li><strong>Find your item.</strong> Read the agenda and note its item number. Check attachments and hearing times in the official packet.</li><li><strong>Check the meeting notice.</strong> Confirm the date, venue, public-comment instructions and any remote access details for that specific meeting.</li><li><strong>Participate.</strong> The City’s meeting page explains in-person and virtual participation. Follow the meeting’s posted instructions.</li><li><strong>Follow the outcome.</strong> Watch the recording, then check approved minutes when they are published.</li></ol><a href="https://www.miamibeachfl.gov/city-hall/city-clerk/city-commission-meeting-dates/" target="_blank" rel="noreferrer">Official participation guide ↗</a></details><details class="help-box disclosure"><summary>Agenda language, explained</summary><p><strong>Consent agenda:</strong> items grouped for one motion unless pulled for separate consideration. Being listed on consent does not prove an item passed.</p><p><strong>First reading:</strong> a step in considering an ordinance, not final adoption.</p><p><strong>Approved minutes:</strong> the City’s published record of actions. Publication can follow the meeting by weeks.</p><a href="../media/?series=Miami%20Beach%20Civics">Watch Miami Beach Civics</a></details></aside></div><details class="meeting-history disclosure"><summary>Past meetings · 2026</summary><div class="section-heading"><h2 class="sr-only">2026 meeting record</h2><a href="../commission-actions/">Search all recorded actions</a></div><p class="source-note">The City’s published 2026 commission schedule begins in February and lists an August recess. Special meetings and budget meetings may have different times. Always check the official notice.</p><div id="meeting-history">${loading}</div></details></div></section>`),
 'news': page('news','Miami Beach Today','Latest City of Miami Beach announcements, with publication dates and direct official sources.',head('Miami Beach Today','The latest announcements from the City of Miami Beach.')+`<section class="page-body"><div class="container"><div class="hub-toolbar"><label class="hub-field grow">Search city news<input id="news-search" type="search" placeholder="Search a subject or announcement"></label><a class="hub-button secondary" href="https://www.miamibeachfl.gov/city-hall/communications/subscriptions/" target="_blank" rel="noreferrer">Get city alerts ↗</a></div><p id="news-status" class="result-meta" aria-live="polite"></p><div id="news-list">${loading}</div></div></section>`),
 'privacy': page('privacy','Privacy','How davidsuarezmb.com handles your name, email and phone number, text-message consent, and how to unsubscribe.',head('Privacy','How this site handles the information you share with us.')+`<section class="page-body"><div class="container privacy-body"><section class="privacy-section"><h2>What we collect</h2><p>When you sign up to stay informed, we collect your first and last name, your email address and, if you choose, your mobile number.</p></section><section class="privacy-section"><h2>Website updates on this device</h2><p>If you turn on notifications, we store your browser’s delivery address and encryption keys with Cloudflare, separately from email and text sign-ups. We use them only for website updates. Your browser checks the subscription when you return to the homepage.</p><p>Choose “Turn off notifications” under “Stay informed” to remove your subscription. You can also block notifications in your device settings. We delete subscriptions after a year without confirmation.</p></section><section class="privacy-section"><h2>Visits and ads</h2><p>We use Cloudflare Web Analytics to count visits. It uses no cookies.</p><p>We also use Google Ads and Google Analytics. They use cookies to show us which pages people read, how they found the site, which of our ads led to a sign-up, and general facts about visitors, such as their area, age range and interests. Google may use this to show you David’s ads on other sites.</p><p>When you sign up, the site sends Google a scrambled copy of your email address and phone number, so Google can tell us which ad led to the sign-up. Google doesn’t tell us who you are.</p><p>You can turn off personalized ads in <a href="https://myadcenter.google.com/" target="_blank" rel="noreferrer">Google’s ad settings</a>, and stop Google Analytics with <a href="https://tools.google.com/dlpage/gaoptout" target="_blank" rel="noreferrer">Google’s opt-out add-on</a>.</p>${pixelNotice}</section><section class="privacy-section"><h2>How we use it</h2><p>We use your email address to send updates from David about Miami Beach. We use your mobile number only if you check the box to get text messages, and only to send those updates.</p></section><section class="privacy-section"><h2>Letters about the chapel</h2><p>When you send a letter from the Save the Miami Beach chapel page, we send your name, email address and note to the Church leaders it’s addressed to, through Resend, our email service. Their replies go to you. We keep a record of each letter (your name, email address, note and the date) so we can count them, and so the same person can’t send twice. Cloudflare Turnstile checks that a person, not a program, is sending each letter. We only email you about the chapel if you check “Keep me updated about the chapel”, and every email has an unsubscribe link.</p></section><section class="privacy-section"><h2>Text messages</h2><p>Text messages are optional and not required to sign up. Message frequency varies. Message and data rates may apply. Reply STOP to any message to stop getting texts, or HELP for help. We don’t sell, rent or share mobile numbers or text-message consent with anyone else for their marketing.</p></section><section class="privacy-section"><h2>Who handles your information</h2><p>Sign-ups are passed through a secure form service hosted by Cloudflare and stored with iContact, our email service. They handle your information only to deliver our messages. We don’t sell your information.</p></section><section class="privacy-section"><h2>Your browser</h2><p>This site saves a few settings in your own browser, such as your language, light or dark display, whether you closed the sign-up window, and your address if you ask My block to remember it. They never leave your device.</p></section><section class="privacy-section"><h2>Unsubscribing</h2><p>Every email has an unsubscribe link. You can also email the office and ask us to remove your information.</p></section><section class="privacy-section"><h2>Florida public records</h2><p>Under Florida law, email addresses are public records. If you don’t want your email address released in response to a public records request, don’t send electronic mail to this entity. Instead, contact the office by phone or in writing.</p></section><p class="privacy-updated">Last updated November 29, 2026.</p><p><a class="hub-button" href="mailto:david@miamibeachfl.gov">Contact the office</a></p></div></section>`),
 'save-the-church': page('save-the-church','Save the Miami Beach chapel','Write to the leaders of The Church of Jesus Christ of Latter-day Saints and ask them to preserve the Miami Beach chapel instead of demolishing it. It takes a minute.',head('Save the Miami Beach chapel','Ask Church leaders to preserve the chapel instead of demolishing it. Add your name and the website sends your letter to them.')+`<section class="page-body"><div class="container letter-layout"><div class="letter-side"><figure class="letter-photo"><img src="../assets/miami-beach-chapel.jpg" width="706" height="530" alt="The Miami Beach chapel, a coral-stone church with a white steeple, seen from Indian Creek" fetchpriority="high"></figure><article class="letter-preview" aria-labelledby="letter-preview-title"><h2 id="letter-preview-title">Your letter</h2><p class="letter-subject"><span>Subject</span> ${esc(SUBJECT)}</p>${LETTER.map((line,i)=>`<p lang="en"${i===LETTER.length-1?' class="letter-closing"':''}>${esc(line)}</p>`).join('').replace(/(<p lang="en" class="letter-closing">)/,'<p class="letter-note-preview" lang="en" hidden></p>$1')}<p class="letter-sign" lang="en">Sincerely,<br><span data-letter-name>Your name</span></p></article></div><form class="letter-form" data-letter-endpoint="${LETTER_ENDPOINT}" novalidate><div class="letter-fields"><label class="hub-field">First name<input name="firstName" autocomplete="given-name" maxlength="60" required></label><label class="hub-field">Last name<input name="lastName" autocomplete="family-name" maxlength="60" required></label><label class="hub-field letter-wide">Email<input name="email" type="email" autocomplete="email" inputmode="email" maxlength="254" required></label><label class="hub-field letter-wide">Add a personal note (optional)<textarea name="note" rows="5" maxlength="1500" placeholder="What does this chapel mean to you?"></textarea></label><label class="letter-updates letter-wide"><input name="updates" type="checkbox" value="yes"><span>Keep me updated about the chapel.</span></label><label class="signup-trap" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label></div><div class="cf-turnstile letter-human" data-sitekey="${TURNSTILE_SITEKEY}" data-action="letter" data-theme="auto" data-size="flexible"></div><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script><div class="letter-actions"><button class="hub-button" type="submit">Send my letter</button><p class="letter-status" role="status" aria-live="polite"></p></div><div class="letter-share" data-letter-share hidden><p class="letter-share-ask">One more thing: send this page to friends and family so they can write too.</p><p class="letter-share-actions"><button class="hub-button" type="button" data-letter-share-button hidden>Share this page</button><button class="hub-button secondary" type="button" data-letter-copy>Copy link</button><span class="letter-share-status" role="status" aria-live="polite"></span></p></div><p class="letter-how">Your letter goes to Church leaders from “Your name via davidsuarezmb.com”. If they reply, it comes straight to your email. We keep a record of each letter. <a href="../privacy/">Privacy</a></p></form></div></section>`),
 'about': page('about','About David Suarez','Meet Commissioner David Suarez, a Miami Beach neighbor and Group 5 representative. Contact his office and follow his work.',aboutLayout),
 'legislation': page('legislation','Ordinances & resolutions','Browse upcoming Miami Beach legislation and 2026 recorded ordinance and resolution actions, with original City Clerk sources.',head('Ordinances & resolutions','')+`<section class="page-body"><div class="container"><div class="hub-toolbar"><label class="hub-field grow">Search legislation<input id="law-search" type="search" placeholder="Keyword, item number or ordinance number"></label><label class="hub-field">Record stage<select id="law-stage"><option value="upcoming">Upcoming agenda</option><option value="recorded">2026 recorded actions</option></select></label><label class="hub-field">Type<select id="law-type"><option value="all">Both types</option><option value="Ordinance">Ordinances</option><option value="Resolution">Resolutions</option></select></label></div><div class="notice"><strong>A vote is not always a new law.</strong><p>An ordinance may have more than one reading. An approved first reading does not mean final adoption. The City Clerk’s ordinance and resolution registries are the source for adopted legal text.</p></div><p id="law-count" class="result-meta" aria-live="polite"></p><div id="law-list">${loading}</div><button id="law-more" class="hub-button secondary" hidden>Show more legislation</button><section class="meeting-history"><div class="section-heading"><h2>Go to the legal record</h2></div><div id="law-registries" class="two-column">${loading}</div></section></div></section>`)
};
pages['resident-guide'] = pages['resident-guide'].replace(/(<details class="topic-card"[^>]*id="([^"]+)"[^>]*><summary>)/g,(_,start,id)=>start+serviceIcon(id));
pages['resident-guide'] = pages['resident-guide'].replace(/<section class="page-head">[\s\S]*?<\/section>/,`<section class="page-head resident-hero" aria-labelledby="resident-title"><video id="resident-film" muted loop playsinline preload="none" poster="../assets/miami-beach-lifeguard.jpg" data-src="../assets/resident-beach.mp4" aria-hidden="true" tabindex="-1"></video><div class="container"><h1 id="resident-title">Resident services</h1></div><button id="resident-film-control" class="hero-film-control" type="button" aria-label="Play background video" hidden></button></section>`).replace('</head>','<script type="module" src="../resident-film.js"></script></head>');
pages['my-block'] = page('my-block','My block','Type a Miami Beach address to see its flood zone, street height, evacuation zone, zoning, street work, city projects and new buildings nearby.',`<section class="page-head block-head"><div class="container block-open" id="block-open"><div class="block-ask"><p class="dv-kicker">Residents · My block</p><h1>What’s happening on your block?</h1><p>Type your address. You’ll see how high your street sits, your flood and evacuation zones, and what’s being built nearby.</p><form id="block-form" class="block-form" role="search" autocomplete="off"><label class="sr-only" for="block-input">Your Miami Beach address</label><input id="block-input" type="text" role="combobox" aria-expanded="false" aria-controls="block-options" aria-autocomplete="list" placeholder="1205 Meridian Ave" autocomplete="off" spellcheck="false" maxlength="80"><button class="hub-button" type="submit">Look it up</button><ul id="block-options" role="listbox" aria-label="Matching addresses" hidden></ul></form><p id="block-status" class="block-status" role="status"></p><p class="block-privacy">The lookup runs in your browser. We don’t receive or keep your address.</p><noscript><p>This lookup needs JavaScript.</p></noscript></div><figure id="block-city" class="block-city" hidden><div class="city-frame"><canvas id="city-canvas" aria-hidden="true"></canvas><div id="city-tip" class="city-tip" hidden></div></div><figcaption><h2>Every address, by street height</h2><p id="city-hint">Each dot is an address. Pick one to open its block. Heights are above sea level.</p><div class="city-scale" aria-hidden="true"><i></i><span>1 ft</span><span>3.5 ft</span><span>6 ft+</span></div><label for="city-level">Show only streets <output id="city-value" aria-live="off" for="city-level">at any height</output></label><input id="city-level" type="range" min="1.5" max="6.5" step="0.5" value="6.5"><p id="city-count" class="city-count" role="status"></p></figcaption></figure><div id="block-sample" class="block-sample" hidden></div></div></section><section class="page-body" id="block-body" hidden><div class="container"><div id="block-result" hidden></div></div></section>`,{script:'my-block.js'});
pages.commission = page('commission','Mayor & commission','Meet Miami Beach’s elected officials, with official portraits and City profiles.',commissionLayout);
// Keep old shared URLs useful without maintaining the removed global search.
const previews={};
for(const route of Object.keys(pages)){
 const old=await readFile(new URL(`${route}/index.html`,root),'utf8').catch(()=>'');
 const tags=old.match(/<meta property="og:url"[^>]*>(?:<(?:meta|link)[^>]*>)*?<link rel="canonical"[^>]*>/)?.[0];
 if(tags?.includes('assets/social/'))previews[route]=tags;
}
for (const [route,html] of Object.entries(pages)) { await mkdir(new URL(`${route}/`,root),{recursive:true}); await writeFile(new URL(`${route}/index.html`,root),html); }
// Keep the existing readers, homepage, media and map implementations; unify their chrome.
for (const route of ['', 'commission-agenda','commission-actions','media','active-projects']) {
 const file = new URL(`${route ? route+'/' : ''}index.html`,root);
 let html = await readFile(file,'utf8');
 if(route===''){
   const home=homeLayout(JSON.parse(await readFile(new URL('data/youtube.json',root),'utf8')).items);
   html=html.replace(/<div class="site-intro"[\s\S]*?<\/script>/g,'').replace(/<main\b[\s\S]*?<\/main>/,()=>home).replace('<body>','<body class="home-cinematic">');
 }
 if(route==='active-projects')html=html.replace(/<main\b[\s\S]*?<\/main>/,projectsLayout);
 html = html.replace(/<header class="(?:site-header|hub-header|topbar)"[\s\S]*?<\/header>/,header(route));
 if (/<footer[\s\S]*?<\/footer>/.test(html)) html = html.replace(/<footer[\s\S]*?<\/footer>/,footer(route));
 else html = html.replace('</body>',footer(route)+'</body>');
 const b=route?'../':'';
 if (!html.includes('href="'+b+'calm.css')) html=html.replace('</head>',`<link rel="stylesheet" href="${b}calm.css"></head>`);
 if (!html.includes('href="'+b+'site.css')) html=html.replace('</head>',`<link rel="stylesheet" href="${b}site.css"></head>`);
 if (['commission-agenda','commission-actions'].includes(route)) {
   if (!html.includes('src="'+b+'shared.js')) html=html.replace('</body>',`<script type="module" src="${b}shared.js"></script></body>`);
 } else html=html.replace(/<script type="module" src="(?:\.\.\/)?shared\.js[^"]*"><\/script>/g,'');
 await writeFile(file,html);
}
// shared.js imports the plain-headline helper; version it first so shared.js's own hash covers it.
const plainHash=createHash('sha256').update(await readFile(new URL('plain-title.js',root))).digest('hex').slice(0,10);
{const f=new URL('shared.js',root);await writeFile(f,(await readFile(f,'utf8')).replace(/(from ['"]\.\/plain-title\.js)(?:\?v=[a-f0-9]+)?(['"])/g,'$1?v='+plainHash+'$2'));}
// Search index for the site-wide search (⌘K), rebuilt from the synced data on every build.
await import('./build-search-index.mjs');
await import('./build-voting-record.mjs');
// Version the shared module dependency as well as each page entry point.
const sharedHash=createHash('sha256').update(await readFile(new URL('shared.js',root))).digest('hex').slice(0,10);
for(const entry of ['home.js','pages.js','media/app.js','active-projects/explorer.js','my-block.js']){
 const file=new URL(entry,root);
 const code=await readFile(file,'utf8');
 await writeFile(file,code.replace(/(from ['"](?:\.\.\/|\.\/)shared\.js)(?:\?v=[a-f0-9]+)?(['"])/g,'$1?v='+sharedHash+'$2'));
}
const homeFile=new URL('home.js',root);
for(const part of ['home-videos','notifications']){
 const hash=createHash('sha256').update(await readFile(new URL(part+'.js',root))).digest('hex').slice(0,10);
 const pattern=new RegExp(`(from ['"]\\./${part}\\.js)(?:\\?v=[a-f0-9]+)?(['"])`,'g');
 await writeFile(homeFile,(await readFile(homeFile,'utf8')).replace(pattern,'$1?v='+hash+'$2'));
}
for(const part of ['block-lookup','block-city']){const hash=createHash('sha256').update(await readFile(new URL(part+'.js',root))).digest('hex').slice(0,10),f=new URL('my-block.js',root);await writeFile(f,(await readFile(f,'utf8')).replace(new RegExp(`(from ['"]\\./${part}\\.js)(?:\\?v=[a-f0-9]+)?(['"])`,'g'),'$1?v='+hash+'$2'));}
// Content-versioned local assets prevent older browser caches hiding a release.
const mapHash=createHash('sha256').update(await readFile(new URL('city-map.js',root))).digest('hex').slice(0,10);
for(const entry of ['home.js','active-projects/explorer.js','my-block.js']){
 const file=new URL(entry,root),code=await readFile(file,'utf8');
 await writeFile(file,code.replace(/(from ['"](?:\.\.\/|\.\/)city-map\.js)(?:\?v=[a-f0-9]+)?(['"])/g,'$1?v='+mapHash+'$2'));
}
for (const route of [...Object.keys(pages),'','commission-agenda','commission-actions','media','active-projects']) {
 const file=new URL(`${route?route+'/':''}index.html`,root);
 let html=await readFile(file,'utf8');
 html=html.replace(/<body([^>]*)>/,(_,attrs)=>'<body'+attrs.replace(/ data-page="[^"]*"/,'')+' data-page="'+route+'">');
 html=html.replace('Site-wide searches run in your browser.','Page-specific filters run in your browser.');
 // Remove legacy decorative introductions from retained reader pages as well.
 html=html.replace(/<p class="(?:chapter-label|editorial-deck)">[^<]*<\/p>/g,'');
 if(route==='media')html=html.replace('<div class="player-copy">','<div class="player-copy" id="player-copy">');
 const iconBase=route?'../':'';
 if(!html.includes('rel="icon"')) html=html.replace('</head>',`<link rel="icon" href="${iconBase}assets/david-suarez-dark.ico?v=3" sizes="16x16 32x32 48x48 64x64"><link rel="icon" type="image/png" sizes="192x192" href="${iconBase}assets/david-suarez-dark-192.png?v=3"><link rel="apple-touch-icon" href="${iconBase}apple-touch-icon.png?v=3"></head>`);
 // Link previews (iMessage, social apps, search) need absolute URLs and an image on every page.
 const pageUrl=SITE+(route?route+'/':'');
 if(!html.includes('property="og:title"')){
   const title=html.match(/<title>([^<]*)<\/title>/)?.[1]||'David Suarez';
   const description=html.match(/<meta name="description" content="([^"]*)"/)?.[1]||'';
   html=html.replace('</head>',`<meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:type" content="website"></head>`);
 }
 // Keep the page's own link-preview picture from the last build; build-social-cards.py refreshes it.
 if(!html.includes('property="og:image"')&&previews[route])html=html.replace('</head>',()=>previews[route]+'</head>');
 if(!html.includes('property="og:image"'))html=html.replace('</head>',`<meta property="og:url" content="${pageUrl}"><meta property="og:site_name" content="David Suarez · Miami Beach"><meta property="og:image" content="${SITE}assets/social-card.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Miami Beach coastline from the water"><meta name="twitter:card" content="summary_large_image"><link rel="canonical" href="${pageUrl}"></head>`);
 // Structured data so search engines can identify David and this site.
 if((route===''||route==='about')&&!html.includes('application/ld+json')){
   const person={'@type':'Person','@id':SITE+'#david','name':'David Suarez','jobTitle':'Miami Beach City Commissioner, Group 5','url':SITE+'about/','worksFor':{'@type':'GovernmentOrganization','name':'City of Miami Beach','url':'https://www.miamibeachfl.gov/'},'sameAs':['https://www.instagram.com/davidsuarezmb/','https://www.youtube.com/@CommissionerDavidSuarez']};
   const graph=route===''?[{'@type':'WebSite','@id':SITE+'#site','url':SITE,'name':'David Suarez · Miami Beach Resident Hub','inLanguage':['en','es'],'publisher':{'@id':SITE+'#david'}},person]:[person];
   html=html.replace('</head>',`<script type="application/ld+json">${JSON.stringify({'@context':'https://schema.org','@graph':graph})}</script></head>`);
 }
 html=addLoadingShells(html,route);
 if(!html.includes('id="loading-noscript"')) html=html.replace('</head>','<noscript id="loading-noscript"><style>.loading-skeleton{display:none!important}</style></noscript></head>');
 const base=route?'../':'';
 if(!html.includes('href="'+base+'experience.css')) html=html.replace('</head>',`<link rel="stylesheet" href="${base}experience.css"></head>`);
 if(!html.includes('src="'+base+'experience.js')) html=html.replace('</head>',`<script defer src="${base}experience.js"></script></head>`);
 if(route===''&&!html.includes('rel="manifest"'))html=html.replace('</head>','<link rel="manifest" href="site.webmanifest"></head>');
 if(route===''&&!html.includes('href="home-visual.css'))html=html.replace('</head>','<link rel="stylesheet" href="home-visual.css"></head>');
 if(!html.includes('src="'+base+'language.js'))html=html.replace('</head>',`<script type="module" src="${base}language.js"></script></head>`);
 if(!html.includes('src="'+base+'theme.js'))html=html.replace(/(<meta charset="[^"]*">)/i,'$1'+`<script src="${base}theme.js"></script>`);
 // This theme layer is intentionally last, including on the cinematic homepage.
 html=html.replace(/<link rel="stylesheet" href="(?:\.\.\/)?coastal\.css[^"]*">/g,'').replace('</head>',`<link rel="stylesheet" href="${base}coastal.css"></head>`);
 if(route==='')for(const match of [...html.matchAll(/data-(?:video|mobile)-src="([^"?]+)(?:\?[^" ]*)?"/g)]){
   const hash=createHash('sha256').update(await readFile(new URL(match[1],file))).digest('hex').slice(0,10);
   html=html.replace(match[0],match[0].split('=')[0]+'="'+match[1]+'?v='+hash+'"');
 }
 for(const match of [...html.matchAll(/(?:href|src)="((?!https?:)[^"?]+\.(?:css|js))(?:\?[^" ]*)?"/g)]) {
   const asset=new URL(match[1],file);const hash=createHash('sha256').update(await readFile(asset)).digest('hex').slice(0,10);
   html=html.replace(match[0],match[0].split('=')[0]+'="'+match[1]+'?v='+hash+'"');
 }
 await writeFile(file,html);
}
// Crawlers: list the public sections, and give missing URLs a branded page instead of GitHub's default.
const sitemapRoutes=['','resident-guide','meetings','commission-agenda','commission-actions','legislation','news','commission','active-projects','events','media','about','search','ride','app','privacy','g20','events/julia-tuttle-cleanup','map','save-the-church','my-block'];
await writeFile(new URL('sitemap.xml',root),`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapRoutes.map(r=>`  <url><loc>${SITE}${r?r+'/':''}</loc></url>`).join('\n')}\n</urlset>\n`);
await writeFile(new URL('robots.txt',root),`User-agent: *\nAllow: /\n\nSitemap: ${SITE}sitemap.xml\n`);
// GitHub Pages serves 404.html at any depth, so every local path must be absolute.
let notFound=await readFile(new URL('search/index.html',root),'utf8');
notFound=notFound.replace(/(href|src)="\.\.\//g,'$1="/')
 .replace(/<title>[^<]*<\/title>/,'<title>Page not found | David Suarez</title>')
 .replace(/<meta property="og:url"[^>]*>|<link rel="canonical"[^>]*>/g,'')
 .replace('</head>','<meta name="robots" content="noindex"></head>')
 .replace(/ data-page="[^"]*"/,' data-page="not-found"')
 .replace('<p class="dv-kicker">Resident hub · Search</p>','<p class="dv-kicker">404 · Page not found</p>')
 .replace('<h1>Search the site</h1>','<h1>Page not found</h1>')
 .replace('<p>Votes, agenda items, projects, services, events, videos and news in one place.</p>','<p>That page may have moved. Search for it, pick a section below, or go back to the <a href="/">homepage</a>.</p>')
 .replace('action="./"','action="/search/"').replaceAll('href="?q=','href="/search/?q=')
 .replace(/<p id="search-page-status"[^>]*><\/p><div id="search-page-results"[^>]*><\/div>/,'');
await writeFile(new URL('404.html',root),notFound);
// Cloudflare Web Analytics (Joe's own account, cookieless) on every published page, including hand-built ones.
const ANALYTICS='<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon=\'{"token": "b9c3765864224c3a8eb5d020bfe7ef56"}\'></script>';
const SKIP=new Set(['node_modules','work','outputs','tmp','worker','scripts','.git','.github']);
async function htmlFiles(dir){
 const out=[];
 for(const entry of await readdir(dir,{withFileTypes:true})){
   if(entry.name.startsWith('.')||SKIP.has(entry.name))continue;
   const url=new URL(entry.name+(entry.isDirectory()?'/':''),dir);
   if(entry.isDirectory())out.push(...await htmlFiles(url));
   else if(entry.name==='index.html'||(dir.href===root.href&&entry.name==='404.html'))out.push(url);
 }
 return out;
}
// Google Ads tag (and Google Analytics 4 once GOOGLE.analytics is set) on every page, plus window.suarezTrack for site events.
// Loaded directly with gtag.js, not the Tag Manager container, so only code in this repo runs on the site.
const GOOGLE={
 ads:'AW-17658496373',
 signupConversion:'dYybCNmF8MEdEPWKneRB', // label after the slash in the "Stay informed sign-up" event snippet: send_to 'AW-17658496373/<label>'
 analytics:'G-9BK0VX8MFR' // GA4 measurement ID, G-XXXXXXXXXX
};
const googleTagJs=`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}
gtag('js',new Date());
gtag('config','${GOOGLE.ads}',{allow_enhanced_conversions:true});
${GOOGLE.analytics?`gtag('config','${GOOGLE.analytics}');`:''}
(function(){
var ads='${GOOGLE.ads}',signup='${GOOGLE.signupConversion}';
function phone(value){var d=String(value||'').replace(/\\D/g,'');if(d.length===10)return '+1'+d;if(d.length>=11&&d.length<=15)return '+'+d;return '';}
window.suarezTrack=function(name,details){
 details=details||{};
 if(name==='sign_up'){
  var user={};
  if(details.email)user.email=String(details.email).trim().toLowerCase();
  var p=phone(details.phone);if(p)user.phone_number=p;
  if(user.email||user.phone_number)gtag('set','user_data',user);
  gtag('event','sign_up',{method:'stay_informed',sms_opt_in:!!details.sms});
  if(signup)gtag('event','conversion',{send_to:ads+'/'+signup});
  return;
 }
 gtag('event',name,details);
};
document.addEventListener('click',function(event){
 var link=event.target.closest&&event.target.closest('a[href]');if(!link)return;
 var href=link.href;
 if(/^https:\\/\\/(apps\\.apple\\.com|play\\.google\\.com)\\//.test(href))window.suarezTrack('app_store_click',{link_url:href});
 else if(href.indexOf('mailto:')===0)window.suarezTrack('contact_email_click',{link_url:href.split('?')[0]});
 else if(/^https:\\/\\/(www\\.)?(instagram\\.com|tiktok\\.com|youtube\\.com)\\//.test(href))window.suarezTrack('social_click',{link_url:href});
},true);
})();`;
const GOOGLE_TAG=`<!--google-tag--><script async src="https://www.googletagmanager.com/gtag/js?id=${GOOGLE.ads}"></script><script>${googleTagJs.replace(/\n/g,'')}</script><!--/google-tag-->`;
for(const file of await htmlFiles(root)){
 let html=await readFile(file,'utf8');
 if(!html.includes('static.cloudflareinsights.com/beacon.min.js'))html=html.replace('</head>',ANALYTICS+'</head>');
 html=html.replace(/<!--google-tag-->[\s\S]*?<!--\/google-tag-->/g,'').replace('</head>',GOOGLE_TAG+'</head>');
 await writeFile(file,withMetaPixel(html));
}
console.log(`Built ${Object.keys(pages).length} resident pages and unified navigation on five existing pages.`);
