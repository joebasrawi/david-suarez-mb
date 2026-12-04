import {json,escape as e,date,recordTitle,matches,sourceLink,newsExcerpt,commissionStatus} from './shared.js?v=f6b5f20337';
const page = document.body.dataset.page;
const $ = selector => document.querySelector(selector);
const params = new URLSearchParams(location.search);
function unavailable(target, label='This information') { $(target).innerHTML=`<div class="empty-state"><h2>${label} is temporarily unavailable</h2><p>The last saved record could not be loaded. Please use the <a href="https://www.miamibeachfl.gov/" target="_blank" rel="noreferrer">official City website</a>.</p><button class="hub-button secondary" onclick="location.reload()">Try again</button></div>`; }
function guidePage() {
 const query=$('#guide-search'), category=$('#guide-category'); query.value=params.get('q')||'';
 const run=()=>{let count=0; document.querySelectorAll('.topic-card').forEach(card=>{const show=matches(query.value,card.dataset.search+' '+card.textContent)&&(category.value==='all'||card.dataset.category===category.value);card.hidden=!show;if(show)count++;});$('#guide-count').textContent=`${count} resident ${count===1?'resource':'resources'}`;$('#guide-empty').hidden=count>0;$('#guide-count').hidden=!query.value.trim()&&category.value==='all';};
 query.addEventListener('input',run); category.addEventListener('change',run);run();
 const reveal=()=>{const card=document.getElementById(decodeURIComponent(location.hash.slice(1)));if(card?.classList.contains('topic-card')){query.value='';category.value='all';run();card.open=true;card.scrollIntoView({block:'center'});}}; window.addEventListener('hashchange',reveal);reveal();
}
async function meetingsPage() {
 const results=await Promise.allSettled([json('city-agenda'),json('city-calendar'),json('commission-actions')]);
 const [agenda,calendar,actions]=results.map(r=>r.status==='fulfilled'?r.value:null);
 if(agenda){const m=agenda.nextMeeting,s=commissionStatus(agenda,calendar?.items);$('#next-meeting').innerHTML=s.posted?`<div class="help-box next-meeting"><div><span class="source-note">Next commission meeting</span><h2>${date(m.date)}</h2><p>${e(m.location)} · ${m.itemCount} listed items</p></div><div class="button-row"><a class="hub-button" href="../commission-agenda/">Read the agenda</a><a class="hub-button secondary" href="${e(m.officialAgendaUrl)}" target="_blank" rel="noreferrer">Official meeting packet ↗</a></div></div>`:`<div class="help-box next-meeting"><div><span class="source-note">${s.date?'Next commission meeting':'Most recent commission meeting'}</span><h2>${date(s.date||m.date)}</h2><p>${s.date?`${e(s.location||m.location)} · The agenda has not been posted yet.`:`${e(m.location)} · ${m.itemCount} listed items`}</p></div><div class="button-row"><a class="hub-button" href="../commission-agenda/">Review the ${date(m.date,true)} agenda</a>${s.url?`<a class="hub-button secondary" href="${e(s.url)}" target="_blank" rel="noreferrer">Meeting notice ↗</a>`:''}</div></div>`;}else unavailable('#next-meeting','The next agenda');
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York'}).format(new Date());
 if(calendar){const items=calendar.items.filter(i=>(i.endLocal||i.startLocal).slice(0,10)>=today);$('#upcoming-meetings').innerHTML=items.length?items.map((i,index)=>{const d=new Date(i.startLocal.slice(0,10)+'T12:00:00');const time=i.startLocal.includes('T')?i.startLocal.slice(11,16):'All day';return `<article class="event-row"${index>=5?' hidden':'' }><time class="date-block" datetime="${e(i.startLocal)}">${d.toLocaleDateString('en-US',{month:'short'})}<b>${d.getDate()}</b></time><div><h3>${e(i.title.replace(/\*$/,''))}</h3><p>${time==='All day'?time:new Date('2000-01-01T'+time).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})+' ET'} · ${e(i.location||'See meeting notice')}</p>${i.note?`<p class="notice">${e(i.note)}</p>`:''}${sourceLink(i.url,'Meeting details & access')}</div></article>`;}).join(''):'<p>No upcoming events appear in the current calendar snapshot. Check the full City calendar.</p>';$('#upcoming-meetings').insertAdjacentHTML('beforeend',`<p class="source-note">Calendar snapshot saved ${date(calendar.generatedAt)}. ${items.length} upcoming events in the saved feed. Dates and access details can change.</p>`);if(items.length>5){const button=document.createElement('button');button.className='hub-button secondary';button.textContent='Show all '+items.length+' upcoming events';button.addEventListener('click',()=>{$('#upcoming-meetings').querySelectorAll('[hidden]').forEach(el=>el.hidden=false);button.remove();});$('#upcoming-meetings').append(button);}
const conflict=items.find(i=>i.note&&i.startLocal.slice(0,10)===agenda?.nextMeeting.date);if(conflict)$('#next-meeting').insertAdjacentHTML('beforeend','<p class="notice">'+e(conflict.note)+' <a href="https://www.miamibeachfl.gov/city-hall/city-clerk/city-commission-meeting-dates/" target="_blank" rel="noreferrer">Official commission schedule ↗</a></p>');
}else unavailable('#upcoming-meetings','The meeting calendar');
 if(actions)$('#meeting-history').innerHTML=`<div class="table-wrap"><table class="hub-table"><thead><tr><th scope="col">Meeting</th><th scope="col">Record</th><th scope="col">Explore</th></tr></thead><tbody>${[...actions.meetings].reverse().map(m=>`<tr><td><strong>${date(m.date,true)}</strong><br>${e(m.title)}</td><td>${e(m.minutesStatus)}${m.minutesUrl?'<br>'+sourceLink(m.minutesUrl,'Approved minutes'):''}</td><td>${m.itemCount?`<a href="../commission-actions/?meeting=${m.date}&outcome=all">${m.itemCount} recorded actions</a>`:'Awaiting record'}${m.videoUrl?'<br>'+sourceLink(m.videoUrl,'Watch recording'):''}</td></tr>`).join('')}</tbody></table></div>`;else unavailable('#meeting-history','Meeting history');
}
async function newsPage(){
 const data=await json('city-news');
 const run=()=>{
  const items=data.items.filter(i=>matches($('#news-search').value,i.title+' '+i.summary));
  $('#news-status').textContent=items.length+' official announcements · Snapshot saved '+date(data.generatedAt);
  $('#news-list').classList.add('news-desk');
  $('#news-list').innerHTML=items.length?items.map((i,index)=>'<article class="news-story'+(index===0?' lead':'')+'">'+(index===0?'<figure class="news-scene"><img src="../assets/miami-beach-opening.jpg" alt="Miami Beach coastline" width="1600" height="900"><figcaption>Miami Beach · Illustrative city footage</figcaption></figure>':'')+'<div class="news-story-copy"><time datetime="'+e(i.publishedAt)+'">'+date(i.publishedAt,true)+'</time><h2>'+sourceLink(i.url,i.title)+'</h2><p>'+e(newsExcerpt(i.summary)||'Read the City’s complete announcement for details.')+'</p>'+sourceLink(i.url,'Read announcement')+'</div></article>').join(''):'<div class="empty-state">No announcements match this search.</div>';
 };
 $('#news-search').addEventListener('input',run);run();
}
async function commissionPage(){const data=await json('commissioners');$('#official-people').innerHTML=data.items.map(p=>`<article class="person"><a href="${e(p.profileUrl)}" target="_blank" rel="noreferrer"><img src="${e(p.portrait)}" alt="Official City portrait of ${e(p.name)}" loading="lazy"><h3>${e(p.name)}</h3></a><p>${e(p.title)}${p.group?' · '+e(p.group):''}</p></article>`).join('');}
async function lawPage(){
 const [agenda,actions,registries]=await Promise.all([json('city-agenda'),json('commission-actions'),json('records-status')]); let limit=12;
 $('#law-search').value=params.get('q')||'';if(params.get('stage')==='recorded')$('#law-stage').value='recorded';
 const run=()=>{const upcoming=$('#law-stage').value==='upcoming';const items=(upcoming?agenda.items:actions.items).map(i=>({...i,lawType:upcoming?i.type:/^R5\s/i.test(i.itemNumber)?'Ordinance':/^(C7|R7)\s/i.test(i.itemNumber)?'Resolution':''})).filter(i=>['Ordinance','Resolution'].includes(i.lawType)&&($('#law-type').value==='all'||$('#law-type').value===i.lawType)&&matches($('#law-search').value,[i.itemNumber,i.title,i.officialTitle,i.action].join(' '))).sort((a,b)=>upcoming?0:b.meetingDate.localeCompare(a.meetingDate));
 $('#law-count').textContent=upcoming?`${items.length} items on the ${date(agenda.nextMeeting.date)} agenda${commissionStatus(agenda).posted?'':' (meeting held)'}`:`${items.length} recorded actions · 2026 approved minutes`;
 $('#law-list').innerHTML=items.length?items.slice(0,limit).map(i=>`<article class="result-row"><span class="row-kind">${e(i.itemNumber)}<br>${i.lawType}</span><div><h2><a href="../${upcoming?'commission-agenda':'commission-actions'}/?item=${encodeURIComponent(i.id)}">${e(upcoming?i.title:recordTitle(i.title))}</a></h2><p>${upcoming?'Scheduled for consideration':e(i.outcome)} · ${date(i.meetingDate,true)}${!upcoming&&i.voteSummary?' · Recorded vote '+e(i.voteSummary):''}</p>${!upcoming?`<p>${e(i.action.slice(0,220))}${i.action.length>220?'…':''}</p>`:''}<a class="source-note" href="../${upcoming?'commission-agenda':'commission-actions'}/?item=${encodeURIComponent(i.id)}">Read the item & source</a></div></article>`).join(''):'<div class="empty-state">No legislation matches. Try another keyword or record stage.</div>';$('#law-more').hidden=items.length<=limit;};
 ['#law-search','#law-stage','#law-type'].forEach(id=>$(id).addEventListener(id==='#law-search'?'input':'change',()=>{limit=12;run();}));$('#law-more').addEventListener('click',()=>{limit+=12;run();});
 $('#law-registries').innerHTML=registries.items.map(r=>`<article class="help-box"><h2>${r.type==='ordinances'?'Ordinance':'Resolution'} registry</h2><p>Published index through ${date(r.currentThrough)}. This coverage date may lag the latest approved minutes.</p><div class="button-row"><a class="hub-button secondary" href="${e(r.registryPdf)}" target="_blank" rel="noreferrer">Open official index PDF ↗</a><a href="${e(r.recordsDirectory)}" target="_blank" rel="noreferrer">Document archive ↗</a></div></article>`).join('');run();
}
// Save the chapel: send a letter to Church leaders through the signup Worker's /letter route.
function letterPage(){
 const form=$('.letter-form');if(!form)return;
 const endpoint=form.dataset.letterEndpoint,status=form.querySelector('.letter-status'),button=form.querySelector('button[type="submit"]');
 const nameOut=$('[data-letter-name]'),noteOut=$('.letter-note-preview');
 const messages={first_name:'Please enter your first name.',last_name:'Please enter your last name.',email:'Please enter a valid email address.',already_sent:'A letter from this email address has already been sent. Thank you!',slow_down:'Please wait a minute and try again.',daily_cap:'We’ve reached today’s limit. Please try again tomorrow.',human_check:'Please complete the check above, then try again.',not_ready:'Letters aren’t connected yet.'};
 const say=(text,state)=>{status.textContent=text;status.dataset.state=state||'';};
 const field={first_name:'firstName',last_name:'lastName',email:'email'};
 const emptyName=nameOut.textContent;
 // After a letter goes out, ask the sender to pass the page on. The link is tagged so shared visits show up in Analytics.
 const share=$('[data-letter-share]'),shareButton=share?.querySelector('[data-letter-share-button]'),shareStatus=share?.querySelector('.letter-share-status');
 const shareUrl='https://davidsuarezmb.com/save-the-church/?utm_source=letter_share&utm_medium=referral&utm_campaign=save_the_chapel';
 const showShare=()=>{if(!share||!share.hidden)return;share.hidden=false;if(shareButton)shareButton.hidden=!navigator.share;};
 shareButton?.addEventListener('click',async()=>{
  try{await navigator.share({title:document.title,text:'I just wrote to Church leaders to save the Miami Beach chapel. It takes a minute.',url:shareUrl});window.suarezTrack?.('share',{method:'native',content_type:'save_the_chapel'});}catch{}
 });
 share?.querySelector('[data-letter-copy]')?.addEventListener('click',async()=>{
  try{await navigator.clipboard.writeText(shareUrl);shareStatus.textContent='Link copied';window.suarezTrack?.('share',{method:'copy_link',content_type:'save_the_chapel'});}
  catch{shareStatus.textContent=shareUrl;}
 });
 form.addEventListener('input',()=>{
  const d=Object.fromEntries(new FormData(form)),name=`${d.firstName.trim()} ${d.lastName.trim()}`.trim();
  nameOut.textContent=name||emptyName;
  noteOut.textContent=d.note.trim();noteOut.hidden=!d.note.trim();
 });
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  const data=Object.fromEntries(new FormData(form));
  const problem=!data.firstName.trim()?'first_name':!data.lastName.trim()?'last_name':!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(data.email.trim())?'email':'';
  if(problem){say(messages[problem],'error');form.elements[field[problem]].focus();return;}
  if(!endpoint){say(messages.not_ready,'error');return;}
  if(!data['cf-turnstile-response']){say(messages.human_check,'error');return;}
  button.disabled=true;say('Sending your letter…');
  try{
   const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
   const result=await response.json().catch(()=>({}));
   if(response.ok&&result.ok){window.suarezTrack?.('letter_sent',{updates:data.updates==='yes',note:!!data.note.trim()});form.reset();form.dispatchEvent(new Event('input'));say(result.queued?'Thank you! Your letter is saved and will be sent to Church leaders within a day.':'Thank you! Your letter is on its way to Church leaders.','success');showShare();}
   else{say(messages[result.error]||'Something went wrong. Please try again.',result.error==='already_sent'?'success':'error');if(result.error==='already_sent')showShare();}
  }catch{say('Something went wrong. Please try again.','error');}
  // Each Turnstile token works once, so get a fresh one for the next try.
  finally{button.disabled=false;window.turnstile?.reset(form.querySelector('.cf-turnstile'));}
 });
}
if(page==='save-the-church')letterPage();
const handlers={'resident-guide':[guidePage,'#guide-list'],'meetings':[meetingsPage,'#upcoming-meetings'],'news':[newsPage,'#news-list'],'commission':[commissionPage,'#official-people'],'legislation':[lawPage,'#law-list']};
if(handlers[page]){const [run,target]=handlers[page];Promise.resolve().then(run).catch(error=>{console.error(error);unavailable(target);}).finally(()=>document.dispatchEvent(new Event('page:ready')));}
else document.dispatchEvent(new Event('page:ready'));
