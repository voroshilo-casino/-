const http = require('http');
const fs = require('fs');
const path = require('path');
const { randomInt, randomUUID } = require('crypto');
const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, 'public');
const rooms = new Map();
const SYMBOLS = ['monkey','banana','strawberry','armagnac','crown','gold','zelenkov','voroshilo'];
const FALLBACK_NAMES = ['Ворошило','Зеленков','Серёга_Золото','Клубнички','Мама_Денег','ПивнойБрат','Ярославль'];
const json = (res, code, data) => { res.writeHead(code, {'content-type':'application/json; charset=utf-8','cache-control':'no-store','access-control-allow-origin':'*'}); res.end(JSON.stringify(data)); };
function body(req){ return new Promise((resolve,reject)=>{let s='';req.on('data',c=>{s+=c;if(s.length>1e6) reject(new Error('too large'));});req.on('end',()=>{try{resolve(s?JSON.parse(s):{});}catch(e){reject(e);}});}); }
function cleanName(s){return String(s||'Игрок').trim().replace(/[<>\u0000-\u001f]/g,'').slice(0,20)||'Игрок';}
function snapshot(room){
 const players=[...room.players.values()].map(p=>({id:p.id,name:p.name,balance:p.balance,spins:p.spins,bonusUsed:p.bonusUsed,onlineAt:p.onlineAt})).sort((a,b)=>b.balance-a.balance);
 return {code:room.code,players,jackpot:room.jackpot,events:room.events.slice(0,15),createdAt:room.createdAt};
}
function roomFor(code){return rooms.get(String(code||'').toUpperCase());}
function addEvent(room,text){room.events.unshift({text,at:Date.now()});room.events=room.events.slice(0,30);}
function staticFile(req,res){
 let pathname; try{pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);}catch{res.writeHead(400);return res.end('Bad request');}
 const file=pathname==='/'?path.join(ROOT,'index.html'):path.resolve(ROOT,'.'+pathname);
 if(!file.startsWith(ROOT)){res.writeHead(403);return res.end('Forbidden');}
 fs.readFile(file,(err,data)=>{if(err){res.writeHead(404);return res.end('Not found');}
 const ext=path.extname(file);const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
 res.writeHead(200,{'content-type':types[ext]||'application/octet-stream','cache-control':'no-store'});res.end(data);});
}
function makeSpin(){
 // Exactly 1 in 100 outcomes is the jackpot; 29 ordinary wins + 70 losses.
 const draw=randomInt(100);
 if(draw===0){
   const grid=Array.from({length:3},()=>Array.from({length:5},()=>SYMBOLS[randomInt(SYMBOLS.length)]));
   grid[1]=Array(5).fill('voroshilo');
   return {grid,win:true,jackpot:true,row:1,symbol:'voroshilo'};
 }
 if(draw<=29){
   const grid=Array.from({length:3},()=>Array.from({length:5},()=>SYMBOLS[randomInt(SYMBOLS.length)]));
   const row=randomInt(3), symbol=SYMBOLS[randomInt(SYMBOLS.length)];
   const count=3+randomInt(3);
   const cols=[0,1,2,3,4].sort(()=>Math.random()-.5).slice(0,count);
   cols.forEach(c=>grid[row][c]=symbol);
   return {grid,win:true,jackpot:false,row,symbol};
 }
 let grid;
 for(let attempt=0;attempt<100;attempt++){
   grid=Array.from({length:3},()=>Array.from({length:5},()=>SYMBOLS[randomInt(SYMBOLS.length)]));
   const hasLine=grid.some(row=>SYMBOLS.some(sym=>row.filter(x=>x===sym).length>=3));
   if(!hasLine)return {grid,win:false,jackpot:false};
 }
 return {grid:[['monkey','banana','strawberry','armagnac','crown'],['gold','zelenkov','voroshilo','monkey','banana'],['strawberry','armagnac','crown','gold','zelenkov']],win:false,jackpot:false};
}

const server=http.createServer(async(req,res)=>{
 if(req.method==='OPTIONS'){res.writeHead(204,{'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type'});return res.end();}
 const url=new URL(req.url,'http://localhost');
 try{
  if(req.method==='POST'&&url.pathname==='/api/rooms'){
   const data=await body(req);let code;do{code=String(randomInt(100000,1000000));}while(rooms.has(code));
   const room={code,players:new Map(),jackpot:5000,events:[],createdAt:Date.now()};
   const p={id:randomUUID(),name:cleanName(data.name),balance:1000,spins:0,bonusUsed:false,onlineAt:Date.now()};room.players.set(p.id,p);rooms.set(code,room);addEvent(room,`${p.name} создал комнату. До 7 игроков!`);
   return json(res,201,{playerId:p.id,state:snapshot(room)});
  }
  const m=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]+)(?:\/(join|spin|bonus))?$/i);
  if(m){const code=m[1].toUpperCase(),action=m[2],room=roomFor(code);if(!room)return json(res,404,{error:'Комната не найдена. Проверь код.'});
   if(req.method==='GET'&&!action)return json(res,200,{state:snapshot(room)});
   if(req.method==='POST'&&action==='join'){
    const data=await body(req),name=cleanName(data.name);let old=[...room.players.values()].find(p=>p.name.toLowerCase()===name.toLowerCase());
    if(old){old.onlineAt=Date.now();return json(res,200,{playerId:old.id,state:snapshot(room),reconnected:true});}
    if(room.players.size>=7)return json(res,409,{error:'Комната заполнена: максимум 7 игроков.'});
    const p={id:randomUUID(),name,balance:1000,spins:0,bonusUsed:false,onlineAt:Date.now()};room.players.set(p.id,p);addEvent(room,`${name} присоединился к игре.`);return json(res,201,{playerId:p.id,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='spin'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден. Зайди в комнату заново.'});
    const bet=Math.max(10,Math.min(100,Math.floor(Number(data.bet)||10)));if(p.balance<bet)return json(res,400,{error:'Не хватает виртуальных фишек.'});
    p.balance-=bet;room.jackpot+=Math.max(1,Math.floor(bet/5));
    const result=makeSpin();let win=0,story='Мимо! Обезьянки утащили удачу. Следующий прокрут?';
    if(result.jackpot){win=room.jackpot;room.jackpot=5000;story='ВОРОШИЛО: «ТАК, СТОП! ЭТО НЕ ВЫИГРЫШ — ЭТО ВОРОШИЛО ПРИШЁЛ ЗА СВОИМ! ЗАБИРАЙ ДЖЕКПОТ, ПОКА ЗЕЛЕНКОВ НЕ ПЕРЕДУМАЛ!»';}
    else if(result.win){const count=result.grid[result.row].filter(x=>x===result.symbol).length;const mult=count===5?15:count===4?7:3;win=bet*mult;story=`${count} символа «${result.symbol}» на линии! Ворошило одобряет: +${win} фишек.`;}
    p.balance+=win;p.spins++;p.onlineAt=Date.now();addEvent(room,`${p.name}: ${result.jackpot?'ДЖЕКПОТ!':win?`выигрыш ${win}`:'без выигрыша'} фишек.`);
    return json(res,200,{grid:result.grid,win,jackpot:!!result.jackpot,story,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='bonus'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});if(p.bonusUsed)return json(res,400,{error:'Бонус уже использован.'});p.bonusUsed=true;p.balance+=250;addEvent(room,`${p.name} получил бонус +250 фишек.`);return json(res,200,{state:snapshot(room)});
   }
  }
  return staticFile(req,res);
 }catch(e){console.error(e);return json(res,400,{error:'Не удалось обработать запрос.'});}
});
server.listen(PORT,()=>console.log(`Ворошило Казино запущено на порту ${PORT}`));
