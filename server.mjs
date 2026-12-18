import http from "node:http";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { extname, join as pathJoin } from "node:path";
import { fileURLToPath } from "node:url";

const root=pathJoin(fileURLToPath(new URL(".",import.meta.url)),"public");
const PORT=Number(process.env.PORT||3210), PUBLIC_URL=process.env.PUBLIC_URL||"";
const rooms=new Map();
const WORDS=["珍珠奶茶","貓咪","章魚燒","恐龍","摩天輪","蛋糕","雨傘","拖鞋","火鍋","企鵝","太空人","西瓜","電風扇","兔子","泡麵","鯨魚","漢堡","冰淇淋","腳踏車","蘑菇","龍蝦","電腦","樹懶","滑板","向日葵","爆米花","烏龜","耳機","熱氣球","壽司","洗衣機","魔法棒","河馬","行李箱","捕夢網","吉他","草莓","章魚","鬧鐘","海豹","掃地機器人","鬆餅","袋鼠","水族箱","香蕉","仙人掌","望遠鏡","泡泡","蛋黃酥","狐狸","露營","溜冰","打噴嚏","跳舞","釣魚","睡過頭","吹泡泡","打電動","洗澡","拍照","遛狗","做夢","游泳","煮飯","唱歌","滑雪","吃拉麵","打哈欠","搭飛機","看電影"];
const TYPES=new Map([[".html","text/html; charset=utf-8"],[".css","text/css; charset=utf-8"],[".js","text/javascript; charset=utf-8"]]);
const cleanName=s=>String(s||"").replace(/[<>]/g,"").replace(/\s+/g," ").trim().slice(0,18)||"玩家";
function send(ws,m){
  if(!ws||ws.closed||ws.socket.destroyed)return;
  const p=Buffer.from(JSON.stringify(m));let h;
  if(p.length<126)h=Buffer.from([0x81,p.length]);
  else if(p.length<65536){h=Buffer.alloc(4);h[0]=0x81;h[1]=126;h.writeUInt16BE(p.length,2);}
  else{h=Buffer.alloc(10);h[0]=0x81;h[1]=127;h.writeBigUInt64BE(BigInt(p.length),2);}
  ws.socket.write(Buffer.concat([h,p]));
}
function broadcast(room,m){for(const p of room.players.values())send(p.ws,m);}
function chat(room,kind,name,text){room.chat.push({id:randomUUID(),kind,name,text,at:Date.now()});if(room.chat.length>60)room.chat.splice(0,room.chat.length-60);}
function stateFor(room,p,includeStrokes=false){
 const drawer=p.id===room.drawerId,phase=room.phase;
 return {type:"state",code:room.code,status:room.status,hostId:room.hostId,
  players:Array.from(room.players.values(),q=>({id:q.id,name:q.name,score:q.score,connected:!!q.ws})),
  round:room.round,roundTotal:room.order.length,phase,drawerId:room.drawerId,drawerName:room.players.get(room.drawerId)?.name||"",
  isDrawer:drawer,word:drawer&&phase==="draw"?room.word:phase==="reveal"?room.word:"",
  wordOptions:drawer&&phase==="choose"?room.options:[],hint:(phase==="draw"||phase==="choose")&&room.word?room.word.replace(/[^\s]/g,"＿"):"",
  deadline:room.deadline,strokes:includeStrokes?room.strokes:[],chat:room.chat,
  inviteUrl:PUBLIC_URL?PUBLIC_URL+(PUBLIC_URL.includes("?")?"&":"?")+"room="+room.code:""};
}
function states(room,includeStrokes=false){for(const p of room.players.values())send(p.ws,stateFor(room,p,includeStrokes));}
function roomAt(code){return rooms.get(String(code||"").toUpperCase());}
function cleanNum(n){return Math.max(0,Math.min(1,Number(n)||0));}
function norm(s){return String(s||"").normalize("NFKC").toLocaleLowerCase("zh-TW").replace(/[^\p{L}\p{N}]/gu,"");}
function removeRoom(room){clearTimeout(room.timer);clearInterval(room.tick);rooms.delete(room.code);}
function finish(room){
 clearTimeout(room.timer);room.status="finished";room.phase="finished";room.deadline=0;
 chat(room,"system","","這局結束！恭喜最高分玩家 🎉");states(room);
}
function endRound(room){
 if(room.status!=="playing"||room.phase==="reveal")return;
 clearTimeout(room.timer);room.phase="reveal";room.deadline=Date.now()+5000;
 chat(room,"system","","答案揭曉："+room.word);states(room);
 room.timer=setTimeout(()=>nextRound(room),5000);
}
function choose(room,word){
 if(room.status!=="playing"||room.phase!=="choose"||!room.options.includes(word))return;
 clearTimeout(room.timer);room.word=word;room.phase="draw";room.strokes=[];room.deadline=Date.now()+80000;
 chat(room,"system","","開始作畫！猜猜看是什麼～");states(room);
 room.timer=setTimeout(()=>endRound(room),80000);
}
function nextRound(room){
 clearTimeout(room.timer);room.round++;
 if(room.round>room.order.length){finish(room);return;}
 const active=room.order.filter(id=>room.players.has(id));
 if(active.length<2){finish(room);return;}
 const drawer=active[(room.round-1)%active.length];
 room.drawerId=drawer;room.phase="choose";room.word="";
 room.options=[...new Set(Array.from({length:20},()=>WORDS[Math.floor(Math.random()*WORDS.length)]))].slice(0,3);
 if(room.options.length<3)room.options=WORDS.slice(0,3);
 room.guessed=new Set();room.strokes=[];room.deadline=Date.now()+20000;
 chat(room,"system","","第 "+room.round+" / "+active.length+" 回合："+(room.players.get(drawer)?.name||"畫家")+" 正在選題");
 states(room);room.timer=setTimeout(()=>choose(room,room.options[0]),20000);
}
function create(ws,msg){
 if(ws.playerId)return;
 let code;do{code=randomBytes(3).toString("hex").slice(0,5).toUpperCase();}while(rooms.has(code));
 const id=String(msg.playerId||randomUUID()).slice(0,40),p={id,name:cleanName(msg.name),score:0,ws,timer:null};
 const room={code,players:new Map([[id,p]]),hostId:id,status:"lobby",phase:"lobby",round:0,order:[],drawerId:"",options:[],word:"",deadline:0,timer:null,tick:null,guessed:new Set(),strokes:[],chat:[]};
 rooms.set(code,room);ws.playerId=id;ws.roomCode=code;chat(room,"system","",p.name+" 建立了房間");
 room.tick=setInterval(()=>{if(room.status==="playing")states(room);},1000);
 send(ws,{type:"joined",code,playerId:id});states(room);
}
function joinPlayer(ws,msg){
 if(ws.playerId)return;
 const room=roomAt(msg.code);if(!room)return send(ws,{type:"error",message:"找不到這個房間，確認代碼再試一次。"});
 const id=String(msg.playerId||randomUUID()).slice(0,40);let p=room.players.get(id);
 if(!p&&room.status!=="lobby")return send(ws,{type:"error",message:"遊戲已開始，現在不能加入新玩家。"});
 if(!p&&room.players.size>=10)return send(ws,{type:"error",message:"房間已滿，最多 10 位玩家。"});
 if(p){clearTimeout(p.timer);if(p.ws&&p.ws!==ws){p.ws.closed=true;p.ws.socket.end();}p.ws=ws;p.name=cleanName(msg.name||p.name);}
 else{p={id,name:cleanName(msg.name),score:0,ws,timer:null};room.players.set(id,p);chat(room,"system","",p.name+" 加入房間");}
 ws.playerId=id;ws.roomCode=room.code;send(ws,{type:"joined",code:room.code,playerId:id});states(room,true);
}
function removePlayer(room,p){
 if(!room.players.has(p.id))return;
 room.players.delete(p.id);chat(room,"system","",p.name+" 離開了");
 if(!room.players.size){removeRoom(room);return;}
 if(room.hostId===p.id){room.hostId=room.players.keys().next().value;chat(room,"system","","房主已交接給 "+room.players.get(room.hostId).name);}
 if(room.status==="playing"&&room.drawerId===p.id)endRound(room);
 if(room.status==="playing"&&room.players.size<2)finish(room);else states(room);
}
function handle(ws,m){
 if(!m||typeof m!=="object")return;
 if(m.type==="create")return create(ws,m);
 if(m.type==="join")return joinPlayer(ws,m);
 const room=roomAt(ws.roomCode),p=room?.players.get(ws.playerId);
 if(!room||!p||p.ws!==ws)return;
 if(m.type==="start"){
  if(room.hostId!==p.id)return send(ws,{type:"error",message:"只有房主可以開始。"});
  if(room.players.size<2)return send(ws,{type:"error",message:"至少需要 2 位玩家才能開始。"});
  if(room.status==="playing")return;
  room.status="playing";for(const q of room.players.values())q.score=0;
  room.order=Array.from(room.players.keys());room.round=0;chat(room,"system","","遊戲開始！每人輪流畫一題，共 "+room.order.length+" 回合");nextRound(room);
 }else if(m.type==="pick"&&room.status==="playing"&&room.phase==="choose"&&room.drawerId===p.id){
  choose(room,String(m.word||""));
 }else if(m.type==="guess"&&room.status==="playing"&&room.phase==="draw"&&p.id!==room.drawerId){
  const guess=String(m.text||"").trim().slice(0,80);if(!guess)return;
  if(norm(guess)===norm(room.word)){
   if(room.guessed.has(p.id))return;room.guessed.add(p.id);const first=room.guessed.size===1;
   const points=first?100+Math.max(0,Math.floor((room.deadline-Date.now())/1000)):50;p.score+=points;
   const drawer=room.players.get(room.drawerId);if(drawer)drawer.score+=first?50:20;
   chat(room,"correct",p.name,"猜中了！ +"+points+" 分");send(ws,{type:"correct",word:room.word,points});broadcast(room,{type:"chat-line",line:room.chat.at(-1)});
   if(room.guessed.size>=room.players.size-1)endRound(room);else states(room);
  }else{chat(room,"guess",p.name,guess);broadcast(room,{type:"chat-line",line:room.chat.at(-1)});}
 }else if(m.type==="chat"&&(room.status==="lobby"||room.status==="playing")){
  const text=String(m.text||"").trim().slice(0,100);if(text){chat(room,"chat",p.name,text);broadcast(room,{type:"chat-line",line:room.chat.at(-1)});}
 }else if(m.type==="stroke"&&room.status==="playing"&&room.phase==="draw"&&room.drawerId===p.id){
  const s=m.stroke;if(!s?.from||!s?.to)return;
  const line={from:{x:cleanNum(s.from.x),y:cleanNum(s.from.y)},to:{x:cleanNum(s.to.x),y:cleanNum(s.to.y)},color:/^#[0-9a-f]{6}$/i.test(s.color)?s.color:"#26304a",size:Math.max(1,Math.min(30,Number(s.size)||4)),erase:!!s.erase};
  room.strokes.push(line);if(room.strokes.length>4000)room.strokes.splice(0,1000);
  for(const q of room.players.values())if(q.id!==p.id)send(q.ws,{type:"stroke",stroke:line});
 }else if(m.type==="clear"&&room.status==="playing"&&room.phase==="draw"&&room.drawerId===p.id){
  room.strokes=[];broadcast(room,{type:"clear"});
 }else if(m.type==="leave"){ws.closed=true;ws.socket.end();}
}

const server=http.createServer(async(req,res)=>{
 if(req.url==="/healthz"){res.writeHead(200,{"content-type":"application/json","cache-control":"no-store"});res.end(JSON.stringify({ok:true,rooms:rooms.size}));return;}
 let pathname;try{pathname=decodeURIComponent((req.url||"/").split("?")[0]);}catch{pathname="/";}
 const safe=pathname.replace(/\\/g,"/").split("/").filter(x=>x&&x!=="."&&x!=="..").join("/")||"index.html";
 const file=pathJoin(root,safe);
 try{const body=await readFile(file);res.writeHead(200,{"content-type":TYPES.get(extname(file))||"application/octet-stream","cache-control":"no-cache","x-content-type-options":"nosniff"});res.end(body);}
 catch{res.writeHead(404,{"content-type":"text/plain; charset=utf-8"});res.end("Not found");}
});
server.on("upgrade",(req,socket)=>{
 if((req.url||"").split("?")[0]!=="/ws"||!req.headers["sec-websocket-key"]){socket.destroy();return;}
 const accept=createHash("sha1").update(req.headers["sec-websocket-key"]+"258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
 socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "+accept+"\r\n\r\n");
 const ws={socket,buffer:Buffer.alloc(0),closed:false,playerId:"",roomCode:""};
 socket.on("data",chunk=>{
  ws.buffer=Buffer.concat([ws.buffer,chunk]);
  while(ws.buffer.length>=2){
   const b0=ws.buffer[0],b1=ws.buffer[1],op=b0&15,masked=!!(b1&128);let len=b1&127,off=2;
   if(len===126){if(ws.buffer.length<4)break;len=ws.buffer.readUInt16BE(2);off=4;}
   else if(len===127){if(ws.buffer.length<10)break;const n=ws.buffer.readBigUInt64BE(2);if(n>1048576n){socket.destroy();return;}len=Number(n);off=10;}
   if(len>1048576){socket.destroy();return;}const maskAt=off;if(masked)off+=4;if(ws.buffer.length<off+len)break;
   let data=ws.buffer.subarray(off,off+len);
   if(masked){const mask=ws.buffer.subarray(maskAt,maskAt+4);data=Buffer.from(data);for(let i=0;i<data.length;i++)data[i]^=mask[i%4];}
   ws.buffer=ws.buffer.subarray(off+len);
   if(op===8){ws.closed=true;socket.end();return;}if(op===9){socket.write(Buffer.from([0x8a,0]));continue;}if(op!==1)continue;
   try{handle(ws,JSON.parse(data.toString("utf8")));}catch{send(ws,{type:"error",message:"訊息格式錯誤，請重新連線。"});}
  }
 });
 socket.on("close",()=>{
  ws.closed=true;const room=roomAt(ws.roomCode),p=room?.players.get(ws.playerId);
  if(!p||p.ws!==ws)return;p.ws=null;p.timer=setTimeout(()=>removePlayer(room,p),30000);states(room);
 });
 socket.on("error",()=>{});
});
server.listen(PORT,"0.0.0.0",()=>console.log("Doodle party listening on "+PORT));
