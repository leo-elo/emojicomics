// The timer, run by .github/workflows/timer.yml: how long until something has to go out. Its log is public, so it says nothing else.
import { appendFileSync } from 'fs';
import * as L from './lib.mjs';
const env = process.env, key = env.STUDIO_KEY;
export const WAITS = [720, 240, 60, 15, 5];   // minutes: the environments timer-720, timer-240… of the repository
const out = (name, value) => env.GITHUB_OUTPUT && appendFileSync(env.GITHUB_OUTPUT, `${name}=${value}\n`);
if (!key) { console.log('Not set up yet.'); process.exit(0); }
let left;
if (env.TEST_AT) left = Date.parse(env.TEST_AT) - Date.now();   // a trial of the timer, which then starts the job as usual
else {
  const s = await (await new L.Repo(L.PRIVATE, key, env.GH_API || undefined).now()).json('queue.json');
  // the panel has just started the job: when it ends, it starts the timer again
  if (s.asked && Date.now() - Date.parse(s.asked) < 18e5 && !env.RAN) { console.log('The job is running.'); process.exit(0); }
  // the date of the next comic, for the website. If it can't be written, the timer goes on
  const text = JSON.stringify({ at: L.nextIssue(s) }) + '\n';
  await new L.Repo(L.PUBLIC, key, env.GH_API || undefined).edit('The date of the next comic', async now => {
    const was = await now.text('next.json').catch(e => { if (e.status === 404) return ''; throw e; });
    return was === text ? null : { 'next.json': text };
  }).catch(() => console.log('The date of the next comic was not written.'));
  left = L.next(s, new Date(), env.RAN ? new Date(env.RAN) : null);
}
if (left === null) { console.log('Nothing planned.'); process.exit(0); }
const wait = left === 'go' ? 0 : WAITS.find(m => m * 6e4 <= left - 3e4);
if (wait) { console.log(`Waiting ${wait} minutes.`); out('wait', `timer-${wait}`); }
else {
  if (left > 0) { console.log('Almost time.'); await new Promise(r => setTimeout(r, left + 1000)); }
  out('go', 'yes');
}
