// Local-only Chrome smoke. The real app and WebSocket talk to a mock, not a live terminal.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {once} from "node:events";
import {setTimeout as nap} from "node:timers/promises";

const url="http://127.0.0.1:18765";
async function eventually(probe,description,attempts=160) {
  for(let attempt=0;attempt<attempts;attempt++){
    const found=await probe().catch(()=>null);
    if(found) return found;
    await nap(75);
  }
  throw new Error("Timed out: " + description);
}
function launched(bin,args){
  const child=spawn(bin,args,{stdio:["ignore","ignore","inherit"]});
  child.on("error",error=>console.error(error.message));
  return child;
}
async function stop(child){
  if(!child||child.exitCode!==null||child.signalCode!==null||!child.pid) return;
  const exited=once(child,"exit");
  child.kill();
  await Promise.race([exited,nap(1500)]); 
}

const profile=await mkdtemp(join(tmpdir(),"osher-chrome-"));
let service,chrome,socket;
try{
  service=launched(process.execPath,["demo.cjs"]);
  await eventually(async()=> (await fetch(url)).ok,"mock terminal");
  chrome=launched(process.env.CHROME_BIN||"google-chrome",[
    "--headless=new","--disable-gpu","--disable-dev-shm-usage","--no-sandbox",
    "--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"
  ]);
  const port=await eventually(async()=> Number((await readFile(join(profile,"DevToolsActivePort"),"utf8")).split("\n")[0]),"Chrome debugging port",480);
  const page=await eventually(async()=> (await (await fetch("http://127.0.0.1:"+port+"/json/list")).json()).find(item=>item.type==="page"),"Chrome page");
  socket=new WebSocket(page.webSocketDebuggerUrl);
  await once(socket,"open",{signal:AbortSignal.timeout(10_000)});
  let requestId=0;
  const pending=new Map(), sheetRequests=[], mutations=[];
  function call(method,params={}){
    return new Promise((resolve,reject)=>{
      const id=++requestId;
      const timeout=setTimeout(()=>{pending.delete(id);reject(new Error("CDP timed out: "+method));},5000);
      pending.set(id,{resolve,reject,timeout});
      socket.send(JSON.stringify({id,method,params}));
    });
  }
  async function run(expression){
    const result=await call("Runtime.evaluate",{expression,returnByValue:true});
    if(result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  }
  let tabs=[{id:"@1",index:0,active:true},{id:"@2",index:1,active:false}];
  function event(message){
    const {method,params}=message;
    if(method==="Network.requestWillBeSent" && (params.type==="Stylesheet"||/\.css(?:\?|$)/.test(params.request.url))) {
      sheetRequests.push(params.request.url);
    }
    if(method==="Page.javascriptDialogOpening"){
      void call("Page.handleJavaScriptDialog",{accept:true}).catch(console.error);
    }
    if(method!=="Fetch.requestPaused") return;
    const path=new URL(params.request.url).pathname;
    const requestMethod=params.request.method;
    let responseCode=200;
    if(requestMethod==="POST"){
      mutations.push(path);
      const target=Object.entries(params.request.headers).find(([key])=>key.toLowerCase()==="x-osher-window")?.[1];
      if(path==="/workspace-tabs/new") tabs=[...tabs.map(item=>({...item,active:false})),{id:"@3",index:2,active:true}];
      else if(path==="/workspace-tabs/select") tabs=tabs.map(item=>({...item,active:item.id===target}));
      else if(path==="/workspace-tabs/close") tabs=tabs.filter(item=>item.id!==target);
      else responseCode=404;
    }
    void call("Fetch.fulfillRequest",{
      requestId:params.requestId,responseCode,
      responseHeaders:[{name:"Content-Type",value:"application/json"},{name:"Cache-Control",value:"no-store"}],
      body:Buffer.from(JSON.stringify({tabs,atLimit:false})).toString("base64")
    }).catch(console.error);
  }
  socket.addEventListener("message",entry=>{
    const message=JSON.parse(entry.data);
    if(!message.id){event(message);return;}
    const p=pending.get(message.id);
    if(!p) return;
    pending.delete(message.id);
    clearTimeout(p.timeout);
    if(message.error) p.reject(new Error(message.error.message));
    else p.resolve(message.result||{});
  });
  await call("Page.enable");
  await call("Network.enable");
  await call("Network.setBlockedURLs",{urls:["*://*/terminal.css*","*://*/vendor/xterm.css*"]});
  await call("Fetch.enable",{patterns:[{urlPattern:url+"/workspace-tabs*"}]});
  await call("Emulation.setDeviceMetricsOverride",{width:390,height:844,screenWidth:390,screenHeight:844,deviceScaleFactor:3,mobile:true});
  await call("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:1});
  await call("Page.navigate",{url});
  await eventually(()=>run("document.querySelector('#state')?.textContent==='Live' && document.querySelectorAll('#workspace-tabs .workspace-tab').length===2"),"styled live terminal with two workspace tabs");
  const layout=await run(`(()=>{
    const rect=s=>document.querySelector(s).getBoundingClientRect().toJSON();
    const style=(s,p)=>getComputedStyle(document.querySelector(s),p);
    return {
      coarse:matchMedia('(pointer:coarse)').matches,width:innerWidth,
      documentWidth:document.documentElement.scrollWidth,
      display:style('main').display, rail:style('.tools').display,
      keyVisibility:style('#keys').display,screenWidth:rect('#screen').width,screenHeight:rect('#screen').height,
      helperPosition:style('.xterm-helper-textarea').position,helperOpacity:style('.xterm-helper-textarea').opacity,
      xtermWidth:rect('.xterm-screen').width,dots:rect('.traffic-lights'),bar:rect('.terminal-window-bar'),
      pill:style('#workspace-tabs .workspace-tab','::before').height,
      close:rect('[data-workspace-close]'),add:rect('[data-workspace-add]'),
      search:style('#query').backgroundColor,settings:rect('#settings-button svg'),
      menuStroke:style('#settings-button svg').strokeWidth
    };
  })()`);
  assert.equal(layout.width,390);
  assert.equal(layout.coarse,true);
  assert(layout.documentWidth<=390);
  assert.equal(layout.display,"grid");
  assert.equal(layout.rail,"flex");
  assert.equal(layout.keyVisibility,"none");
  assert(layout.screenWidth>=330 && layout.screenHeight>300 && layout.xtermWidth>250);
  assert.equal(layout.helperPosition,"absolute");
  assert.equal(layout.helperOpacity,"0");
  assert(layout.bar.height<=44 && layout.bar.height>=43);
  assert.equal(layout.pill,"28px");
  assert(layout.dots.width>0 && layout.dots.top>=layout.bar.top && layout.dots.bottom<=layout.bar.bottom);
  assert(layout.close.width>=44 && layout.close.height>=44 && layout.add.width>=44 && layout.add.height>=44);
  assert.equal(layout.search,"rgba(0, 0, 0, 0)");
  assert(layout.settings.width>=19 && layout.settings.width<=21);
  assert.equal(layout.menuStroke,"1.8px");

  async function tapAt(point){
    await call("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[point]});
    await call("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  }
  async function tap(selector){
    const point=await run(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});el.scrollIntoView({block:"nearest",inline:"nearest"});const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    return tapAt(point);
  }
  const waitForDrawer = () => eventually(()=>run(`(() => {
    const box=document.getElementById('settings-dialog');
    const r=box.getBoundingClientRect();
    return box.open && Math.abs(r.right-innerWidth)<1 && r.left>0 && r.top===0 && Math.abs(r.height-innerHeight)<1;
  })()`),"right-side drawer spans viewport height within bounds");
  const drawerClosed = () => eventually(()=>run(`!document.getElementById('settings-dialog').open &&
    document.activeElement.id==='settings-button' &&
    document.getElementById('settings-button').getAttribute('aria-expanded')==='false'`),"drawer closed and hamburger focus restored");
  const menuLayout = () => run(`(() => {
    const tools = document.querySelector('.tools');
    const menu = document.querySelector('#settings-button');
    const masthead=document.querySelector(".bar").getBoundingClientRect();
    const clock=document.querySelector(".connection-summary").getBoundingClientRect();
    const outer = tools.getBoundingClientRect(), rect = menu.getBoundingClientRect();
    return {
      iconsFit: [...tools.querySelectorAll('button,#query')].every(el => {
        const r = el.getBoundingClientRect();
        return r.left >= outer.left && r.right <= outer.right && r.top >= outer.top && r.bottom <= outer.bottom;
      }),
      trailing: !!menu.closest(".bar") && !tools.contains(menu) && masthead.right-rect.right<25 && rect.left>=clock.right && rect.width>=44 && rect.height>=44,
      noOverflow: document.documentElement.scrollWidth <= innerWidth,
      noZoomButtons: !tools.querySelector("#up,#down"),
      lastButton: [...document.querySelectorAll('.bar button')].at(-1) === menu,
      symbol: menu.querySelector('path').getAttribute('d')
    };
  })()`);
  for (const [width,height,mobile] of [[320,660,true],[390,844,true],[844,390,true],[1280,900,false]]) {
    await call("Emulation.setDeviceMetricsOverride",{width,height,screenWidth:width,screenHeight:height,deviceScaleFactor:mobile?2:1,mobile});
    const current = await menuLayout();
    assert(current.iconsFit && current.trailing && current.noOverflow && current.noZoomButtons && current.lastButton, JSON.stringify({width,...current}));
    assert.match(current.symbol,/^M3 6h18M3 12h18M3 18h18$/);
    await tap("#settings-button");
    await waitForDrawer();
    assert.equal(await run("document.querySelectorAll('#settings-dialog details[open]').length"),0);
    await tap("#settings-close");
    await drawerClosed();
  }
  await call("Emulation.setDeviceMetricsOverride",{width:390,height:844,screenWidth:390,screenHeight:844,deviceScaleFactor:3,mobile:true});
  await tap("#settings-button");
  await waitForDrawer();
  assert.deepEqual(await run(`(() => ({active:document.activeElement.id, open:document.querySelectorAll('#settings-dialog details[open]').length, expanded:document.querySelector('#settings-button').getAttribute('aria-expanded')}))()`),
    {active:"settings-heading",open:0,expanded:"true"});
  await tap("#settings-dialog details:first-of-type summary");
  assert.equal(await run("document.querySelector('#settings-dialog details:first-of-type').open"),true);
  assert.notEqual(await run("document.activeElement.id"),"setting-face");
  await run(`(() => {
    const size = document.getElementById('setting-size');
    size.value='18';size.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  assert.equal(await run("document.getElementById('setting-size-label').value"),"18 px");
  await tap("#settings-dialog details:nth-of-type(2) summary");
  assert.equal(await run("document.querySelectorAll('#settings-dialog details[open]').length"),1);
  await run(`(() => {
    const spacing = document.getElementById('setting-spacing');
    spacing.value='1.5';spacing.dispatchEvent(new Event('change',{bubbles:true}));
    const cursor=document.getElementById('setting-cursor');
    cursor.value='bar';cursor.dispatchEvent(new Event('change',{bubbles:true}));
    const scrollback=document.getElementById('setting-scrollback');
    scrollback.value='3000';scrollback.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await tap("#settings-dialog details:nth-of-type(3) summary");
  await run(`(() => {
    const language = document.getElementById('setting-language');
    language.value='he';language.dispatchEvent(new Event('change',{bubbles:true}));
    const speed=document.getElementById('setting-repeat-speed');
    speed.value='fast';speed.dispatchEvent(new Event('change',{bubbles:true}));
    document.getElementById('setting-repeat').click();
  })()`);
  assert.equal(await run("document.getElementById('keys').dataset.language"),"he");
  assert.equal(await run("JSON.parse(localStorage.getItem('osher-terminal-appearance-v1')).repeatBackspace"),false);
  assert.equal(await run(`(()=>{const r=document.querySelector('#settings-dialog button[value=done]').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.height>=44;})()`),true,"Done remains reachable when expanded settings overflow");
  await tap("#settings-dialog button[value=done]");
  await drawerClosed();
  await call("Page.reload");
  await eventually(()=>run("document.querySelector('#state')?.textContent==='Live' && document.getElementById('keys').dataset.language==='he'"),"language persists after reload");
  await tap("#settings-button");
  assert.deepEqual(await run(`(() => ({
    open:document.querySelectorAll('#settings-dialog details[open]').length,
    lineSpacing:document.getElementById('setting-spacing').value,
    repeat:document.getElementById('setting-repeat').checked,
    speed:document.getElementById('setting-repeat-speed').value,
    speedDisabled:document.getElementById('setting-repeat-speed').disabled,
    cursor:document.getElementById('setting-cursor').value,
    scrollback:document.getElementById('setting-scrollback').value
  }))()`),{open:0,lineSpacing:"1.5",repeat:false,speed:"fast",speedDisabled:true,cursor:"bar",scrollback:"3000"});
  await waitForDrawer();
  await tapAt({x:8,y:100});
  await drawerClosed();
  await tap("#settings-button");
  await waitForDrawer();
  for (let n=0;n<8;n++) {
    for (const type of ["keyDown","keyUp"]) await call("Input.dispatchKeyEvent",{type,key:"Tab",code:"Tab",windowsVirtualKeyCode:9});
    assert.equal(await run("document.activeElement===document.body || document.getElementById('settings-dialog').contains(document.activeElement)"),true);
  }
  await call("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await drawerClosed();
  await tap("#settings-button");
  await waitForDrawer();
  await tap("#settings-reset");
  assert.equal(await run("document.getElementById('setting-repeat-speed').value"),"standard");
  assert.equal(await run("document.getElementById('keys').dataset.language"),"en");
  await tap("#settings-dialog button[value=done]");
  await tap("[data-workspace-add]");
  await eventually(()=>run("document.querySelector('[data-workspace-id=\"@3\"][aria-pressed=\"true\"]')!==null"),"new tab selected");
  await tap('[data-workspace-id="@1"]:not([data-workspace-close])');
  await eventually(()=>run("document.querySelector('[data-workspace-id=\"@1\"][aria-pressed=\"true\"]')!==null"),"existing tab selected");
  await tap('[data-workspace-id="@3"][data-workspace-close]');
  await eventually(()=>run("document.querySelectorAll('#workspace-tabs .workspace-tab').length===2"),"third tab closed after confirmation");
  assert.deepEqual(mutations,["/workspace-tabs/new","/workspace-tabs/select","/workspace-tabs/close"]);
  const readShell = () => run(`(() => {
    const bg = selector => getComputedStyle(document.querySelector(selector)).backgroundColor;
    const search = document.getElementById("query");
    return {
      canvas: bg("html"), body: bg("body"), masthead: bg(".bar"),
      brand: [".bar .wordmark",".bar .brand-sub",".bar .wordmark span"].map(selector => getComputedStyle(document.querySelector(selector)).color),
      scheme: getComputedStyle(document.documentElement).colorScheme,
      chrome: document.querySelector('meta[name="theme-color"]').content,
      screen: bg("#screen"),
      buttonRadii: [...document.querySelectorAll(".tools button")].map(button => getComputedStyle(button).borderTopLeftRadius),
      field: getComputedStyle(search).backgroundColor,
      placeholder: getComputedStyle(search,"::placeholder").color,
      focus: getComputedStyle(search).outlineStyle
    };
  })()`);
  assert.equal(await run("document.getElementById('setting-theme').value"),"system");
  await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-color-scheme",value:"dark"}]});
  await eventually(()=>run("document.documentElement.dataset.theme==='dark'"),"default system dark");
  await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-color-scheme",value:"light"}]});
  await eventually(()=>run("document.documentElement.dataset.theme==='light'"),"default system light");
  const light = await readShell();
  assert.equal(light.canvas,"rgb(255, 255, 255)");
  assert.equal(light.body,light.canvas);
  assert.equal(light.masthead,light.canvas);
  assert.equal(light.chrome,"#ffffff");
  assert(light.buttonRadii.length>=4 && light.buttonRadii.every(radius=>/^[678]px$/.test(radius)));
  assert.deepEqual(light.brand,["rgb(21, 24, 32)","rgb(21, 24, 32)","rgb(36, 73, 232)"]);
  const choose = async theme => {
    await run(`(() => {const s=document.getElementById("setting-theme");s.value=${JSON.stringify(theme)};s.dispatchEvent(new Event("change",{bubbles:true}));})()`);
  };
  await choose("dark");
  await run("document.getElementById('query').focus()");
  assert.equal(await run("document.getElementById('setting-theme').value"),"dark");
  const dark = await readShell();
  assert.deepEqual(dark.buttonRadii,light.buttonRadii);
  assert.deepEqual(dark,{
    canvas:"rgb(17, 24, 39)",body:"rgb(17, 24, 39)",masthead:"rgb(17, 24, 39)",brand:["rgb(237, 241, 250)","rgb(237, 241, 250)","rgb(165, 184, 255)"],scheme:"dark",chrome:"#111827",screen:"rgb(23, 32, 50)",
    buttonRadii:light.buttonRadii,field:"rgba(0, 0, 0, 0)",placeholder:"rgb(185, 197, 220)",focus:"solid"
  });
  const luminance = rgb => rgb.map(value => {
    const v=value/255; return v<=0.04045 ? v/12.92 : ((v+0.055)/1.055)**2.4;
  }).reduce((sum,value,i)=>sum+value*[.2126,.7152,.0722][i],0);
  const contrast=(luminance(dark.placeholder.match(/\d+/g).map(Number))+.05)/(luminance([28,38,56])+.05);
  assert(contrast>=4.5);
  const rgb = color => color.match(/\d+/g).map(Number);
  const contrastRatio = (a,b) => (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  for (const shell of [light,dark]) {
    const ratios = shell.brand.map(ink => contrastRatio(luminance(rgb(ink)),luminance(rgb(shell.masthead))));
    assert(ratios.every(value=>value>=4.5));
    console.log(shell.scheme+" masthead: SO, OSHER.CC, accent dot contrast ratios",ratios.map(n=>n.toFixed(2)).join(", "));
  }
  console.log("Dark shell and browser theme hint match; search placeholder contrast ≥",contrast.toFixed(2)+":1");
  await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await tap("#settings-button");
  await waitForDrawer();
  assert.deepEqual(await run(`(() => {
    const style=getComputedStyle(document.getElementById('settings-dialog'));
    return [style.color,style.animationName,style.colorScheme];
  })()`),["rgb(237, 241, 250)","none","dark"]);
  await tap("#settings-close");
  await drawerClosed();
  await choose("light");
  await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-color-scheme",value:"dark"}]});
  assert.equal((await readShell()).chrome,"#ffffff");
  // Exercise the new operator tools through the same real UI and mock socket.
  await tap("#settings-button");
  await waitForDrawer();
  const details = await run(`(()=>{
    const d=document.querySelector('#settings-dialog details:nth-of-type(4)');
    d.open=true;
    const c=document.getElementById('setting-contrast');c.value='7';c.dispatchEvent(new Event('change',{bubbles:true}));
    document.getElementById('setting-reader').click();
    const saved=JSON.parse(localStorage.getItem('osher-terminal-appearance-v1'));
    return {contrast:saved.contrast,reader:saved.screenReader,diagnostics:document.getElementById('diagnostics-value').value};
  })()`);
  assert.equal(details.contrast,7);assert.equal(details.reader,true);
  assert.match(details.diagnostics,/Osher Terminal \| local diagnostics/);
  assert.match(details.diagnostics,/Geometry: \d+ × \d+/);
  assert(!/token|username|http|Mock session/.test(details.diagnostics));
  const label = await run(`(()=>{
    const field=document.getElementById("workspace-label");
    field.value='Local demo';document.getElementById("workspace-label-apply").click();
    const changed=document.querySelector('[data-workspace-id][aria-current="true"]').textContent;
    document.getElementById("workspace-label-reset").click();
    return {changed,restored:document.querySelector('[data-workspace-id][aria-current="true"]').textContent};
  })()`);
  assert.equal(label.changed,"Local demo");assert.match(label.restored,/Tab/);
  const quick = await run(`(()=>{
    document.querySelector('#settings-dialog details:nth-of-type(3)').open=true;
    const box=document.querySelector('input[data-quick-preference="escape"]');box.click();
    const hidden=document.querySelector('#keys .mobile-quick-row [data-quick-key="escape"]')===null;
    document.querySelector('button[data-quick-preference="tab"][data-quick-action="1"]').click();
    const order=[...document.querySelectorAll('#keys .mobile-quick-row button')].map(b=>b.dataset.quickKey);
    document.querySelector('button[data-quick-preference="tab"][data-quick-action="-1"]').click();
    document.querySelector('input[data-quick-preference="escape"]').click();
    return {hidden,order};
  })()`);
  assert.equal(quick.hidden,true);assert.deepEqual(quick.order,["interrupt","tab","clear-screen","delete"]);
  assert.deepEqual(mutations,["/workspace-tabs/new","/workspace-tabs/select","/workspace-tabs/close"],"local labels must never mutate server tabs");
  await run(`(()=>{ document.getElementById('setting-reader').click();
    const c=document.getElementById('setting-contrast');c.value='1';c.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await tap("#settings-close");await drawerClosed();
  await tap("#keyboard-toggle");
  assert.equal(await run("document.querySelectorAll('#keys .mobile-navigation .key-row:nth-child(2) button').length"),5);
  assert.equal(await run("document.documentElement.scrollWidth<=innerWidth"),true);
  await call("Emulation.setDeviceMetricsOverride",{width:844,height:390,screenWidth:844,screenHeight:390,deviceScaleFactor:2,mobile:true});
  await eventually(()=>run("matchMedia('(orientation:landscape)').matches && innerWidth===844"),"compact landscape");
  const compact=await run(`(()=>{
    const keys=document.getElementById("keys"),screen=document.getElementById("screen");
    return {keys:keys.getBoundingClientRect().height,screen:screen.getBoundingClientRect().height,width:document.documentElement.scrollWidth};
  })()`);
  assert(compact.keys<=165&&compact.screen>=72&&compact.width<=844,JSON.stringify(compact));
  await call("Emulation.setDeviceMetricsOverride",{width:390,height:844,screenWidth:390,screenHeight:844,deviceScaleFactor:3,mobile:true});
  await tap("#keyboard-toggle");
  await tap("#copy-button");
  await eventually(()=>run("document.getElementById('copy-dialog').open"),"local copy review");
  const redaction=await run(`(()=>{
    const value=document.getElementById("copy-value");value.value="hello API_KEY=SYNTHETIC";
    value.dispatchEvent(new Event("input",{bubbles:true}));value.setSelectionRange(0,0);
    document.getElementById("copy-redact").click();const masked=value.value;
    document.getElementById("copy-redact-undo").click();return {masked,restored:value.value};
  })()`);
  assert.deepEqual(redaction,{masked:"hello API_KEY=[REDACTED]",restored:"hello API_KEY=SYNTHETIC"});
  await tap("#copy-close");
  const paste = await run(`(()=>{
    const screen=document.getElementById('screen');
    const ev=new Event('paste',{bubbles:true,cancelable:true});
    Object.defineProperty(ev,'clipboardData',{value:{getData:()=> 'שלום'}});
    screen.dispatchEvent(ev);
    return {prevented:ev.defaultPrevented,open:document.getElementById('paste-dialog').open,
      value:document.getElementById('paste-value').value,count:document.getElementById('paste-count').textContent};
  })()`);
  assert.deepEqual({...paste,count:undefined},{prevented:true,open:true,value:"שלום",count:undefined});
  assert.match(paste.count,/8 UTF-8 bytes/);
  await tap("#paste-clear");
  assert.equal(await run("document.getElementById('paste-insert').disabled"),true);
  await tap("#paste-cancel");
  const actualSearch=await run(`(()=>{
    const q=document.getElementById('query');q.value='Mock session';
    q.dispatchEvent(new Event('input',{bubbles:true}));
    document.getElementById('find').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    return {panel:!document.getElementById('search-panel').hidden,
      status:document.getElementById('search-match').textContent,valid:q.getAttribute('aria-invalid')};
  })()`);
  assert.equal(actualSearch.panel,true);assert.equal(actualSearch.valid,"false");
  assert.match(actualSearch.status,/Match found|1 \/ 1/);
  await run("document.getElementById('search-prev').focus()");
  await call("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await call("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  assert.equal(await run("document.getElementById('search-panel').hidden"),true);
  assert.equal(await run("document.activeElement.id"),"query");
  console.log("Operator tools UI: diagnostic allowlist, accessibility preferences, quick keys, native paste and advanced search passed.");
  assert.deepEqual(sheetRequests,[]);
  console.log("390px touch view with CSS routes blocked: row",layout.bar.height+"px, pill",layout.pill,
    "close/add",layout.close.width+"×"+layout.close.height,layout.add.width+"×"+layout.add.height,
    "screen",layout.screenWidth+"×"+layout.screenHeight+"; create/select/confirmed-close worked.");
} finally {
  socket?.close();
  await Promise.all([stop(chrome),stop(service)]);
  await rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:100});
}
