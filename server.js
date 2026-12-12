const http = require('http');
const fs = require('fs');
const path = require('path');
const { randomInt, randomUUID } = require('crypto');
const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, 'public');
const rooms = new Map();
const SYMBOLS = ['monkey','roma','strawberry','armagnac','egorov','gold','zelenkov','green_kiosks','voroshilki','voroshilo','bin','korotkih','sagan','anardovich','blank'];
// «Ворошилки» и персонаж «Ворошило» — разные символы с разными бонусами.
const SYMBOL_POOL = ['voroshilo','voroshilo','monkey','monkey','monkey','monkey','roma','roma','roma','roma','strawberry','strawberry','strawberry','strawberry','armagnac','armagnac','armagnac','armagnac','egorov','egorov','egorov','egorov','egorov','egorov','egorov','egorov','gold','gold','gold','gold','zelenkov','zelenkov','zelenkov','zelenkov','green_kiosks','green_kiosks','green_kiosks','bin','bin','bin','bin','anardovich','anardovich','anardovich','korotkih','korotkih','korotkih','korotkih','sagan','sagan','sagan','sagan']; // +7 пустых ячеек: частота обычных совпадений снижена примерно на 18%
const randomSymbol = () => SYMBOL_POOL[randomInt(SYMBOL_POOL.length)];
// Вероятность бонуса «Ворошилки»: 6% на каждую прокрутку (снижено на 25% от прежних 8%).
const VOROSHILO_BONUS_NUMERATOR = 6;
const VOROSHILO_BONUS_DENOMINATOR = 100;
function addBonusSymbols(grid) {
 // Случайно выбираем три разные ячейки из всех 15 (любой ряд и барабан).
 const cells = Array.from({length:15}, (_, i) => i);
 for (let i = cells.length - 1; i > 0; i--) {
  const j = randomInt(i + 1);
  [cells[i], cells[j]] = [cells[j], cells[i]];
 }
 for (const index of cells.slice(0, 3)) grid[Math.floor(index / 5)][index % 5] = 'voroshilki';
}
const PAYOUTS = { anardovich:{3:0,4:0,5:0}, bin:{3:4,4:7,5:14}, korotkih:{3:0,4:1,5:25}, sagan:{3:0.5,4:2,5:0}, monkey:{3:3,4:7,5:15}, roma:{3:0,4:0,5:0}, strawberry:{3:5,4:9,5:18}, armagnac:{3:7,4:14,5:25}, egorov:{3:6,4:10,5:20}, gold:{3:8,4:16,5:30}, zelenkov:{3:10,4:25,5:50}, green_kiosks:{3:11,4:27.5,5:55}, voroshilki:{3:0,4:0,5:0}, voroshilo:{3:0,4:0,5:0} };
const RED_DIPLOMA_QUESTIONS = [
 {q:'Какую должность занимал Ворошило?',a:['Директор золотого комбината','Куратор золота Северо-Востока','Начальник геологоразведки'],c:1},
 {q:'Какую машину мечтал купить Ворошило?',a:['Mercedes E-класса','BMW третьей серии','Toyota Land Cruiser'],c:1},
 {q:'Какую сумму Зеленков одалживал у Ворошило?',a:['300 рублей','500 рублей','1 000 рублей'],c:1},
 {q:'Какое фирменное предупреждение часто звучало от Ворошило?',a:['«Не суйся»','«Не лезь в золото»','«Отойди по-братски»'],c:0},
 {q:'Из-за чего Ворошило оказался в больнице?',a:['Потерял сознание','Почернели ноги','Попал в аварию'],c:1},
 {q:'Сколько стоил арманьяк по акции у армян?',a:['150 рублей','190 рублей','250 рублей'],c:1},
 {q:'Чем закончилась история Ворошило в финале 8 сезона?',a:['Возглавил «Вулкан»','Уехал за золотом','Решил исправить жизнь, вернуть долги и отказаться от схем'],c:2},
 {q:'Кто из друзей Ворошило произносит фразу «Я приехал из Буя, не привёз я ничего»?',a:['Александр Утка Саган','Максим Егоров','Роман Бин Осипенко'],c:0},
 {q:'В какой серии и сезоне появляется Роман Бин Осипенко?',a:['В первой серии пятого сезона','В шестой серии шестого сезона','В девятой серии седьмого сезона'],c:1},
 {q:'Что оставили Ворошило в записке в полнометражной истории «По касательной до последнего джекпота»?',a:['«Золото ждёт тебя»','«Андрей, не суйся. По касательной»','«Верни долг и забудь про казино»'],c:1},
 {q:'Когда Зеленков подходил в общаге и занимал деньги на пару дней, куда он тратил?',a:['Покупал бичи и пиво','Покупал тетради и учебники','Проигрывал в автоматы'],c:2},
 {q:'Кто победил в турнире PES 2006 в общаге номер 4?',a:['Митрохин','Егоров','Зыбин'],c:1},
 {q:'Зачем Александр Гришенко попросил Дмитрия Анардовича выпрыгнуть в окно 4-го общежития?',a:['За пивом','За ментами','За студенческим'],c:0},
 {q:'Где отмечали любое мероприятие алкаши из общаги?',a:['Кафе «Мимино»','На кухне','Зелёные ларьки'],c:2}
];
function pickRedDiplomaQuestions(){const pool=RED_DIPLOMA_QUESTIONS.slice();for(let i=pool.length-1;i>0;i--){const j=randomInt(i+1);[pool[i],pool[j]]=[pool[j],pool[i]];}return pool.slice(0,3);}

const FALLBACK_NAMES = ['Ворошило','Зеленков','Серёга_Золото','Клубнички','Мама_Денег','ПивнойБрат','Ярославль'];
const json = (res, code, data) => { res.writeHead(code, {'content-type':'application/json; charset=utf-8','cache-control':'no-store','access-control-allow-origin':'*'}); res.end(JSON.stringify(data)); };
function body(req){ return new Promise((resolve,reject)=>{let s='';req.on('data',c=>{s+=c;if(s.length>1e6) reject(new Error('too large'));});req.on('end',()=>{try{resolve(s?JSON.parse(s):{});}catch(e){reject(e);}});}); }
function cleanName(s){return String(s||'Игрок').trim().replace(/[<>\u0000-\u001f]/g,'').slice(0,20)||'Игрок';}
const PROFILE_FILE=process.env.PROFILE_STORE_PATH||path.join(__dirname,'data','character_profiles.json');
const PROFILE_DIR=path.dirname(PROFILE_FILE);
const CHARACTER_DEFS={
 voroshilo:{name:'Ворошило',image:'/assets/voroshilo.jpg',secret:false},
 zelenkov:{name:'Антон Зеленков',image:'/assets/zelenkov.jpg',secret:false},
 egorov:{name:'Максим Егоров',image:'/assets/egorov.jpg',secret:false},
 danitsa:{name:'Андрей Даница',image:'/assets/danitsa-withdraw.png',secret:false},
 sagan:{name:'Утка Саган',image:'/assets/sagan.jpg',secret:false},
 tamara:{name:'Баба Тамара',image:'/assets/blank.jpg',secret:false},
 roma:{name:'Рома Дроча Сербененко',image:'/assets/roma-serbenenko.jpg',secret:false},
 bin:{name:'Роман Бин Осипенко',image:'/assets/bin.jpg',secret:true,price:5000,unlockSpins:20},
 korotkih:{name:'Алёша Коротких',image:'/assets/korotkih.jpg',secret:true,price:15000,unlockSpins:50},
 anardovich:{name:'Дмитрий Анардович — Красный диплом',image:'/assets/anardovich.jpg',secret:true,price:10000,unlockQuiz:true},
 grishchenko:{name:'Александр Грищенко',image:'/assets/blank.jpg',secret:true,price:12000,unlockSpins:30},
 lebedev:{name:'Сергей Лебедев',image:'/assets/blank.jpg',secret:true,price:20000,unlockSpins:75},
 secret_voroshilo:{name:'Тайный Ворошило',image:'/assets/voroshilo.jpg',secret:true,price:50000,unlockSpins:100}
};
const BASE_CHARACTERS=Object.keys(CHARACTER_DEFS).filter(id=>!CHARACTER_DEFS[id].secret);
let profileStore={};
try{profileStore=JSON.parse(fs.readFileSync(PROFILE_FILE,'utf8'))||{};}catch(e){profileStore={};}
function profileKey(name,profileId){const id=String(profileId||'').trim();return id?`id:${id.slice(0,128)}`:`name:${cleanName(name).toLowerCase()}`;}
function defaultRelations(){return {'egorov|zelenkov':25,'egorov|tamara':35,'tamara|zelenkov':25,'danitsa|voroshilo':-20,'voroshilo|zelenkov':-30,'sagan|zelenkov':-10,'roma|danitsa':5,'anardovich|egorov':10};}
function loadCharacterProfile(name,profileId){
 const key=profileKey(name,profileId),old=profileStore[key]||{};
 return {profileId:profileId||old.profileId||null,selectedCharacter:old.selectedCharacter||null,unlockedCharacters:[...new Set([...(old.unlockedCharacters||['voroshilo'])])],playableCharacters:[...new Set([...(old.playableCharacters||BASE_CHARACTERS)])],characterXp:old.characterXp||{},relations:{...defaultRelations(),...(old.relations||{})},achievements:old.achievements||[],lastTheftSpin:Number(old.lastTheftSpin||0),lastCharacterPerkSpin:Number(old.lastCharacterPerkSpin||0),characterSwitches:Number(old.characterSwitches||0),lastEncounterSpin:Number(old.lastEncounterSpin||0)};
}
function saveCharacterProfile(p){
 if(!p||!p.name)return;
 try{fs.mkdirSync(PROFILE_DIR,{recursive:true});profileStore[profileKey(p.name,p.profileId)]={profileId:p.profileId||null,selectedCharacter:p.selectedCharacter||null,unlockedCharacters:p.unlockedCharacters||['voroshilo'],playableCharacters:p.playableCharacters||BASE_CHARACTERS,characterXp:p.characterXp||{},relations:p.relations||defaultRelations(),achievements:p.characterAchievements||[],lastTheftSpin:p.lastTheftSpin||0,lastCharacterPerkSpin:p.lastCharacterPerkSpin||0,characterSwitches:p.characterSwitches||0,lastEncounterSpin:p.lastEncounterSpin||0};const tmpFile=PROFILE_FILE+'.tmp';fs.writeFileSync(tmpFile,JSON.stringify(profileStore,null,2));fs.renameSync(tmpFile,PROFILE_FILE);}catch(e){console.error('Не удалось сохранить профиль персонажа:',e.message);}
}
function attachCharacterProfile(p,name,profileId){const prof=loadCharacterProfile(name,profileId);Object.assign(p,prof);p.characterAchievements=prof.achievements;return p;}
function relationKey(a,b){return [a,b].sort().join('|');}
function relationValue(p,a,b){return Number((p.relations||{})[relationKey(a,b)]||0);}
function changeRelation(p,a,b,delta){if(!a||!b||a===b)return 0;p.relations||=defaultRelations();const k=relationKey(a,b);p.relations[k]=Math.max(-100,Math.min(100,relationValue(p,a,b)+delta));saveCharacterProfile(p);return p.relations[k];}
function relationLabel(v){return v>=60?'Близкие союзники':v>=25?'Союзники':v>=-24?'Нейтралитет':v>=-59?'Соперники':'Враги';}
function awardCharacterXP(p,amount){const id=p.selectedCharacter;if(!id)return;p.characterXp||={};p.characterXp[id]=(p.characterXp[id]||0)+amount;saveCharacterProfile(p);}
function characterLevel(p,id=p.selectedCharacter){return Math.min(5,1+Math.floor((p.characterXp?.[id]||0)/100));}
function characterSwitchFee(p){const bal=Math.max(0,Math.floor(Number(p.balance)||0));return bal?Math.min(bal,Math.max(1,Math.round(bal*.86))):0;}
function applyCharacterPerk(p,ownerId,amount){const owns=Array.isArray(ownerId)?ownerId.includes(p.selectedCharacter):p.selectedCharacter===ownerId;if(!amount||amount<=0||!owns||p.spins-(p.lastCharacterPerkSpin||0)<5)return 0;const extra=Math.max(1,Math.floor(amount*.10));p.balance+=extra;p.lastCharacterPerkSpin=p.spins;awardCharacterXP(p,5);saveCharacterProfile(p);return extra;}
function makeCharacterEncounter(p,lineBet){
 const ids=Object.keys(CHARACTER_DEFS).filter(id=>id!==p.selectedCharacter&&(!CHARACTER_DEFS[id].secret||(p.playableCharacters||[]).includes(id)));
 const other=ids[randomInt(Math.max(1,ids.length))]||'egorov';
 const rel=relationValue(p,p.selectedCharacter||'voroshilo',other),ally=rel>=25,enemy=rel<=-25;
 let reward=ally?lineBet*2:0,percent=0;
 if(enemy&&p.spins-(p.lastTheftSpin||0)>=10&&!(['sagan','lebedev'].includes(p.selectedCharacter)&&randomInt(100)<50)){percent=5;reward=-Math.min(p.balance,Math.floor(p.balance*.05));}
 if(reward<0)p.lastTheftSpin=p.spins;
 const delta=ally?2:enemy?(reward<0?-4:-1):1;
 const relation=changeRelation(p,p.selectedCharacter||'voroshilo',other,delta);
 const text=ally?`«Свои люди! ${CHARACTER_DEFS[other].name} помог тебе и передал немного фишек. Отношения улучшились.»`:enemy&&reward<0?`«${CHARACTER_DEFS[other].name} устроил неприятности и забрал не больше 5% банка. Отношения ухудшились.»`:enemy?`«${CHARACTER_DEFS[other].name} пытался устроить неприятности, но сработала защита от повторной кражи.»`:`«Ты встретил ${CHARACTER_DEFS[other].name}. Ничего крупного, но знакомство укрепилось.»`;
 saveCharacterProfile(p);
 return {id:'encounter',title:`ВСТРЕЧА: ${CHARACTER_DEFS[other].name.toUpperCase()}`,image:CHARACTER_DEFS[other].image,text,reward,kind:reward<0?'minus':reward>0?'plus':'none',percent,otherCharacter:other,relation,relationDelta:delta};
}
function makePlayer(name,profileId){const safeProfileId=/^[A-Za-z0-9_-]{8,128}$/.test(String(profileId||''))?String(profileId):null;const p={id:randomUUID(),profileId:safeProfileId,name:cleanName(name),balance:1000,spins:0,bonusUsed:false,pendingBonus:null,pendingGreenRisk:null,pendingKioskBonus:null,pendingEgorov:null,pendingRomanBonus:null,pendingVoroshiloBonus:null,pendingQuiz:null,pendingApartment:null,apartmentKeys:0,armagnacCrates:0,unlockedCharacters:['voroshilo'],lastRandomEventSpin:0,onlineAt:Date.now()};return attachCharacterProfile(p,p.name,safeProfileId);}

const DAILY_QUEST_POOL = [
 {id:'spins5',character:'ВОРОШИЛО',image:'/assets/voroshilo.jpg',title:'Прокрути барабаны 5 раз',key:'spins',target:5,reward:300,xp:20,quote:'«Давай, крути! Может, хоть сегодня барабаны проснутся!»'},
 {id:'win500',character:'МАКСИМ ЕГОРОВ',image:'/assets/egorov.jpg',title:'Выиграй суммарно 500 фишек',key:'win',target:500,reward:450,xp:30,quote:'«Мне на пиво надо. Покажи, что умеешь выигрывать!»'},
 {id:'linewins3',character:'АНДРЕЙ ДАНИЦА',image:'/assets/danitsa-withdraw.png',title:'Получи выигрыш на линиях 3 раза',key:'linewin',target:3,reward:400,xp:25,quote:'«Три нормальных выигрыша — и поговорим по-братски»'},
 {id:'zelenkov4',character:'АНТОН ЗЕЛЕНКОВ',image:'/assets/zelenkov.jpg',title:'Найди 4 символа Зеленкова',key:'symbol_zelenkov',target:4,reward:350,xp:25,quote:'«Ищи внимательно. Я сам себя не найду!»'},
 {id:'sagan3',character:'УТКА САГАН',image:'/assets/sagan.jpg',title:'Собери 3 символа Утки Сагана',key:'symbol_sagan',target:3,reward:350,xp:25,quote:'«Кря! Собери моих собратьев — будет тебе удача!»'},
 {id:'kiosks3',character:'БАБА ТАМАРА',image:'/assets/blank.jpg',title:'Найди 3 символа зелёных ларьков',key:'symbol_green_kiosks',target:3,reward:400,xp:25,quote:'«В ларьки загляни, может, сдача завалялась!»'},
 {id:'armagnac5',character:'ВОРОШИЛО',image:'/assets/voroshilo.jpg',title:'Собери 5 символов арманьяка',key:'symbol_armagnac',target:5,reward:450,xp:30,quote:'«Арманьяк по акции 190р у армян! Вот его и ищи!»'},
 {id:'egorov4',character:'МАКСИМ ЕГОРОВ',image:'/assets/egorov.jpg',title:'Найди 4 символа Егорова',key:'symbol_egorov',target:4,reward:350,xp:25,quote:'«Четыре раза меня увидишь — с тебя пиво!»'},
 {id:'bin4',character:'РОМАН БИН ОСИПЕНКО',image:'/assets/bin.jpg',title:'Собери 4 символа БИН',key:'symbol_bin',target:4,reward:400,xp:25,quote:'«БИН просто так не появляется. Лови момент!»'},
 {id:'bonus1',character:'ВОРОШИЛО',image:'/assets/voroshilo.jpg',title:'Запусти любой бонус',key:'bonus',target:1,reward:600,xp:40,quote:'«Ну хоть один бонус сегодня должен случиться!»'},
 {id:'vodka1',character:'ВОРОШИЛО',image:'/assets/voroshilo.jpg',title:'Найди чекушку в квартире Ворошило',key:'apartment_vodka',target:1,reward:500,xp:35,quote:'«Только не перепутай с компотом!»'},
 {id:'egorovdoor',character:'МАКСИМ ЕГОРОВ',image:'/assets/egorov.jpg',title:'Открой дверь Егорова в квартире',key:'door_egorov',target:1,reward:500,xp:35,quote:'«Зайду на минутку. На пиво много не проси!»'}
];
function dailyDayKey(){return new Date(Date.now()+5*60*60*1000).toISOString().slice(0,10);}
function ensureDailyAdventure(p){
 const day=dailyDayKey();
 if(!p.dailyAdventure)p.dailyAdventure={xp:0,day:null,quests:[]};
 if(p.dailyAdventure.day!==day){
  const pool=[...DAILY_QUEST_POOL],chosen=[];
  while(chosen.length<3&&pool.length){const i=randomInt(pool.length);chosen.push({...pool.splice(i,1)[0],progress:0,done:false});}
  p.dailyAdventure.day=day;p.dailyAdventure.quests=chosen;
 }
 return p.dailyAdventure;
}
function advanceDaily(p,key,amount=1){
 const daily=ensureDailyAdventure(p),completed=[];
 for(const q of daily.quests){if(q.done||q.key!==key)continue;q.progress=Math.min(q.target,q.progress+Math.max(0,Number(amount)||0));if(q.progress>=q.target){q.done=true;p.balance+=q.reward;daily.xp+=q.xp;completed.push({title:q.title,reward:q.reward,xp:q.xp,character:q.character,image:q.image,quote:q.quote});}}
 return completed;
}
function snapshot(room){
 const players=[...room.players.values()].map(p=>{const daily=ensureDailyAdventure(p);return ({id:p.id,name:p.name,balance:p.balance,spins:p.spins,dailyAdventure:daily,bonusUsed:p.bonusUsed,pendingBonus:!!p.pendingBonus,pendingBonusMode:p.pendingBonus?.mode||null,pendingBonusOpenedCount:p.pendingBonus?.openedCount||0,pendingBonusTotalMultiplier:p.pendingBonus?.totalMultiplier||0,pendingBonusBet:p.pendingBonus?.bet||0,pendingBonusWin:p.pendingBonus?.win||0,pendingBonusRevealed:p.pendingBonus?.revealed||[],pendingGreenRisk:!!p.pendingGreenRisk,pendingGreenRiskMode:p.pendingGreenRisk?.mode||null,pendingKioskBonus:!!p.pendingKioskBonus,pendingKioskMode:p.pendingKioskBonus?.mode||null,pendingKioskRevealed:p.pendingKioskBonus?.revealed||[],pendingEgorov:!!p.pendingEgorov,pendingEgorovBet:p.pendingEgorov?.baseWin||0,pendingRomanBonus:!!p.pendingRomanBonus,pendingVoroshiloBonus:!!p.pendingVoroshiloBonus,pendingQuiz:!!p.pendingQuiz,pendingQuizQuestion:p.pendingQuiz?{number:p.pendingQuiz.index+1,text:p.pendingQuiz.questions[p.pendingQuiz.index].q,answers:p.pendingQuiz.questions[p.pendingQuiz.index].a}:null,pendingQuizIndex:p.pendingQuiz?.index||0,pendingQuizScore:p.pendingQuiz?.score||0,pendingQuizHintUsed:!!p.pendingQuiz?.hintUsed,pendingApartment:!!p.pendingApartment,pendingApartmentMode:p.pendingApartment?.mode||null,pendingApartmentBase:p.pendingApartment?.baseWin||0,pendingApartmentItem:p.pendingApartment?.item||null,apartmentKeys:p.apartmentKeys||0,armagnacCrates:p.armagnacCrates||0,unlockedCharacters:p.unlockedCharacters||['voroshilo'],selectedCharacter:p.selectedCharacter||null,playableCharacters:p.playableCharacters||BASE_CHARACTERS,characterXp:p.characterXp||{},characterLevel:characterLevel(p),characterRelations:p.relations||defaultRelations(),characterAchievements:p.characterAchievements||[],characterSwitchCost:characterSwitchFee(p),characterSwitches:p.characterSwitches||0,onlineAt:p.onlineAt});}).sort((a,b)=>b.balance-a.balance);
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
   const p=makePlayer(data.name,data.profileId);room.players.set(p.id,p);rooms.set(code,room);addEvent(room,`${p.name} создал комнату. До 7 игроков!`);
   return json(res,201,{playerId:p.id,state:snapshot(room)});
  }
  const m=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]+)(?:\/(join|spin|withdraw-fee|character-select|character-change|character-buy|bonus|bonus-pick|bonus-choice|bonus-door|green-choice|green-pick|kiosk-pick|egorov-pick|roman-pick|voroshilo-pick|quiz-answer|quiz-hint|apartment-start|apartment-item|apartment-door))?$/i);
  if(m){const code=m[1].toUpperCase(),action=m[2],room=roomFor(code);if(!room)return json(res,404,{error:'Комната не найдена. Проверь код.'});
   if(req.method==='GET'&&!action)return json(res,200,{state:snapshot(room)});
   if(req.method==='POST'&&action==='join'){
    const data=await body(req),name=cleanName(data.name);let old=[...room.players.values()].find(p=>data.profileId?p.profileId===data.profileId:p.name.toLowerCase()===name.toLowerCase());
    if(old){old.onlineAt=Date.now();return json(res,200,{playerId:old.id,state:snapshot(room),reconnected:true});}
    if(room.players.size>=7)return json(res,409,{error:'Комната заполнена: максимум 7 игроков.'});
    const p=makePlayer(name,data.profileId);room.players.set(p.id,p);addEvent(room,`${name} присоединился к игре.`);return json(res,201,{playerId:p.id,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='character-select'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});
    const id=String(data.characterId||'');if(!CHARACTER_DEFS[id])return json(res,400,{error:'Такого персонажа нет в каталоге.'});
    if(p.selectedCharacter)return json(res,409,{error:'Первоначальный выбор уже сделан. Теперь смена стоит 86% банка.'});
    if(!(p.playableCharacters||BASE_CHARACTERS).includes(id))return json(res,403,{error:'Персонаж пока закрыт. Открой его достижением или купи за фишки.'});
    p.selectedCharacter=id;awardCharacterXP(p,0);saveCharacterProfile(p);addEvent(room,`${p.name} выбрал персонажа: ${CHARACTER_DEFS[id].name}.`);
    return json(res,200,{state:snapshot(room),story:`Теперь ты играешь за ${CHARACTER_DEFS[id].name}. Первоначальный выбор бесплатный!`});
   }
   if(req.method==='POST'&&action==='character-change'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});
    const id=String(data.characterId||'');if(!CHARACTER_DEFS[id])return json(res,400,{error:'Такого персонажа нет в каталоге.'});
    if(!p.selectedCharacter)return json(res,409,{error:'Сначала выбери первого персонажа бесплатно.'});
    if(id===p.selectedCharacter)return json(res,400,{error:'Ты уже играешь этим персонажем.'});
    if(!(p.playableCharacters||BASE_CHARACTERS).includes(id))return json(res,403,{error:'Персонаж пока закрыт. Сначала открой его.'});
    if(p.pendingBonus||p.pendingGreenRisk||p.pendingKioskBonus||p.pendingEgorov||p.pendingRomanBonus||p.pendingVoroshiloBonus||p.pendingQuiz||p.pendingApartment)return json(res,409,{error:'Сначала заверши активный бонус или приключение.'});
    const fee=characterSwitchFee(p);if(!fee||p.balance<fee)return json(res,400,{error:'Недостаточно фишек для смены персонажа.'});
    p.balance-=fee;p.selectedCharacter=id;p.characterSwitches=(p.characterSwitches||0)+1;saveCharacterProfile(p);
    addEvent(room,`${p.name} сменил персонажа на ${CHARACTER_DEFS[id].name} за ${fee} фишек (86% банка).`);
    return json(res,200,{fee,state:snapshot(room),story:`Персонаж изменён. Списано ${fee} фишек — 86% банка. Остаток: ${p.balance}.`});
   }
   if(req.method==='POST'&&action==='character-buy'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});
    const id=String(data.characterId||''),def=CHARACTER_DEFS[id];if(!def||!def.secret)return json(res,400,{error:'Этот персонаж не продаётся — он доступен в основном каталоге.'});
    if((p.playableCharacters||BASE_CHARACTERS).includes(id))return json(res,409,{error:'Персонаж уже открыт.'});
    const price=Number(def.price)||0;if(p.balance<price)return json(res,400,{error:`Нужно ${price} фишек для открытия персонажа.`});
    p.balance-=price;p.playableCharacters||=[...BASE_CHARACTERS];p.playableCharacters.push(id);p.characterAchievements||=[];p.characterAchievements.push(`buy_${id}`);saveCharacterProfile(p);addEvent(room,`${p.name} открыл секретного персонажа ${def.name} за ${price} фишек.`);
    return json(res,200,{state:snapshot(room),story:`${def.name} теперь доступен! Списано ${price} фишек.`});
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
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден. Зайди в комнату заново.'});if(!p.selectedCharacter)return json(res,409,{error:'Сначала выбери персонажа.'});if(p.pendingBonus||p.pendingGreenRisk||p.pendingKioskBonus||p.pendingEgorov||p.pendingRomanBonus||p.pendingVoroshiloBonus||p.pendingQuiz||p.pendingApartment)return json(res,409,{error:'Сначала заверши бонусный выбор!'});
    const activeLines=[1,3,5,7,9].includes(Number(data.lines))?Number(data.lines):5;
    const lineBet=Math.max(1,Math.min(100,Math.floor(Number(data.betPerLine)||10)));
    const bet=lineBet*activeLines;
    const danitsaFreeSpin=p.selectedCharacter==='danitsa'&&(p.spins+1)%10===0;
    if(!danitsaFreeSpin&&p.balance<bet)return json(res,400,{error:`Не хватает фишек. Нужно ${bet} (${lineBet} × ${activeLines} линий).`});
    if(!danitsaFreeSpin){p.balance-=bet;room.jackpot+=Math.max(1,Math.floor(bet/5));}else addEvent(room,`${p.name} получил бесплатное вращение Даницы.`);
    const result=makeSpin(activeLines);
    // Независимый шанс 6% на каждой прокрутке. События независимы,
    // поэтому бонусы могут выпасть и подряд. Если бонус сработал,
    // гарантированно добавляем минимум три Ворошилки в случайные ячейки.
    const scheduledVoroshilkiBonus = randomInt(VOROSHILO_BONUS_DENOMINATOR) < VOROSHILO_BONUS_NUMERATOR;
    if (scheduledVoroshilkiBonus && !result.jackpot) {
     addBonusSymbols(result.grid);
     result.wins = evaluateLines(result.grid, activeLines);
     result.win = result.wins.length > 0;
    }
    if(result.wins.some(w=>w.symbol==='voroshilki'&&w.count===5))result.jackpot=true;let win=0,story=danitsaFreeSpin?'ДАНИЦА: «Десятое вращение — за мой счёт. По-братски!» ':'';
    if(result.jackpot){win=room.jackpot;room.jackpot=10000;story='ВОРОШИЛО: «ТАК, ТИХО! БАРАБАНЫ, НЕ ПАДАТЬ! ЭТО НЕ ВЫИГРЫШ — ЭТО ВОРОШИЛО ЗАШЁЛ ЗА СВОИМ! ДЖЕКПОТ ТВОЙ, ПОКА ЗЕЛЕНКОВ НЕ ВЫЗВАЛ БУХГАЛТЕРА!»';}
    else if(result.wins.length){
      const payableWins=result.wins.filter(w=>!['voroshilki','roma','voroshilo'].includes(w.symbol));
      let totalMult=payableWins.reduce((sum,w)=>sum+(PAYOUTS[w.symbol]?.[w.count]??0),0);
      if(p.selectedCharacter==='korotkih')totalMult+=payableWins.filter(w=>w.symbol==='korotkih'&&w.count===3).length*1.5;
      win=lineBet*totalMult;if(p.selectedCharacter==='bin'&&payableWins.some(w=>w.symbol==='bin'))win+=Math.floor(win*.05);
      const reactions={korotkih:{3:'АЛЁША ВЗЯЛ В ДОЛГ',4:'В ИВАНОВО ТАКИЕ ПРАВИЛА',5:'ДУМАЛ ВСЁ ЗАБЕРУ НА КИЛЬКУ В ТОМАТЕ?'},sagan:{3:'НА БИЛЕТ В БУЙ',4:'КАТЯ ОДОБРИЛА ТВОЙ ВЫИГРЫШ',5:'МЫ С ТОБОЙ СГОНЯЛИ В БУЙ, А ТЫ ПОЛУЧИЛ ХУЙ'}};
      const penalties=payableWins.reduce((sum,w)=>sum+(w.symbol==='korotkih'&&w.count===3?lineBet:w.symbol==='sagan'&&w.count===5?lineBet*3:0),0);
      story=payableWins.length?`ЛИНИИ ${payableWins.map(w=>w.line).join(', ')}! ${payableWins.map(w=>reactions[w.symbol]?.[w.count]||`${w.count} × ${w.symbol} (×${PAYOUTS[w.symbol][w.count]})`).join(' / ')}. Выплата: +${win} фишек.${penalties?` Списано из банка ставок: ${penalties} фишек.`:''}`:result.wins.some(w=>w.symbol==='voroshilo')?'ВОРОШИЛО НА ЛИНИИ! Его карточный бонус проверяется…':'ВОРОШИЛКИ НА ЛИНИИ! Бонусный шанс уже проверяется…';
    } else story='Ни одной активной линии! Барабаны решили, что сегодня ты спонсор Ворошилы.';
    p.balance+=win;
    const specialPenalty=result.wins.reduce((sum,w)=>sum+(w.symbol==='korotkih'&&w.count===3?lineBet:w.symbol==='sagan'&&w.count===5?lineBet*3:0),0);
    if(specialPenalty)p.balance-=specialPenalty;
    p.spins++;p.onlineAt=Date.now();if(win>0&&p.selectedCharacter==='grishchenko'){const extra=applyCharacterPerk(p,'grishchenko',win);if(extra){win+=extra;story+=` Грищенко проверил расчёты: +${extra} фишек.`;}}awardCharacterXP(p,1);p.playableCharacters||=[...BASE_CHARACTERS];if(p.spins>=20&&!p.playableCharacters.includes('bin')){p.playableCharacters.push('bin');p.characterAchievements.push('achievement_bin_20_spins');addEvent(room,`${p.name} открыл секретного персонажа Роман Бин Осипенко за 20 вращений!`);}if(p.spins>=30&&!p.playableCharacters.includes('grishchenko')){p.playableCharacters.push('grishchenko');p.characterAchievements.push('achievement_grishchenko_30_spins');addEvent(room,`${p.name} открыл секретного персонажа Александра Грищенко за 30 вращений!`);}if(p.spins>=50&&!p.playableCharacters.includes('korotkih')){p.playableCharacters.push('korotkih');p.characterAchievements.push('achievement_korotkih_50_spins');addEvent(room,`${p.name} открыл секретного персонажа Алёшу Коротких за 50 вращений!`);}if(p.spins>=75&&!p.playableCharacters.includes('lebedev')){p.playableCharacters.push('lebedev');p.characterAchievements.push('achievement_lebedev_75_spins');addEvent(room,`${p.name} открыл секретного персонажа Сергея Лебедева за 75 вращений!`);}if(p.spins>=100&&!p.playableCharacters.includes('secret_voroshilo')){p.playableCharacters.push('secret_voroshilo');p.characterAchievements.push('achievement_secret_voroshilo_100_spins');addEvent(room,`${p.name} открыл Тайного Ворошило за 100 вращений!`);}saveCharacterProfile(p);
    // Ключ: 1% за прокрутку (не более одного ключа в инвентаре).
    // Ящик арманьяка: 0,5% за прокрутку; может накапливаться.
    let apartmentKeyFound=false,armagnacCrateFound=false;
    if(!p.pendingApartment && (p.apartmentKeys||0)===0 && randomInt(1000)<10){p.apartmentKeys=(p.apartmentKeys||0)+1;apartmentKeyFound=true;story+=' 🗝️ РЕДКАЯ НАХОДКА! Выпал ключ от квартиры Ворошило. Теперь можно попытать удачу!';addEvent(room,`${p.name} нашёл редкий ключ от квартиры Ворошило.`);}
    if(randomInt(1000)<5){p.armagnacCrates=(p.armagnacCrates||0)+1;armagnacCrateFound=true;story+=' 📦 РЕДКАЯ НАХОДКА: целый ящик арманьяка! Его можно обменять на вход в квартиру.';addEvent(room,`${p.name} нашёл ящик арманьяка.`);}
    const voroshiloCount=result.grid.flat().filter(x=>x==='voroshilo').length;
    const romanWins=result.wins.filter(w=>w.symbol==='roma'&&w.count>=3);
    const redDiplomaWins=result.wins.filter(w=>w.symbol==='anardovich'&&w.count>=3);
    const kioskWins=result.wins.filter(w=>w.symbol==='green_kiosks'&&w.count>=3);
    const egorovWins=result.wins.filter(w=>w.symbol==='egorov'&&w.count>=3);
    const zelenkovWins=result.wins.filter(w=>w.symbol==='zelenkov'&&w.count>=3);
    const voroshilkiCount=result.grid.flat().filter(x=>x==='voroshilki').length;
    // Каждый выпавший специальный символ ставит свой бонус в ожидание.
    // Если за одну прокрутку выпало несколько типов, они откроются по очереди.
    let bonusOffer=false;
    if(voroshiloCount>=3){const voroshiloLineCount=Math.max(0,...result.wins.filter(w=>w.symbol==='voroshilo').map(w=>w.count));const voroshiloMatchMultiplier=voroshiloLineCount>=5?30:voroshiloCount>=4?18:8;p.pendingVoroshiloBonus={bet:lineBet,matchCount:voroshiloCount,lineCount:voroshiloLineCount,matchMultiplier:voroshiloMatchMultiplier,contents:null,triggeredAt:Date.now()};story+=` ВОРОШИЛО ПОЯВИЛСЯ ${voroshiloCount} РАЗА НА БАРАБАНАХ! МНОЖИТЕЛЬ СОВПАДЕНИЯ ×${voroshiloMatchMultiplier}${voroshiloLineCount>=5?' (5 В РЯД)':voroshiloLineCount===4?' (4 В РЯД)':' (3 СОВПАДЕНИЯ)'}! БОНУС «ЧЕТЫРЕ КАРТОЧКИ ВОРОШИЛО» — ВЫБЕРИ ОДНУ!`;}
    if(redDiplomaWins.length){p.pendingQuiz={questions:pickRedDiplomaQuestions(),index:0,score:0,bankAtStart:p.balance,triggeredAt:Date.now()};story+=` ДМИТРИЙ АНАРДОВИЧ — КРАСНЫЙ ДИПЛОМ! ${redDiplomaWins.map(w=>w.count).join('/')} СИМВОЛА В РЯД. ОТВЕТЬ НА ТРИ СЛУЧАЙНЫХ ВОПРОСА!`; }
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
    // Коллекция персонажей пополняется за встречи и прохождение их бонусов.
    p.unlockedCharacters ||= ['voroshilo'];
    const unlock=(id)=>{if(!p.unlockedCharacters.includes(id))p.unlockedCharacters.push(id);};
    if(p.pendingRomanBonus)unlock('roma');
    if(p.pendingQuiz)unlock('anardovich');
    if(p.pendingVoroshiloBonus)unlock('voroshilo');
    if(p.pendingEgorov||egorovWins.length)unlock('egorov');
    if(p.pendingGreenRisk||zelenkovWins.length)unlock('zelenkov');
    if(p.pendingKioskBonus||kioskWins.length)unlock('tamara');
    if(p.pendingBonus||voroshilkiCount>=3)unlock('voroshilo');
    // Отдельно: встречи персонажей (7%) и общие случайные события (7%). Общий кулдаун — минимум 4 вращения.
    let randomEvent=null;
    const hasPending=!!(p.pendingQuiz||p.pendingRomanBonus||p.pendingVoroshiloBonus||p.pendingBonus||p.pendingKioskBonus||p.pendingGreenRisk||p.pendingEgorov||p.pendingApartment);
    const eventEligible=!hasPending && p.spins-(p.lastRandomEventSpin||0)>=4;
    if(eventEligible&&randomInt(100)<7){
     const chosen=makeCharacterEncounter(p,lineBet);p.balance+=chosen.reward;unlock(chosen.otherCharacter);p.lastRandomEventSpin=p.spins;saveCharacterProfile(p);randomEvent={...chosen,reward:chosen.reward};
     addEvent(room,`${p.name}: встреча с ${CHARACTER_DEFS[chosen.otherCharacter].name} (${chosen.reward>0?'+':''}${chosen.reward} фишек, отношения ${chosen.relation}).`);
    }
    if(!randomEvent&&eventEligible&&randomInt(100)<7){
     const zelenkovTheftAllowed=p.spins-(p.lastTheftSpin||0)>=10&&p.selectedCharacter!=='zelenkov';
     const zelenkovLoss=zelenkovTheftAllowed?Math.min(Math.max(0,p.balance),Math.floor(Math.max(0,p.balance)*.05),Math.max(1,lineBet*2)):0;
     const events=[
      {id:'voroshilo',title:'ВОРОШИЛО ВМЕШАЛСЯ',image:'/assets/voroshilo.jpg',text:'«По касательной! Держи мелочь и не задавай вопросов!»',reward:lineBet*2,kind:'plus'},
      {id:'danitsa',title:'ДАНИЦА ПРОВЕРЯЕТ БАЛАНС',image:'/assets/danitsa-withdraw.png',text:'«Я всё проверил. Пока оставлю твои фишки при тебе. Но это не точно!»',reward:0,kind:'none'},
      {id:'egorov',title:'ЕГОРОВ ПОДВОЗИТ УДАЧУ',image:'/assets/egorov.jpg',text:'«За правильный подход — небольшая премия!»',reward:lineBet*3,kind:'plus'},
      {id:'zelenkov',title:'ЗЕЛЕНКОВ ПРОВЁЛ РЕВИЗИЮ',image:'/assets/zelenkov.jpg',text:zelenkovLoss?'«Нашёл лишнее. Забираю не больше 5% банка!»':'«Сегодня ревизия без штрафа. Считай, повезло!»',reward:-zelenkovLoss,kind:zelenkovLoss?'minus':'none'},
      ...(()=>{
       const saganLosses=[5];
       const saganPhrases=[
        '«Я приехал из Буя, не привёз я ничего. А вот у тебя забрать — это пожалуйста!»',
        '«В Буе денег нет, зато в твоём банке я кое-что нашёл!»',
        '«Привет из Буя! Ты тут выиграл? Ну, теперь уже нет!»',
        '«Я из Буя приехал не с пустыми руками. Хотя нет, теперь ты с пустыми!»',
        '«В Буе говорят: чужой выигрыш — это наш выигрыш!»',
        '«Далеко ехал из Буя, хоть что-нибудь с тебя заберу!»',
        '«У нас в Буе такие богачи долго не ходят. Давай сюда!»',
        '«Из Буя весточка! Твой баланс передаёт мне привет!»',
        '«Я в Буе последний рубль оставил, теперь твоя очередь!»',
        '«Буй не резиновый, а твой банк вполне себе общий!»'
       ];
       const percent=(p.spins-(p.lastTheftSpin||0)>=10&&!(['sagan','lebedev'].includes(p.selectedCharacter)&&randomInt(100)<50))?saganLosses[randomInt(saganLosses.length)]:0;
       const text=percent===0?'«Кря! Сегодня лапы коротки — твои фишки остаются при тебе!»':saganPhrases[randomInt(saganPhrases.length)];
       return [{id:'sagan',title:'УТКА САГАН — ПРИВЕТ ИЗ БУЯ',image:'/assets/sagan.jpg',text,reward:-Math.min(p.balance,Math.floor(p.balance*percent/100)),kind:'minus',percent}];
      })(),
      {id:'tamara',title:'БАБА ТАМАРА ОТКРЫЛА ЛАРЁК',image:'/assets/blank.jpg',text:'«Покупатель, держи сдачу! И заходи ещё!»',reward:lineBet*2,kind:'plus'}
     ];
     const chosen=events[randomInt(events.length)];p.balance+=chosen.reward;
     if(chosen.id==='sagan'&&chosen.reward<0){p.lastTheftSpin=p.spins;changeRelation(p,p.selectedCharacter||'voroshilo','sagan',-3);}if(chosen.id==='zelenkov'&&chosen.reward<0){p.lastTheftSpin=p.spins;changeRelation(p,p.selectedCharacter||'voroshilo','zelenkov',-3);}
     unlock(chosen.id);p.lastRandomEventSpin=p.spins;saveCharacterProfile(p);
     randomEvent={...chosen,reward:chosen.reward};
     addEvent(room,`${p.name}: случайное событие «${chosen.title}» (${chosen.reward>0?'+' : ''}${chosen.reward} фишек).`);
    }
    const dailyCompleted=[];
    dailyCompleted.push(...advanceDaily(p,'spins',1));
    if(win>0){dailyCompleted.push(...advanceDaily(p,'win',win));dailyCompleted.push(...advanceDaily(p,'linewin',1));}
    for(const [symbol,key] of [['zelenkov','symbol_zelenkov'],['sagan','symbol_sagan'],['green_kiosks','symbol_green_kiosks'],['armagnac','symbol_armagnac'],['egorov','symbol_egorov'],['bin','symbol_bin']]){
     const count=result.grid.flat().filter(x=>x===symbol).length;if(count)dailyCompleted.push(...advanceDaily(p,key,count));
    }
    const dailyBonusTriggered=!!(p.pendingQuiz||p.pendingBonus||p.pendingGreenRisk||p.pendingKioskBonus||p.pendingEgorov||p.pendingRomanBonus||p.pendingVoroshiloBonus||p.pendingApartment);
    if(dailyBonusTriggered)dailyCompleted.push(...advanceDaily(p,'bonus',1));
    if(dailyCompleted.length){story+=` ЕЖЕДНЕВНОЕ ПРИКЛЮЧЕНИЕ ВЫПОЛНЕНО! ${dailyCompleted.map(q=>`${q.character}: +${q.reward} фишек, +${q.xp} опыта`).join('; ')}.`;for(const q of dailyCompleted)addEvent(room,`${p.name} выполнил задание «${q.title}»: +${q.reward} фишек, +${q.xp} опыта.`);}
    p.onlineAt=Date.now();awardCharacterXP(p,win>0?2:0);saveCharacterProfile(p);
    addEvent(room,`${p.name}: ${result.jackpot?'ДЖЕКПОТ!':win?`выигрыш ${win}`:'без выигрыша'} фишек (${activeLines} линий).${bonusOffer?' БОНУСНЫЙ РАУНД!':''}`);
    return json(res,200,{grid:result.grid,win,jackpot:!!result.jackpot,story,wins:result.wins,lines:activeLines,totalBet:bet,bonusOffer,voroshilkiCount,kioskBonus:!!p.pendingKioskBonus,romanBonus:!!p.pendingRomanBonus,voroshiloBonus:!!p.pendingVoroshiloBonus,quizBonus:!!p.pendingQuiz,quizQuestion:p.pendingQuiz?{number:1,total:3,text:p.pendingQuiz.questions[0].q,answers:p.pendingQuiz.questions[0].a}:null,randomEvent,dailyCompleted,apartmentKeyFound,armagnacCrateFound,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='apartment-start'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});
    if(p.pendingBonus||p.pendingGreenRisk||p.pendingKioskBonus||p.pendingEgorov||p.pendingRomanBonus||p.pendingVoroshiloBonus||p.pendingQuiz||p.pendingApartment)return json(res,409,{error:'Сначала заверши текущий бонус.'});
    const payment=['key','armagnac'].includes(data.payment)?data.payment:'coins';
    if(payment==='key'){
     if((p.apartmentKeys||0)<1)return json(res,400,{error:'У тебя нет ключа от квартиры Ворошило. Он выпадает примерно в 1% прокруток.'});
     p.apartmentKeys-=1;
    } else if(payment==='armagnac'){
     if((p.armagnacCrates||0)<1)return json(res,400,{error:'У тебя нет ящика арманьяка. Найди его в редкой находке.'});
     if(p.balance<500000)return json(res,400,{error:'Для входа с ящиком арманьяка нужно доплатить 500 000 фишек.'});
     p.armagnacCrates-=1;p.balance-=500000;
    } else {
     if(p.balance<2500000)return json(res,400,{error:'Для входа без ключа нужно 2 500 000 фишек.'});
     p.balance-=2500000;
    }
    const baseWin=Math.max(10,Math.min(10000,Math.floor(Number(data.baseWin)||50)));p.pendingApartment={mode:'items',baseWin,item:null,doors:[{type:'voroshilo',multiplier:40},{type:'danitsa',multiplier:20},{type:'egorov',multiplier:7},{type:'zelenkov',multiplier:5},{type:'sagan',multiplier:0}],triggeredAt:Date.now()};
    for(let i=p.pendingApartment.doors.length-1;i>0;i--){const j=randomInt(i+1);[p.pendingApartment.doors[i],p.pendingApartment.doors[j]]=[p.pendingApartment.doors[j],p.pendingApartment.doors[i]];}
    const dailyCompleted=advanceDaily(p,'bonus',1);if(dailyCompleted.length)for(const q of dailyCompleted)addEvent(room,`${p.name} выполнил задание «${q.title}»: +${q.reward} фишек, +${q.xp} опыта.`);
    addEvent(room,`${p.name} оплатил вход в квартиру Ворошило: ${payment==='key'?'ключ':payment==='armagnac'?'ящик арманьяка + 500 000 фишек':'2 500 000 фишек'}.`);return json(res,200,{state:snapshot(room),story:`КВАРТИРА ВОРОШИЛО: «Ищи припасы, потом выбирай дверь. Вход оплачен: ${payment==='key'?'ключ':payment==='armagnac'?'ящик арманьяка + 500 000 фишек':'2 500 000 фишек'}!»`});
   }
   if(req.method==='POST'&&action==='apartment-item'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p||!p.pendingApartment)return json(res,400,{error:'Бонус «Квартира Ворошило» не активен.'});
    if(p.pendingApartment.mode!=='items')return json(res,409,{error:'Предмет уже найден. Выбирай дверь.'});
    const items={pasta:{name:'Макароны',icon:'🍝',multiplier:1.2},stew:{name:'Тушёнка',icon:'🥫',multiplier:2},sprats:{name:'Килька в томате',icon:'🐟',multiplier:1.5},beer15:{name:'Багбир 1,5 л',icon:'🍺',multiplier:2.5},beer5:{name:'Багбир 5 л',icon:'🍻',multiplier:5},rollton:{name:'Ролтон',icon:'🍜',multiplier:1.1},vodka:{name:'Чекушка водки',icon:'🥃',multiplier:3}};
    const item=items[data.item];if(!item)return json(res,400,{error:'Такого предмета нет в списке.'});p.pendingApartment.item={...item,id:data.item};p.pendingApartment.baseWin=Math.floor(p.pendingApartment.baseWin*item.multiplier);p.pendingApartment.mode='doors';
    const dailyCompleted=data.item==='vodka'?advanceDaily(p,'apartment_vodka',1):[];if(dailyCompleted.length)for(const q of dailyCompleted)addEvent(room,`${p.name} выполнил задание «${q.title}»: +${q.reward} фишек, +${q.xp} опыта.`);
    addEvent(room,`${p.name} нашёл в квартире Ворошило: ${item.name} (предварительный множитель ×${item.multiplier}).`);
    return json(res,200,{item:p.pendingApartment.item,baseWin:p.pendingApartment.baseWin,story:`Нашёл: ${item.name}! Предварительный приз: ${p.pendingApartment.baseWin} фишек. Теперь выбери одну из пяти дверей.`,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='apartment-door'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p||!p.pendingApartment||p.pendingApartment.mode!=='doors')return json(res,400,{error:'Сначала найди предмет в квартире.'});
    const pick=Number(data.pick);if(!Number.isInteger(pick)||pick<0||pick>4)return json(res,400,{error:'Выбери одну из пяти дверей.'});
    const pending=p.pendingApartment,out=pending.doors[pick],base=pending.baseWin;let final=0,story='';if(out.type==='egorov'){p.unlockedCharacters ||= ['voroshilo'];if(!p.unlockedCharacters.includes('egorov'))p.unlockedCharacters.push('egorov');}
    const dailyCompleted=out.type==='egorov'?advanceDaily(p,'door_egorov',1):[];if(dailyCompleted.length)for(const q of dailyCompleted)addEvent(room,`${p.name} выполнил задание «${q.title}»: +${q.reward} фишек, +${q.xp} опыта.`);
    if(out.type==='voroshilo'){final=base*4000;story=`ВОРОШИЛО: «Вот это клад! Забирай ×4000 — и никому не рассказывай!»`;}else if(out.type==='danitsa'){final=base*2000;story=`ДАНИЦА: «По-братски! Умножаю твой улов на ×2000!»`;}else if(out.type==='egorov'){final=base*700;story=`ЕГОРОВ: «Пшеничное нефильтрованное! Тебе ×700 — остальное потом обсудим!»`;}else if(out.type==='zelenkov'){final=base*500;story=`ЗЕЛЕНКОВ: «Сегодня щедрый день. Забирай ×500!»`;}else{final=0;story=`УТКА САГАН: «Кря! Всё забираю. В квартире больше ничего нет!»`; }
    if(final>0&&p.selectedCharacter===out.type){const perk=Math.floor(final*.05);final+=perk;story+=` Своя привилегия персонажа: +${perk} фишек.`;}p.balance+=final;p.pendingApartment=null;awardCharacterXP(p,final>0?5:1);saveCharacterProfile(p);addEvent(room,`${p.name}: квартира Ворошило — ${pending.item.name}, дверь ${pick+1}, выплата ${final} фишек.`);
    return json(res,200,{outcome:out.type,win:final,story,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='kiosk-pick'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});
    if(!p.pendingKioskBonus)return json(res,400,{error:'Сейчас нет бонуса «Зелёные ларьки».'});
    const pick=Number(data.pick);if(!Number.isInteger(pick)||pick<0||pick>4)return json(res,400,{error:'Выбери одну из пяти дверей.'});
    const pending=p.pendingKioskBonus;if(pending.revealed.some(x=>x.index===pick))return json(res,409,{error:'Эта дверь уже открыта.'});
    const outcome=pending.doors[pick];p.unlockedCharacters ||= ['voroshilo'];if(outcome.type==='tamara')p.unlockedCharacters.push(...(p.unlockedCharacters.includes('tamara')?[]:['tamara']));pending.revealed.push({index:pick,type:outcome.type,multiplier:outcome.multiplier});p.pendingKioskBonus=null;
    let extra=0,story='';
    if(outcome.type==='empty'){if(pending.baseWin)p.balance-=pending.baseWin;story='ЗЕЛЁНЫЕ ЛАРЬКИ: «Дверь пустая! Ничего не привезли. Накопленный выигрыш сгорел — даже сдачи нет!»';}
    else {extra=pending.baseWin*(outcome.multiplier-1);if(extra>0)p.balance+=extra;
      if(outcome.type==='tamara'){const characterExtra=applyCharacterPerk(p,['tamara','egorov'],pending.baseWin);if(characterExtra){extra+=characterExtra;}story=`БАБА ТАМАРА: «ОГО! ×5! Забирай ещё ${extra} фишек, да неси пакеты!»`;}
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
     p.pendingGreenRisk.mode='pick';p.pendingGreenRisk.winningVine=p.selectedCharacter==='zelenkov'?(randomInt(100)<60?0:1):randomInt(2);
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
    let characterExtra=0;if(won){p.balance+=extra;characterExtra=applyCharacterPerk(p,'zelenkov',extra);addEvent(room,`${p.name} выбрал правильную лиану и утроил выигрыш Зеленкова: +${extra} фишек сверху.`);}
    else {p.balance-=pending.baseWin;addEvent(room,`${p.name} выбрал не ту лиану — исходный выигрыш сгорел, Зеленков выдал резиновый сюрприз.`);}
    const story=won?`ЗЕЛЕНКОВ: «ВОТ ЭТО ГЛАЗ! ПРАВИЛЬНАЯ ЛИАНА! ТВОЙ ВЫИГРЫШ УМНОЖЕН НА 3! ЕЩЁ +${extra} ФИШЕК — ЗАБИРАЙ!»`:'ЗЕЛЕНКОВ: «НЕ ТА ЛИАНА! АХАХА! ВЫИГРЫШ СГОРЕЛ, А ТЕБЕ ВЫПАЛ РЕЗИНОВЫЙ ЧЛЕН! ЗЕЛЕНКОВ, НЕ РЖИ ТАК ГРОМКО!»';
    awardCharacterXP(p,won?5:1);saveCharacterProfile(p);return json(res,200,{won,extra,characterExtra,lost:won?0:pending.baseWin,story,revealed:Array.from({length:2},(_,i)=>i===pending.winningVine?'right':'wrong'),state:snapshot(room)});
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
    const pending=p.pendingBonus,outcome=pending.doorOutcomes[pick],base=pending.win||0;p.unlockedCharacters ||= ['voroshilo'];if(outcome.type==='sagan'&&!p.unlockedCharacters.includes('sagan'))p.unlockedCharacters.push('sagan');if(outcome.type==='danitsa'&&!p.unlockedCharacters.includes('danitsa'))p.unlockedCharacters.push('danitsa');if(outcome.type==='egorov'&&!p.unlockedCharacters.includes('egorov'))p.unlockedCharacters.push('egorov');if(outcome.type==='zelenkov'&&!p.unlockedCharacters.includes('zelenkov'))p.unlockedCharacters.push('zelenkov');let finalWin=0,story='';
    if(outcome.type==='egorov'){finalWin=Math.floor(base/2);story=`ЕГОРОВ: «ВСЁ ОК, МНЕ НА ПШЕНИЧНОЕ НЕФИЛЬТРОВАННОЕ ОТДАЙ ПОЛОВИНУ ПРИЗА!» Твой выигрыш уменьшен вдвое: ${finalWin} фишек.`;}
    else if(outcome.type==='danitsa'){finalWin=base*2;story=`ДАНИЦА: «ПО-БРАТСКИ! УМНОЖАЮ ВЕСЬ ТВОЙ ВЫИГРЫШ НА ДВА!» Итого ${finalWin} фишек!`;}
    else if(outcome.type==='zelenkov'){finalWin=Math.floor(base*0.25);story=`АНТОН ЗЕЛЕНКОВ: «Я ТУТ САМ РАЗБЕРУСЬ!» Забираю себе 75% выигрыша. Тебе остаётся 25% — ${finalWin} фишек.`;}
    else{finalWin=0;story='УТКА САГАН: «КРЯ-КРЯ! ВСЮ ПРИБЫЛЬ УВОЖУ В БУЙ!» Игрок получает 0 фишек.';}
    p.balance+=finalWin;p.pendingBonus=null;addEvent(room,`${p.name}: четыре коньяка, дверь ${pick+1} — ${outcome.label}; выплата ${finalWin} фишек (из ${base}).`);
    return json(res,200,{picked:pick,outcome:outcome.type,baseWin:base,win:finalWin,story,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='voroshilo-pick'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});
    if(!p.pendingVoroshiloBonus)return json(res,400,{error:'Сейчас нет бонуса Ворошило.'});
    const pick=Number(data.pick);if(!Number.isInteger(pick)||pick<0||pick>3)return json(res,400,{error:'Выбери одну из четырёх карточек.'});
    const pending=p.pendingVoroshiloBonus;
    if(!pending.contents){const contents=[{type:'debt',multiplier:3},{type:'legs',multiplier:0},{type:'bar',multiplier:29},{type:'miracle',multiplier:0}];for(let i=contents.length-1;i>0;i--){const j=randomInt(i+1);[contents[i],contents[j]]=[contents[j],contents[i]];}pending.contents=contents;}
    const result=pending.contents[pick];p.pendingVoroshiloBonus=null;let win=0,stolen=0,story='';const matchMultiplier=pending.matchMultiplier||8;const effectiveMultiplier=matchMultiplier*result.multiplier;
    if(result.type==='debt'){win=pending.bet*effectiveMultiplier;p.balance+=win;story=`ВОРОШИЛО: «Обещаю вернуть долг 500 рублей!» Совпадение ×${matchMultiplier} и карточка ×3: итоговый множитель ×${effectiveMultiplier}. Тебе начислено ${win} фишек.`;}
    else if(result.type==='legs'){story=`ВОРОШИЛО: «Ноги у меня почернели от арманьяка…» Совпадение ×${matchMultiplier}, но карточка обнуляет ставку (×0). Выплаты нет.`;}
    else if(result.type==='bar'){win=pending.bet*effectiveMultiplier;p.balance+=win;story=`ВОРОШИЛО: «Учительский бар, который я украл!» Совпадение ×${matchMultiplier} и карточка ×29: итоговый множитель ×${effectiveMultiplier}. Тебе начислено ${win} фишек.`;}
    else{stolen=(p.spins-(p.lastTheftSpin||0)>=10&&!(['sagan','lebedev'].includes(p.selectedCharacter)&&randomInt(100)<50))?Math.min(Math.max(0,p.balance),Math.floor(Math.max(0,p.balance)*0.05)):0;if(stolen){p.balance-=stolen;p.lastTheftSpin=p.spins;}story=`ВОРОШИЛО: «Ты верил в чудо, но чудо только в Вулканах на Ленина!» Карточка обнуляет выигрыш (×0), а Ворошило ${stolen?'дополнительно забрал не более 5% банка: '+stolen+' фишек.':'не смог добраться до банка — сработала защита от повторной кражи.'}`;}
    if(win){const characterExtra=applyCharacterPerk(p,['voroshilo','secret_voroshilo'],win);if(characterExtra){win+=characterExtra;story+=` Хозяин казино добавил +${characterExtra} фишек.`;}}awardCharacterXP(p,win>0?5:1);saveCharacterProfile(p);addEvent(room,`${p.name}: бонус Ворошило, карточка ${pick+1} — ${result.type}, выплата ${win}, изъято ${stolen}.`);
    return json(res,200,{result:result.type,multiplier:result.multiplier,matchMultiplier,effectiveMultiplier,matchCount:pending.matchCount||3,lineCount:pending.lineCount||0,win,stolen,story,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='quiz-hint'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});const q=p.pendingQuiz;if(!q)return json(res,409,{error:'Сейчас нет активного экзамена.'});if(p.selectedCharacter!=='anardovich')return json(res,403,{error:'Подсказка доступна только персонажу Дмитрий Анардович.'});if(q.hintUsed)return json(res,409,{error:'Подсказка уже использована в этом экзамене.'});const correct=q.questions[q.index].c;const wrong=[0,1,2].filter(x=>x!==correct);const excluded=wrong[randomInt(wrong.length)];q.hintUsed=true;q.excludedAnswer=excluded;return json(res,200,{excludedAnswer:excluded,story:'Красный диплом: одна из двух неверных версий исключена. Думай дальше!',state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='quiz-answer'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});
    const q=p.pendingQuiz;if(!q)return json(res,409,{error:'Бонус «Красный диплом» уже завершён.'});
    const answer=Number(data.answer);if(!Number.isInteger(answer)||answer<0||answer>2)return json(res,400,{error:'Выбери один из трёх вариантов.'});
    if(answer===q.questions[q.index].c)q.score++;
    q.index++;
    if(q.index<3){return json(res,200,{done:false,question:{number:q.index+1,total:3,text:q.questions[q.index].q,answers:q.questions[q.index].a},score:q.score,state:snapshot(room)});}
    const before=q.bankAtStart;let resultText='';
    if(q.score===3){p.balance=before+Math.floor(before*0.30);resultText=`ТРИ ИЗ ТРЁХ! Красный диплом заслужен. Банк увеличен на 30%: ${p.balance} фишек.`;}
    else if(q.score===2){p.balance=Math.floor(before*0.80);resultText=`ДВА правильных ответа. Анардович недоволен: банк уменьшен на 20%. Осталось ${p.balance} фишек.`;}
    else if(q.score===1){p.balance=Math.floor(before*0.50);resultText=`Только один правильный ответ! Банк уменьшен на 50%. Осталось ${p.balance} фишек.`;}
    else {p.balance=0;resultText='Утка Саган и Анардович забирают весь банк! «Ты бухал, а мы учились, все играй в казино дальше с пустым балансом»';}
    addEvent(room,`${p.name}: бонус «Красный диплом» — ${q.score}/3, банк ${before} → ${p.balance} фишек.`);
    p.pendingQuiz=null;p.onlineAt=Date.now();p.playableCharacters||=[...BASE_CHARACTERS];if(!p.playableCharacters.includes('anardovich')){p.playableCharacters.push('anardovich');p.characterAchievements.push('achievement_quiz_completed');}awardCharacterXP(p,q.score===3?15:5);saveCharacterProfile(p);
    return json(res,200,{done:true,score:q.score,result:resultText,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='roman-pick'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});
    if(!p.pendingRomanBonus)return json(res,400,{error:'Сейчас нет бонуса «Онанист».'});
    const pick=Number(data.pick);if(!Number.isInteger(pick)||pick<0||pick>3)return json(res,400,{error:'Выбери одну из четырёх карт.'});
    const pending=p.pendingRomanBonus;
    if(!pending.contents){const contents=[{type:'napkin',multiplier:12},{type:'fist',multiplier:5},{type:'rubber',multiplier:8},{type:'warden',multiplier:0}];for(let i=contents.length-1;i>0;i--){const j=randomInt(i+1);[contents[i],contents[j]]=[contents[j],contents[i]];}pending.contents=contents;}
    const result=pending.contents[pick];p.unlockedCharacters ||= ['voroshilo'];if(!p.unlockedCharacters.includes('roma'))p.unlockedCharacters.push('roma');p.pendingRomanBonus=null;let win=0,fee=0,story='';
    if(result.type==='napkin'){win=pending.bet*12;p.balance+=win;story=`РОМА ДРОЧА СЕРБЕНЕНКО: «Салфетка! ×12! Вот это аккуратность — поздравляю, ${win} фишек твои!»`;}
    else if(result.type==='fist'){win=pending.bet*5;p.balance+=win;story=`РОМА ДРОЧА СЕРБЕНЕНКО: «Кулак! ×5! Сильный выбор, ${win} фишек отправляются тебе!»`;}
    else if(result.type==='rubber'){win=pending.bet*8;p.balance+=win;story=`РОМА ДРОЧА СЕРБЕНЕНКО: «Резиновая женщина! ×8! Неожиданно удачный вечер — ${win} фишек!»`;}
    else{fee=14000;p.balance-=fee;story='КОМЕНДАНТ РИМА: «СПАЛИЛА ПРИ ДРОЧКЕ!» Ставка обнулилась, а из банка списано 14 000 фишек. Баланс может уйти в минус.';}
    if(win){const characterExtra=applyCharacterPerk(p,'roma',win);if(characterExtra){win+=characterExtra;story+=` Своя привилегия Ромы: +${characterExtra} фишек.`;}}awardCharacterXP(p,win>0?5:1);saveCharacterProfile(p);addEvent(room,`${p.name}: бонус «Онанист», карта ${pick+1} — ${result.type}, выплата ${win}, списание ${fee}.`);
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
    if(won){const perkBase=result==='wheat'?pending.baseWin*10:pending.baseWin;const characterExtra=applyCharacterPerk(p,'egorov',perkBase);if(characterExtra){extra+=characterExtra;story+=` Своя привилегия Егорова: +${characterExtra} фишек.`;}}awardCharacterXP(p,won?5:1);saveCharacterProfile(p);return json(res,200,{result,won,loss,extra,story,state:snapshot(room)});
   }
   if(req.method==='POST'&&action==='bonus'){
    const data=await body(req),p=room.players.get(data.playerId);if(!p)return json(res,403,{error:'Игрок не найден.'});if(p.bonusUsed)return json(res,400,{error:'Бонус уже использован.'});if(p.pendingBonus||p.pendingGreenRisk||p.pendingKioskBonus||p.pendingEgorov||p.pendingRomanBonus||p.pendingVoroshiloBonus||p.pendingQuiz||p.pendingApartment)return json(res,409,{error:'Сначала заверши текущий бонус.'});p.bonusUsed=true;p.balance+=250;addEvent(room,`${p.name} получил бонус +250 фишек.`);return json(res,200,{state:snapshot(room)});
   }
  }
  return staticFile(req,res);
 }catch(e){console.error(e);return json(res,400,{error:'Не удалось обработать запрос.'});}
});
server.listen(PORT,()=>console.log(`Ворошило Казино запущено на порту ${PORT}`));
