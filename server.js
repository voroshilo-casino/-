const http = require('http');
const fs = require('fs');
const path = require('path');
const { randomInt, randomUUID } = require('crypto');
const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, 'public');
const rooms = new Map();
const symbols = ['🐒','🍌','🍓','🪙','🍾','👑','🧹'];
const multipliers = {'🐒':20,'🪙':15,'👑':10,'🧹':12,'🍌':8,'🍓':6,'🍾':5};
const json = (res, code, data) => { res.writeHead(code, {'content-type':'application/json; charset=utf-8','cache-control':'no-store','access-control-allow-origin':'*'}); res.end(JSON.stringify(data)); };
function body(req){ return new Promise((resolve,reject)=>{let s='';req.on('data',c=>{s+=c;if(s.length>1e6) reject(new Error('too large'));});req.on('end',()=>{try{resolve(s?JSON.parse(s):{});}catch(e){reject(e);}});}); }
function cleanName(s){return String(s||'Игрок').trim().replace(/[<>\u0000-\u001f]/g,'').slice(0,20)||'Игрок';}
function snapshot(room){
  const players=[...room.players.values()].map(p=>({id:p.id,name:p.name,balance:p.balance,spins:p.spins,bonusUsed:p.bonusUsed,onlineAt:p.onlineAt})).sort((a,b)=>b.balance-a.balance);
  return {code:room.code,players,jackpot:room.jackpot,events:room.events.slice(0,15),createdAt:room.createdAt};
}
function roomFor(code){return rooms.get(String(code||'').toUpperCase());}
function addEvent(room,text){room.events.unshift({text,at:Date.now()});room.events=room.events.slice(0,30);}
function serveStatic(req,res){
  const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const file=pathname==='/'?path.join(ROOT,'index.html'):path.join(ROOT,pathname.replace(/^\/+/,''));
  if(!file.startsWith(ROOT)){res.writeHead(403);return res.end('Forbidden');}
  fs.readFile(file,(err,data)=>{if(err){res.writeHead(404);return res.end('Not found');}const ext=path.extname(file);const type=ext==='.html'?'text/html; charset=utf-8':ext==='.css'?'text/css':ext==='.js'?'text/javascript':'application/octet-stream';res.writeHead(200,{'content-type':type,'cache-control':'no-store'});res.end(data);});
}
const server=http.createServer(async(req,res)=>{
  if(req.method==='OPTIONS'){res.writeHead(204,{'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type'});return res.end();}
  const url=new URL(req.url,'http://localhost');
  try{
    if(req.method==='POST'&&url.pathname==='/api/rooms'){
      const data=await body(req);let code;do{code=String(randomInt(100000,1000000));}while(rooms.has(code));
      const room={code,players:new Map(),jackpot:5000,events:[],createdAt:Date.now()};
      const player={id:randomUUID(),name:cleanName(data.name),balance:1000,spins:0,bonusUsed:false,onlineAt:Date.now()};room.players.set(player.id,player);rooms.set(code,room);addEvent(room,`${player.name} создал комнату. Турнир на 7 игроков открыт!`);
      return json(res,201,{playerId:player.id,state:snapshot(room)});
    }
    const m=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]+)(?:\/(join|spin|bonus))?$/i);
    if(m){const code=m[1].toUpperCase(),action=m[2],room=roomFor(code);if(!room)return json(res,404,{error:'Комната не найдена. Проверь код.'});
      if(req.method==='GET'&&!action)return json(res,200,{state:snapshot(room)});
      if(req.method==='POST'&&action==='join'){
        const data=await body(req);const name=cleanName(data.name);let existing=[...room.players.values()].find(p=>p.name.toLowerCase()===name.toLowerCase());
        if(existing){existing.onlineAt=Date.now();return json(res,200,{playerId:existing.id,state:snapshot(room),reconnected:true});}
        if(room.players.size>=7)return json(res,409,{error:'Комната заполнена: максимум 7 игроков.'});
        const p={id:randomUUID(),name,balance:1000,spins:0,bonusUsed:false,onlineAt:Date.now()};room.players.set(p.id,p);addEvent(room,`${name} присоединился к турниру.`);return json(res,201,{playerId:p.id,state:snapshot(room)});
      }
      if(req.method==='POST'&&action==='spin'){
        const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден. Зайди в комнату заново.'});
        const bet=Math.max(10,Math.min(100,Math.floor(Number(data.bet)||10)));if(p.balance<bet)return json(res,400,{error:'Не хватает виртуальных фишек.'});
        p.balance-=bet;room.jackpot+=Math.max(1,Math.floor(bet/5));const reels=Array.from({length:5},()=>symbols[randomInt(symbols.length)]);
        const counts={};reels.forEach(s=>counts[s]=(counts[s]||0)+1);const max=Math.max(...Object.values(counts));let win=0,story='В этот раз барабаны не улыбнулись.';
        if(reels.every(s=>s==='👑')){win=room.jackpot;room.jackpot=5000;story='ДЖЕКПОТ! Ворошило уже выбирает обои в Хабаровске!';}
        else if(max>=3){const sym=Object.keys(counts).find(k=>counts[k]===max);win=bet*(max===5?50:max===4?30:(multipliers[sym]||5));story=`${max} символа ${sym}! Зеленков аплодирует кружкой.`;}
        else if(max===2){win=bet*2;story='Пара! На бичпакет виртуально хватит.';}
        p.balance+=win;p.spins++;p.onlineAt=Date.now();addEvent(room,`${p.name}: ${win?`выигрыш ${win} фишек`:'без выигрыша'} — ${reels.join(' ')}`);
        return json(res,200,{reels,win,story,state:snapshot(room)});
      }
      if(req.method==='POST'&&action==='bonus'){
        const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});if(p.bonusUsed)return json(res,400,{error:'Бонус уже использован.'});p.bonusUsed=true;p.balance+=250;addEvent(room,`${p.name} получил бонус новичка +250 фишек.`);return json(res,200,{state:snapshot(room)});
      }
    }
    return serveStatic(req,res);
  }catch(e){return json(res,400,{error:'Не удалось обработать запрос.'});}
});
server.listen(PORT,()=>console.log(`Ворошило Казино запущено на порту ${PORT}`));
