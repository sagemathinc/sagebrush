// ci: web-runner order=410 chrome
// A real Include Python board export: ordinary cells keep the renderer lazy,
// and a subsequent Plotly figure renders from the file with the network off.
// Create the caller-owned --out directory first; without --out, temporary evidence is removed.
import {readFileSync,writeFileSync,mkdtempSync,rmSync,statSync} from "node:fs";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
import {serveBuilt} from "./plotly/serve.mjs";
import {browser,sleep} from "./plotly/browser.mjs";
const web=new URL(".",import.meta.url).pathname;
const at=process.argv.indexOf("--out");
// Explicit evidence directories belong to the caller and must already exist.
if(at>=0&&(!process.argv[at+1]||!statSync(resolve(process.argv[at+1]),{throwIfNoEntry:false})?.isDirectory()))throw new Error("--out must name an existing caller-owned directory; create it before running this test");
const out=at<0?mkdtempSync(join(tmpdir(),"sb-plotly-board-evidence-")):resolve(process.argv[at+1]);
const checks=[],failures=[],check=(ok,name,detail)=>{checks.push({ok:!!ok,name,detail});console.log(`${ok?"ok":"FAIL"} ${name}`);if(!ok)failures.push(name);};
let server,b,own,online;
try{
 own=mkdtempSync(join(tmpdir(),"sb-plotly-board-"));
 server=await serveBuilt(join(web,"dist"));
 b=await browser();await b.send("Page.navigate",{url:server.url+"board/?runner=0&gate=0"});
 await b.until("!!window.sagebrush?.board?.load",120000);
 const doc={format:"sagebrush-board",version:1,mode:"python",nodes:[{id:"plot",code:"2+3"}]};
 await b.eval(`sagebrush.board.load(${JSON.stringify(doc)}).then(()=>true)`,120000);
 await b.until('sagebrush.board.outputs().then(os=>os.length===1&&os[0].state===""&&os[0].output.trim()==="5")',120000);
 check(!server.requests.some(r=>/\/sagebrush-plotly\.js$/.test(r.path)),"ordinary online board executes without fetching Plotly");
 const html=await b.eval("sagebrush.board.exportHtml({python:true})",180000);
 const parts=[...html.matchAll(/<script type="application\/octet-stream" data-sb-engine="([^"]+)">/g)].map(m=>m[1]);
 check(parts.filter(n=>n==="sagebrush-plotly.js").length===1,"explicit Include Python export carries exactly one lazy Plotly entry");
 const file=join(own,"with-python.html");writeFileSync(file,html);
 // (the exported file in a browser of its own: the online board's page, workers and service worker, and whatever they
 // might still send, are gone with the first one, so every request from here on is the exported board's)
 online=b;b=null;await online.close();
 b=await browser();
 await b.send("Network.emulateNetworkConditions",{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
 const before=b.events.length;await b.send("Page.navigate",{url:pathToFileURL(file).href});
 await b.until("!!window.sagebrush?.board?.outputs",60000);
 await b.until('sagebrush.board.outputs().then(os=>os.length===1&&os[0].state===""&&os[0].output.trim()==="5")',120000);
 check(await b.eval("!globalThis.Plotly"),"ordinary offline file cell does not initialize Plotly");
 const code='import plotly.express as px\nf=px.line_3d(x=[0,1],y=[0,1],z=[0,1])\nf.data[0].x=[3,4]\nf.show()';
 await b.eval(`sagebrush.board.edit(d=>{d.nodes[0].code=${JSON.stringify(code)};}).then(()=>true)`,120000);
 await b.until('sagebrush.board.outputs().then(os=>os.length===1&&os[0].state==="")',120000);
 await b.until('!!document.querySelector("sb-plotly-output")',30000);
 await b.eval('Promise.all([...document.querySelectorAll("sb-plotly-output")].map(e=>e.ready)).then(()=>true)',120000);
 await b.eval('Plotly.relayout(document.querySelector(".sb-plotly-live"),{"scene.camera.eye":{x:1.8,y:0.6,z:0.4}}).then(()=>true)',120000);
 await b.eval('Promise.all([...document.querySelectorAll("sb-plotly-output")].map(e=>e.prepareImage())).then(()=>true)',120000);
 const rendered=await b.eval('(async()=>{const e=document.querySelector("sb-plotly-output"),p=e.querySelector(".sb-plotly-live"),i=e.querySelector(".sb-plotly-static");await i.decode();const c=document.createElement("canvas");c.width=i.naturalWidth;c.height=i.naturalHeight;const x=c.getContext("2d");x.drawImage(i,0,0);const a=x.getImageData(0,0,c.width,c.height).data;let colored=0;for(let k=0;k<a.length;k+=4)if(Math.max(a[k],a[k+1],a[k+2])-Math.min(a[k],a[k+1],a[k+2])>40)colored++;return {error:e.dataset.error??null,module:p._fullData[0]._module.name,x:Array.from(p.data[0].x),colored,png:i.src};})()');
 check(!rendered.error&&rendered.module==="scatter3d"&&rendered.colored>10&&rendered.x.join() === "3,4","offline exported board renders edited coordinates as actual colored Plotly pixels",{...rendered,png:!!rendered.png});
 writeFileSync(join(out,"offline-board.png"),Buffer.from(rendered.png.split(",")[1],"base64"));
 await sleep(1000);
 const httpRequests=(from)=>b.events.slice(from).filter(e=>e.method==="Network.requestWillBeSent"&&/^https?:/.test(e.params.request.url)).map(e=>({url:e.params.request.url,documentURL:e.params.documentURL,type:e.params.type,target:e.target_kind}));
 const outgoing=httpRequests(before);
 check(outgoing.length===0,"offline exported board makes no HTTP or CDN request",outgoing);
 const entry=readFileSync(join(web,"dist/sagebrush-plotly.js"));
 check(entry.length>0&&html.includes('data-sb-engine="sagebrush-plotly.js"'),"renderer comes from the explicit exported artifact");
 const retained=await b.eval('(async()=>{const e=document.querySelector("sb-plotly-output");return (await import(await e.rendererUrl())).licenses;})()');
 const expected={plotly:readFileSync(join(web,"vendor/plotly/LICENSE"),"utf8"),dependencies:readFileSync(join(web,"vendor/plotly/THIRD-PARTY-NOTICES.txt"),"utf8")};
 const hashes=Object.fromEntries(Object.entries(expected).map(([k,v])=>[k,{bytes:Buffer.byteLength(v),sha256:createHash("sha256").update(v).digest("hex")}]));
 check(retained?.plotly===expected.plotly&&retained?.dependencies===expected.dependencies,"offline standalone renderer retains both exact unchanged license texts",hashes);
 // (and the accounting sees one when there is one: an HTTP frame, whose documentURL is its destination, and a
 // fetch, from an empty page: the exported page's own policy allows neither)
 await b.send("Page.navigate",{url:"about:blank"});await b.until('location.href==="about:blank"',10000);
 const probe=b.events.length;
 await b.eval('(()=>{const f=document.createElement("iframe");f.src="http://127.0.0.1:9/frame";document.body.append(f);return fetch("http://127.0.0.1:9/x").catch(()=>0).then(()=>true);})()');
 // (waits on the events themselves, not a time: both requests are announced before they fail offline)
 const want=["http://127.0.0.1:9/frame","http://127.0.0.1:9/x"],until=Date.now()+30000;
 while(Date.now()<until&&!want.every(u=>httpRequests(probe).some(r=>r.url===u)))await sleep(50);
 const seen=httpRequests(probe).map(r=>r.url);
 check(seen.includes("http://127.0.0.1:9/frame")&&seen.includes("http://127.0.0.1:9/x"),"the request check sees an HTTP frame navigation and a fetch a page makes",seen);
}catch(e){check(false,"standalone board campaign completed",e?.stack??String(e));}
finally{
 try{
  try{await b?.close();}finally{await server?.close();}
  writeFileSync(join(out,"results.json"),JSON.stringify({evidence_kind:"canonical-local-recipe",checks,failures,browser:b?.version,requests:server?.requests??[],cdp_events:b?.events??[],cdp_events_online:online?.events??[]},null,2)+"\n");
 }finally{
  try{if(own)rmSync(own,{recursive:true,force:true});}finally{if(at<0)rmSync(out,{recursive:true,force:true});}
 }
}
if(failures.length)process.exitCode=1;
