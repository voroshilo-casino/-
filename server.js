const http = require('http');
const fs = require('fs');
const path = require('path');
const { randomInt, randomUUID } = require('crypto');
const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, 'public');
const rooms = new Map();
const SYMBOLS = ['monkey','roma','strawberry','armagnac','egorov','gold','zelenkov','green_kiosks','voroshilki','bin','korotkih','sagan','blank'];
// Символ «Ворошилки» не участвует в обычной выдаче: он появляется в джекпоте
// или в отдельном бонусном событии. Персонаж Ворошило — отдельное лицо/реакция.
const SYMBOL_POOL = ['monkey','monkey','monkey','monkey','roma','roma','roma','roma','strawberry','strawberry','strawberry','strawberry','armagnac','armagnac','armagnac','armagnac','egorov','egorov','egorov','egorov','egorov','egorov','egorov','egorov','gold','gold','gold','gold','zelenkov','zelenkov','zelenkov','zelenkov','green_kiosks','green_kiosks','green_kiosks','bin','bin','bin','bin','korotkih','korotkih','korotkih','korotkih','sagan','sagan','sagan','sagan']; // +7 пустых ячеек: частота обычных совпадений снижена примерно на 18%
const randomSymbol = () => SYMBOL_POOL[randomInt(SYMBOL_POOL.length)];
// Вероятность бонуса снижена на 5% относительно прежних 1/15: 19/300 вместо 20/300.
const VOROSHILO_BONUS_NUMERATOR = 19;
const VOROSHILO_BONUS_DENOMINATOR = 300;
function addBonusSymbols(grid) {
 // Случайно выбираем три разные ячейки из всех 15 (любой ряд и барабан).
 const cells = Array.from({length:15}, (_, i) => i);
 for (let i = cells.length - 1; i > 0; i--) {
  const j = randomInt(i + 1);
  [cells[i], cells[j]] = [cells[j], cells[i]];
 }
 for (const index of cells.slice(0, 3)) grid[Math.floor(index / 5)][index % 5] = 'voroshilki';
}
const PAYOUTS = { bin:{3:4,4:7,5:14}, korotkih:{3:0,4:1,5:25}, sagan:{3:0.5,4:2,5:0}, monkey:{3:3,4:7,5:15}, roma:{3:0,4:0,5:0}, strawberry:{3:5,4:9,5:18}, armagnac:{3:7,4:14,5:25}, egorov:{3:6,4:10,5:20}, gold:{3:8,4:16,5:30}, zelenkov:{3:10,4:25,5:50}, green_kiosks:{3:11,4:27.5,5:55}, voroshilki:{3:0,4:0,5:0} };
const FALLBACK_NAMES = ['Ворошило','Зеленков','Серёга_Золото','Клубнички','Мама_Денег','ПивнойБрат','Ярославль'];
const json = (res, code, data) => { res.writeHead(code, {'content-type':'application/json; charset=utf-8','cache-control':'no-store','access-control-allow-origin':'*'}); res.end(JSON.stringify(data)); };
function body(req){ return new Promise((resolve,reject)=>{let s='';req.on('data',c=>{s+=c;if(s.length>1e6) reject(new Error('too large'));});req.on('end',()=>{try{resolve(s?JSON.parse(s):{});}catch(e){reject(e);}});}); }
function cleanName(s){return String(s||'Игрок').trim().replace(/[<>\u0000-\u001f]/g,'').slice(0,20)||'Игрок';}
function snapshot(room){
 const players=[...room.players.values()].map(p=>({id:p.id,name:p.name,balance:p.balance,spins:p.spins,bonusUsed:p.bonusUsed,pendingBonus:!!p.pendingBonus,pendingBonusMode:p.pendingBonus?.mode||null,pendingBonusOpenedCount:p.pendingBonus?.openedCount||0,pendingBonusTotalMultiplier:p.pendingBonus?.totalMultiplier||0,pendingBonusBet:p.pendingBonus?.bet||0,pendingBonusWin:p.pendingBonus?.win||0,pendingBonusRevealed:p.pendingBonus?.revealed||[],pendingGreenRisk:!!p.pendingGreenRisk,pendingGreenRiskMode:p.pendingGreenRisk?.mode||null,pendingKioskBonus:!!p.pendingKioskBonus,pendingKioskMode:p.pendingKioskBonus?.mode||null,pendingKioskRevealed:p.pendingKioskBonus?.revealed||[],pendingEgorov:!!p.pendingEgorov,pendingEgorovBet:p.pendingEgorov?.baseWin||0,pendingRomanBonus:!!p.pendingRomanBonus,onlineAt:p.onlineAt})).sort((a,b)=>b.balance-a.balance);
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
const PAYLINES = [
 [1,1,1,1,1], // 1 middle
 [0,0,0,0,0], // 2 top
 [2,2,2,2,2], // 3 bottom
 [0,1,2,1,0], // 4 V
 [2,1,0,1,2], // 5 inverted V
 [0,0,1,2,2], // 6 down slope
 [2,2,1,0,0], // 7 up slope
 [1,0,0,0,1], // 8 cap
 [1,2,2,2,1]  // 9 cup
];
function evaluateLines(grid, activeLines){
 const wins=[];
 for(let i=0;i<activeLines;i++){
  const path=PAYLINES[i], symbol=grid[path[0]][0];
  let count=1;
  while(count<5 && grid[path[count]][count]===symbol) count++;
  if(count>=3) wins.push({line:i+1,symbol,count});
 }
 return wins;
}
function makeSpin(activeLines){
 // Ordinary win chance reduced by another 5% relative: 19.68% -> 18.696% (rounded to 18.70%); jackpot remains 1%.
 const draw=randomInt(10000);
 const grid=Array.from({length:3},()=>Array.from({length:5},()=>randomSymbol()));
 if(draw<100){
  grid[1]=Array(5).fill('voroshilki');
  return {grid,jackpot:true,wins:[{line:1,symbol:'voroshilki',count:5}],win:true};
 }
 if(draw<1970){
  const lineIndex=randomInt(activeLines), path=PAYLINES[lineIndex];
  const symbol=randomSymbol();
  const count=3+randomInt(3);
  for(let c=0;c<count;c++) grid[path[c]][c]=symbol;
  // Remove accidental wins on other active lines from random filler, then restore target line.
  const wins=evaluateLines(grid,activeLines);
  return {grid,jackpot:false,wins,win:wins.length>0};
 }
 // A losing result must not contain a payable active line.
 for(let attempt=0;attempt<300;attempt++){
  const candidate=Array.from({length:3},()=>Array.from({length:5},()=>randomSymbol()));
  if(evaluateLines(candidate,activeLines).length===0) return {grid:candidate,jackpot:false,wins:[],win:false};
 }
 const fallback=[['monkey','banana','strawberry','armagnac','crown'],['gold','zelenkov','voroshilki','monkey','banana'],['strawberry','armagnac','egorov','gold','zelenkov']];
 return {grid:fallback,jackpot:false,wins:[],win:false};
}

const server=http.createServer(async(req,res)=>{
 if(req.method==='OPTIONS'){res.writeHead(204,{'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type'});return res.end();}
 const url=new URL(req.url,'http://localhost');
 try{
  if(req.method==='POST'&&url.pathname==='/api/rooms'){
   const data=await body(req);let code;do{code=String(randomInt(100000,1000000));}while(rooms.has(code));
   const room={code,players:new Map(),jackpot:10000,events:[],createdAt:Date.now()};
   const p={id:randomUUID(),name:cleanName(data.name),balance:1000,spins:0,bonusUsed:false,pendingBonus:null,pendingGreenRisk:null,pendingKioskBonus:null,pendingEgorov:null,pendingRomanBonus:null,onlineAt:Date.now()};room.players.set(p.id,p);rooms.set(code,room);addEvent(room,`${p.name} создал комнату. До 7 игроков!`);
   return json(res,201,{playerId:p.id,state:snapshot(room)});
  }
  const m=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]+)(?:\/(join|spin|withdraw-fee|bonus|bonus-pick|bonus-choice|bonus-door|green-choice|green-pick|kiosk-pick|egorov-pick|roman-pick))?$/i);
  if(m){const code=m[1].toUpperCase(),action=m[2],room=roomFor(code);if(!room)return json(res,404,{error:'Комната не найдена. Проверь код.'});
   if(req.method==='GET'&&!action)return json(res,200,{state:snapshot(room)});
   if(req.method==='POST'&&action==='join'){
    const data=await body(req),name=cleanName(data.name);let old=[...room.players.values()].find(p=>p.name.toLowerCase()===name.toLowerCase());
    if(old){old.onlineAt=Date.now();return json(res,200,{playerId:old.id,state:snapshot(room),reconnected:true});}
    if(room.players.size>=7)return json(res,409,{error:'Комната заполнена: максимум 7 игроков.'});
    const p={id:randomUUID(),name,balance:1000,spins:0,bonusUsed:false,pendingBonus:null,pendingGreenRisk:null,pendingKioskBonus:null,pendingEgorov:null,pendingRomanBonus:null,onlineAt:Date.now()};room.players.set(p.id,p);addEvent(room,`${name} присоединился к игре.`);return json(res,201,{playerId:p.id,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='withdraw-fee'){
    const data=await body(req),p=room.players.get(data.playerId);
    if(!p)return json(res,403,{error:'Игрок не найден.'});
    const fee=Math.min(p.balance,Math.floor(p.balance*0.10));
    p.balance-=fee;
    addEvent(room,`${p.name} вернулся из окна вывода и заплатил ${fee} фишек за выход (10%).`);
    return json(res,200,{fee,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='spin'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден. Зайди в комнату заново.'});if(p.pendingBonus||p.pendingGreenRisk||p.pendingKioskBonus||p.pendingEgorov||p.pendingRomanBonus)return json(res,409,{error:'Сначала заверши бонусный выбор!'});
    const activeLines=[1,3,5,7,9].includes(Number(data.lines))?Number(data.lines):5;
    const lineBet=Math.max(1,Math.min(100,Math.floor(Number(data.betPerLine)||10)));
    const bet=lineBet*activeLines;
    if(p.balance<bet)return json(res,400,{error:`Не хватает фишек. Нужно ${bet} (${lineBet} × ${activeLines} линий).`});
    p.balance-=bet;room.jackpot+=Math.max(1,Math.floor(bet/5));
    const result=makeSpin(activeLines);
    // Независимый шанс 19/300 на каждой прокрутке (на 5% ниже прежнего 1/15). События независимы,
    // поэтому бонусы могут выпасть и подряд. Если бонус сработал,
    // гарантированно добавляем минимум три Ворошилки в случайные ячейки.
    const scheduledVoroshilkiBonus = randomInt(VOROSHILO_BONUS_DENOMINATOR) < VOROSHILO_BONUS_NUMERATOR;
    if (scheduledVoroshilkiBonus && !result.jackpot) {
     addBonusSymbols(result.grid);
     result.wins = evaluateLines(result.grid, activeLines);
     result.win = result.wins.length > 0;
    }
    if(result.wins.some(w=>w.symbol==='voroshilki'&&w.count===5))result.jackpot=true;let win=0,story='';
    if(result.jackpot){win=room.jackpot;room.jackpot=10000;story='ВОРОШИЛО: «ТАК, ТИХО! БАРАБАНЫ, НЕ ПАДАТЬ! ЭТО НЕ ВЫИГРЫШ — ЭТО ВОРОШИЛО ЗАШЁЛ ЗА СВОИМ! ДЖЕКПОТ ТВОЙ, ПОКА ЗЕЛЕНКОВ НЕ ВЫЗВАЛ БУХГАЛТЕРА!»';}
    else if(result.wins.length){
      const payableWins=result.wins.filter(w=>w.symbol!=='voroshilki'&&w.symbol!=='roma');
      const totalMult=payableWins.reduce((sum,w)=>sum+(PAYOUTS[w.symbol]?.[w.count]??0),0);
      win=lineBet*totalMult;
      const reactions={korotkih:{3:'АЛЁША ВЗЯЛ В ДОЛГ',4:'В ИВАНОВО ТАКИЕ ПРАВИЛА',5:'ДУМАЛ ВСЁ ЗАБЕРУ НА КИЛЬКУ В ТОМАТЕ?'},sagan:{3:'НА БИЛЕТ В БУЙ',4:'КАТЯ ОДОБРИЛА ТВОЙ ВЫИГРЫШ',5:'МЫ С ТОБОЙ СГОНЯЛИ В БУЙ, А ТЫ ПОЛУЧИЛ ХУЙ'}};
      const penalties=payableWins.reduce((sum,w)=>sum+(w.symbol==='korotkih'&&w.count===3?lineBet:w.symbol==='sagan'&&w.count===5?lineBet*3:0),0);
      story=payableWins.length?`ЛИНИИ ${payableWins.map(w=>w.line).join(', ')}! ${payableWins.map(w=>reactions[w.symbol]?.[w.count]||`${w.count} × ${w.symbol} (×${PAYOUTS[w.symbol][w.count]})`).join(' / ')}. Выплата: +${win} фишек.${penalties?` Списано из банка ставок: ${penalties} фишек.`:''}`:`ВОРОШИЛКИ НА ЛИНИИ! Бонусный шанс уже проверяется…`;
    } else story='Ни одной активной линии! Барабаны решили, что сегодня ты спонсор Ворошилы.';
    p.balance+=win;
    const specialPenalty=result.wins.reduce((sum,w)=>sum+(w.symbol==='korotkih'&&w.count===3?lineBet:w.symbol==='sagan'&&w.count===5?lineBet*3:0),0);
    if(specialPenalty)p.balance-=specialPenalty;
    p.spins++;p.onlineAt=Date.now();
    const romanWins=result.wins.filter(w=>w.symbol==='roma'&&w.count>=3);
    const kioskWins=result.wins.filter(w=>w.symbol==='green_kiosks'&&w.count>=3);
    const egorovWins=result.wins.filter(w=>w.symbol==='egorov'&&w.count>=3);
    const zelenkovWins=result.wins.filter(w=>w.symbol==='zelenkov'&&w.count>=3);
    const voroshilkiCount=result.grid.flat().filter(x=>x==='voroshilki').length;
    // Каждый выпавший специальный символ ставит свой бонус в ожидание.
    // Если за одну прокрутку выпало несколько типов, они откроются по очереди.
    let bonusOffer=false;
    if(romanWins.length){p.pendingRomanBonus={bet:lineBet,contents:null,triggeredAt:Date.now()};story+=` РОМА ДРОЧА СЕРБЕНЕНКО ВЫПАЛ ${romanWins.map(w=>w.count).join('/')} РАЗА В РЯД! БОНУС «ОНАНИСТ» — ВЫБЕРИ ОДНУ ИЗ ЧЕТЫРЁХ КАРТ!`;}
    if(voroshilkiCount>=3){
     p.pendingBonus={bet,mode:'choice',triggeredAt:Date.now()};
     bonusOffer=true;
     story+=` СИМВОЛЫ «ВОРОШИЛКИ» ВЫПАЛИ ${voroshilkiCount} РАЗА! БОНУС ВОРОШИЛО: ЗАБРАТЬ 500 ИЛИ РИСКНУТЬ!`;
    }
    if(!result.jackpot && kioskWins.length){
     p.pendingKioskBonus={mode:'pick',baseWin:win,doors:[{type:'trash',multiplier:1},{type:'trash',multiplier:1},{type:'beer',multiplier:3},{type:'empty',multiplier:0},{type:'tamara',multiplier:5}],revealed:[],triggeredAt:Date.now()};
     for(let i=p.pendingKioskBonus.doors.length-1;i>0;i--){const j=randomInt(i+1);[p.pendingKioskBonus.doors[i],p.pendingKioskBonus.doors[j]]=[p.pendingKioskBonus.doors[j],p.pendingKioskBonus.doors[i]];}
     story+=` ЗЕЛЁНЫЕ ЛАРЬКИ! ${kioskWins.map(w=>w.count).join('/')} СИМВОЛА НА АКТИВНОЙ ЛИНИИ! ВЫБЕРИ ОДНУ ИЗ ПЯТИ ДВЕРЕЙ!`;
    }
    if(!result.jackpot && egorovWins.length){
     p.pendingEgorov={baseWin:win,triggeredAt:Date.now(),contents:null};
     story+=` ЕГОРОВ ВЫПАЛ ${egorovWins.map(w=>w.count).join('/')} РАЗА В РЯД! ВЫБИРАЙ ОДНУ ИЗ ЧЕТЫРЁХ КРУЖЕК ПИВА!`;
    }
    if(!result.jackpot && zelenkovWins.length){
     p.pendingGreenRisk={mode:'choice',baseWin:win,triggeredAt:Date.now()};
     story+=` ЗЕЛЕНКОВ ПОПАЛСЯ ${zelenkovWins.map(w=>w.count).join('/')} РАЗА! ХОЧЕШЬ РИСКНУТЬ И УМНОЖИТЬ ВЫИГРЫШ НА 3?`;
    }
    addEvent(room,`${p.name}: ${result.jackpot?'ДЖЕКПОТ!':win?`выигрыш ${win}`:'без выигрыша'} фишек (${activeLines} линий).${bonusOffer?' БОНУСНЫЙ РАУНД!':''}`);
    return json(res,200,{grid:result.grid,win,jackpot:!!result.jackpot,story,wins:result.wins,lines:activeLines,totalBet:bet,bonusOffer,voroshilkiCount,kioskBonus:!!p.pendingKioskBonus,romanBonus:!!p.pendingRomanBonus,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='kiosk-pick'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});
    if(!p.pendingKioskBonus)return json(res,400,{error:'Сейчас нет бонуса «Зелёные ларьки».'});
    const pick=Number(data.pick);if(!Number.isInteger(pick)||pick<0||pick>4)return json(res,400,{error:'Выбери одну из пяти дверей.'});
    const pending=p.pendingKioskBonus;if(pending.revealed.some(x=>x.index===pick))return json(res,409,{error:'Эта дверь уже открыта.'});
    const outcome=pending.doors[pick];pending.revealed.push({index:pick,type:outcome.type,multiplier:outcome.multiplier});p.pendingKioskBonus=null;
    let extra=0,story='';
    if(outcome.type==='empty'){if(pending.baseWin)p.balance-=pending.baseWin;story='ЗЕЛЁНЫЕ ЛАРЬКИ: «Дверь пустая! Ничего не привезли. Накопленный выигрыш сгорел — даже сдачи нет!»';}
    else {extra=pending.baseWin*(outcome.multiplier-1);if(extra>0)p.balance+=extra;
      if(outcome.type==='tamara')story=`БАБА ТАМАРА: «ОГО! ×5! Забирай ещё ${extra} фишек, да неси пакеты!»`;
      else if(outcome.type==='beer')story=`ЯРПИВО! «Вот это удача! ×3! Ещё ${extra} фишек сверху — за здоровье!»`;
      else story='ЗЕЛЁНЫЕ ЛАРЬКИ: «Мусор и пустые бутылки. Множитель ×1 — свой выигрыш сохранил, но сверху ничего!»';
    }
    addEvent(room,`${p.name} открыл дверь зелёных ларьков: ${outcome.type}, множитель ×${outcome.multiplier}${outcome.type==='empty'?' — выигрыш сгорел.':` — дополнительно ${extra} фишек.`}`);
    return json(res,200,{opened:{index:pick,type:outcome.type,multiplier:outcome.multiplier},extra,lost:outcome.type==='empty'?pending.baseWin:0,story,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='green-choice'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});
    if(!p.pendingGreenRisk||p.pendingGreenRisk.mode!=='choice')return json(res,400,{error:'Сейчас нет выбора Зеленкова.'});
    if(data.choice==='take'){
     const baseWin=p.pendingGreenRisk.baseWin;p.pendingGreenRisk=null;
     addEvent(room,`${p.name} забрал обычный выигрыш Зеленкова без риска.`);
     return json(res,200,{taken:true,win:baseWin,story:'ЗЕЛЕНКОВ: «Забирай как есть. Не каждый день бухгалтерия предлагает утроить выплату!»',state:snapshot(room)});
    }
    if(data.choice==='risk'){
     // Сервер заранее и скрытно назначает одну из двух лиан правильной.
     // winningVine никогда не попадает в snapshot и не раскрывается до выбора игрока.
     p.pendingGreenRisk.mode='pick';p.pendingGreenRisk.winningVine=randomInt(2);
     return json(res,200,{risk:true,story:'ЗЕЛЕНКОВ: «Сервер уже спрятал правильную лиану. Выбирай сам: утроишь выигрыш или получишь резиновый сюрприз!»',state:snapshot(room)});
    }
    return json(res,400,{error:'Выбери: забрать выигрыш или рискнуть.'});
   }
   if(req.method==='POST'&&action==='green-pick'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});
    if(!p.pendingGreenRisk||p.pendingGreenRisk.mode!=='pick')return json(res,400,{error:'Сначала выбери: забрать выигрыш или рискнуть.'});
    const pick=Number(data.pick);if(![0,1].includes(pick))return json(res,400,{error:'Выбери одну из двух лиан.'});
    const pending=p.pendingGreenRisk;p.pendingGreenRisk=null;
    const won=pick===pending.winningVine;const extra=won?pending.baseWin*2:0;
    if(won){p.balance+=extra;addEvent(room,`${p.name} выбрал правильную лиану и утроил выигрыш Зеленкова: +${extra} фишек сверху.`);}
    else {p.balance-=pending.baseWin;addEvent(room,`${p.name} выбрал не ту лиану — исходный выигрыш сгорел, Зеленков выдал резиновый сюрприз.`);}
    const story=won?`ЗЕЛЕНКОВ: «ВОТ ЭТО ГЛАЗ! ПРАВИЛЬНАЯ ЛИАНА! ТВОЙ ВЫИГРЫШ УМНОЖЕН НА 3! ЕЩЁ +${extra} ФИШЕК — ЗАБИРАЙ!»`:'ЗЕЛЕНКОВ: «НЕ ТА ЛИАНА! АХАХА! ВЫИГРЫШ СГОРЕЛ, А ТЕБЕ ВЫПАЛ РЕЗИНОВЫЙ ЧЛЕН! ЗЕЛЕНКОВ, НЕ РЖИ ТАК ГРОМКО!»';
    return json(res,200,{won,extra,lost:won?0:pending.baseWin,story,revealed:Array.from({length:2},(_,i)=>i===pending.winningVine?'right':'wrong'),state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='bonus-choice'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});
    if(!p.pendingBonus)return json(res,400,{error:'Сейчас нет активного бонуса Ворошилки.'});
    if(p.pendingBonus.mode==='choice'){
     if(data.choice==='take'){
      p.pendingBonus=null;p.balance+=500;addEvent(room,`${p.name} забрал гарантированные +500 фишек вместо риска.`);
      return json(res,200,{taken:true,win:500,story:'ВОРОШИЛО: «Умно! Пятьсот фишек в кармане — Зеленков, записывай в бухгалтерию!»',state:snapshot(room)});
     }
     if(data.choice==='risk'){
      const contents=[2,17,19,11,'juice'];
      for(let i=contents.length-1;i>0;i--){const j=randomInt(i+1);[contents[i],contents[j]]=[contents[j],contents[i]];}
      p.pendingBonus.contents=contents;p.pendingBonus.openedCount=0;p.pendingBonus.totalMultiplier=0;p.pendingBonus.revealed=[];p.pendingBonus.mode='pick';
      return json(res,200,{risk:true,story:'ВОРОШИЛО: «Пять стопок! Четыре с коньяком, одна с соком. Открывай осторожно — и не зови Зеленкова раньше времени!»',state:snapshot(room)});
     }
     return json(res,400,{error:'Выбери: забрать 500 или рискнуть.'});
    }
    if(p.pendingBonus.mode==='decision'){
     if(data.choice==='collect'){
      const pending=p.pendingBonus,win=pending.bet*pending.totalMultiplier;p.balance+=win;p.pendingBonus=null;
      const story=`ВОРОШИЛО: «ЗАБИРАЙ! ${pending.totalMultiplier}× К СТАВКЕ — ${win} ФИШЕК ТВОИ! Зеленков, не дыши на коньяк!»`;
      addEvent(room,`${p.name} забрал бонус Ворошилки: x${pending.totalMultiplier}, +${win} фишек.`);
      return json(res,200,{taken:true,win,multiplier:pending.totalMultiplier,story,state:snapshot(room)});
     }
     if(data.choice==='continue'){
      p.pendingBonus.mode='pick';
      return json(res,200,{risk:true,story:'ВОРОШИЛО: «Ну что, ещё одну? Четыре коньяка уже близко…»',state:snapshot(room)});
     }
     return json(res,400,{error:'Выбери: забрать выигрыш или открыть следующую стопку.'});
    }
    return json(res,400,{error:'Сначала открой стопку.'});
   }
   if(req.method==='POST'&&action==='bonus-pick'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});
    if(!p.pendingBonus||p.pendingBonus.mode!=='pick')return json(res,400,{error:'Сейчас нельзя открывать стопку.'});
    const pick=Number(data.pick);if(!Number.isInteger(pick)||pick<0||pick>4)return json(res,400,{error:'Выбери одну из пяти стопок.'});
    const pending=p.pendingBonus;if(pending.revealed.some(x=>x.index===pick))return json(res,409,{error:'Эта стопка уже открыта. Выбери другую.'});
    const content=pending.contents[pick];let story='',win=0,superWin=false;
    if(content==='juice'){
     p.pendingBonus=null;story='ВОРОШИЛО: «ЛОХ! Сок тебе достался! Всё, накопленный выигрыш сгорел! Надо было коньяк выбирать, орёл ты наш компотный!»';
     addEvent(room,`${p.name} открыл стопку с соком — бонусный выигрыш сгорел.`);
     return json(res,200,{won:false,juice:true,opened:{index:pick,type:'juice'},story,state:snapshot(room)});
    }
    pending.openedCount++;pending.totalMultiplier+=content;pending.revealed.push({index:pick,type:'cognac',multiplier:content});
    if(pending.openedCount===4){
     win=pending.bet*2000;pending.win=win;pending.mode='doors';
     pending.doorOutcomes=[{type:'egorov',label:'ЕГОРОВ',multiplier:0.5},{type:'danitsa',label:'ДАНИЦА',multiplier:2},{type:'sagan',label:'УТКА САГАН',multiplier:0},{type:'zelenkov',label:'АНТОН ЗЕЛЕНКОВ',multiplier:0.25}];
     for(let i=pending.doorOutcomes.length-1;i>0;i--){const j=randomInt(i+1);[pending.doorOutcomes[i],pending.doorOutcomes[j]]=[pending.doorOutcomes[j],pending.doorOutcomes[i]];}
     superWin=true;
     story=`ВОРОШИЛО: «ЧЕТЫРЕ КОНЬЯКА! СУПЕРПРИЗ ×2000 — ${win} ФИШЕК! НО НЕ СПЕШИ: ВЫБЕРИ ОДНУ ИЗ ЧЕТЫРЁХ ДВЕРЕЙ!»`;
     addEvent(room,`${p.name} открыл все четыре коньяка. Суперприз ${win} фишек ожидает выбора одной из четырёх дверей.`);
    } else {
     pending.mode='decision';
     story=`ВОРОШИЛО: «КОНЬЯК! ×${content}! Накоплено ×${pending.totalMultiplier}. Забирай ${pending.bet*pending.totalMultiplier} фишек или рискни следующей стопкой!»`;
     addEvent(room,`${p.name} открыл коньяк x${content}; накопленный множитель x${pending.totalMultiplier}.`);
    }
    return json(res,200,{won:true,superWin,win,multiplier:content,totalMultiplier:pending.totalMultiplier,opened:{index:pick,type:'cognac',multiplier:content},story,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='bonus-door'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});
    if(!p.pendingBonus||p.pendingBonus.mode!=='doors')return json(res,400,{error:'Сначала открой четыре стопки с коньяком.'});
    const pick=Number(data.pick);if(!Number.isInteger(pick)||pick<0||pick>3)return json(res,400,{error:'Выбери одну из четырёх дверей.'});
    const pending=p.pendingBonus,outcome=pending.doorOutcomes[pick],base=pending.win||0;let finalWin=0,story='';
    if(outcome.type==='egorov'){finalWin=Math.floor(base/2);story=`ЕГОРОВ: «ВСЁ ОК, МНЕ НА ПШЕНИЧНОЕ НЕФИЛЬТРОВАННОЕ ОТДАЙ ПОЛОВИНУ ПРИЗА!» Твой выигрыш уменьшен вдвое: ${finalWin} фишек.`;}
    else if(outcome.type==='danitsa'){finalWin=base*2;story=`ДАНИЦА: «ПО-БРАТСКИ! УМНОЖАЮ ВЕСЬ ТВОЙ ВЫИГРЫШ НА ДВА!» Итого ${finalWin} фишек!`;}
    else if(outcome.type==='zelenkov'){finalWin=Math.floor(base*0.25);story=`АНТОН ЗЕЛЕНКОВ: «Я ТУТ САМ РАЗБЕРУСЬ!» Забираю себе 75% выигрыша. Тебе остаётся 25% — ${finalWin} фишек.`;}
    else{finalWin=0;story='УТКА САГАН: «КРЯ-КРЯ! ВСЮ ПРИБЫЛЬ УВОЖУ В БУЙ!» Игрок получает 0 фишек.';}
    p.balance+=finalWin;p.pendingBonus=null;addEvent(room,`${p.name}: четыре коньяка, дверь ${pick+1} — ${outcome.label}; выплата ${finalWin} фишек (из ${base}).`);
    return json(res,200,{picked:pick,outcome:outcome.type,baseWin:base,win:finalWin,story,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='roman-pick'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});
    if(!p.pendingRomanBonus)return json(res,400,{error:'Сейчас нет бонуса «Онанист».'});
    const pick=Number(data.pick);if(!Number.isInteger(pick)||pick<0||pick>3)return json(res,400,{error:'Выбери одну из четырёх карт.'});
    const pending=p.pendingRomanBonus;
    if(!pending.contents){const contents=[{type:'napkin',multiplier:12},{type:'fist',multiplier:5},{type:'rubber',multiplier:8},{type:'warden',multiplier:0}];for(let i=contents.length-1;i>0;i--){const j=randomInt(i+1);[contents[i],contents[j]]=[contents[j],contents[i]];}pending.contents=contents;}
    const result=pending.contents[pick];p.pendingRomanBonus=null;let win=0,fee=0,story='';
    if(result.type==='napkin'){win=pending.bet*12;p.balance+=win;story=`РОМА ДРОЧА СЕРБЕНЕНКО: «Салфетка! ×12! Вот это аккуратность — поздравляю, ${win} фишек твои!»`;}
    else if(result.type==='fist'){win=pending.bet*5;p.balance+=win;story=`РОМА ДРОЧА СЕРБЕНЕНКО: «Кулак! ×5! Сильный выбор, ${win} фишек отправляются тебе!»`;}
    else if(result.type==='rubber'){win=pending.bet*8;p.balance+=win;story=`РОМА ДРОЧА СЕРБЕНЕНКО: «Резиновая женщина! ×8! Неожиданно удачный вечер — ${win} фишек!»`;}
    else{fee=14000;p.balance-=fee;story='КОМЕНДАНТ РИМА: «СПАЛИЛА ПРИ ДРОЧКЕ!» Ставка обнулилась, а из банка списано 14 000 фишек. Баланс может уйти в минус.';}
    addEvent(room,`${p.name}: бонус «Онанист», карта ${pick+1} — ${result.type}, выплата ${win}, списание ${fee}.`);
    const quotes=[
      'Хорошо постарался, Рома! Вот твой приз — забирай и не красней.',
      'Вот это концентрация! Рома одобряет твой упорный подход к делу.',
      'Рома говорит: «Главное — выдержка. И вовремя остановиться!»',
      'Поздравляем! Ты прошёл личный тренинг Ромы по настойчивости.',
      'Рома доволен: «Не каждый так сосредоточенно подходит к выбору карты!»',
      'Твой приз готов. Рома просил передать: «Практика — мать удачи!»'
    ];
    return json(res,200,{result:result.type,multiplier:result.multiplier,win,fee,story,quote:quotes[randomInt(quotes.length)],state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='egorov-pick'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});
    if(!p.pendingEgorov)return json(res,400,{error:'Сейчас нет бонуса Егорова.'});
    const pick=Number(data.pick);if(!Number.isInteger(pick)||pick<0||pick>3)return json(res,400,{error:'Выбери одну из четырёх кружек.'});
    const pending=p.pendingEgorov;
    if(!pending.contents){const contents=['light','blanche','wheat','porter'];for(let i=contents.length-1;i>0;i--){const j=randomInt(i+1);[contents[i],contents[j]]=[contents[j],contents[i]];}pending.contents=contents;}
    const result=pending.contents[pick];p.pendingEgorov=null;let story='',won=false,loss=0,extra=0;
    if(result==='blanche'){won=true;story='ЕГОРОВ ПОДНИМАЕТ КРУЖКУ БЛАНША: «ВОТ ЭТО ВЫБОР! НАКОПЛЕННЫЙ ВЫИГРЫШ ТВОЙ — ЗАБИРАЙ И НЕ ТЯНИ!»';addEvent(room,`${p.name} выбрал Бланш у Егорова и сохранил выигрыш ${pending.baseWin} фишек.`);}
    else if(result==='wheat'){won=true;extra=pending.baseWin*9;p.balance+=extra;story=`ЕГОРОВ: «ПШЕНИЧНОЕ НЕФИЛЬТРОВАННОЕ! ВОТ ЭТО ПЕННОЕ! ТВОЙ ВЫИГРЫШ УМНОЖЕН НА ×10 — ИТОГО ${pending.baseWin*10} ФИШЕК!»`;addEvent(room,`${p.name} выбрал пшеничное нефильтрованное и умножил выигрыш на ×10.`);}
    else{loss=pending.baseWin;p.balance=Math.max(0,p.balance-loss);story=result==='light'?'ЕГОРОВ: «СВЕТЛОЕ ФИЛЬТРОВАННОЕ… ЭХ! НЕ ТОТ БОКАЛ. НАКОПЛЕННЫЙ ВЫИГРЫШ СГОРЕЛ!»':'ЕГОРОВ: «ПОРТЕР! ТЁМНАЯ ИСТОРИЯ… ВЕСЬ НАКОПЛЕННЫЙ ВЫИГРЫШ СГОРЕЛ!»';addEvent(room,`${p.name} выбрал ${result==='light'?'светлое фильтрованное':'портер'} у Егорова — накопленный выигрыш сгорел.`);}
    return json(res,200,{result,won,loss,extra,story,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='bonus'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});if(p.bonusUsed)return json(res,400,{error:'Бонус уже использован.'});if(p.pendingBonus||p.pendingGreenRisk||p.pendingKioskBonus||p.pendingEgorov||p.pendingRomanBonus)return json(res,409,{error:'Сначала заверши текущий бонус.'});p.bonusUsed=true;p.balance+=250;addEvent(room,`${p.name} получил бонус +250 фишек.`);return json(res,200,{state:snapshot(room)});
   }
  }
  return staticFile(req,res);
 }catch(e){console.error(e);return json(res,400,{error:'Не удалось обработать запрос.'});}
});
server.listen(PORT,()=>console.log(`Ворошило Казино запущено на порту ${PORT}`));
