import assert from 'node:assert/strict';
import {resilientConnection} from './public/connection.mjs';
let clock=0, visible=true, online=true, serial=0, restores=0;
const queue=new Map(), wires=[];
const c=resilientConnection({
 connect(cb) { const wire={readyState:0,close(){this.readyState=3;cb.closed(1000);},success(){this.readyState=1;cb.opened();},drop(code){this.readyState=3;cb.closed(code);}};wires.push(wire);return wire;},
 visible:()=>visible,online:()=>online,now:()=>clock,set(cb){queue.set(++serial,cb);return serial;},clear:id=>queue.delete(id),
 status(){},restored(){restores++},stopped(){},
});
c.start();wires[0].success();assert.equal(restores,1);
visible=false;c.background();wires[0].drop(1006);assert.equal(queue.size,0);
clock=15000;visible=true;c.foreground();assert.equal(wires.length,2);wires[1].success();assert.equal(restores,2);
visible=false;c.background();clock+=13000;visible=true;c.foreground();assert.equal(wires.length,3);wires[2].success();assert.equal(restores,3);
wires[2].drop(1008);c.foreground();assert.equal(wires.length,3);assert.equal(queue.size,0);
c.manual();assert.equal(wires.length,4);wires[3].success();
online=false;c.offline();assert.equal(c.socket,undefined);assert.equal(queue.size,0);
online=true;c.online();assert.equal(wires.length,5);
c.stop();assert.equal(queue.size,0);assert.equal(c.socket,undefined);
console.log('Foreground resume, hidden pause, stale open socket, auth denial, offline recovery passed.');
