// Films the running app for the showcase. Nothing here fakes a result: every screen, transcript,
// follow-up and app voice comes from BASE. Only the learner's spoken answer is an AI voice
// (ai-voice.flac), and edit.py labels it on screen.
// The access code comes from the environment and is sent off camera. It is never shown or logged.
// usage: WOBBLE_ACCESS_CODE=... node showcase/record.js && python3 showcase/edit.py
const {chromium}=require('playwright');const fs=require('fs');const path=require('path');const {execFileSync}=require('child_process');
const BASE=(process.env.BASE||'https://learnwithwobble.onrender.com').replace(/\/$/,''),OUT=process.env.OUT||path.join(__dirname,'takes');
const CODE=process.env.WOBBLE_ACCESS_CODE;
if(!CODE){console.error('Set WOBBLE_ACCESS_CODE first.');process.exit(2)}
fs.rmSync(OUT,{recursive:true,force:true});fs.mkdirSync(OUT,{recursive:true});
const MIC=path.join(OUT,'mic.wav');
execFileSync('ffmpeg',['-y','-loglevel','error','-i',path.join(__dirname,'ai-voice.flac'),'-ar','48000','-ac','1',MIC]);
const SLOW=90000,now=()=>Date.now()/1000;
const marks={},audio=[],mark=n=>{marks[n]=now()};

const GUIDE=`<h1>Backend Engineer: study guide</h1><p>Sample guide written for this demo. Role: build and run Python APIs on AWS.</p>
<h2>1. REST API design (high priority)</h2><p>Use nouns for resources and HTTP methods for actions. Return clear status codes. Use idempotency keys so that a retried payment request is not charged twice. Version an API when a change would break clients.</p>
<h2>2. Database indexing (high priority)</h2><p>An index speeds up reads by avoiding a full table scan, but it slows down writes and uses storage. In a composite index the order of the columns matters.</p>
<h2>3. Caching (high priority)</h2><p>Cache-aside reads from the cache first and loads from the database on a miss. Set a time to live, and plan how to invalidate stale data.</p>
<h2>4. Message queues (supporting)</h2><p>A queue decouples services and absorbs bursts. Consumers should be idempotent, because a message can arrive more than once.</p>
<h2>5. Behavioural: handling an incident</h2><p>Describe a time you handled a production incident. Cover the situation, your task, your own actions, and the measurable result.</p>`;

(async()=>{
 const b=await chromium.launch({args:['--autoplay-policy=no-user-gesture-required','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',`--use-file-for-fake-audio-capture=${MIC}%noloop`]});
 const pdf=path.join(OUT,'backend-study-guide.pdf');
 {const p=await b.newPage();await p.setContent(GUIDE);await p.pdf({path:pdf,format:'A4',margin:{top:'2cm',left:'2cm',right:'2cm',bottom:'2cm'}});await p.close()}
 const c=await b.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1.5,permissions:['microphone']});
 const p=await c.newPage();p.setDefaultTimeout(10000);
 await p.exposeFunction('__played',src=>audio.push({t:now(),src}));
 await p.exposeFunction('__mic',()=>mark('mic'));
 await p.addInitScript(()=>{
  const play=HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play=function(){if(!this.__seen){this.__seen=1;this.addEventListener('playing',()=>__played(this.currentSrc))}return play.call(this)};
  const gum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia=async x=>{const s=await gum(x);__mic();return s};
  addEventListener('DOMContentLoaded',()=>{const d=document.createElement('div');
   d.style.cssText='position:fixed;z-index:99999;left:-40px;top:-40px;width:22px;height:22px;margin:-11px;border-radius:50%;background:#f5b86466;border:2px solid #f5b864;pointer-events:none;transition:scale .15s';
   document.documentElement.append(d);addEventListener('mousemove',e=>{d.style.left=e.clientX+'px';d.style.top=e.clientY+'px'},true);
   addEventListener('mousedown',()=>d.style.scale='.6',true);addEventListener('mouseup',()=>d.style.scale='1',true)})});
 const wait=ms=>p.waitForTimeout(ms);
 const glide=async(sel,click=true)=>{const l=p.locator(sel).first();await l.scrollIntoViewIfNeeded();const q=await l.boundingBox();
  await p.mouse.move(q.x+Math.min(q.width/2,260),q.y+q.height/2,{steps:18});await wait(150);if(click){await p.mouse.down();await p.mouse.up()}};
 const top=(sel,gap=70)=>p.evaluate(([s,g])=>window.scrollTo({top:document.querySelector(s).getBoundingClientRect().top+scrollY-g,behavior:'smooth'}),[sel,gap]);
 const cdp=await c.newCDPSession(p);
 async function take(name,fn){
  const dir=path.join(OUT,name);fs.mkdirSync(dir);const fr=[];
  const on=({data,metadata,sessionId})=>{cdp.send('Page.screencastFrameAck',{sessionId}).catch(()=>{});const f=String(fr.length).padStart(5,'0')+'.jpg';fs.writeFileSync(path.join(dir,f),Buffer.from(data,'base64'));fr.push({f,t:metadata.timestamp})};
  cdp.on('Page.screencastFrame',on);await cdp.send('Page.startScreencast',{format:'jpeg',quality:92,maxWidth:1920,maxHeight:1080,everyNthFrame:2});
  let err;try{await fn()}catch(e){err=e;await p.screenshot({path:path.join(OUT,name+'-failed.png')})}
  await cdp.send('Page.stopScreencast');cdp.off('Page.screencastFrame',on);const end=now();
  fs.writeFileSync(path.join(dir,'list.txt'),fr.map((x,i)=>`file '${x.f}'\nduration ${((fr[i+1]?.t??end)-x.t).toFixed(4)}`).join('\n')+`\nfile '${fr.at(-1).f}'\n`);
  execFileSync('ffmpeg',['-y','-loglevel','error','-f','concat','-i',path.join(dir,'list.txt'),'-vf','fps=30,scale=1920:1080,format=yuv420p','-c:v','libx264','-crf','14','-preset','veryfast',path.join(OUT,name+'.mp4')]);
  fs.rmSync(dir,{recursive:true});marks['take:'+name]=fr[0].t;console.log(name,(end-fr[0].t).toFixed(1)+'s',err?'FAILED '+err.message.slice(0,200):'ok');if(err)throw err;}
 try{
  const res=await p.goto(BASE,{waitUntil:'networkidle',timeout:120000});if(!res.ok())throw Error('site answered '+res.status());
  await take('home',async()=>{mark('home');await p.mouse.move(520,300,{steps:20});await wait(4200)});
  const r=await c.request.post(BASE+'/api/access/unlock',{data:{code:CODE}});if(!r.ok())throw Error('unlock answered '+r.status());
  await p.reload({waitUntil:'networkidle'});
  await p.selectOption('#language-top','en').catch(()=>{});
  await p.evaluate(()=>document.getElementById('start').click());await wait(700);
  await take('practice',async()=>{mark('topic');await glide('#topics label:nth-child(2)');await wait(700);await glide('#own',false);await wait(1200);
   await glide('#tab-behavioral');mark('hr');await wait(500);await top('#panel-behavioral',40);await wait(2300);await p.evaluate(()=>scrollTo({top:0}));
   await glide('#tab-pdf');mark('pdf');await wait(1300);await p.setInputFiles('#pdf-file',pdf);mark('upload');await wait(300);
   await p.waitForSelector('#pdf-topics-card:not([hidden])',{timeout:SLOW});mark('pdfTopics');await top('#pdf-topics-card',30);await wait(3200)});
  await p.evaluate(()=>{scrollTo(0,0);document.getElementById('nav-learn').click()});await wait(600);
  await take('learn',async()=>{mark('learn');await wait(300);await glide('#learn-shuffle');mark('shuffled');
   const n=audio.length;await p.waitForFunction(()=>document.getElementById('learn-explanation').textContent.length>20&&!document.getElementById('learn-shuffle').disabled,null,{timeout:SLOW});
   for(let i=0;i<100&&audio.length===n;i++)await wait(200);mark('explained');await top('#learn-stage',20);await wait(7000)});
  await p.evaluate(()=>{document.getElementById('nav-practice').click()});await wait(500);
  await p.evaluate(()=>{document.getElementById('tab-topic').click();document.querySelector('#topics label').click()});await wait(200);
  await p.evaluate(()=>{document.querySelector('.mode.interview').click()});await wait(800);
  if(await p.locator('#room').isHidden())await p.evaluate(()=>document.querySelector('.mode.interview .go, .mode.interview').click());
  await p.waitForSelector('#room:not([hidden])');await wait(8000); // the opening question is spoken here
  const len=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',MIC]));
  await take('voice',async()=>{await glide('#mic');await wait(len*1000);await glide('#mic');mark('micOff');
   await p.waitForFunction(()=>document.getElementById('words').value.trim().length>20&&!document.getElementById('send').disabled,null,{timeout:SLOW});mark('transcript');await wait(2500);
   const n=audio.length;await glide('#send');mark('sent');await p.waitForSelector('#next .boxes',{timeout:SLOW});mark('feedback');await top('#next',30);
   for(let i=0;i<100&&audio.length===n;i++)await wait(200);mark('followUp');await wait(7000)});
  fs.writeFileSync(path.join(OUT,'transcript.txt'),await p.evaluate(()=>document.body.innerText));
  await p.evaluate(()=>document.getElementById('end').click());await p.waitForSelector('#briefing:not([hidden])',{timeout:SLOW});await wait(800);
  await p.evaluate(()=>{document.getElementById('nav-practice').click();document.getElementById('tab-quickprep').click();scrollTo(0,0)});
  await p.selectOption('#qp-topic','sg-vs-nacl');await p.evaluate(()=>{document.getElementById('qp-pdf-select').value=''}); // a loaded PDF would win over the chosen topic
  await p.evaluate(()=>{document.querySelector('[name=qp-duration][value="5"]').click()});await wait(400);
  await take('quickprep',async()=>{mark('qp');await glide('#qp-build');mark('qpBuild');await p.waitForSelector('#qp-plan-card:not([hidden])',{timeout:SLOW});mark('qpPlan');await top('#qp-plan-card',30);await wait(3000)});
  await p.evaluate(()=>{scrollTo(0,0);document.getElementById('nav-wobbles').click()});await wait(500);
  if(!await p.locator('#wobbles-list li').count())throw Error('My Wobbles is empty after the real session');
  await take('wobbles',async()=>{mark('wobbles');await wait(400);await top('.wobbles-toolbar',20);await wait(3500)});
  for(const a of audio)if(/^https?:/.test(a.src)&&/\/api\/voice\//.test(a.src)){a.f=path.join(OUT,a.src.split('/').pop().replace(/\W/g,'')+'.mp3');if(!fs.existsSync(a.f)){const q=await c.request.get(a.src);if(q.ok())fs.writeFileSync(a.f,await q.body());else delete a.f}}
  fs.writeFileSync(path.join(OUT,'marks.json'),JSON.stringify({base:BASE,marks,audio},null,1));
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.split(CODE).join('***'));process.exit(1)});
