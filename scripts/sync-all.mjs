import {isoNow,writeSnapshot} from './lib.mjs';
const jobs=['youtube','calendar','agendas','actions','news','projects','neighborhoods','records','live-local','development','flood','around','str','businesses','addresses'];
const items=[];
for(const name of jobs){
 try { await import(`./sync-${name}.mjs`);items.push({name,status:'success',checkedAt:isoNow()}); }
 catch(error){console.error(`${name} refresh failed; retaining its last snapshot.`,error.message);items.push({name,status:'failed',checkedAt:isoNow(),message:'The source could not be refreshed. The last validated snapshot remains available.'});}
}
await import('./validate-data.mjs');
await import('./build-home-summary.mjs');
await import('./build-voting-record.mjs');
// The site search reads this file, so it has to follow every data refresh, not only a site build.
await import('./build-search-index.mjs');
await writeSnapshot('data/sync-status.json',{generatedAt:isoNow(),source:{label:'Public data publishing workflow',url:'https://github.com/joebasrawi/david-suarez-mb/actions/workflows/sync-public-data.yml'},items});
if(items.some(i=>i.status==='failed'))process.exitCode=1;
