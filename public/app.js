const $=id=>document.getElementById(id);
let strokeCache=[];
let playerId=localStorage.getItem("doodle-player-id")||crypto.randomUUID();localStorage.setItem("doodle-player-id",playerId);
let myName=localStorage.getItem("doodle-name")||"",currentCode="",state=null,ws=null,retry=null,connected=false,pending=null,lastChatId="",previousStage="",drawing=false,previousPoint=null,erase=false,canvasReady=false,countdown=null;
$("codeInput").value=(new URLSearchParams(location.search).get("room")||"").toUpperCase();
$("nameCreate").value=myName;$("nameJoin").value=myName;
function screen(id){["startScreen","roomScreen","gameScreen"].forEach(x=>$(x).classList.toggle("show",x===id))}
function err(text,where="startError"){const el=$(where);el.textContent=text;el.classList.add("show")}
function connect(){
 if(ws&&(ws.readyState===WebSocket.OPEN||ws.readyState===WebSocket.CONNECTING))return;
 const proto=location.protocol==="https:"?"wss:":"ws:";ws=new WebSocket(proto+"//"+location.host+"/ws");
 ws.onopen=()=>{connected=true;if(currentCode){pending=null;ws.send(JSON.stringify({type:"join",code:currentCode,playerId,name:myName}))}else if(pending){ws.send(JSON.stringify(pending));pending=null}};
 ws.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch{return}
  if(m.type==="error"){if(currentCode&&!state)currentCode="";err(m.message,currentCode?"gameTip":"startError");return}
  if(m.type==="joined"){currentCode=m.code;playerId=m.playerId;localStorage.setItem("doodle-player-id",playerId);const u=new URL(location.href);u.searchParams.set("room",currentCode);history.replaceState({},"",u)}
  else if(m.type==="state")render(m);else if(m.type==="stroke")segment(m.stroke);else if(m.type==="clear")clearCanvas();
  else if(m.type==="chat-line")appendChat(m.line);else if(m.type==="correct"){$("gameTip").textContent="猜中了「"+m.word+"」！ +"+m.points+" 分 ✨";$("gameTip").style.color="#269a77"}
 };
 ws.onclose=()=>{connected=false;if(currentCode){$("gameTip").textContent="連線中斷，正在重新連線…";clearTimeout(retry);retry=setTimeout(connect,1200)}};
 ws.onerror=()=>{};
}
function send(o){if(ws&&ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(o));else{pending=o;connect()}}
connect();
function clearError(){$("startError").classList.remove("show")}
$("createBtn").onclick=()=>{const n=$("nameCreate").value.trim();if(!n)return err("先取個暱稱再開房吧 🙂");myName=n.slice(0,18);localStorage.setItem("doodle-name",myName);send({type:"create",playerId,name:myName})};
$("joinBtn").onclick=()=>{const n=$("nameJoin").value.trim(),c=$("codeInput").value.trim().toUpperCase();clearError();if(!n)return err("先輸入你的暱稱。");if(!/^[A-Z0-9]{5}$/.test(c))return err("房間代碼是 5 個英數字。");myName=n.slice(0,18);localStorage.setItem("doodle-name",myName);currentCode=c;send({type:"join",code:c,playerId,name:myName})};
$("codeInput").oninput=e=>e.target.value=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,5);
$("nameCreate").onkeydown=e=>{if(e.key==="Enter")$("createBtn").click()};$("nameJoin").onkeydown=e=>{if(e.key==="Enter")$("joinBtn").click()};
$("copyBtn").onclick=async()=>{try{await navigator.clipboard.writeText(currentCode);$("copyBtn").textContent="已複製 ✓";setTimeout(()=>$("copyBtn").textContent="複製房間代碼",1600)}catch{prompt("複製房間代碼",currentCode)}};
$("startBtn").onclick=()=>send({type:"start"});
$("leaveBtn").onclick=()=>{send({type:"leave"});currentCode="";state=null;history.replaceState({},"",location.pathname);if(ws){ws.close();ws=null}clearTimeout(retry);screen("startScreen");setTimeout(connect,100)};
function render(s){
 const stageChanged=previousStage!==s.phase;previousStage=s.phase;state=s;
 $("roomCode").textContent=s.code;$("playerCount").textContent="("+s.players.length+" / 10)";
 $("roomSub").textContent=s.status==="lobby"?"房間代碼給朋友，至少 2 位就能開始":s.status==="finished"?"本局完成！":"正在遊戲中";
 $("playerList").replaceChildren(...s.players.map((p,i)=>{const c=document.createElement("div");c.className="player-card";const a=document.createElement("div");a.className="avatar";a.textContent=["🐱","🦊","🐸","🐼","🐙","🐰","🐻","🐧","🦄","🦋"][i%10];const d=document.createElement("div");d.style.minWidth="0";const n=document.createElement("div");n.className="player-name";n.textContent=p.name+(p.id===s.hostId?" 👑":"");const r=document.createElement("div");r.className="role";r.textContent=p.connected?"已連線":"重新連線中…";d.append(n,r);c.append(a,d);return c}));
 if(s.status==="lobby"){screen("roomScreen");$("startBtn").disabled=s.hostId!==playerId||s.players.length<2;$("startBtn").textContent=s.players.length<2?"等朋友加入（至少 2 人）":s.hostId===playerId?"開始遊戲":"等待房主開始";$("lobbyHint").textContent=s.hostId===playerId?"大家到齊後，按下開始遊戲！":"等待房主開始遊戲…";return}
 screen("gameScreen");const drawer=s.drawerName||"畫家";
 $("roundLabel").textContent=s.status==="finished"?"遊戲結束":"第 "+s.round+" / "+s.roundTotal+" 回合";
 $("drawerLabel").textContent=s.status==="finished"?"所有人都畫過一題了！":s.isDrawer?"輪到你畫啦 ✨":"🎨 "+drawer+" 正在畫";
 $("phaseLabel").textContent=s.phase==="choose"?(s.isDrawer?"請挑選題目":"畫家正在看題目…"):s.phase==="draw"?(s.isDrawer?"你看到題目了，別讓大家看到字！":"快猜畫面裡是什麼"):s.phase==="reveal"?"答案揭曉":s.status==="finished"?"最終積分":"遊戲進行中";
 $("wordHint").textContent=s.phase==="reveal"?"答案："+s.word:s.isDrawer&&s.phase==="draw"?s.word:s.hint||"—";
 $("gameTip").textContent=s.status==="finished"?"最高分玩家："+(s.players.slice().sort((a,b)=>b.score-a.score)[0]?.name||"—"):s.isDrawer?(s.phase==="draw"?"畫快一點，朋友在等你給提示！":"選題後開始作畫"):"猜對得分，速度越快分數越高 ✨";$("gameTip").style.color="";
 $("chooseOverlay").classList.toggle("show",s.phase==="choose"&&s.isDrawer);
 $("wordOptions").replaceChildren(...(s.isDrawer?s.wordOptions:[]).map(word=>{const b=document.createElement("button");b.className="word-option";b.textContent=word;b.onclick=()=>send({type:"pick",word});return b}));
 const canDraw=!!(s.isDrawer&&s.phase==="draw");["brushBtn","eraserBtn","colorPick","sizePick","clearBtn"].forEach(id=>$(id).disabled=!canDraw);
 $("chatInput").placeholder=s.status==="finished"?"這場已結束":s.phase==="draw"&&s.isDrawer?"你是畫家，不能猜自己的題目":"輸入猜測或聊天…";
 $("chatInput").disabled=s.status==="finished"||(s.phase==="draw"&&s.isDrawer);
 $("scores").replaceChildren(...s.players.slice().sort((a,b)=>b.score-a.score).map((p,i)=>{const r=document.createElement("div");r.className="score-row"+(p.id===playerId?" me":"");const dot=document.createElement("span");dot.className="score-dot"+(p.connected?"":" off");const n=document.createElement("span");n.textContent=(i===0&&p.score>0?"🏅 ":"")+p.name+(p.id===s.drawerId&&s.status==="playing"?" ✎":"");const score=document.createElement("span");score.className="score-num";score.textContent=p.score+" 分";r.append(dot,n,score);return r}));
 if(stageChanged&&canvasReady){if(s.phase==="choose"||s.phase==="reveal"||(s.phase==="draw"&&s.isDrawer))clearCanvas();else redraw(s.strokes||[])}else if(!canvasReady)setupCanvas();else if(stageChanged&&s.phase==="draw"&&!s.isDrawer)redraw(s.strokes||[]);
 if(lastChatId!==(s.chat.at(-1)?.id||"")){$("chatLog").replaceChildren();s.chat.forEach(appendChat);lastChatId=s.chat.at(-1)?.id||""}
 updateTimer();
}
function appendChat(line){if(!line||document.querySelector('[data-chat-id="'+CSS.escape(line.id)+'"]'))return;const log=$("chatLog"),row=document.createElement("div");row.dataset.chatId=line.id;row.className="chatline "+(line.kind==="system"?"system":line.kind==="correct"?"correct":"");if(line.kind==="system")row.textContent=line.text;else{const w=document.createElement("span");w.className="who";w.textContent=line.name+": ";const t=document.createElement("span");t.textContent=line.text;row.append(w,t)}log.append(row);log.scrollTop=log.scrollHeight}
function updateTimer(){clearInterval(countdown);const tick=()=>{if(!state?.deadline||state.status==="finished"){$("timer").textContent="—";$("timer").classList.remove("hot");return}const n=Math.max(0,Math.ceil((state.deadline-Date.now())/1000));$("timer").textContent=Math.floor(n/60)+":"+String(n%60).padStart(2,"0");$("timer").classList.toggle("hot",n<=10)};tick();countdown=setInterval(tick,250)}
const board=$("board"),ctx=board.getContext("2d");
function setupCanvas(){const r=board.getBoundingClientRect();if(!r.width)return;const d=window.devicePixelRatio||1;board.width=Math.round(r.width*d);board.height=Math.round(r.height*d);ctx.setTransform(d,0,0,d,0,0);ctx.lineCap="round";ctx.lineJoin="round";canvasReady=true}
function clearCanvas(){if(!canvasReady)setupCanvas();const r=board.getBoundingClientRect();ctx.clearRect(0,0,r.width,r.height);strokeCache=[]}
function segment(s){if(!canvasReady)setupCanvas();const r=board.getBoundingClientRect();ctx.save();ctx.globalCompositeOperation=s.erase?"destination-out":"source-over";ctx.strokeStyle=s.color;ctx.lineWidth=s.size;ctx.beginPath();ctx.moveTo(s.from.x*r.width,s.from.y*r.height);ctx.lineTo(s.to.x*r.width,s.to.y*r.height);ctx.stroke();ctx.restore();strokeCache.push(s)}
function redraw(lines){clearCanvas();(lines||[]).forEach(segment)}
window.addEventListener("resize",()=>{if(state){const saved=strokeCache.slice();setupCanvas();redraw(saved)}});
function point(e){const r=board.getBoundingClientRect();return{x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))}}
function stroke(a,b){const s={from:a,to:b,color:$("colorPick").value,size:Number($("sizePick").value),erase};segment(s);send({type:"stroke",stroke:s})}
board.onpointerdown=e=>{if(!state?.isDrawer||state.phase!=="draw")return;e.preventDefault();board.setPointerCapture(e.pointerId);drawing=true;previousPoint=point(e);stroke(previousPoint,previousPoint)};
board.onpointermove=e=>{if(!drawing||!previousPoint)return;const p=point(e);stroke(previousPoint,p);previousPoint=p};
function stop(){drawing=false;previousPoint=null}board.onpointerup=stop;board.onpointercancel=stop;
$("clearBtn").onclick=()=>{clearCanvas();send({type:"clear"})};
$("brushBtn").onclick=()=>{erase=false;$("brushBtn").classList.add("active");$("eraserBtn").classList.remove("active")};
$("eraserBtn").onclick=()=>{erase=true;$("eraserBtn").classList.add("active");$("brushBtn").classList.remove("active")};
$("chatForm").onsubmit=e=>{e.preventDefault();const input=$("chatInput"),text=input.value.trim();if(!text)return;if(state?.phase==="draw"&&!state.isDrawer)send({type:"guess",text});else send({type:"chat",text});input.value=""};
