import {initNotifications} from './notifications.js?v=8f33ab66b4';
import {renderHomeVideos} from './home-videos.js?v=b836323983';
import {json, escape as e, date, newsExcerpt, commissionStatus, plainItem} from './shared.js?v=583965785a';
import {phaseColor,legendMarkup,pointInFeature,neighborhoods,installBasemap,boundaryLayer,groupMapPoints} from './city-map.js?v=094b460af6';
const $=s=>document.querySelector(s);
async function init(){
 const {youtube,agenda,news,actions}=await json('home-summary');
 renderHomeVideos(youtube?.items);
 renderMeeting(agenda);
 renderVotes(actions);
 const cards=(news?.items||[]).slice(0,3).map(i=>'<article class="official-item news-preview"><span class="official-label">'+e(date(i.publishedAt,true))+'</span><div><h3>'+e(i.title)+'</h3><p>'+e(newsExcerpt(i.summary))+'</p></div><a href="'+e(i.url)+'" target="_blank" rel="noreferrer">Read announcement <span aria-hidden="true">↗</span></a></article>');
 $('#official-updates').innerHTML=cards.join('')||'<p class="loading-copy">Updates could not be loaded. <a href="news/">Try city news</a>.</p>';
}
// Wall-clock time in Miami, whatever the visitor's own time zone or daylight saving.
function nyTime(day,hm){const guess=new Date(day+'T'+hm+':00Z');const off=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',timeZoneName:'shortOffset'}).formatToParts(guess).find(p=>p.type==='timeZoneName').value.match(/[+-]\d+/);return new Date(guess.getTime()-Number(off?off[0]:-5)*36e5);}
// Next meeting: a live countdown until it starts, then "in session" for the rest of the day.
function renderMeeting(agenda){
 const tile=$('#dash-meeting');if(!tile||!agenda)return;
 const s=commissionStatus(agenda,agenda.commissionMeetings),m=agenda.nextMeeting;
 const cal=(agenda.commissionMeetings||[]).find(i=>i.startLocal.slice(0,10)===s.date);
 if(!s.date){$('#meeting-when').textContent='The next date isn’t on the City calendar yet.';$('#meeting-countdown').hidden=true;$('#meeting-status').textContent=m?.date?'Last meeting: '+date(m.date):'';if(m?.date)$('#meeting-link').firstChild.textContent='See that agenda ';tile.setAttribute('aria-busy','false');return;}
 const time=cal?cal.startLocal.slice(11,16):'09:00';
 const start=nyTime(s.date,time);
 const when=new Date(s.date+'T12:00:00').toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',timeZone:'America/New_York'});
 const clock=start.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/New_York'});
 $('#meeting-when').innerHTML='<strong>'+e(when)+'</strong><span>'+e(clock)+' · Commission Chamber</span>';
 $('#meeting-status').textContent=s.posted?m.itemCount+' items on the agenda':'Agenda not posted yet';
 $('#meeting-link').href=s.posted?'commission-agenda/':(s.url||'meetings/');
 if(!s.posted)$('#meeting-link').firstChild.textContent='Meeting details ';
 const box=$('#meeting-countdown'),units=[['days',864e5],['hours',36e5],['min',6e4],['sec',1e3]];
 box.innerHTML=units.map(([u])=>'<div class="cd-unit"><span class="cd-num" data-unit="'+u+'">00</span><span class="cd-label">'+u+'</span></div>').join('');
 const nums=[...box.querySelectorAll('.cd-num')];
 const endOfDay=nyTime(s.date,'23:59');
 function tick(){
  let left=start-Date.now();
  if(left<=0){
   clearInterval(timer);
   tile.classList.add('is-today');
   if(Date.now()<endOfDay){
    box.innerHTML='<p class="cd-live">Happening now</p>';
    const link=$('#meeting-link');link.href='https://www.miamibeachfl.gov/MBTV/';link.target='_blank';link.rel='noreferrer';link.firstChild.textContent='Watch live ';link.lastElementChild.textContent='↗';
    if(!s.posted)$('#meeting-status').textContent='Agenda on the City’s site';
   } else box.innerHTML='';
   return;
  }
  units.forEach(([u,ms],i)=>{const v=Math.floor(left/ms);left-=v*ms;const t=String(v).padStart(2,'0');if(nums[i].textContent!==t){nums[i].textContent=t;nums[i].classList.remove('tick');void nums[i].offsetWidth;nums[i].classList.add('tick');}});
 }
 const timer=setInterval(tick,1000);tick();
 tile.setAttribute('aria-busy','false');
}
// Latest votes: the recorded tally is the source of truth. Individual dots only appear
// when the roll call agrees with that tally.
function renderVotes(actions){
 const list=$('#vote-list');if(!list)return;
 const items=(actions?.items||[]).slice(0,3);
 if(!items.length){list.innerHTML='<li class="tile-note">Recent votes could not be loaded. <a href="commission-actions/">Open decisions</a>.</li>';return;}
 list.innerHTML=items.map(i=>{
  const [yes,no]=(i.voteSummary||'').split('-').map(Number);
  const roll=i.rollCall||[],rollYes=roll.filter(r=>r.vote==='Yes').length;
  const trusted=roll.length===yes+no&&rollYes===yes;
  const dots=Number.isFinite(yes)?(trusted?roll.map(r=>'<span class="vdot'+(r.vote==='Yes'?' is-yes':'')+(/Suarez/.test(r.member)?' is-david':'')+'" title="'+e(r.member+': '+r.vote)+'"></span>').join(''):'<span class="vdot is-yes"></span>'.repeat(yes)+'<span class="vdot"></span>'.repeat(no||0)):'';
  const david=trusted?roll.find(r=>/Suarez/.test(r.member)):null;
  const plain=plainItem(i.title,84),title=plain.headline;
  return '<li><a href="commission-actions/?item='+e(i.id)+'"><span class="vote-num">'+e(i.itemNumber)+'</span><span class="vote-title"><span class="vt">'+e(title)+'</span><small>'+e(plain.kind)+' · '+e(date(i.meetingDate,true))+(david?' · David: '+e(david.vote):'')+'</small></span><span class="vote-dots" aria-hidden="true">'+dots+'</span><span class="vote-tally">'+e(i.voteSummary||i.outcome)+'</span></a></li>';
 }).join('');
 list.querySelectorAll('li').forEach((li,row)=>li.querySelectorAll('.vdot').forEach((d,i)=>{d.style.setProperty('--i',i);d.style.setProperty('--row',row);}));
 const tile=list.closest?.('.dash-tile');tile?.setAttribute('aria-busy','false');
 // Roll-call dots fill in once, when the tile scrolls into view.
 if(tile&&'IntersectionObserver' in window){const io=new IntersectionObserver(([en])=>{if(en.isIntersecting){tile.classList.add('is-in');io.disconnect();}},{threshold:.4});io.observe(tile);}else tile?.classList.add('is-in');
}
// Coming up: the next few events from the calendar snapshot, judged against today.
async function renderEvents(){
 const list=$('#dash-events');if(!list)return;
 try{
  const {items}=await json('community-events');
  const now=Date.now(),next=items.filter(i=>Date.parse(i.end)>=now).slice(0,6);
  list.innerHTML=next.map(i=>{const d=new Date(i.start);const mon=d.toLocaleDateString('en-US',{month:'short',timeZone:'America/New_York'}),day=d.toLocaleDateString('en-US',{day:'numeric',timeZone:'America/New_York'});const t=i.allDay?'All day':d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/New_York'});return '<li'+(i.id==='julia-tuttle-cleanup'?' class="is-featured"':'')+'><a href="events/'+e(i.id)+'/"><time class="event-tile" datetime="'+e(i.start.slice(0,10))+'"><span class="event-tile-month">'+e(mon)+'</span><span class="event-tile-day">'+e(day)+'</span></time><span><strong>'+e(i.title)+'</strong><small>'+e(t)+'</small></span></a></li>';}).join('')||'<li class="tile-note">No upcoming events in the current snapshot. <a href="events/">See the calendar</a>.</li>';
 }catch{list.innerHTML='<li class="tile-note">Events could not be loaded. <a href="events/">Open the calendar</a>.</li>';}
 list.closest?.('.dash-tile')?.setAttribute('aria-busy','false');
}
renderEvents();
init().catch(error=>{console.error(error);$('#official-updates').innerHTML='<p class="loading-copy">Updates could not be loaded. <a href="news/">Open city news</a> or <a href="commission-agenda/">read the agenda</a>.</p>';}).finally(()=>document.dispatchEvent(new Event('page:ready')));

// The local background film never sends a visitor to YouTube or starts audio.
function initFilm(){
 const film=$('#hero-film'),control=$('#film-control');
 if(!film||!control)return;
 control.hidden=false;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const connection=navigator.connection;
 let wanted=!reduced.matches&&!connection?.saveData,visible=true;
 function label(){
  const playing=!film.paused,label=playing?'Pause background video':'Play background video';
  control.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="currentColor">'+(playing?'<path d="M6 5h4v14H6zm8 0h4v14h-4z"/>':'<path d="M8 5v14l11-7z"/>')+'</svg>';
  control.setAttribute('aria-label',label);control.setAttribute('title',label);
 }
 function sync(){
  film.autoplay=wanted&&visible&&!document.hidden;
  if(!wanted||!visible||document.hidden){film.pause();label();return;}
  film.muted=true;
  film.defaultMuted=true;
  film.playsInline=true;
  if(!film.getAttribute('src'))film.src=matchMedia('(max-width: 700px)').matches?film.dataset.mobileSrc:film.dataset.videoSrc;
  // A browser policy rejection is not a visitor choosing Pause. Keep their
  // intent so returning to the tab or interacting with the page can retry.
  film.play().catch(()=>label());
 }
 control.addEventListener('click',()=>{wanted=film.paused;sync();});
 film.addEventListener('playing',()=>{film.closest('.coastal-hero').classList.add('is-playing');label();});
 film.addEventListener('pause',label);
 film.addEventListener('error',()=>{wanted=false;film.closest('.coastal-hero').classList.remove('is-playing');control.hidden=true;});
 document.addEventListener('visibilitychange',sync);
 window.addEventListener('pageshow',sync);
 const retry=event=>{if(wanted&&film.paused&&!control.contains(event.target))sync();};
 document.addEventListener('pointerdown',retry);
 document.addEventListener('keydown',retry);
 reduced.addEventListener('change',()=>{if(reduced.matches){wanted=false;sync();}});
 connection?.addEventListener?.('change',()=>{if(connection.saveData){wanted=false;sync();}});
 if('IntersectionObserver' in window)new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;sync();},{threshold:0.05}).observe(film.closest('.coastal-hero'));
 // Start immediately; the observer only suspends playback when offscreen.
 sync();
 label();
}
initFilm();

function loadMapLibrary(){
 const load=(tag,attributes)=>new Promise((resolve,reject)=>{
  const el=document.createElement(tag);Object.assign(el,attributes);
  const timer=setTimeout(()=>reject(new Error('Map loading timed out')),12000);
  el.onload=()=>{clearTimeout(timer);resolve();};el.onerror=()=>{clearTimeout(timer);reject(new Error('Map unavailable'));};
  document.head.append(el);
 });
 return Promise.all([
  load('link',{rel:'stylesheet',href:'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',integrity:'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=',crossOrigin:''}),
  load('script',{src:'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',integrity:'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=',crossOrigin:''})
 ]);
}
async function initHomeMap(){
 const region=$('#home-project-map'),list=$('#home-project-list'),picker=$('#home-neighborhood');
 let items=[],areas=[],map,markers,boundaries;
 const url=item=>'active-projects/?project='+encodeURIComponent(item.id);
 const choose=feature=>{picker.value=feature.properties.name;render();};
 let visibleProjects=[];
 function drawMarkers(){
  if(!map||!markers)return;
  markers.clearLayers();
  for(const group of groupMapPoints(map,visibleProjects)){
   if(group.length===1){
    const i=group[0];
    L.circleMarker([i.lat,i.lng],{radius:5,color:'#17343c',weight:1.5,fillColor:phaseColor(i),fillOpacity:1}).addTo(markers)
     .bindPopup('<strong>'+e(i.title)+'</strong><br>'+e(i.sourceLayer?.phase||i.phase)+'<a href="'+url(i)+'">View project details ↗</a>');
   }else{
    const center=[group.reduce((n,i)=>n+i.lat,0)/group.length,group.reduce((n,i)=>n+i.lng,0)/group.length];
    const marker=L.marker(center,{icon:L.divIcon({className:'project-cluster',html:'<span>'+group.length+'</span>',iconSize:[34,34],iconAnchor:[17,17]}),title:group.length+' project features. Zoom in to explore.',alt:group.length+' project features'}).addTo(markers);
    if(map.getZoom()<17)marker.on('click',()=>map.fitBounds(group.map(i=>[i.lat,i.lng]),{padding:[50,50],maxZoom:Math.min(17,map.getZoom()+2),animate:!matchMedia('(prefers-reduced-motion: reduce)').matches}));
    else marker.bindPopup('<strong>'+group.length+' project features</strong><ul>'+group.map(i=>'<li><a href="'+url(i)+'">'+e(i.title)+'</a></li>').join('')+'</ul>');
   }
  }
 }
 function render(){
  const selected=areas.find(f=>f.properties.name===picker.value);
  const projects=items.filter(i=>!selected||pointInFeature(i,selected)).sort((a,b)=>(b.sourceLayer?.phase==='Construction')-(a.sourceLayer?.phase==='Construction')||a.title.localeCompare(b.title));
  const distinct=[...new Map(projects.map(i=>[i.projectNumber||i.title,i])).values()];
  $('#home-map-count').textContent=projects.length+(projects.length===1?' mapped feature':' mapped features')+(selected?' in '+selected.properties.name:' across Miami Beach');
  list.innerHTML=distinct.slice(0,3).map(i=>'<a class="map-project-link" href="'+url(i)+'"><span><i class="phase-dot" style="--marker:'+phaseColor(i)+'"></i>'+e(i.sourceLayer?.phase||i.phase||'Project')+'</span><strong>'+e(i.title)+' <span aria-hidden="true" class="project-arrow">↗</span></strong></a>').join('')||'<p class="source-note">No project points fall inside this neighborhood in the saved feed. Larger projects may cross its boundary.</p>';
  $('#home-map-link').href='active-projects/'+(selected?'?area='+encodeURIComponent(selected.properties.name):'');
  if(!map)return;
  visibleProjects=projects;
  boundaries?.remove();boundaries=boundaryLayer(map,selected?[selected]:[],choose);
  if(selected)map.fitBounds(boundaries.getBounds(),{padding:[32,32],maxZoom:15,animate:!matchMedia('(prefers-reduced-motion: reduce)').matches});
  else map.fitBounds([[25.765,-80.152],[25.873,-80.117]],{padding:[10,10]});
  drawMarkers();
 }
 picker.addEventListener('change',render);
 $('#home-map-legend').innerHTML=legendMarkup()+'<p class="source-note">Numbers group nearby project features. Select a number to zoom in.</p>';
 try{
  const [data,geography]=await Promise.all([json('city-projects'),json('neighborhoods').catch(()=>null)]);
  items=data.items.filter(i=>Number.isFinite(i.lat)&&Number.isFinite(i.lng));
  if(geography){areas=neighborhoods(geography);picker.innerHTML='<option value="all">All Miami Beach</option>'+areas.map(f=>'<option>'+e(f.properties.name)+'</option>').join('');}
  else {picker.disabled=true;$('#home-map-legend').insertAdjacentHTML('beforeend','<p class="source-note">Neighborhood boundaries are temporarily unavailable.</p>');}
  render();
 }catch{list.innerHTML='<p class="source-note">Project updates are unavailable. Open the full directory below.</p>';region.innerHTML='<div class="map-loading">Project data could not load.</div>';region.setAttribute('aria-busy','false');return;}
 try{
  await loadMapLibrary();region.replaceChildren();
  map=L.map(region,{scrollWheelZoom:false,dragging:!matchMedia('(pointer: coarse)').matches,tap:false});
  installBasemap(map);markers=L.layerGroup().addTo(map);map.on('zoomend',drawMarkers);render();
 }catch{region.innerHTML='<div class="map-loading"><p>The map is unavailable right now.</p><a href="active-projects/">Browse the project directory</a></div>';}
 finally{region.setAttribute('aria-busy','false');}
}
const mapRegion=$('#home-project-map');
if(mapRegion){
 if('IntersectionObserver' in window){const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer.disconnect();initHomeMap();}},{rootMargin:'300px'});observer.observe(mapRegion);}
 else initHomeMap();
}

// Stay informed: posts to the signup Worker, which adds the person to iContact.
// The same form shows inline on the page and in a popup a few seconds after arrival.
const SIGNUP_KEY='suarez-signup';
function signupMemory(){try{return JSON.parse(localStorage.getItem(SIGNUP_KEY)||'{}');}catch{return {};}}
function remember(value){try{localStorage.setItem(SIGNUP_KEY,JSON.stringify(value));}catch{}}
function bindSignup(form,endpoint,onSuccess){
 const status=form.querySelector('.signup-status'),button=form.querySelector('button[type="submit"]');
 const messages={first_name:'Please enter your first name.',email:'Please enter a valid email address.',phone:'Please enter a valid phone number, or leave it blank.',sms_phone:'Add your mobile number to get text messages.'};
 const say=(text,state)=>{status.textContent=text;status.dataset.state=state||'';};
 function check(data){
  if(!data.firstName.trim())return 'first_name';
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(data.email.trim()))return 'email';
  const digits=data.phone.replace(/\D/g,'');
  if(data.phone.trim()&&(digits.length<10||digits.length>15))return 'phone';
  if(data.smsConsent&&!data.phone.trim())return 'sms_phone';
  return '';
 }
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  const data=Object.fromEntries(new FormData(form));
  const problem=check(data);
  if(problem){say(messages[problem],'error');form.elements[problem==='first_name'?'firstName':problem==='sms_phone'?'phone':problem].focus();return;}
  if(!endpoint){say('Sign-ups aren’t connected yet.','error');return;}
  button.disabled=true;say('Signing you up…');
  try{
   const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
   const result=await response.json().catch(()=>({}));
   if(response.ok&&result.ok){window.suarezTrack?.('sign_up',{email:data.email,phone:data.phone,sms:!!data.smsConsent});form.reset();say('Thanks! You’re signed up.','success');remember({signedUp:true});onSuccess?.();}
   else say(messages[result.error]||'Something went wrong. Please try again.','error');
  }catch{say('Something went wrong. Please try again.','error');}
  finally{button.disabled=false;}
 });
}
function initSignupPopup(section,endpoint){
 if(typeof HTMLDialogElement!=='function')return;
 const memory=signupMemory(),params=new URLSearchParams(location.search);
 const snoozed=memory.dismissedAt&&Date.now()-memory.dismissedAt<14*864e5;
 const dialog=document.createElement('dialog');
 dialog.className='signup-popup';
 dialog.setAttribute('aria-labelledby','signup-popup-title');
 dialog.innerHTML='<button class="signup-close" type="button" aria-label="Close">×</button><h2 id="signup-popup-title">Stay informed</h2><p class="signup-lede">Get updates from David on what’s happening in Miami Beach.</p>';
 const form=section.querySelector('form').cloneNode(true);
 form.querySelector('.signup-status').textContent='';
 dialog.append(section.querySelector('.device-updates').cloneNode(true), form);
 document.body.append(dialog);
 const close=()=>{if(dialog.open)dialog.close();};
 dialog.addEventListener('close',()=>{if(!signupMemory().signedUp)remember({dismissedAt:Date.now()});});
 dialog.querySelector('.signup-close').addEventListener('click',close);
 dialog.addEventListener('click',event=>{if(event.target===dialog)close();});
 bindSignup(form,endpoint,()=>setTimeout(close,2200));
 function open(){
  if(dialog.open)return;
  document.querySelector('dialog[open]')?.close();
  dialog.showModal();
  // On touch screens, don't pop the keyboard before they've chosen to sign up.
  if(matchMedia('(pointer: fine)').matches)form.elements.firstName.focus({preventScroll:true});
  else{dialog.tabIndex=-1;dialog.focus({preventScroll:true});}
 }
 // The "Stay informed" menu link opens the popup here; from other pages it lands on /#stay-informed.
 document.querySelectorAll('[data-signup-open]').forEach(link=>link.addEventListener('click',event=>{
  event.preventDefault();
  const menu=document.querySelector('[data-menu][aria-expanded="true"]');
  if(menu)menu.click();
  open();
 }));
 if(location.hash==='#stay-informed'||params.get('signup')==='popup'){
  history.replaceState(null,'',location.pathname+location.search);
  setTimeout(open,300);
  return;
 }
 if(memory.signedUp||snoozed)return;
 // Never interrupt: once a visitor has read past the middle of the page, a small card
 // docks in the corner. The full form only opens when they ask for it.
 const nudge=document.createElement('aside');
 nudge.className='signup-nudge';
 nudge.setAttribute('aria-label','Stay informed');
 nudge.hidden=true;
 nudge.innerHTML='<p><strong>Stay informed</strong><span>Updates from David on what’s happening in Miami Beach.</span></p><button class="hub-button" type="button" data-nudge-open>Sign up</button><button class="signup-nudge-close" type="button" aria-label="Dismiss">×</button>';
 document.body.append(nudge);
 const hide=()=>{nudge.classList.remove('is-in');setTimeout(()=>{nudge.hidden=true;},220);};
 nudge.querySelector('[data-nudge-open]').addEventListener('click',()=>{hide();open();});
 nudge.querySelector('.signup-nudge-close').addEventListener('click',()=>{hide();remember({dismissedAt:Date.now()});});
 // Show at most once every two weeks, only to someone who has read most of the page for a while,
 // and tuck it away again on its own if they keep reading.
 if(Date.now()-(memory.nudgedAt||0)<14*864e5)return;
 const t0=Date.now();
 const onScroll=()=>{
  const depth=(scrollY+innerHeight)/document.documentElement.scrollHeight;
  if(depth<.7||Date.now()-t0<25e3)return;
  removeEventListener('scroll',onScroll);
  // The inline form is already in view, or they signed up meanwhile: stay quiet.
  if(section.contains(document.activeElement)||document.querySelector('dialog[open]')||signupMemory().signedUp)return;
  const r=section.getBoundingClientRect();
  if(r.top<innerHeight&&r.bottom>0)return;
  nudge.hidden=false;remember({...signupMemory(),nudgedAt:Date.now()});
  requestAnimationFrame(()=>nudge.classList.add('is-in'));
  let idle=setTimeout(hide,12e3);
  nudge.addEventListener('pointerenter',()=>clearTimeout(idle));nudge.addEventListener('focusin',()=>clearTimeout(idle));
  new IntersectionObserver((entries,obs)=>{if(entries.some(x=>x.isIntersecting)){hide();obs.disconnect();}}).observe(section);
 };
 addEventListener('scroll',onScroll,{passive:true});
}
function initSignup(){
 const section=$('#stay-informed');
 if(!section)return;
 const endpoint=section.dataset.signupEndpoint,mode=new URLSearchParams(location.search).get('signup');
 const preview=mode==='preview'||mode==='popup';
 if(!endpoint&&!preview)return;
 section.hidden=false;
 initSignupPopup(section,endpoint);
 bindSignup(section.querySelector('form'),endpoint);
}
initSignup();
initNotifications();
// "Right now" strip: each item can carry data-until (YYYY-MM-DD, local). Expired items drop out,
// the strip disappears when empty, and closing it hides this set of items until the set changes.
function initNowStrip(){
 const strip=document.querySelector('[data-now-strip]');
 if(!strip)return;
 const today=new Date();
 strip.querySelectorAll('[data-until]').forEach(item=>{if(new Date(item.dataset.until+'T00:00:00')<=today)item.remove();});
 const items=[...strip.querySelectorAll('li')];
 const key='suarez-now-strip',signature=items.map(li=>li.querySelector('a')?.getAttribute('href')).join('|');
 let closed='';try{closed=localStorage.getItem(key)||'';}catch{}
 if(!items.length||closed===signature){strip.hidden=true;document.body.classList.add('no-now-strip');return;}
 strip.querySelector('.now-strip-close')?.addEventListener('click',()=>{
  try{localStorage.setItem(key,signature);}catch{}
  const done=()=>{strip.hidden=true;document.body.classList.add('no-now-strip');};
  if(matchMedia('(prefers-reduced-motion: reduce)').matches||!strip.animate)return done();
  strip.animate([{opacity:1,transform:'none'},{opacity:0,transform:'translateY(100%)'}],{duration:200,easing:'cubic-bezier(.4,0,.2,1)'}).finished.then(done);
 });
}
initNowStrip();

// Address box: hand the text to /my-block/ through this tab's storage, never the URL, so visit counters don't record it.
document.querySelector('#home-block')?.addEventListener('submit',event=>{
 event.preventDefault();
 try{sessionStorage.setItem('mb-block-query',document.querySelector('#home-block-input').value.trim());}catch{}
 location.href='my-block/';
});
// National Weather Service alerts for Miami Beach, added to the "Right now" strip while they are active.
(async()=>{
 const list=document.querySelector('[data-now-strip] ul');if(!list)return;
 try{
  const response=await fetch('https://api.weather.gov/alerts/active?point=25.79,-80.13',{signal:AbortSignal.timeout(10000)});if(!response.ok)return;
  const rank={Extreme:0,Severe:1,Moderate:2,Minor:3},now=Date.now();
  const alerts=(await response.json()).features.map(f=>f.properties).filter(p=>p.status==='Actual'&&Date.parse(p.ends||p.expires)>now).sort((a,b)=>(rank[a.severity]??4)-(rank[b.severity]??4));
  const names=[...new Set(alerts.map(p=>p.event))].slice(0,2);if(!names.length)return;
  list.insertAdjacentHTML('afterbegin',names.map(name=>'<li class="now-alert"><a href="https://forecast.weather.gov/MapClick.php?lat=25.79&lon=-80.13" target="_blank" rel="noreferrer">'+e(name)+' <span aria-hidden="true">↗</span></a></li>').join(''));
  const strip=list.closest('[data-now-strip]');strip.hidden=false;document.body.classList.remove('no-now-strip');
 }catch{}
})();
