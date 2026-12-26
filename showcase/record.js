// Records real screens of the running app. The access code is read from the environment and
// sent before recording starts, so it is never on screen, in a file, or in the log.
// usage: BASE=url [WOBBLE_ACCESS_CODE=..] [MIC=voice.wav] node rec.js scene...
const {chromium}=require('playwright');const fs=require('fs');const {execFileSync}=require('child_process');
const BASE=process.env.BASE, OUT=process.env.OUT||__dirname+'/takes';
const wait=(p,ms)=>p.waitForTimeout(ms);
async function glide(p,sel,click=true){const l=p.locator(sel).first();await l.scrollIntoViewIfNeeded({timeout:5000});
 const b=await l.boundingBox();await p.mouse.move(b.x+Math.min(b.width/2,260),b.y+b.height/2,{steps:22});await wait(p,180);if(click)await p.mouse.down(),await p.mouse.up();}
const scenes={
 async home(p){await wait(p,1200);await p.mouse.move(420,300,{steps:20});await wait(p,2600)},
 async practice(p){await glide(p,'#start');await wait(p,900);await glide(p,'#topics label:nth-child(2)');await wait(p,1200);
  await glide(p,'#tab-behavioral');await wait(p,1600);await glide(p,'#tab-pdf');await wait(p,1800)},
};
(async()=>{fs.mkdirSync(OUT,{recursive:true});
 const args=['--autoplay-policy=no-user-gesture-required'];
 if(process.env.MIC)args.push('--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',`--use-file-for-fake-audio-capture=${process.env.MIC}%noloop`);
 const b=await chromium.launch({args});
 for(const name of process.argv.slice(2)){
  const c=await b.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1.5,permissions:process.env.MIC?['microphone']:[]});
  if(process.env.WOBBLE_ACCESS_CODE){const r=await c.request.post(BASE+'/api/access/unlock',{data:{code:process.env.WOBBLE_ACCESS_CODE}});if(!r.ok()){console.log('unlock failed',r.status());process.exit(1)}}
  const p=await c.newPage();p.setDefaultTimeout(8000);
  await p.addInitScript(()=>{addEventListener('DOMContentLoaded',()=>{const d=document.createElement('div');
   d.style.cssText='position:fixed;z-index:99999;left:-40px;top:-40px;width:22px;height:22px;margin:-11px;border-radius:50%;background:#f5b86466;border:2px solid #f5b864;pointer-events:none;transition:scale .15s';
   document.documentElement.append(d);addEventListener('mousemove',e=>{d.style.left=e.clientX+'px';d.style.top=e.clientY+'px'},true);
   addEventListener('mousedown',()=>d.style.scale='.6',true);addEventListener('mouseup',()=>d.style.scale='1',true)})});
  const audio=[];
  p.on('response',async r=>{if(/\/api\/voice\//.test(r.url())&&r.ok())try{const f=`${OUT}/${name}-${audio.length}.mp3`;audio.push({t:Date.now()/1000,f});fs.writeFileSync(f,await r.body())}catch{}});
  await p.goto(BASE,{waitUntil:'networkidle',timeout:120000});
  const cdp=await c.newCDPSession(p);const dir=`${OUT}/${name}`;fs.rmSync(dir,{recursive:true,force:true});fs.mkdirSync(dir,{recursive:true});
  const fr=[];cdp.on('Page.screencastFrame',({data,metadata,sessionId})=>{cdp.send('Page.screencastFrameAck',{sessionId}).catch(()=>{});
   const f=`${String(fr.length).padStart(5,'0')}.jpg`;fs.writeFileSync(`${dir}/${f}`,Buffer.from(data,'base64'));fr.push({f,t:metadata.timestamp})});
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:92,maxWidth:1920,maxHeight:1080,everyNthFrame:1});
  let err;try{await scenes[name](p)}catch(e){err=e.message.slice(0,300)}
  await cdp.send('Page.stopScreencast');const end=Date.now()/1000;
  fs.writeFileSync(`${dir}/list.txt`,fr.map((x,i)=>`file '${x.f}'\nduration ${((fr[i+1]?.t??end)-x.t).toFixed(4)}`).join('\n')+`\nfile '${fr.at(-1).f}'\n`);
  fs.writeFileSync(`${OUT}/${name}.json`,JSON.stringify({start:fr[0].t,audio}));
  execFileSync('ffmpeg',['-y','-loglevel','error','-f','concat','-i',`${dir}/list.txt`,'-vf','fps=30,scale=1920:1080,format=yuv420p','-c:v','libx264','-crf','14','-preset','veryfast',`${OUT}/${name}.mp4`]);
  console.log(name,fr.length,'frames',(fr.length/(end-fr[0].t)).toFixed(1),'fps',err||'ok');await c.close();}
 await b.close()})()
