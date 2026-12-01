import express from 'express';
import {spawn,execFile} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {z} from 'zod';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';

const E=process.env,DIR=path.resolve(E.DATA_DIR||'./data'),TOKEN=E.APP_TOKEN||'';
if(TOKEN.length<12){console.error('Set APP_TOKEN (min 12 chars)');process.exit(1)}
fs.mkdirSync(DIR,{recursive:true});
const DBF=path.join(DIR,'db.json');
const db=fs.existsSync(DBF)?JSON.parse(fs.readFileSync(DBF,'utf8')):{projects:{}};
const save=()=>fs.writeFileSync(DBF,JSON.stringify(db));
const pdir=id=>{const d=path.join(DIR,'p',id);fs.mkdirSync(d,{recursive:true});return d};
const has=id=>Object.hasOwn(db.projects,id);
const get=id=>has(id)?db.projects[id]:Object.assign(new Error('Project not found'),{status:404});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const retry=async(f,n=2)=>{for(let i=0;;i++)try{return await f()}catch(e){if(i>=n||e.noRetry)throw e;await sleep(1500*(i+1))}};
const http=async(u,o)=>{const r=await fetch(u,o);if(!r.ok){const t=await r.text();const e=new Error(`API ${r.status}: ${t.slice(0,200)}${r.status==402||/quota|credit|billing/i.test(t)?' (provider needs credits/payment)':''}`);e.noRetry=r.status<500&&r.status!=429;throw e}return r};

// ---------- provider adapters (keys only from server env) ----------
const P={
 openai:{name:'OpenAI',base:'https://api.openai.com/v1',key:E.OPENAI_API_KEY,text:E.OPENAI_TEXT_MODEL||'gpt-4o-mini',img:E.OPENAI_IMAGE_MODEL||'gpt-image-1',tts:E.OPENAI_TTS_MODEL||'gpt-4o-mini-tts',paid:1},
 openrouter:{name:'OpenRouter',base:'https://openrouter.ai/api/v1',key:E.OPENROUTER_API_KEY,text:E.OPENROUTER_MODEL||'openai/gpt-4o-mini',paid:1},
 anthropic:{name:'Anthropic Claude',kind:'anthropic',key:E.ANTHROPIC_API_KEY,text:E.ANTHROPIC_MODEL||'claude-sonnet-4-5',paid:1},
 gemini:{name:'Google Gemini',kind:'gemini',key:E.GEMINI_API_KEY,text:E.GEMINI_MODEL||'gemini-2.5-flash',tts:E.GEMINI_TTS_MODEL||'gemini-2.5-flash-preview-tts',free:1},
 groq:{name:'Groq (free tier)',base:'https://api.groq.com/openai/v1',key:E.GROQ_API_KEY,text:E.GROQ_MODEL||'llama-3.3-70b-versatile',free:1},
 pollinations:{name:'Pollinations images',kind:'pollinations',key:E.POLLINATIONS_KEY,nokey:1,img:'flux',free:1},
 custom:{name:E.CUSTOM_NAME||'Custom OpenAI-compatible',base:E.CUSTOM_BASE_URL,key:E.CUSTOM_API_KEY,text:E.CUSTOM_TEXT_MODEL,img:E.CUSTOM_IMAGE_MODEL,tts:E.CUSTOM_TTS_MODEL},
};
const ok=k=>(P[k].key||P[k].nokey)&&(P[k].base||P[k].kind);
const order=(cap,pref)=>[pref,...Object.keys(P)].filter((k,i,a)=>P[k]?.[cap]&&ok(k)&&a.indexOf(k)==i);
const H=p=>({Authorization:'Bearer '+p.key,'Content-Type':'application/json'});
async function chain(cap,pref,f){const ks=order(cap,pref);if(!ks.length)return null;let last;for(const k of ks)try{return await retry(()=>f(P[k]))}catch(e){last=e}throw last}
const LLM={
 async oa(p,s,u){const r=await http(p.base+'/chat/completions',{method:'POST',headers:H(p),body:JSON.stringify({model:p.text,messages:[{role:'system',content:s},{role:'user',content:u}]})});return(await r.json()).choices[0].message.content},
 async anthropic(p,s,u){const r=await http('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'x-api-key':p.key,'anthropic-version':'2023-06-01','Content-Type':'application/json'},body:JSON.stringify({model:p.text,max_tokens:4096,system:s,messages:[{role:'user',content:u}]})});return(await r.json()).content[0].text},
 async gemini(p,s,u){const r=await http(`https://generativelanguage.googleapis.com/v1beta/models/${p.text}:generateContent`,{method:'POST',headers:{'x-goog-api-key':p.key,'Content-Type':'application/json'},body:JSON.stringify({systemInstruction:{parts:[{text:s}]},contents:[{parts:[{text:u}]}]})});return(await r.json()).candidates[0].content.parts[0].text}};
const llm=async(s,u,pref)=>{const r=await chain('text',pref,p=>LLM[p.kind||'oa'](p,s,u));if(r==null)throw new Error('No text AI provider connected. Add an API key in Setup.');return r};
let polAt=0;
const IMG={
 async oa(p,pr,size){const d=(await(await http(p.base+'/images/generations',{method:'POST',headers:H(p),body:JSON.stringify({model:p.img,prompt:pr,size,n:1})})).json()).data[0];return d.b64_json?Buffer.from(d.b64_json,'base64'):Buffer.from(await(await http(d.url)).arrayBuffer())},
 async pollinations(p,pr,size){const[w,h]=size.split('x');if(!p.key){const t=Math.max(Date.now(),polAt);polAt=t+16000;await sleep(t-Date.now())}const u=p.key?`https://gen.pollinations.ai/image/${encodeURIComponent(pr)}?width=${w}&height=${h}&key=${p.key}`:`https://image.pollinations.ai/prompt/${encodeURIComponent(pr)}?width=${w}&height=${h}&nologo=true`;return Buffer.from(await(await http(u)).arrayBuffer())}};
const img=(pr,size,pref)=>chain('img',pref,p=>IMG[p.kind||'oa'](p,pr,size));
const TTS={
 async oa(p,t,v){return Buffer.from(await(await http(p.base+'/audio/speech',{method:'POST',headers:H(p),body:JSON.stringify({model:p.tts,input:t,voice:v,response_format:'mp3'})})).arrayBuffer())},
 async gemini(p,t,v){const vn=/^(alloy|echo|fable|onyx|nova|shimmer)$/.test(v)?'Kore':v;const r=await(await http(`https://generativelanguage.googleapis.com/v1beta/models/${p.tts}:generateContent`,{method:'POST',headers:{'x-goog-api-key':p.key,'Content-Type':'application/json'},body:JSON.stringify({contents:[{parts:[{text:t}]}],generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:vn}}}}})})).json();
  const pcm=Buffer.from(r.candidates[0].content.parts[0].inlineData.data,'base64'),w=Buffer.alloc(44);w.write('RIFF',0);w.writeUInt32LE(36+pcm.length,4);w.write('WAVEfmt ',8);w.writeUInt32LE(16,16);w.writeUInt16LE(1,20);w.writeUInt16LE(1,22);w.writeUInt32LE(24000,24);w.writeUInt32LE(48000,28);w.writeUInt16LE(2,32);w.writeUInt16LE(16,34);w.write('data',36);w.writeUInt32LE(pcm.length,40);return Buffer.concat([w,pcm])}}; // Gemini returns raw PCM; wrapped as WAV (ffmpeg detects format by content)
const tts=(t,v,pref)=>chain('tts',pref,p=>TTS[p.kind||'oa'](p,t,v));

// ---------- schemas ----------
const Opts=z.object({topic:z.string().min(3).max(4000),platform:z.enum(['Instagram Reels','YouTube Shorts','TikTok']).default('Instagram Reels'),seconds:z.coerce.number().int().min(15).max(90).default(30),lang:z.string().max(30).default('English'),voice:z.string().max(40).default('alloy'),style:z.enum(['Cinematic','Luxury','Minimal','Documentary','Tech','Anime','3D Animation','Realistic','Motion Graphics','Faceless Explainer']).default('Cinematic'),ratio:z.enum(['9:16','16:9','1:1']).default('9:16'),provider:z.string().max(20).optional(),vvol:z.coerce.number().min(0).max(2).default(1),mvol:z.coerce.number().min(0).max(1).default(.25),fade:z.coerce.number().min(0).max(1).default(.3),quality:z.enum(['draft','standard','high']).default('standard')});
const Scene=z.object({id:z.string().max(12).regex(/^\w+$/).default(()=>crypto.randomBytes(3).toString('hex')),narration:z.string().max(1000),visual_prompt:z.string().max(1000).default(''),caption:z.string().max(200).default(''),seconds:z.coerce.number().min(1).max(30).default(4)});
const Plan=z.object({title:z.string().max(200).default('Untitled reel'),hook:z.string().default(''),caption:z.string().default(''),hashtags:z.array(z.string()).max(40).default([]),music:z.string().default(''),scenes:z.array(Scene).min(1).max(40)});
const SYS='You are a viral short-form video director. Return ONLY JSON: {"title","hook","caption","hashtags":[],"music":"background music mood suggestion","scenes":[{"narration","visual_prompt","caption","seconds"}]}. Scene seconds must sum to the target duration. First scene is a strong hook. Narration and caption use the requested language. visual_prompt is English, describes one image in the requested style, with no text in the image.';
const IS={'9:16':'1024x1536','16:9':'1536x1024','1:1':'1024x1024'};
const mk=o=>{const id=crypto.randomUUID();const p=db.projects[id]={id,title:o.topic.slice(0,50),opts:o,plan:null,notes:[],history:[],at:Date.now()};save();return p};
const doPlan=async p=>{const o=p.opts;const t=await llm(SYS,`Topic/script: ${o.topic}\nPlatform: ${o.platform}\nTarget duration: ${o.seconds}s\nLanguage: ${o.lang}\nVisual style: ${o.style}\nAspect: ${o.ratio}`,o.provider);const m=t.match(/\{[\s\S]*\}/);if(!m)throw new Error('AI did not return a valid plan, try again');return Plan.parse(JSON.parse(m[0]))};
const fileOf=(p,s,k)=>path.join(pdir(p.id),s.id+(k=='img'?'.png':'.mp3'));
async function asset(p,s,k){const b=k=='img'?await img(`${s.visual_prompt}. Style: ${p.opts.style}. No text, no watermark.`,IS[p.opts.ratio],p.opts.provider):await tts(s.narration,p.opts.voice,p.opts.provider);if(!b)throw new Error(`No ${k=='img'?'image':'voice'} provider connected`);fs.writeFileSync(fileOf(p,s,k),b)}
async function assets(p,j){const S=p.plan?.scenes;if(!S)throw new Error('Create a script first');const w={img:order('img',p.opts.provider).length,tts:order('tts',p.opts.provider).length},er=[];
 p.notes=[w.img?'':'No image provider connected: scenes render as text cards.',w.tts?'':'No voice provider connected: video renders silent.'].filter(Boolean);
 for(const [i,s] of S.entries()){for(const k of['img','tts'])if(w[k]&&!fs.existsSync(fileOf(p,s,k)))try{await asset(p,s,k)}catch(e){er.push(`scene ${i+1} ${k}: ${e.message}`)}j.progress=Math.round((i+1)/S.length*100)}
 if(er.length)throw new Error(er.slice(0,3).join(' | '))}

// ---------- FFmpeg renderer ----------
const SZ={'9:16':[720,1280],'16:9':[1280,720],'1:1':[1080,1080]},FONT='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const run=(c,a)=>new Promise((res,no)=>{let e='';const p=spawn(c,a);p.stderr.on('data',d=>e=(e+d).slice(-500));p.on('error',no);p.on('close',x=>x?no(new Error(c+' failed: '+e)):res())});
const dur=f=>new Promise(r=>execFile('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',f],(e,o)=>r(parseFloat(o)||0)));
const wrap=(t,n)=>{const l=[];let c='';for(const w of t.split(/\s+/)){if((c+' '+w).trim().length>n&&c){l.push(c);c=w}else c=(c+' '+w).trim()}return l.concat(c).join('\n')};
async function render(p,j){if(!p.plan)throw new Error('Create a script first');const d=pdir(p.id),[W,H_]=SZ[p.opts.ratio],S=p.plan.scenes,segs=[],fd=p.opts.fade??.3,crf={draft:30,standard:23,high:18}[p.opts.quality]||23;
 for(const [i,s] of S.entries()){const im=fileOf(p,s,'img'),au=fileOf(p,s,'tts'),tx=path.join(d,s.id+'.txt'),sg=path.join(d,`seg${i}.mp4`),hi=fs.existsSync(im),ha=fs.existsSync(au);
  fs.writeFileSync(tx,wrap(s.caption||s.narration,W>H_?36:20));let t=Math.max(1,s.seconds);if(ha)t=Math.max(t,await dur(au)+.3);
  const vf=(hi?`scale=${W*2}:${H_*2}:force_original_aspect_ratio=increase,crop=${W*2}:${H_*2},zoompan=z='min(zoom+0.0006,1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${Math.ceil(t*30)}:s=${W}x${H_}:fps=30,`:'')+`drawtext=fontfile=${FONT}:textfile=${tx}:fontsize=${Math.round(W/15)}:fontcolor=white:borderw=3:bordercolor=black:line_spacing=10:x=(w-text_w)/2:y=h*0.7,format=yuv420p`+(fd>0?`,fade=t=in:st=0:d=${fd},fade=t=out:st=${(t-fd).toFixed(2)}:d=${fd}`:'');
  await run('ffmpeg',['-y',...(hi?['-i',im]:['-f','lavfi','-i',`color=c=0x0b0f17:s=${W}x${H_}:r=30`]),...(ha?['-i',au]:['-f','lavfi','-i','anullsrc=r=44100:cl=stereo']),'-vf',vf,'-af','apad','-t',t.toFixed(2),'-r','30','-c:v','libx264','-preset','veryfast','-crf',String(crf),'-c:a','aac','-ar','44100','-ac','2',sg]);
  segs.push(sg);j.progress=Math.round((i+1)/S.length*90)}
 const L=path.join(d,'list.txt');fs.writeFileSync(L,segs.map(x=>`file '${x}'`).join('\n'));

 const mu=path.join(d,'music.bin'),fin=path.join(d,'final.mp4'),vv=p.opts.vvol??1,mv=p.opts.mvol??.25;
 if(fs.existsSync(mu))await run('ffmpeg',['-y','-f','concat','-safe','0','-i',L,'-stream_loop','-1','-i',mu,'-filter_complex',`[0:a]volume=${vv}[v];[1:a]volume=${mv}[m];[v][m]amix=inputs=2:duration=first:normalize=0[a]`,'-map','0:v','-map','[a]','-c:v','copy','-c:a','aac','-movflags','+faststart',fin]);
 else await run('ffmpeg',['-y','-f','concat','-safe','0','-i',L,'-c:v','copy','-af','volume='+vv,'-c:a','aac','-movflags','+faststart',fin]);
 await run('ffmpeg',['-y','-ss','0.5','-i',fin,'-frames:v','1',path.join(d,'thumb.png')]).catch(()=>{});
 for(const x of segs)fs.rmSync(x,{force:true})}

// ---------- job queue (one at a time, retries inside provider calls) ----------
let Q=Promise.resolve();const jobs=new Map();
function start(p,type){const j={id:crypto.randomUUID(),pid:p.id,type,status:'running',progress:0};jobs.set(j.id,j);
 const f={plan:async()=>{p.plan=await doPlan(p);p.title=p.plan.title},assets:()=>assets(p,j),render:()=>render(p,j)}[type];
 const r=Q.then(f);Q=r.catch(()=>{});
 r.then(()=>{j.status='done';j.progress=100}).catch(e=>{j.status='failed';j.error=e.message}).finally(()=>{p.history.unshift({type,status:j.status,error:j.error,at:Date.now()});p.history.length=Math.min(p.history.length,30);save()});return j}

// ---------- HTTP ----------
const app=express();app.set('trust proxy',1);app.use(express.json({limit:'1mb'}));
const hits=new Map();setInterval(()=>hits.clear(),6e4);
app.use((q,s,n)=>{const c=(hits.get(q.ip)||0)+1;hits.set(q.ip,c);c>180?s.status(429).json({error:'Rate limit'}):n()});
const eq=(a,b)=>{a=Buffer.from(String(a));b=Buffer.from(String(b));return a.length==b.length&&crypto.timingSafeEqual(a,b)};
const auth=(q,s,n)=>eq((q.headers.authorization||'').replace(/^Bearer /,'')||q.query.token||'',TOKEN)?n():s.status(401).json({error:'Unauthorized'});
const sign=(id,x)=>crypto.createHmac('sha256',TOKEN).update(id+'.'+x).digest('hex');
const h=f=>(q,s)=>Promise.resolve().then(()=>f(q,s)).catch(e=>{const z=e.name=='ZodError';s.status(z?400:e.status||500).json({error:z?e.issues.map(i=>i.path.join('.')+': '+i.message).join('; '):e.message})});
app.get('/',(q,s)=>s.sendFile(path.resolve('index.html')));
app.get('/files/:id/:f',(q,s,n)=>{const{exp,sig}=q.query;sig&&+exp>Date.now()&&eq(sig,sign(q.params.id,exp))?n():auth(q,s,n)},(q,s)=>{const{id,f}=q.params,fp=path.join(DIR,'p',id,f);if(!has(id)||!/^(final\.mp4|\w+\.png)$/.test(f)||!fs.existsSync(fp))return s.sendStatus(404);q.query.dl?s.download(fp,db.projects[id].title.replace(/[^\w-]+/g,'_')+'.mp4'):s.sendFile(fp)});
const api=express.Router();api.use(auth);app.use('/api',api);
api.get('/status',h((q,s)=>s.json({providers:Object.entries(P).map(([k,p])=>({id:k,name:p.name,connected:!!ok(k),caps:['text','img','tts'].filter(c=>p[c]),paid:!!p.paid,free:!!p.free,nokey:!!p.nokey}))})));
api.get('/projects',h((q,s)=>s.json(Object.values(db.projects).sort((a,b)=>b.at-a.at).map(({id,title,opts,at,history})=>({id,title,opts,at,last:history[0]})))));
api.post('/projects',h((q,s)=>s.json(mk(Opts.parse(q.body)))));
api.get('/projects/:id',h((q,s)=>{const p=get(q.params.id);s.json({...p,files:fs.readdirSync(pdir(p.id))})}));
api.patch('/projects/:id',h((q,s)=>{const p=get(q.params.id);if(q.body.title)p.title=String(q.body.title).slice(0,100);if(q.body.opts)p.opts=Opts.parse({...p.opts,...q.body.opts});save();s.json(p)}));
api.put('/projects/:id/plan',h((q,s)=>{const p=get(q.params.id),n=Plan.parse(q.body);for(const x of n.scenes){const o=p.plan?.scenes.find(y=>y.id==x.id);if(o&&o.visual_prompt!=x.visual_prompt)fs.rmSync(fileOf(p,x,'img'),{force:true});if(o&&o.narration!=x.narration)fs.rmSync(fileOf(p,x,'tts'),{force:true})}p.plan=n;save();s.json(p)}));
api.post('/projects/:id/duplicate',h((q,s)=>{const p=get(q.params.id),c=mk(p.opts);c.title=p.title+' (copy)';c.plan=structuredClone(p.plan);fs.cpSync(pdir(p.id),pdir(c.id),{recursive:true});save();s.json(c)}));
api.delete('/projects/:id',h((q,s)=>{get(q.params.id);delete db.projects[q.params.id];fs.rmSync(path.join(DIR,'p',q.params.id),{recursive:true,force:true});save();s.json({ok:1})}));
api.put('/projects/:id/music',express.raw({type:()=>true,limit:'25mb'}),h(async(q,s)=>{const p=get(q.params.id),f=path.join(pdir(p.id),'music.bin');if(!Buffer.isBuffer(q.body)||!q.body.length)throw new Error('Empty file');fs.writeFileSync(f,q.body);if(!(await dur(f))){fs.rmSync(f);throw new Error('Not a valid audio file')}s.json({ok:1})}));
api.delete('/projects/:id/music',h((q,s)=>{fs.rmSync(path.join(pdir(get(q.params.id).id),'music.bin'),{force:true});s.json({ok:1})}));
const TOOLS={hooks:'Write 10 scroll-stopping hooks (max 12 words each).',hashtags:'Give 25 relevant hashtags mixing broad and niche, on one line.',caption:'Write 3 platform-ready captions, each with a call to action.',script:'Write a complete voiceover script with timing marks.',storyboard:'Write a scene-by-scene storyboard: visuals, camera, on-screen text.',music:'Suggest 8 background music moods or genres with BPM and where each fits in the reel.',thumbnail:'Write 5 thumbnail concepts, each with an image-generation prompt and a 3-5 word overlay text.',repurpose:'Turn the text below into 5 short-form reel angles, each with a hook and key points.'};
api.post('/tool',h(async(q,s)=>{const a=z.object({tool:z.enum(Object.keys(TOOLS)),input:z.string().min(3).max(8000),lang:z.string().max(30).default('English'),provider:z.string().max(20).optional()}).parse(q.body);s.json({text:await llm(`You are an expert short-form video strategist. ${TOOLS[a.tool]} Reply in ${a.lang}. No preamble.`,a.input,a.provider)})}));
api.post('/projects/:id/:a(plan|assets|render)',h((q,s)=>s.json(start(get(q.params.id),q.params.a))));
api.get('/jobs/:id',h((q,s)=>{const j=jobs.get(q.params.id);j?s.json(j):s.status(404).json({error:'No such job'})}));

// ---------- MCP (Streamable HTTP, stateless, bearer or ?token=) ----------
const sum=j=>({job_id:j.id,status:j.status,progress:j.progress,error:j.error});
const wait=async j=>{while(j.status=='running')await sleep(800);if(j.status=='failed')throw new Error(j.error)};
function mcpServer(base){const s=new McpServer({name:'silencorex-reel-studio',version:'1.0.0'});
 const T=(n,d,sh,f)=>s.tool(n,d,sh,async a=>{try{return{content:[{type:'text',text:JSON.stringify(await f(a))}]}}catch(e){return{isError:true,content:[{type:'text',text:e.message}]}}});
 const sc=(p,i)=>{const x=p.plan?.scenes[i];if(!x)throw new Error('No plan or bad scene_index');return x};
 const SI={project_id:z.string(),scene_index:z.number().int().min(0)};
 T('create_reel_plan','Create a reel project and generate hook, script, scene storyboard, captions, hashtags and music suggestion.',Opts.shape,async a=>{const p=mk(Opts.parse(a));await wait(start(p,'plan'));return{project_id:p.id,plan:p.plan}});
 T('generate_scene','Generate or regenerate the image for one scene.',SI,async a=>{const p=get(a.project_id);await asset(p,sc(p,a.scene_index),'img');return{ok:true}});
 T('generate_voiceover','Generate or regenerate the voiceover for one scene.',SI,async a=>{const p=get(a.project_id);await asset(p,sc(p,a.scene_index),'tts');return{ok:true}});
 T('render_video','Start rendering the MP4 with captions. Returns a job id.',{project_id:z.string()},async a=>sum(start(get(a.project_id),'render')));
 T('get_job_status','Get status of a job.',{job_id:z.string()},async a=>{const j=jobs.get(a.job_id);if(!j)throw new Error('No such job');return sum(j)});
 T('export_video','Get a 1-hour signed download link for the rendered MP4.',{project_id:z.string()},async a=>{const p=get(a.project_id);if(!fs.existsSync(path.join(pdir(p.id),'final.mp4')))throw new Error('Not rendered yet');const x=Date.now()+36e5;return{url:`${base}/files/${p.id}/final.mp4?exp=${x}&sig=${sign(p.id,x)}&dl=1`}});
 T('get_project','Read a project: options, plan, existing asset files and last job.',{project_id:z.string()},async a=>{const p=get(a.project_id);return{id:p.id,title:p.title,opts:p.opts,plan:p.plan,files:fs.readdirSync(pdir(p.id)),last:p.history[0]}});
 T('update_plan','Replace the plan to edit scenes, captions, narration, timing or order. Keep scene ids to keep generated assets; changed prompts/narration regenerate.',{project_id:z.string(),plan:Plan},async a=>{const p=get(a.project_id);for(const x of a.plan.scenes){const o=p.plan?.scenes.find(y=>y.id==x.id);if(o&&o.visual_prompt!=x.visual_prompt)fs.rmSync(fileOf(p,x,'img'),{force:true});if(o&&o.narration!=x.narration)fs.rmSync(fileOf(p,x,'tts'),{force:true})}p.plan=a.plan;save();return{ok:true,plan:p.plan}});
 return s}
app.post('/mcp',auth,async(q,s)=>{const m=mcpServer(E.PUBLIC_URL||`${q.protocol}://${q.get('host')}`),t=new StreamableHTTPServerTransport({sessionIdGenerator:undefined});s.on('close',()=>{t.close();m.close()});await m.connect(t);await t.handleRequest(q,s,q.body)});
app.all('/mcp',(q,s)=>s.status(405).json({error:'Use POST'}));
app.listen(E.PORT||3000,()=>console.log('SilencoreX AI Reel Studio running'));
