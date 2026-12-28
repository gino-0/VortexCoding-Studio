// Cloudflare Pages Function: code execution and private GitHub Actions APK builds.
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
const ALLOWED=new Set(['c++','c','java','rust','go','csharp','php','ruby','kotlin','swift','bash','typescript','lua','rscript','dart']);
const WANDBOX='https://wandbox.org/api/';
const PUBLIC_PISTON='https://emkc.org/api/v2/piston';
const PUBLIC_JUDGE0='https://ce.judge0.com';
const RUST_PLAYGROUND='https://play.rust-lang.org/execute';
const WB_LANG={'c++':'C++',c:'C',java:'Java',rust:'Rust',go:'Go',csharp:'C#',php:'PHP',ruby:'Ruby',lua:'Lua',swift:'Swift',bash:'Bash|Bash script',typescript:'TypeScript',rscript:'R'};
const ONECOMPILER_LANG={
  'c++':{language:'cpp',extension:'cpp'},
  c:{language:'c',extension:'c'},
  java:{language:'java',extension:'java'},
  rust:{language:'rust',extension:'rs'},
  go:{language:'go',extension:'go'},
  csharp:{language:'csharp',extension:'cs'},
  php:{language:'php',extension:'php'},
  ruby:{language:'ruby',extension:'rb'},
  kotlin:{language:'kotlin',extension:'kt'},
  swift:{language:'swift',extension:'swift'},
  bash:{language:'bash',extension:'sh'},
  lua:{language:'lua',extension:'lua'},
  rscript:{language:'r',extension:'r'},
  typescript:{language:'typescript',extension:'ts'}
};
const sameKey=(given,secret)=>{const e=new TextEncoder(),a=e.encode(given),b=e.encode(String(secret));let x=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)x|=(a[i]||0)^(b[i]||0);return x===0;};

async function wandbox(path,d){
  const headers={'Accept':'application/json','Content-Type':'application/json','User-Agent':'CodeForge'};
  const get=async(url,init={})=>{const r=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(5000),headers,...init});if(!r.ok)throw Error('HTTP '+r.status);return r.json();};
  if(path==='runtimes'){
    const list=await get(WANDBOX+'list.json');if(!Array.isArray(list))throw Error('bad list');
    const out=[];
    for(const [key,label] of Object.entries(WB_LANG)){
      const c=list.filter(x=>x&&typeof x.name==='string'&&label.toLowerCase().split('|').includes(String(x.language).toLowerCase()));
      const pick=c.find(x=>x.name.includes('head'))||c[c.length-1];
      if(pick)out.push({language:key,version:pick.name,aliases:[]});
    }
    return json(out);
  }
  if(d.version==='stable'){
    const list=await get(WANDBOX+'list.json'),labels=String(WB_LANG[d.language]||'').toLowerCase().split('|');
    const c=list.filter(x=>x&&typeof x.name==='string'&&labels.includes(String(x.language).toLowerCase())).sort((a,b)=>b.name.localeCompare(a.name,'en',{numeric:true}));
    if(!c.length)throw Error('no compiler for '+d.language);
    d={...d,version:(c.find(x=>x.name.includes('head'))||c[0]).name};
  }
  if(!/^[\w.+-]{1,64}$/.test(d.version))return json({message:'Invalid version'},400);
  const r=await get(WANDBOX+'compile.json',{method:'POST',signal:AbortSignal.timeout(20000),body:JSON.stringify({compiler:d.version,code:d.files[0].content,stdin:d.stdin||'',save:false})});
  if(!r||typeof r!=='object'||!['status','program_output','program_error','compiler_error','program_message'].some(key=>key in r))throw Error('invalid compiler response');
  const failed=String(r.status)!=='0'&&r.compiler_error&&!r.program_message;
  return json(failed?{compile:{code:1,stderr:r.compiler_message||r.compiler_error}}:{run:{stdout:r.program_output||'',stderr:r.program_error||'',code:Number(r.status)||0,signal:r.signal||null}});
}

async function piston(path,d,base,token=''){
  const headers={'Accept':'application/json'};
  if(token)headers.Authorization='Bearer '+token;
  if(path==='execute')headers['Content-Type']='application/json';
  const url=base.replace(/\/+$/,'')+'/'+path;
  const response=await fetch(url,{method:path==='execute'?'POST':'GET',headers,body:path==='execute'?JSON.stringify(d):undefined,redirect:'manual',signal:AbortSignal.timeout(5000)});
  const text=await response.text();
  if(!response.ok)throw Error('HTTP '+response.status);
  let data;
  try{data=JSON.parse(text);}catch{throw Error('non-JSON response ('+(response.headers.get('content-type')||'unknown content type')+')');}
  if(path==='execute'&&(!data||typeof data!=='object'||(!data.run&&!data.compile)))throw Error('invalid execution response');
  if(path==='runtimes'){
    if(!Array.isArray(data))throw Error('bad runtime list');
    const runtimes=data.filter(r=>ALLOWED.has(r.language)).map(r=>({language:r.language,version:r.version,aliases:Array.isArray(r.aliases)?r.aliases:[]}));
    if(!runtimes.length)throw Error('no supported runtimes');
    return json(runtimes);
  }
  return json(data,response.status);
}

const JUDGE0_LANG={'c++':54,c:50,java:62,rust:73,go:60,csharp:51,php:68,ruby:72,kotlin:78,swift:83,bash:46,typescript:74,lua:64,rscript:80,dart:63};

async function rustPlayground(code){
  const response=await fetch(RUST_PLAYGROUND,{
    method:'POST',
    headers:{'Accept':'application/json','Content-Type':'application/json'},
    body:JSON.stringify({channel:'stable',mode:'debug',edition:'2021',crateType:'bin',tests:false,code}),
    redirect:'manual',
    signal:AbortSignal.timeout(8000)
  });
  const text=await response.text();
  if(!response.ok)throw Error('HTTP '+response.status+' ('+(response.headers.get('content-type')||'unknown content type')+')');
  let data;
  try{data=JSON.parse(text);}catch{throw Error('non-JSON response ('+(response.headers.get('content-type')||'unknown content type')+')');}
  if(!data||typeof data!=='object'||typeof data.success!=='boolean')throw Error('invalid Rust Playground response');
  return json({run:{stdout:data.stdout||'',stderr:data.stderr||'',code:data.success?0:(Number(data.code)||1),signal:null}});
}

async function oneCompiler(path,d,token){
  if(path==='runtimes'){
    return json(Object.entries(ONECOMPILER_LANG).map(([language,runtime])=>({
      language,version:runtime.language,aliases:[]
    })));
  }
  const runtime=ONECOMPILER_LANG[d.language];
  if(!runtime)throw Error('language is not supported by OneCompiler');
  const response=await fetch('https://onecompiler.com/api/code/exec',{
    method:'POST',
    headers:{
      'Accept':'application/json',
      'Content-Type':'application/json',
      'Authorization':'Bearer '+token
    },
    body:JSON.stringify({properties:{
      language:runtime.language,
      files:[{name:'main.'+runtime.extension,content:d.files[0].content}],
      stdin:d.stdin||''
    }}),
    redirect:'manual',
    signal:AbortSignal.timeout(12000)
  });
  const text=await response.text();
  if(!response.ok)throw Error('HTTP '+response.status+' ('+(response.headers.get('content-type')||'unknown content type')+')');
  let data;
  try{data=JSON.parse(text);}catch{throw Error('non-JSON response ('+(response.headers.get('content-type')||'unknown content type')+')');}
  if(!data||typeof data!=='object'||!('stdout'in data||'stderr'in data||'exception'in data))throw Error('invalid OneCompiler response');
  const stderr=[data.stderr,data.exception].filter(Boolean).join('\n');
  return json({run:{stdout:data.stdout||'',stderr,code:stderr?1:0,signal:null}});
}

async function judge0(path,d,base=PUBLIC_JUDGE0,token=''){
  const headers={'Accept':'application/json'};
  if(token)headers['X-Auth-Token']=token;
  if(path==='runtimes'){
    const response=await fetch(base+'/languages',{
      headers,
      redirect:'manual',
      signal:AbortSignal.timeout(5000)
    });
    if(!response.ok)throw Error('HTTP '+response.status);
    const available=await response.json();
    if(!Array.isArray(available))throw Error('bad runtime list');
    const availableIds=new Set(available.map(runtime=>runtime?.id));
    const runtimes=Object.entries(JUDGE0_LANG)
      .filter(([,id])=>availableIds.has(id))
      .map(([language,id])=>({language,version:String(id),aliases:[]}));
    if(!runtimes.length)throw Error('no supported runtimes');
    return json(runtimes);
  }
  const id=JUDGE0_LANG[d.language];
  if(!id)return json({message:'Unsupported engine language'},400);
  const response=await fetch(base+'/submissions?base64_encoded=false',{
    method:'POST',
    headers:{...headers,'Content-Type':'application/json'},
    body:JSON.stringify({language_id:id,source_code:d.files[0].content,stdin:d.stdin||''}),
    redirect:'manual',
    signal:AbortSignal.timeout(5000)
  });
  const text=await response.text();
  if(!response.ok)throw Error('HTTP '+response.status+' ('+(response.headers.get('content-type')||'unknown content type')+')');
  let data;
  try{data=JSON.parse(text);}catch{throw Error('non-JSON response ('+(response.headers.get('content-type')||'unknown content type')+')');}
  if(!data?.token&&typeof data?.status?.id!=='number')throw Error(data?.error||data?.message||'invalid submission response');
  if(!data.token&&(data.status.id===1||data.status.id===2))throw Error('submission token missing');
  if(data.token){
    const token=data.token;
    const deadline=Date.now()+9500;
    for(let attempt=0;attempt<20&&Date.now()<deadline;attempt++){
      await new Promise(resolve=>setTimeout(resolve,500));
      const result=await fetch(base+'/submissions/'+encodeURIComponent(token)+'?base64_encoded=false',{
        headers,
        redirect:'manual',
        signal:AbortSignal.timeout(Math.min(2500,Math.max(1,deadline-Date.now())))
      });
      const resultText=await result.text();
      try{data=JSON.parse(resultText);}catch{throw Error('non-JSON engine response');}
      if(!result.ok)throw Error('HTTP '+result.status);
      if(typeof data?.status?.id!=='number')throw Error(data?.error||data?.message||'invalid submission response');
      if(data.status?.id!==1&&data.status?.id!==2)break;
    }
    if(data.status?.id===1||data.status?.id===2)throw Error('execution timed out');
  }
  return json({run:{stdout:data.stdout||'',stderr:(data.stderr||data.compile_output||''),code:typeof data.exit_code==='number'?data.exit_code:(data.status?.id===3?0:1),signal:null}});
}

async function addConfiguredRuntimes(response,env){
  const runtimes=await response.json();
  if(!Array.isArray(runtimes))throw Error('invalid runtime response');
  if(env.ONECOMPILER_TOKEN){
    for(const [language,runtime] of Object.entries(ONECOMPILER_LANG)){
      if(!runtimes.some(item=>item.language===language))runtimes.push({language,version:runtime.language,aliases:[]});
    }
  }
  if(!runtimes.some(runtime=>runtime.language==='rust'))runtimes.push({language:'rust',version:'stable',aliases:[]});
  return json(runtimes);
}

const githubApi=(path,token,init={})=>fetch('https://api.github.com'+path,{
  ...init,
  headers:{'Accept':'application/vnd.github+json','Authorization':'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28','User-Agent':'VortexCoding-Studio',...(init.headers||{})},
  signal:AbortSignal.timeout(10000)
});
const buildError=(message,status=502)=>json({message},status);
async function readLimited(request,maxBytes){
  const declared=Number(request.headers.get('content-length'));
  if(Number.isFinite(declared)&&declared>maxBytes)return null;
  const reader=request.body?.getReader();if(!reader)return '';
  const chunks=[];let length=0;
  for(;;){
    const {done,value}=await reader.read();if(done)break;
    length+=value.byteLength;
    if(length>maxBytes){await reader.cancel();return null}
    chunks.push(value);
  }
  const bytes=new Uint8Array(length);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
  return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}
function buildConfig(env){
  const token=env.BUILD_GITHUB_TOKEN,repo=env.BUILD_GITHUB_REPOSITORY,workflow=env.BUILD_GITHUB_WORKFLOW||'build-android.yml',ref=env.BUILD_GITHUB_REF||'main';
  if(!token||!repo)return{error:'خدمة بناء APK غير مهيأة بعد. يجب إعداد مستودع بناء خاص وربطه بخدمة الموقع.'};
  if(!/^[\w.-]+\/[\w.-]+$/.test(repo)||!/^[\w./-]+\.ya?ml$/.test(workflow)||!/^[\w./-]+$/.test(ref))return{error:'إعدادات خدمة بناء APK غير صالحة.'};
  return{token,repo,workflow,ref};
}
async function buildRequest(request,env,params){
  const cfg=buildConfig(env);if(cfg.error)return buildError(cfg.error,503);
  const api=`/repos/${cfg.repo}`;
  if(params.length===2&&params[0]==='build'&&params[1]==='status'&&request.method==='GET'){
    try{
      const repoResponse=await githubApi(api,cfg.token);
      if(!repoResponse.ok)return buildError('تعذر الوصول إلى مستودع البناء الخاص. تحقق من إعدادات خدمة البناء وصلاحيات المفتاح.',503);
      if((await repoResponse.json()).private!==true)return buildError('يجب أن يكون مستودع البناء خاصًا لحماية كود مشاريعك.',503);
      const workflowResponse=await githubApi(`${api}/actions/workflows/${encodeURIComponent(cfg.workflow)}`,cfg.token);
      if(!workflowResponse.ok)return buildError('ملف إعداد بناء APK غير موجود في مستودع البناء الخاص.',503);
      return json({ready:true});
    }catch(error){return buildError('فشل الاتصال بخدمة بناء APK: '+error.message,502)}
  }
  if(params.length===1&&params[0]==='build'&&request.method==='POST'){
    let raw;try{raw=await readLimited(request,50000)}catch{return buildError('بيانات المشروع يجب أن تكون نصًا صالحًا بترميز UTF-8.',400)}
    if(raw===null)return buildError('المشروع كبير جدًا لإرساله إلى خدمة البناء. قلّل حجم الكود وحاول مرة أخرى.',413);
    let data;try{data=JSON.parse(raw)}catch{return buildError('بيانات المشروع غير صالحة.',400)}
    if(!data||typeof data.name!=='string'||typeof data.applicationId!=='string'||typeof data.site!=='string'||typeof data.icon!=='string'||data.iconType!=='image/jpeg')return buildError('بيانات المشروع المطلوبة غير مكتملة.',400);
    if(data.name.length>80||data.site.length>40000||data.icon.length>64000||!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(data.applicationId))return buildError('حجم المشروع أو معرّف التطبيق غير صالح.',413);
    try{
      const repoResponse=await githubApi(api,cfg.token);
      if(!repoResponse.ok)return buildError('تعذر الوصول إلى مستودع البناء الخاص. تحقق من إعدادات خدمة البناء وصلاحيات المفتاح.',503);
      const repoInfo=await repoResponse.json();
      if(repoInfo.private!==true)return buildError('يجب أن يكون مستودع البناء خاصًا لحماية كود مشاريعك.',503);
      const id=crypto.randomUUID();
      const response=await githubApi(`${api}/actions/workflows/${encodeURIComponent(cfg.workflow)}/dispatches`,cfg.token,{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({ref:cfg.ref,inputs:{build_id:id,project_json:JSON.stringify(data)}})
      });
      if(!response.ok)return buildError('تعذر بدء البناء على GitHub Actions. تأكد من وجود workflow وصلاحية Actions للمفتاح.',502);
      return json({id});
    }catch(error){return buildError('فشل الاتصال بخدمة بناء APK: '+error.message,502)}
  }
  if(params.length===2&&params[0]==='build'&&request.method==='GET'&&/^[0-9a-f-]{36}$/i.test(params[1])){
    try{
      const runsResponse=await githubApi(`${api}/actions/workflows/${encodeURIComponent(cfg.workflow)}/runs?event=workflow_dispatch&per_page=100`,cfg.token);
      if(!runsResponse.ok)return buildError('تعذر الاستعلام عن حالة بناء APK.',502);
      const runs=(await runsResponse.json()).workflow_runs||[];
      const run=runs.find(item=>item.display_title===`APK build ${params[1]}`);
      if(!run)return json({status:'queued'});
      if(run.status!=='completed')return json({status:run.status==='queued'?'queued':'building'});
      if(run.conclusion!=='success')return json({status:'failed',message:'فشل بناء APK. افتح سجل البناء للتحقق من الخطأ.',details:run.html_url},200);
      const artifactsResponse=await githubApi(`${api}/actions/runs/${run.id}/artifacts`,cfg.token);
      if(!artifactsResponse.ok)return buildError('اكتمل البناء لكن تعذر تنزيل ملف APK.',502);
      const artifacts=(await artifactsResponse.json()).artifacts||[];
      const artifact=artifacts.find(item=>item.name===`apk-${params[1]}`&&!item.expired);
      if(!artifact)return buildError('انتهى البناء لكن ملف APK غير موجود أو انتهت صلاحيته.',502);
      const fileResponse=await githubApi(`/repos/${cfg.repo}/actions/artifacts/${artifact.id}/zip`,cfg.token);
      if(!fileResponse.ok||!fileResponse.body)return buildError('تعذر تنزيل ملف APK من خدمة البناء.',502);
      return new Response(fileResponse.body,{headers:{
        'Content-Type':'application/zip',
        'Content-Disposition':'attachment; filename="android-apk-build.zip"',
        'Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff'
      }});
    }catch(error){return buildError('فشل الاتصال بخدمة بناء APK: '+error.message,502)}
  }
  return buildError('Not found',404);
}

async function onRequest({request,env,params}){
  const path=Array.isArray(params.path)?params.path.join('/'):params.path;
  if(path==='build'||path.startsWith('build/')){
    if(!['GET','POST'].includes(request.method))return json({message:'Method not allowed'},405);
    if(env.ACCESS_KEY&&!sameKey(request.headers.get('x-access-key')||'',env.ACCESS_KEY))return json({message:'Access key required'},401);
    return buildRequest(request,env,Array.isArray(params.path)?params.path:[]);
  }
  if(!['runtimes','execute','status'].includes(path))return json({message:'Not found'},404);
  if(request.method!==(['runtimes','status'].includes(path)?'GET':'POST'))return json({message:'Method not allowed'},405);
  if(env.ACCESS_KEY&&!sameKey(request.headers.get('x-access-key')||'',env.ACCESS_KEY))return json({message:'Access key required'},401);
  if(path==='status')return json({
    commitSha:env.CF_PAGES_COMMIT_SHA||null,
    branch:env.CF_PAGES_BRANCH||null,
    providers:{
      oneCompiler:Boolean(env.ONECOMPILER_TOKEN),
      judge0Token:Boolean(env.JUDGE0_TOKEN),
      judge0CustomUrl:Boolean(env.JUDGE0_BASE_URL),
      pistonToken:Boolean(env.PISTON_TOKEN),
      pistonCustomUrl:Boolean(env.PISTON_BASE_URL),
      publicFallbacks:true
    }
  });
  const usePiston=Boolean(env.PISTON_BASE_URL);
  if(usePiston){try{if(new URL(env.PISTON_BASE_URL).protocol!=='https:')throw Error();}catch{return json({message:'Invalid PISTON_BASE_URL'},503);}}
  const judge0Base=(env.JUDGE0_BASE_URL||PUBLIC_JUDGE0).replace(/\/+$/,'');
  try{if(new URL(judge0Base).protocol!=='https:')throw Error();}catch{return json({message:'Invalid JUDGE0_BASE_URL'},503);}
  let d,body;
  if(path==='execute'){
    const raw=await request.text();if(raw.length>100000)return json({message:'Request too large'},413);
    try{d=JSON.parse(raw);}catch{return json({message:'Invalid JSON'},400);}
    if(!d||typeof d.language!=='string'||typeof d.version!=='string'||!Array.isArray(d.files)||d.files.length!==1||typeof d.files[0]?.content!=='string'||!d.files[0].content.trim()||typeof d.files[0].name!=='string'||(d.stdin!==undefined&&typeof d.stdin!=='string'))return json({message:'Invalid code request'},400);
    if(d.files[0].content.length>60000||(d.stdin||'').length>10000)return json({message:'Code or input too large'},413);
    if(!ALLOWED.has(d.language))return json({message:'Unsupported language'},400);
    body=JSON.stringify({language:d.language,version:d.version,files:[{name:d.files[0].name,content:d.files[0].content}],stdin:d.stdin||'',compile_timeout:10000,run_timeout:3000});
  }
  if(!usePiston){
    const failures=[];
    if(path==='execute'&&d.language==='rust'&&!(d.stdin||'').trim()){
      try{return await rustPlayground(d.files[0].content);}
      catch(error){failures.push('Rust Playground: '+error.message);}
    }
    if(env.ONECOMPILER_TOKEN){
      try{
        const response=await oneCompiler(path,d,env.ONECOMPILER_TOKEN);
        return path==='runtimes'?await addConfiguredRuntimes(response,env):response;
      }catch(error){failures.push('OneCompiler: '+error.message);}
    }
    try{
      const response=await wandbox(path,d);
      return path==='runtimes'?await addConfiguredRuntimes(response,env):response;
    }
    catch(error){
      failures.push('Wandbox: '+error.message);
      if(env.PISTON_TOKEN){
        try{
          const response=await piston(path,d,PUBLIC_PISTON,env.PISTON_TOKEN);
          return path==='runtimes'?await addConfiguredRuntimes(response,env):response;
        }catch(error){failures.push('Piston: '+error.message);}
      }
      try{
        const response=await judge0(path,d,judge0Base,env.JUDGE0_TOKEN||'');
        return path==='runtimes'?await addConfiguredRuntimes(response,env):response;
      }catch(error){
        failures.push('Judge0: '+error.message);
        if(path==='runtimes')return json([{language:'rust',version:'stable',aliases:[]}]);
        const setup=env.JUDGE0_TOKEN||env.ONECOMPILER_TOKEN
          ?' Check the configured execution provider URL and token in Cloudflare Pages.'
          :' Public execution services are unavailable; configure ONECOMPILER_TOKEN or JUDGE0_BASE_URL and JUDGE0_TOKEN in Cloudflare Pages.';
        return json({message:'All engines failed. '+failures.join('; ')+setup},502);
      }
    }
  }
  try{
    const headers={'Accept':'application/json'};
    if(env.PISTON_TOKEN)headers.Authorization='Bearer '+env.PISTON_TOKEN;
    if(body)headers['Content-Type']='application/json';
    const response=await fetch(env.PISTON_BASE_URL.replace(/\/+$/,'')+'/'+path,{method:request.method,headers,body,redirect:'manual',signal:AbortSignal.timeout(7000)});
    if(response.status>=300&&response.status<400)return json({message:'Engine redirected the request'},502);
    const data=await response.text();
    try{JSON.parse(data);}catch{return json({message:'Engine returned a non-JSON response'},502);}
    return new Response(data,{status:response.status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
  }catch{return json({message:'Engine connection failed or timed out'},502);}
}

export default {
  fetch(request,env){
    const {pathname}=new URL(request.url);
    if(pathname.startsWith('/api/'))return onRequest({request,env,params:{path:pathname.slice(5).split('/')}});
    return env.ASSETS.fetch(request);
  }
};
