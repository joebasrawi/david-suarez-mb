import {HOME_VIDEO_SERIES, selectHomeVideos, homeVideoTitle, homeVideoDate} from '../home-videos.js';
const esc = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[char]));
// Worker that forwards Stay informed signups to iContact (see worker/README.md).
// The section stays hidden until this is set; /?signup=preview shows it anyway.
export const SIGNUP_ENDPOINT = 'https://davidsuarezmb-signup.davidsuarezmb.workers.dev';
const signupSection = `<section class="home-signup" id="stay-informed" aria-labelledby="signup-title" data-signup-endpoint="${SIGNUP_ENDPOINT}"${SIGNUP_ENDPOINT ? '' : ' hidden'}><div class="container signup-layout"><div class="signup-copy"><h2 id="signup-title">Stay informed</h2><p>Get updates from David on what’s happening in Miami Beach.</p><p class="signup-past"><a href="emails/">Read his past emails</a></p><div class="device-updates" hidden="hidden"><strong>Website updates on this device</strong><span role="status"></span><button type="button" disabled>Turn on notifications</button></div></div><form class="signup-form" novalidate><div class="signup-fields"><label class="hub-field">First name<input name="firstName" autocomplete="given-name" maxlength="60" required></label><label class="hub-field">Last name<input name="lastName" autocomplete="family-name" maxlength="60"></label><label class="hub-field">Email<input name="email" type="email" autocomplete="email" inputmode="email" maxlength="254" required></label><label class="hub-field">Phone (optional)<input name="phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="30"></label><label class="signup-sms"><input name="smsConsent" type="checkbox" value="yes"><span>Text me updates from David at this number. Message frequency varies. Message and data rates may apply. Reply STOP to opt out, HELP for help. Not required to sign up.</span></label><label class="signup-trap" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label></div><div class="signup-actions"><button class="hub-button" type="submit">Sign up</button><p class="signup-status" role="status" aria-live="polite"></p></div><p class="signup-note">You can unsubscribe at any time. <a href="privacy/">Privacy</a></p></form></div></section>`;
const image = item => `<img src="https://i.ytimg.com/vi/${item.id}/maxresdefault.jpg" alt="${esc(item.title)}" width="1280" height="720" loading="lazy">`;
export function homeLayout(items){
const videos=selectHomeVideos(items),featured=videos[0];
if(!featured)throw new Error('No usable YouTube videos for the homepage fallback.');
const seriesCards=HOME_VIDEO_SERIES.map(series=>{
 const item=videos.find(video=>video.series===series);
 return `<a class="series-card" data-video-series="${series}" href="media/?series=${encodeURIComponent(series)}">${item?image(item):''}<span class="series-copy"><strong>${series}</strong></span></a>`;
}).join('');
const intro=`<div class="site-intro" id="site-intro" aria-hidden="true" hidden><div class="intro-mark"><span class="intro-first">David</span><span class="intro-last">${'Suarez'.split('').map((c,i)=>`<span style="--i:${i}">${c}</span>`).join('')}</span><span class="intro-office">Miami Beach Commissioner</span><span class="intro-tide"></span></div></div><script>(function(){var d=document,el=d.getElementById('site-intro');try{if(sessionStorage.getItem('intro-seen')||matchMedia('(prefers-reduced-motion: reduce)').matches||location.hash||/[?&](signup|video)=/.test(location.search))return;sessionStorage.setItem('intro-seen','1');}catch(e){return;}el.hidden=false;d.documentElement.classList.add('intro-on');var done=false,t0=Date.now();function end(){if(done)return;done=true;el.classList.add('is-leaving');d.documentElement.classList.remove('intro-on');setTimeout(function(){el.remove();},700);}function ready(){setTimeout(end,Math.max(0,1500-(Date.now()-t0)));}var p=d.querySelector('.coastal-poster');if(p&&!p.complete){p.addEventListener('load',ready,{once:true});p.addEventListener('error',ready,{once:true});}else ready();setTimeout(end,2600);el.addEventListener('click',end);addEventListener('keydown',end,{once:true});addEventListener('wheel',end,{once:true,passive:true});addEventListener('touchstart',end,{once:true,passive:true});})();</script>`;
return intro+`<main id="main" class="dash-main">
 <div class="dash container">
  <section class="coastal-hero dash-tile dash-hero" aria-labelledby="home-title">
    <img class="coastal-poster" src="assets/miami-beach-opening.jpg" alt="Miami Beach coastline and ocean" width="1600" height="900" fetchpriority="high">
    <video id="hero-film" class="coastal-film" muted loop playsinline preload="none" data-video-src="assets/miami-beach-opening.mp4" data-mobile-src="assets/miami-beach-opening-mobile.mp4" aria-hidden="true" tabindex="-1"></video>
    
    <button id="film-control" class="display-film hero-film-control" type="button" aria-label="Play background video" title="Play background video" hidden><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></button>
    <aside class="now-strip" data-now-strip aria-label="Right now"><span class="now-label">Now</span><ul><li data-until="2026-12-17"><a href="g20/">G20 traffic guide <span class="now-pill">Dec 10–16</span></a></li><li><a href="ride/">Under 15? Speak up on e-bike rules</a></li></ul></aside>
    <div class="hero-content"><h1 id="home-title">Your Miami Beach.</h1><p class="hero-deck">Meetings, votes and neighborhood projects, in plain English.</p><div class="hero-links"><a class="visual-button" href="save-the-church/">Save the Miami Beach chapel</a><a class="visual-button secondary" href="#explore">Explore your city <span aria-hidden="true">↓</span></a></div></div>
  </section>
  <section class="dash-tile dash-meeting" id="dash-meeting" aria-labelledby="meeting-title" aria-busy="true">
    <p class="tile-kicker is-live">Next commission meeting</p>
    <h2 id="meeting-title" class="sr-only">Next City Commission meeting</h2>
    <p class="meeting-when" id="meeting-when">Checking the City calendar…</p>
    <div class="countdown" id="meeting-countdown" aria-hidden="true"></div>
    <div class="tile-foot"><p id="meeting-status" class="tile-note"></p><a class="hub-button" id="meeting-link" href="commission-agenda/">View agenda <span aria-hidden="true">→</span></a></div>
    <p class="meeting-help"><a href="https://www.miamibeachfl.gov/city-hall/city-clerk/city-commission-meeting-dates/" target="_blank" rel="noreferrer">How to speak at a meeting <span aria-hidden="true">↗</span></a><a href="https://www.miamibeachfl.gov/MBTV/" target="_blank" rel="noreferrer">Watch on MBTV <span aria-hidden="true">↗</span></a></p>
  </section>
  <section class="dash-tile dash-votes" aria-labelledby="votes-title" aria-busy="true">
    <div class="tile-head"><h2 id="votes-title">Latest commission votes</h2><a class="tile-more" href="commission-actions/">All votes <span aria-hidden="true">→</span></a></div>
    <ol class="vote-list" id="vote-list"><li class="tile-note">Loading recent votes…</li></ol>
  </section>
  <section class="dash-tile dash-block" aria-labelledby="block-title"><div><h2 id="block-title">What’s happening on your block?</h2><p>Flood zone, street height, street work and projects near your address.</p></div><form id="home-block" class="block-form" action="my-block/" autocomplete="off"><label class="sr-only" for="home-block-input">Your Miami Beach address</label><input id="home-block-input" type="text" placeholder="1205 Meridian Ave" maxlength="80" spellcheck="false"><button class="hub-button" type="submit">Look it up</button></form></section>
  <section class="dash-tile dash-chapel" aria-labelledby="chapel-title">
    <img src="assets/miami-beach-chapel.jpg" alt="The Miami Beach chapel, a coral-stone church with a white steeple, seen from Indian Creek" width="706" height="530" loading="lazy" decoding="async">
    <div class="dash-chapel-copy"><h2 id="chapel-title">Save the Miami Beach chapel from demolition</h2><p>For more than 25 years, the chapel on Indian Creek has been a place of peace for everyone. Ask Church leaders to keep it. It takes a minute.</p><a class="hub-button" href="save-the-church/">Write your letter <span aria-hidden="true">→</span></a></div>
  </section>
  <section class="dash-tile dash-projects city-discovery" id="explore" aria-labelledby="explore-title">
    <div class="tile-head"><h2 id="explore-title">Projects in your neighborhood</h2><a class="tile-more" href="active-projects/">Full map <span aria-hidden="true">→</span></a></div>
    <div class="discovery-layout"><div class="home-map-sidebar"><label class="hub-field">Choose your neighborhood<select id="home-neighborhood"><option value="all">All Miami Beach</option></select></label><p id="home-map-count" class="source-note" aria-live="polite"></p><div id="home-project-list" aria-live="polite"><p class="source-note">Loading city projects…</p></div><a class="visual-button secondary" id="home-map-link" href="active-projects/">Explore all projects <span aria-hidden="true">→</span></a><a class="visual-button secondary" href="map/">Open the 3D Info Map <span aria-hidden="true">→</span></a></div><div class="home-map-frame"><div id="home-project-map" role="region" aria-label="Interactive map of Miami Beach projects" aria-busy="true"><div class="map-loading"><p>Loading the project map…</p><a href="active-projects/">Open the project directory</a></div></div><div id="home-map-legend"></div><p class="home-map-note">City neighborhood boundaries · Project points are approximate.</p></div></div>
  </section>
  <section class="dash-tile dash-events" aria-labelledby="events-title" aria-busy="true">
    <div class="tile-head"><h2 id="events-title">Coming up</h2><a class="tile-more" href="events/">All events <span aria-hidden="true">→</span></a></div>
    <ol class="dash-event-list" id="dash-events"><li class="tile-note">Loading events…</li></ol>
  </section>
  <section class="dash-tile dash-watch home-watch" id="top" aria-labelledby="watch-title">
    <div class="tile-head"><h2 id="watch-title">Watch David</h2><a class="tile-more" href="media/">All videos <span aria-hidden="true">→</span></a></div>
    <div class="watch-layout"><article class="featured-story" id="featured-story" aria-labelledby="featured-title">${image(featured).replace('<img ', '<img id="featured-image" ')}<div class="featured-content"><div class="featured-copy"><h2 id="featured-title">${esc(homeVideoTitle(featured))}</h2><div class="featured-meta"><span id="featured-series">${esc(featured.series)}</span><span id="featured-date">${esc(homeVideoDate(featured))}</span></div></div><div class="featured-actions"><a class="button" id="featured-link" href="media/?video=${featured.id}">Watch video <span aria-hidden="true">→</span></a></div></div></article>
    <div class="series-grid" id="media">${seriesCards}</div></div>
  </section>
  <section class="dash-tile dash-today city-today" aria-labelledby="today-title">
    <div class="tile-head"><h2 id="today-title">Miami Beach Today</h2><a class="tile-more today-all" href="news/">All announcements <span aria-hidden="true">→</span></a></div>
    <div class="official-updates" id="official-updates" aria-live="polite"></div>
  </section>
  <nav class="dash-tile dash-services city-hall-links" aria-labelledby="services-title">
    <div class="tile-head"><h2 id="services-title">Get things done</h2><a class="tile-more" href="resident-guide/">All services <span aria-hidden="true">→</span></a></div>
    <div class="service-tiles">
      <a href="resident-guide/"><span class="svc-icon" aria-hidden="true">311</span><strong>Report an issue</strong><span>Flooding, potholes, streetlights and code</span></a>
      <a href="commission-agenda/"><span class="svc-icon" aria-hidden="true">§</span><strong>Commission agenda</strong><span>What’s up for a vote next</span></a>
      <a href="meetings/"><span class="svc-icon" aria-hidden="true">◎</span><strong>Speak at City Hall</strong><span>Public comment in person or online</span></a>
      <a href="map/"><span class="svc-icon" aria-hidden="true">◇</span><strong>3D Info Map</strong><span>Flood, zoning and building data</span></a>
    </div>
  </nav>
 </div>
  ${signupSection}
  <section class="home-contact"><div class="container"><h2>David’s office</h2><a class="hub-button" href="about/">Contact David’s office</a></div></section>
</main>`;}
