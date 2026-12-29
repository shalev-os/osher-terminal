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
  let tabs=[{id:"@1",index:0,active:true},{id:"@2",index:1,active:false}],workspaceStatus=200,workspaceReads=0,dataFrames=0,holdMutations=false;
  function event(message){
    const {method,params}=message;
    if(method==="Network.requestWillBeSent" && (params.type==="Stylesheet"||/\.css(?:\?|$)/.test(params.request.url))) {
      sheetRequests.push(params.request.url);
    }
    if(method==="Network.webSocketFrameSent" && params.response.opcode===2){
      if(Buffer.from(params.response.payloadData,"base64")[0]===48)dataFrames++;
    }
    if(method==="Page.javascriptDialogOpening"){
      void call("Page.handleJavaScriptDialog",{accept:true}).catch(console.error);
    }
    if(method!=="Fetch.requestPaused") return;
    const path=new URL(params.request.url).pathname;
    const requestMethod=params.request.method;
    let responseCode=requestMethod==="GET"?workspaceStatus:200;
    if(requestMethod==="GET")workspaceReads++;
    if(requestMethod==="POST"){
      mutations.push(path);
      const target=Object.entries(params.request.headers).find(([key])=>key.toLowerCase()==="x-osher-window")?.[1];
      if(path==="/workspace-tabs/new") tabs=[...tabs.map(item=>({...item,active:false})),{id:"@3",index:2,active:true}];
      else if(path==="/workspace-tabs/select") tabs=tabs.map(item=>({...item,active:item.id===target}));
      else if(path==="/workspace-tabs/close") tabs=tabs.filter(item=>item.id!==target);
      else responseCode=404;
    }
    const response={
      requestId:params.requestId,responseCode,
      responseHeaders:[{name:"Content-Type",value:"application/json"},{name:"Cache-Control",value:"no-store"}],
      body:Buffer.from(JSON.stringify({tabs,atLimit:false})).toString("base64")
    };
    const fulfill=()=>void call("Fetch.fulfillRequest",response).catch(console.error);
    if(requestMethod==="POST"&&holdMutations)setTimeout(fulfill,650);else fulfill();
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
  assert.equal(await run("document.getElementById('find').hidden && document.getElementById('search-toggle').getAttribute('aria-expanded')==='false'"),true,"search starts collapsed");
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
      iconsFit: [...tools.querySelectorAll('button,#query')].filter(el=>el.getBoundingClientRect().width>0).every(el => {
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
  await tap("#settings-dialog button[value=done]");await drawerClosed();
  const inputFixture=async()=> {
    await run("document.querySelector('.xterm-helper-textarea').focus()");
    await call("Input.dispatchKeyEvent",{type:"keyDown",key:"x",code:"KeyX",text:"x",unmodifiedText:"x",windowsVirtualKeyCode:88});
    await call("Input.dispatchKeyEvent",{type:"keyUp",key:"x",code:"KeyX",windowsVirtualKeyCode:88});
  };
  await tap("#keyboard-toggle");
  const freshKey=()=>run("(()=>{const key=[...document.querySelectorAll('#keys .mobile-letters button')].find(b=>b.textContent==='x');if(!key||key.disabled)return false;key.click();return true;})()");
  const beforeFresh=dataFrames;assert.equal(await freshKey(),true);
  await eventually(async()=>dataFrames===beforeFresh+1,"fresh verified workspace emits one mock data frame");
  holdMutations=true;
  const pendingInputBlocked=async(label)=>{
    await eventually(()=>run("document.getElementById('state').textContent==='Tab unverified' && document.getElementById('state').dataset.inputReady==='false'"),label+" pauses raw input");
    const before=dataFrames;assert.equal(await freshKey(),false,label+" disables on-screen input");await inputFixture();await nap(100);
    assert.equal(dataFrames,before,label+" does not send or queue data frames");
  };
  await tap("[data-workspace-add]");
  await pendingInputBlocked("New workspace");
  await eventually(()=>run("document.querySelector('[data-workspace-id=\"@3\"][aria-pressed=\"true\"]')!==null"),"new tab selected");
  await tap('[data-workspace-id="@1"]:not([data-workspace-close])');
  await pendingInputBlocked("Switch workspace");
  await eventually(()=>run("document.querySelector('[data-workspace-id=\"@1\"][aria-pressed=\"true\"]')!==null"),"existing tab selected");
  await tap('[data-workspace-id="@3"][data-workspace-close]');
  await pendingInputBlocked("Close workspace");
  await eventually(()=>run("document.querySelectorAll('#workspace-tabs .workspace-tab').length===2"),"third tab closed after confirmation");
  assert.deepEqual(mutations,["/workspace-tabs/new","/workspace-tabs/select","/workspace-tabs/close"]);
  holdMutations=false;assert.equal(dataFrames,beforeFresh+1,"no previously blocked input is replayed");
  await tap("#keyboard-toggle");
  // Auth denial must stop polling, not broaden or bypass authorization.
  workspaceStatus=503;
  await eventually(()=>run("document.querySelector('#workspace-tabs').dataset.fresh==='false' && !document.querySelector('[data-workspace-refresh]').hidden"),"read-only refresh after workspace failure");
  assert.equal(await run("document.querySelector('[data-workspace-add]').getAttribute('aria-disabled')"),"true");
  await pendingInputBlocked("Stale workspace");
  workspaceStatus=200;
  await tap("[data-workspace-refresh]");
  await eventually(()=>run("document.querySelector('#workspace-tabs').dataset.fresh==='true' && document.querySelector('[data-workspace-refresh]').hidden"),"manual read-only refresh recovery");
  workspaceStatus=404;
  await eventually(()=>run("document.querySelector('#workspace-tabs').dataset.fresh==='false' && !document.querySelector('[data-workspace-refresh]').hidden"),"known workspace endpoint disappearance remains stale");
  assert.equal(await run("document.getElementById('workspace-tabs').hidden"),false);
  await pendingInputBlocked("Verified endpoint disappears");
  workspaceStatus=200;await tap("[data-workspace-refresh]");
  await eventually(()=>run("document.getElementById('state').textContent==='Live' && document.getElementById('state').dataset.inputReady==='true'"),"known endpoint refresh restores input");
  workspaceStatus=403;
  await eventually(()=>run("document.querySelector('[data-workspace-status]').textContent.includes('access denied') && document.querySelector('[data-workspace-refresh]').hidden"),"auth denied state");
  await pendingInputBlocked("Access denied");
  const readsAtDenial=workspaceReads;
  await nap(5100);
  assert.equal(workspaceReads,readsAtDenial,"authorization failure stops polling");
  workspaceStatus=200;
  await tap("#reconnect");
  await eventually(()=>run("document.querySelector('#state').textContent==='Live' && document.querySelector('#workspace-tabs').dataset.fresh==='true'"),"explicit reconnect refreshes authorization");
  assert.deepEqual(mutations,["/workspace-tabs/new","/workspace-tabs/select","/workspace-tabs/close"],"GET-only recovery never changes a workspace");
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
  await tap("#search-toggle");
  assert.equal(await run("!document.getElementById('find').hidden && document.activeElement.id==='query'"),true,"touch search reveals and focuses field");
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
    return {contrast:saved.contrast,reader:saved.screenReader};
  })()`);
  assert.equal(details.contrast,7);assert.equal(details.reader,true);
  assert.equal(await run("document.getElementById('diagnostics-value').value"),"","diagnostics are not prepared on basic settings open");
  await tap("#settings-advanced > summary");
  await tap("#settings-diagnostics > summary");
  await eventually(()=>run("document.getElementById('diagnostics-value').value.length>0"),"diagnostics prepared only when disclosed");
  details.diagnostics=await run("document.getElementById('diagnostics-value').value");
  assert.match(details.diagnostics,/Osher Terminal \| local diagnostics/);
  assert.match(details.diagnostics,/Geometry: \d+ × \d+/);
  assert.match(details.diagnostics,/Local renderer queued frames: \d+/);
  assert.match(details.diagnostics,/Geometry update pending: (Yes|No)/);
  assert(!/token|username|http|Mock session/.test(details.diagnostics));
  await tap("#settings-advanced > summary");
  await eventually(()=>run("!document.getElementById('settings-diagnostics').open && !document.getElementById('diagnostics-value').value"),"closing advanced clears diagnostic snapshot");
  await run("document.querySelector('#settings-dialog details:nth-of-type(4)').open=true");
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
  // Device-local preferences: typed allowlist, reviewed changes, no silent imports.
  await tap("#settings-button");await waitForDrawer();
  await run(`(()=>{document.getElementById('settings-advanced').open=true;document.getElementById('settings-profile').open=true;
    document.getElementById("preferences-show").click();const d=document.getElementById("preferences-value"),raw=d.value;
    document.getElementById("preferences-clear").click();const fixture=new DataTransfer();
    fixture.items.add(new File([raw],"fixture-preferences.json",{type:"application/json"}));
    const f=document.getElementById("preferences-file");f.files=fixture.files;f.dispatchEvent(new Event("change",{bubbles:true}));
  })()`);
  await eventually(()=>run("document.getElementById('preferences-note').textContent.includes('Local profile loaded') && document.getElementById('preferences-apply').disabled"),"local JSON file loaded but not auto-applied");
  const preferenceState=await run(`(()=>{document.getElementById('settings-advanced').open=true;document.getElementById('settings-profile').open=true;
    const d=document.getElementById("preferences-value"),apply=document.getElementById("preferences-apply");
    document.getElementById("preferences-show").click();const profile=JSON.parse(d.value),initial=profile.preferences.theme;
    const noPrivate=!/Mock session|workspaceLabel|AuthToken|terminalOutput/.test(d.value);
    profile.preferences.theme=initial==="dark"?"light":"dark";
    profile.preferences.keyboardTargets="large";d.value=JSON.stringify(profile);d.dispatchEvent(new Event("input",{bubbles:true}));
    document.getElementById("preferences-preview").click();
    const review= !apply.disabled&&document.getElementById("preferences-diff").children.length===2;
    const unchanged=document.getElementById("setting-theme").value===initial;
    d.value+=" ";d.dispatchEvent(new Event("input",{bubbles:true}));const invalidated=apply.disabled;
    document.getElementById("preferences-preview").click();apply.click();
    return {noPrivate,review,unchanged,invalidated,large:document.getElementById("keys").dataset.targets==="large",applied:document.getElementById("setting-theme").value===profile.preferences.theme};
  })()`);
  assert(Object.values(preferenceState).every(Boolean),JSON.stringify(preferenceState));
  await tap("#settings-close");await drawerClosed();await tap("#keyboard-toggle");
  const largeTargets=await run(`(()=>{const root=document.getElementById("keys");
    const buttons=[...root.querySelectorAll("button")].filter(b=>b.getBoundingClientRect().width>0);
    return {count:buttons.length,tooSmall:buttons.filter(b=>{const r=b.getBoundingClientRect();return r.width<44||r.height<44;}).length,overflow:document.documentElement.scrollWidth>innerWidth};
  })()`);
  assert(largeTargets.count>20&&largeTargets.tooSmall===0&&!largeTargets.overflow,JSON.stringify(largeTargets));
  await tap("#keyboard-toggle");await tap("#settings-button");await waitForDrawer();
  await run(`(()=>{document.getElementById('settings-advanced').open=true;document.getElementById('settings-profile').open=true;
    const d=document.getElementById("preferences-value");d.value='{"format":"osher-terminal-preferences","version":1,"preferences":{"token":"synthetic"}}';
    d.dispatchEvent(new Event("input",{bubbles:true}));document.getElementById("preferences-preview").click();})()`);
  assert.equal(await run("document.getElementById('preferences-apply').disabled"),true);
  await run(`(()=>{document.getElementById("preferences-show").click();const d=document.getElementById("preferences-value"),profile=JSON.parse(d.value);
    profile.preferences.keyboardTargets="compact";d.value=JSON.stringify(profile);d.dispatchEvent(new Event("input",{bubbles:true}));document.getElementById("preferences-preview").click();
    document.getElementById("preferences-apply").click();document.getElementById("preferences-undo").click();
  })()`);
  assert.equal(await run("document.getElementById('keys').dataset.targets"),"large");
  await run(`(()=>{const f=document.getElementById("setting-targets");f.value="compact";f.dispatchEvent(new Event("change",{bubbles:true}));})()`);
  await tap("#settings-close");await drawerClosed();
  await tap("#settings-button");await waitForDrawer();
  await run("document.querySelector('#settings-dialog details:nth-of-type(4)').open=true");
  await tap("#privacy-conceal");
  await eventually(()=>run("document.getElementById('privacy-dialog').open && document.getElementById('copy-button').disabled && document.getElementById('paste-button').disabled"),"privacy veil gates local clipboard input");
  const cover=await run(`(()=>{const d=document.getElementById("privacy-dialog"),surface=document.getElementById("screen");
    const synthetic=new Event("paste",{bubbles:true,cancelable:true});
    Object.defineProperty(synthetic,"clipboardData",{value:{getData:()=> "fixture"}});
    surface.dispatchEvent(synthetic);
    return {blocked:synthetic.defaultPrevented,review:document.getElementById("paste-dialog").open,
       allDisabled:[...document.querySelectorAll("#keys .key-row button")].every(b=>b.disabled),backdrop:getComputedStyle(d,"::backdrop").backgroundColor};
  })()`);
  assert(cover.blocked&&!cover.review&&cover.allDisabled&&cover.backdrop==="rgb(17, 24, 39)",JSON.stringify(cover));
  await call("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  assert.equal(await run("document.getElementById('privacy-dialog').open"),true);
  await tap("#privacy-reveal");
  await eventually(()=>run("!document.getElementById('privacy-dialog').open && !document.getElementById('paste-button').disabled && document.activeElement.id==='settings-button'"),"explicit reveal restores local gates");
  await tap("#keyboard-toggle");
  assert.equal(await run("document.querySelectorAll('#keys .mobile-navigation .key-row:nth-child(2) button').length"),5);
  assert.equal(await run("document.documentElement.scrollWidth<=innerWidth"),true);
  await call("Emulation.setDeviceMetricsOverride",{width:844,height:390,screenWidth:844,screenHeight:390,deviceScaleFactor:2,mobile:true});
  await eventually(()=>run("matchMedia('(orientation:landscape)').matches && innerWidth===844"),"compact landscape");
  const compact=await run(`(()=>{
    const keys=document.getElementById("keys"),screen=document.getElementById("screen");
    return {keys:keys.getBoundingClientRect().height,screen:screen.getBoundingClientRect().height,width:document.documentElement.scrollWidth};
  })()`);
  assert(compact.keys<=113&&compact.screen>=72&&compact.width<=844,JSON.stringify(compact));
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
  assert.equal(await run("document.getElementById('copy-more').open"),false,"advanced copy tools start collapsed");
  await tap("#copy-more summary");
  const visibleDraft=await run(`(()=>{const d=document.getElementById("copy-value");
    document.getElementById("copy-clear").click();const cleared=d.value===""&&document.getElementById("copy-confirm").disabled;
    document.getElementById("copy-visible").click();return {cleared,restored:d.value,focused:document.activeElement===d};})()`);
  assert(visibleDraft.cleared&&visibleDraft.restored.includes("Mock session"));
  await run(`(()=>{const t=document.getElementById("copy-value");t.value="Mock session";t.dispatchEvent(new Event("input",{bubbles:true}));t.select();document.getElementById("copy-find").click();})()`);
  await eventually(()=>run("!document.getElementById('copy-dialog').open && !document.getElementById('find').hidden && document.getElementById('query').value==='Mock session' && document.getElementById('search-match').textContent.length>0"),"selected text searches locally");
  await tap("#search-clear");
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
  // A shared tmux workspace can change while the review modal is open.
  // Simulate observation through polling, not by sending real shell input.
  const priorActive=tabs.find(item=>item.active).id;
  const other=tabs.find(item=>!item.active).id;
  tabs=tabs.map(item=>({...item,active:item.id===other}));
  await eventually(()=>run("document.querySelector('#paste-insert').disabled && !document.querySelector('#paste-review-target').hidden"),"stale paste target blocked",180);
  assert.equal(await run("document.querySelector('#paste-value').value"),"שלום");
  await tap("#paste-review-target");
  await eventually(()=>run("!document.querySelector('#paste-insert').disabled"),"explicit review authorizes observed current context");
  tabs=tabs.map(item=>({...item,active:item.id===priorActive}));
  await eventually(()=>run("document.querySelector('#paste-insert').disabled && !document.querySelector('#paste-review-target').hidden"),"return to prior workspace invalidates review again",180);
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

  // Audit every rendered button and details toggle, across real Chrome viewport/theme combinations.
  // Local mock only, no shell commands, no production endpoint, no clipboard export.
  const inspected=new Map(), issues=new Map(), counts=[];
  const inspectExpression="(function(){\n const modal=document.querySelector(\"dialog[open]\");\n const root=modal||document;\n const candidates=[...root.querySelectorAll(\"button,summary,[role=button]\")].filter(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el),closed=[];for(let ancestor=el;ancestor;ancestor=ancestor.parentElement)if(ancestor.matches(\"details:not([open])\"))closed.push(ancestor);return closed.every(d=>el===d.querySelector(\":scope > summary\"))&&r.width>0&&r.height>0&&s.visibility!==\"hidden\"&&!el.closest(\"[hidden]\")});\n return {width:innerWidth,documentWidth:document.documentElement.scrollWidth,theme:document.documentElement.dataset.theme,controls:candidates.map(el=>{\n const label=(el.getAttribute(\"aria-label\")||el.textContent.trim()||el.getAttribute(\"title\")||\"\").replace(/\\s+/g,\" \");\n const kind=el.closest(\"#keys\")?\"keyboard\":el.closest(\"#workspace-tabs\")?\"workspace\":el.closest(\".tools\")?\"toolbar\":el.closest(\"dialog\")?\"dialog\":el.closest(\"#search-panel\")?\"search\":\"general\";\n const r=el.getBoundingClientRect(),style=getComputedStyle(el);\n const was=document.activeElement;\n let focus=null;\n if(!el.disabled&&el.getAttribute(\"aria-disabled\")!==\"true\"){\n   el.focus({preventScroll:true});const s=getComputedStyle(el);\n   focus={active:document.activeElement===el,outline:s.outlineStyle,visible:el.matches(\":focus-visible\")};\n   if(was&&was!==el)was.focus({preventScroll:true});\n }\n const scroller=el.closest(\"[data-workspace-list],.utilities,#keys\");\n const legend=el.querySelector(\".key-legend\");\n return {label,id:el.id||null,kind,quick:el.matches(\"[data-quick-key],.console-back\"),globe:el.matches(\".language-key\")?getComputedStyle(el.querySelector(\"svg\")).stroke:null,width:Math.round(r.width*10)/10,height:Math.round(r.height*10)/10,disabled:el.disabled||el.getAttribute(\"aria-disabled\")===\"true\",outsideH:!scroller&&(r.left<-.5||r.right>innerWidth+.5),overText:el.scrollWidth>el.clientWidth+2,overLegend:!!legend&&legend.scrollWidth>legend.clientWidth+2,color:style.color,background:style.backgroundColor,focus};\n })};\n})()";
  const groupMeasurements=[];
  const groupExpression="(function(){\n const drawer=document.querySelector(\"#settings-dialog\");\n if(!drawer?.open)return [];\n const visible=el=>{const r=el.getBoundingClientRect(),hidden=el.closest(\"details:not([open])\");return !hidden&&r.width>0&&r.height>0};\n const groups=[...drawer.querySelectorAll(\".operator-grid,.settings-actions\")].filter(visible);\n function measure(group){\n  const gr=group.getBoundingClientRect(),style=getComputedStyle(group),gap=parseFloat(style.columnGap)||0;\n  const controls=[...group.querySelectorAll(\":scope > button\")].filter(visible).map(b=>{\n   const r=b.getBoundingClientRect(),bs=getComputedStyle(b),range=document.createRange();\n   range.selectNodeContents(b);\n   const textwidth=range.getBoundingClientRect().width;\n   const intrinsic=Math.max(44,textwidth+parseFloat(bs.paddingLeft)+parseFloat(bs.paddingRight)+parseFloat(bs.borderLeftWidth)+parseFloat(bs.borderRightWidth));\n   return {id:b.id||b.textContent.trim(),x:r.left,y:r.top,w:r.width,h:r.height,intrinsic};\n  });\n  const rows=[];\n  for(const b of controls){let row=rows.find(x=>Math.abs(x.y-b.y)<2);if(!row){row={y:b.y,items:[]};rows.push(row)}row.items.push(b)}\n  const spaces=rows.flatMap(row=>row.items.slice(1).map((b,i)=>b.x-row.items[i].x-row.items[i].w));\n  const round=n=>Math.round(n*10)/10;\n  return {group:group.matches(\".settings-actions\")?\"footer\":controls[0]?.id,width:round(gr.width),gap:round(gap),rows:rows.length,span:round(controls.reduce((sum,b)=>sum+b.w,0)),maxExtra:round(Math.max(0,...controls.map(b=>b.w-b.intrinsic))),maxGap:round(Math.max(0,...spaces)),fitsOne:controls.reduce((sum,b)=>sum+b.intrinsic,0)+(controls.length-1)*gap<=gr.width+1,controls:controls.map(b=>({id:b.id,w:round(b.w),h:round(b.h),intrinsic:round(b.intrinsic)}))};\n }\n const after=groups.map(measure);\n // Revert only these layout rules in the mock fixture to establish the exact previous geometry.\n const previous=document.createElement(\"style\");previous.textContent=\"#settings-dialog .operator-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.35rem}#settings-dialog .operator-grid button{flex:initial;min-width:0;max-width:none}#settings-dialog .settings-actions{justify-content:space-between;flex-wrap:nowrap}#settings-dialog .settings-actions button{flex:initial;min-width:0;max-width:none;white-space:nowrap}\";\n document.head.append(previous);\n try{return after.map((a,i)=>({after:a,before:measure(groups[i])}))}\n finally{previous.remove()}\n})()";
  const snapshot=async (state,width,theme,mobile)=>{
    const row=await run(inspectExpression);
    assert.equal(row.width,width);
    assert.equal(row.theme,theme);
    assert(row.documentWidth<=width+1,"Unexpected root horizontal overflow in "+state);
    const local={total:row.controls.length,keyboard:0,smallKeys:0,small:0,names:0,overflow:0,focus:0,focusNoOutline:0};
    for(const btn of row.controls){
      const key=btn.kind+":"+(btn.id||btn.label);
      inspected.set(key,btn.kind);
      function issue(type){const k=type+" "+key;const item=issues.get(k)||{count:0,examples:[]};item.count++;if(item.examples.length<3)item.examples.push([width,theme,state,btn.width,btn.height]);issues.set(k,item);}
      if(btn.kind==="keyboard"){local.keyboard++;if(mobile&&(btn.width<44||btn.height<44)){local.smallKeys++;if(btn.quick){local.small++;issue("small quick key");}}}
      else if(mobile&&(btn.width<44||btn.height<44)){local.small++;issue("small");}
      if(!btn.label){local.names++;issue("unnamed");}
      if(btn.globe!==null&&btn.globe!==btn.color)issue("language icon color mismatch");
      if(btn.outsideH||btn.overText||btn.overLegend){local.overflow++;issue("overflow");}
      if(btn.focus&&!btn.focus.active){local.focus++;issue("not-focusable");}
      if(btn.focus?.visible&&btn.focus.outline==="none"){local.focusNoOutline++;issue("no-visible-focus-outline");}
    }
    if(state.startsWith("settings-")) {
      const pairs=await run(groupExpression);
      for(const pair of pairs){
        const a=pair.after,b=pair.before;
        assert(a.controls.length>0);
        assert(a.controls.every(c=>c.w>=44&&c.h>=44),JSON.stringify({width,theme,state,a}));
        assert(a.maxExtra<=2 && a.maxGap<=a.gap+1.5 && (!a.fitsOne||a.rows===1),JSON.stringify({width,theme,state,a}));
        assert(a.rows<=b.rows,JSON.stringify({width,theme,state,a,b}));
        groupMeasurements.push({width,theme,state,...pair});
      }
    }
    counts.push({width,theme,state,...local});
  };
  // Explicit user preferences, both themes including System default (already tested above).
  for(const [width,height,mobile] of [[320,660,true],[390,844,true],[844,390,true],[1280,900,false]]){
    await call("Emulation.setDeviceMetricsOverride",{width,height,screenWidth:width,screenHeight:height,deviceScaleFactor:mobile?2:1,mobile});
    await call("Emulation.setTouchEmulationEnabled",{enabled:mobile,maxTouchPoints:1});
    for(const theme of ["light","dark"]){
      // Reset transient search selection before measuring each view.
      await call("Page.reload");
      await eventually(()=>run("document.querySelector('#state')?.textContent==='Live' && document.querySelectorAll('#workspace-tabs .workspace-tab').length===2"),"fresh mock page");
      await choose(theme);
      // Use keyboard focus for visual outline testing.
      await call("Input.dispatchKeyEvent",{type:"keyDown",key:"Tab",code:"Tab",windowsVirtualKeyCode:9});
      await call("Input.dispatchKeyEvent",{type:"keyUp",key:"Tab",code:"Tab",windowsVirtualKeyCode:9});
      await snapshot("toolbar",width,theme,mobile);
      assert.equal(await run("document.getElementById('find').hidden"),true);
      await run("document.getElementById('search-toggle').click()");
      await snapshot("toolbar-search-open",width,theme,mobile);
      await run("document.getElementById('search-toggle').click()");
      assert.equal(await run("document.getElementById('find').hidden && !document.getElementById('query').value"),true);
      // The scroll-latest controls are separately behavior-tested; expose only
      // their synthetic layout state here without generating any terminal input.
      await run("(()=>{const b=document.getElementById('scroll-latest');b.hidden=false;b.textContent='Latest (50)';b.setAttribute('aria-label','Jump to latest output, 50 lines below')})()");
      await snapshot("scroll-latest-layout",width,theme,mobile);
      await run("document.getElementById('scroll-latest').hidden=true");
      await run("document.querySelector('#settings-button').click()");
      await waitForDrawer();
      await snapshot("settings-collapsed",width,theme,mobile);
      for(let section=1;section<=5;section++){
        await run("document.querySelector('#settings-dialog details:nth-of-type("+section+") summary').click()");
        await snapshot("settings-"+section,width,theme,mobile);
      }
      await run("document.querySelector('#settings-diagnostics > summary').click()");
      await snapshot("settings-diagnostics",width,theme,mobile);
      await run("document.querySelector('#settings-profile > summary').click()");
      await snapshot("settings-profile",width,theme,mobile);
      await run("document.querySelector('#settings-close').click()");
      await drawerClosed();
      await run("document.querySelector('#keyboard-toggle').click()");
      assert.equal(await run("!document.getElementById('keys').hidden"),true);
      await snapshot("keyboard-letters",width,theme,mobile);
      if(mobile){
        await run("document.querySelector('#keys .mobile-letters .language-key').click()");
        await snapshot("keyboard-hebrew",width,theme,mobile);
        await run("document.querySelector('#keys .mobile-hebrew .language-key').click()");
        // Test secondary layers by switching the local UI state, never clicking terminal-input keys.
        await run("document.getElementById('keys').dataset.layer='numbers'");
        await snapshot("keyboard-numbers",width,theme,mobile);
        await run("document.getElementById('keys').dataset.layer='console'");
        await snapshot("keyboard-console",width,theme,mobile);
        await run("document.querySelector('#keys .console-back').click()");
      }
      await run("document.querySelector('#keyboard-toggle').click()");
      await run("document.querySelector('#copy-button').click()");
      await eventually(()=>run("document.getElementById('copy-dialog').open"),"copy audit dialog");
      await snapshot("copy",width,theme,mobile);
      await run("document.getElementById('copy-more').open=true");
      await snapshot("copy-more",width,theme,mobile);
      await run("document.getElementById('copy-value').value='Synthetic API_KEY=demo';document.getElementById('copy-value').dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('copy-value').setSelectionRange(0,0);document.getElementById('copy-redact').click()");
      await snapshot("copy-redaction",width,theme,mobile);
      await run("document.getElementById('copy-close').click()");
      await run("(()=>{const ev=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(ev,'clipboardData',{value:{getData:()=> 'synthetic fixture'}});document.getElementById('screen').dispatchEvent(ev)})()");
      await snapshot("paste",width,theme,mobile);
      await run("document.getElementById('paste-cancel').click()");
      await run("(()=>{document.getElementById('search-toggle').click();const q=document.getElementById('query');q.value='Mock session';q.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('find').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));})()");
      await snapshot("search",width,theme,mobile);
      assert.equal(await run("document.getElementById('search-options').open"),false);
      await run("document.getElementById('search-options').open=true");
      await snapshot("search-options",width,theme,mobile);
      await run("document.getElementById('search-clear').click()");
    }
  }
  const sum=counts.reduce((a,c)=>{for(const k of ["total","keyboard","smallKeys","small","names","overflow","focus","focusNoOutline"])a[k]=(a[k]||0)+c[k];return a},{});
  console.log("BUTTON_AUDIT_TOTAL",JSON.stringify({states:counts.length,distinct:inspected.size,byKind:Object.fromEntries([...new Set(inspected.values())].map(k=>[k,[...inspected.values()].filter(v=>v===k).length])),...sum}));
  console.log("BUTTON_AUDIT_COUNTS",JSON.stringify(counts));
  console.log("BUTTON_AUDIT_ISSUES",JSON.stringify([...issues.entries()]));
  assert.equal(issues.size,0,"Non-character control audit must have no reported defects");
  assert.equal(groupMeasurements.length,112,"All footer and clustered operator groups measured, including the profile groups");
  console.log("COMPACT_GROUP_AUDIT",JSON.stringify(groupMeasurements));

  await tap("#settings-button");await waitForDrawer();
  await run("document.querySelector('#settings-dialog details:nth-of-type(4)').open=true");
  await tap("#scroll-clear-local");
  await eventually(()=>run("document.getElementById('local-session-note').textContent.includes('Server history was not changed')"),"confirmed local scrollback clear");
  // Explicit single-session fallback remains usable, while a disconnected page
  // produces no data frame. These are mock socket counters only.
  workspaceStatus=404;
  await call("Emulation.setDeviceMetricsOverride",{width:390,height:844,screenWidth:390,screenHeight:844,deviceScaleFactor:3,mobile:true});
  await call("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:1});
  await call("Page.reload");
  await eventually(()=>run("document.getElementById('state').textContent==='Live' && document.getElementById('state').dataset.inputReady==='true' && document.getElementById('workspace-tabs').hidden"),"explicit single-session fallback enables input");
  await tap("#keyboard-toggle");
  const beforeSingle=dataFrames;assert.equal(await freshKey(),true);
  await eventually(async()=>dataFrames===beforeSingle+1,"single-session mock input still works");
  workspaceStatus=200;await tap("#reconnect");
  await eventually(()=>run("document.getElementById('state').textContent==='Live' && document.getElementById('state').dataset.inputReady==='true' && !document.getElementById('workspace-tabs').hidden"),"single-session reconnect re-probes and restores verified workspace tabs");
  assert.equal(dataFrames,beforeSingle+1,"reconnect does not replay mock input");
  await call("Network.emulateNetworkConditions",{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await eventually(()=>run("document.getElementById('state').textContent==='Offline' && document.getElementById('state').dataset.inputReady==='false'"),"disconnected mock terminal pauses input");
  assert.equal(await freshKey(),false);await inputFixture();await nap(150);
  assert.equal(dataFrames,beforeSingle+1,"disconnected input is not queued");
  assert.deepEqual(mutations,["/workspace-tabs/new","/workspace-tabs/select","/workspace-tabs/close"],"fallback does not mutate workspace");
  assert.deepEqual(sheetRequests,[]);
  console.log("Workspace-gated mock input passed: verified, pending create/switch/close, stale, access denied, single fallback, and disconnected.");
  console.log("390px touch view with CSS routes blocked: row",layout.bar.height+"px, pill",layout.pill,
    "close/add",layout.close.width+"×"+layout.close.height,layout.add.width+"×"+layout.add.height,
    "screen",layout.screenWidth+"×"+layout.screenHeight+"; create/select/confirmed-close worked.");
} finally {
  socket?.close();
  await Promise.all([stop(chrome),stop(service)]);
  await rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:100});
}
