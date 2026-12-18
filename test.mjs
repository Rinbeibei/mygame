import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const port=32000+Math.floor(Math.random()*10000), base="http://127.0.0.1:"+port;
const server=spawn(process.execPath,["server.mjs"],{env:{...process.env,PORT:String(port),PUBLIC_URL:""},stdio:"ignore"});
class Peer{
 constructor(){this.queue=[];this.waiters=[];this.ws=new WebSocket(base.replace("http","ws")+"/ws");this.ready=new Promise((ok,no)=>{this.ws.onopen=ok;this.ws.onerror=no});this.ws.onmessage=e=>{const m=JSON.parse(e.data);const i=this.waiters.findIndex(w=>w.test(m));if(i>=0)this.waiters.splice(i,1)[0].resolve(m);else this.queue.push(m)};}
 send(m){this.ws.send(JSON.stringify(m))}
 wait(test,ms=5000){const i=this.queue.findIndex(test);if(i>=0)return Promise.resolve(this.queue.splice(i,1)[0]);return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.waiters=this.waiters.filter(w=>w.resolve!==resolve);reject(new Error("Timed out waiting for server message"))},ms);this.waiters.push({test,resolve:m=>{clearTimeout(timer);resolve(m)}})})}
 close(){try{this.ws.close()}catch{}}
}
const peers=[];
try{
 let healthy=false;
 for(let i=0;i<60;i++){try{const r=await fetch(base+"/healthz");if(r.ok){healthy=true;break}}catch{}await delay(100)}
 assert.ok(healthy,"server starts and health endpoint responds");
 const host=new Peer();peers.push(host);await host.ready;host.send({type:"create",name:"Host",playerId:"host"});const created=await host.wait(m=>m.type==="joined");const code=created.code;await host.wait(m=>m.type==="state"&&m.status==="lobby");
 const guests=[];
 for(let i=1;i<10;i++){const p=new Peer();peers.push(p);guests.push(p);await p.ready;p.send({type:"join",name:"Guest "+i,playerId:"p"+i,code});await p.wait(m=>m.type==="joined");}
 const full=await guests.at(-1).wait(m=>m.type==="state"&&m.players.length===10);
 assert.equal(full.players.length,10,"room allows 10 players");
 const overflow=new Peer();peers.push(overflow);await overflow.ready;overflow.send({type:"join",name:"Eleven",playerId:"p11",code});
 const fullError=await overflow.wait(m=>m.type==="error");assert.match(fullError.message,/10/,"room rejects the 11th player");
 for(const p of peers.slice(1))p.close();host.close();await delay(150);
 peers.length=0;
 const a=new Peer(),b=new Peer();peers.push(a,b);await Promise.all([a.ready,b.ready]);
 a.send({type:"create",name:"A",playerId:"player-a"});const room=(await a.wait(m=>m.type==="joined")).code;
 await a.wait(m=>m.type==="state"&&m.status==="lobby");
 b.send({type:"join",name:"B",playerId:"player-b",code:room});await b.wait(m=>m.type==="joined");
 await a.wait(m=>m.type==="state"&&m.players.length===2);
 a.send({type:"start"});const picking=await a.wait(m=>m.type==="state"&&m.phase==="choose");
 assert.equal(picking.isDrawer,true);
 const bPick=await b.wait(m=>m.type==="state"&&m.phase==="choose");assert.equal(bPick.isDrawer,false);
 const answer=picking.wordOptions[0];a.send({type:"pick",word:answer});
 const aDraw=await a.wait(m=>m.type==="state"&&m.phase==="draw");
 const bDraw=await b.wait(m=>m.type==="state"&&m.phase==="draw");
 assert.equal(aDraw.word,answer,"drawer receives secret word");
 assert.equal(bDraw.word,"","word stays hidden from guesser");
 const line={from:{x:.1,y:.1},to:{x:.5,y:.5},color:"#123456",size:6,erase:false};
 a.send({type:"stroke",stroke:line});const relayed=await b.wait(m=>m.type==="stroke");assert.deepEqual(relayed.stroke,line);
 b.send({type:"guess",text:answer});const correct=await b.wait(m=>m.type==="correct");assert.equal(correct.word,answer);
 const score=await a.wait(m=>m.type==="state"&&m.phase==="reveal");
 assert.ok(score.players.find(p=>p.id==="player-b").score>0,"correct guess receives points");
 console.log("PASS: health, 10-player cap, rejection at 11, secret word privacy, drawing relay, correct guess and scoring");
}catch(e){console.error(e);process.exitCode=1}
finally{for(const p of peers)p.close();server.kill("SIGTERM");await delay(100)}
