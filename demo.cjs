const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { WebSocketServer } = require('ws');
const web = path.join(__dirname,'public');
const files = {
 '/':['index.html','text/html'], '/terminal.css':['terminal.css','text/css'],
 '/terminal.mjs':['terminal.mjs','application/javascript'], '/connection.mjs':['connection.mjs','application/javascript'],
 '/vendor/xterm.mjs':['../node_modules/@xterm/xterm/lib/xterm.mjs','application/javascript'],
 '/vendor/xterm.css':['../node_modules/@xterm/xterm/css/xterm.css','text/css'],
 '/vendor/addon-fit.mjs':['../node_modules/@xterm/addon-fit/lib/addon-fit.mjs','application/javascript'],
 '/vendor/addon-search.mjs':['../node_modules/@xterm/addon-search/lib/addon-search.mjs','application/javascript'],
};
const ansi = '\x1b[';
const prompt = ansi+'38;5;147m ◆ osher '+ansi+'38;5;79m ▸ ~/work '+ansi+'38;5;222m⑂ main '+ansi+'0m❯ ';
let counter=0;
const s=http.createServer((req,res)=>{
 const file = files[req.url];
 if (req.method!=='GET' || !file) return res.writeHead(404).end();
 res.writeHead(200,{'Content-Type':file[1], 'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:18765; frame-ancestors 'none'"});
 fs.createReadStream(path.resolve(web,file[0])).pipe(res);
});
const wss = new WebSocketServer({noServer:true,maxPayload:65536});
s.on('upgrade',(req,socket,head)=>{
 if(req.url!=='/ws'||req.headers.origin!=='http://127.0.0.1:18765') return socket.destroy();
 wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));
});
wss.on('connection',ws=>{
 let hello=false;
 ws.on('message',buf=>{
  if(!hello) {
   hello=true;
   ws.send(Buffer.from('0'+ansi+'1;38;5;117mOSHER / TERMINAL LAB'+ansi+'0m\r\n'+ansi+'38;5;246mMock session: no shell or server commands.\r\nConnection #'+(++counter)+' · Session: demo-01\r\n\r\n'+ansi+'0m'+prompt));
   return;
  }
  if(buf[0]===48) {
    const data=buf.subarray(1).toString();
    if(data==='\r') ws.send(Buffer.from('0\r\n'+prompt));
    else if(/^[\x20-\x7e]{1,60}$/.test(data)) ws.send(Buffer.from('0'+data));
  }
 });
});
s.listen(18765,'127.0.0.1',()=>console.log('Loopback mock WebSocket ready.'));
