const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

//память
const STARTING_CHIPS = 2000;
const SMALL_BLIND = 10;
const BIG_BLIND = 20;


const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];

function createDeck() {
  const deck = [];
  for (const s of SUITS) {
    for (const r of RANKS) deck.push(r + s);
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function rankValue(r) {
  return RANKS.indexOf(r);
}


function evaluate7(cards7) {
  
  const combos = combinations(cards7, 5);
  let best = null;
  for (const c of combos) {
    const rank = evaluate5(c);
    if (!best || compareRank(rank, best) > 0) best = rank;
  }
  return best;
}

function combinations(arr, k) {
  const res = [];
  function helper(start, path) {
    if (path.length === k) {
      res.push(path.slice());
      return;
    }
    for (let i = start; i < arr.length; i++) {
      path.push(arr[i]);
      helper(i + 1, path);
      path.pop();
    }
  }
  helper(0, []);
  return res;
}

function evaluate5(cards5) {
  //парс
  const ranks = cards5.map(c => c[0]);
  const suits = cards5.map(c => c[1]);
  const vals = ranks.map(rankValue).sort((a, b) => b - a);
  const counts = {};
  for (const v of vals) counts[v] = (counts[v] || 0) + 1;
  const countPairs = Object.entries(counts).map(([v, n]) => ({ v: Number(v), n }));
  countPairs.sort((a, b) => (b.n - a.n) || (b.v - a.v));

  const isFlush = suits.every(s => s === suits[0]);
  const straightHigh = getStraightHigh(vals);
  const isStraight = straightHigh !== -1;

  if (isStraight && isFlush) return [8, straightHigh];
  if (countPairs[0].n === 4) {
    const four = countPairs[0].v;
    const kicker = countPairs[1].v;
    return [7, four, kicker];
  }
  if (countPairs[0].n === 3 && countPairs[1].n === 2) return [6, countPairs[0].v, countPairs[1].v];
  if (isFlush) return [5, ...vals];
  if (isStraight) return [4, straightHigh];
  if (countPairs[0].n === 3) {
    const kickers = countPairs.filter(x => x.n === 1).map(x => x.v).sort((a, b) => b - a);
    return [3, countPairs[0].v, ...kickers];
  }
  if (countPairs[0].n === 2 && countPairs[1].n === 2) {
    const highPair = Math.max(countPairs[0].v, countPairs[1].v);
    const lowPair = Math.min(countPairs[0].v, countPairs[1].v);
    const kicker = countPairs.find(x => x.n === 1).v;
    return [2, highPair, lowPair, kicker];
  }
  if (countPairs[0].n === 2) {
    const pair = countPairs[0].v;
    const kickers = countPairs.filter(x => x.n === 1).map(x => x.v).sort((a, b) => b - a);
    return [1, pair, ...kickers];
  }
  return [0, ...vals];
}

function getStraightHigh(valsDesc) {
  const uniq = [...new Set(valsDesc)];
  if (uniq.includes(12)) {
    const wheel = [3, 2, 1, 0].every(v => uniq.includes(v));
    if (wheel) return 3; 
  }
  for (let i = 0; i <= uniq.length - 5; i++) {
    const slice = uniq.slice(i, i + 5);
    let ok = true;
    for (let j = 0; j < 4; j++) {
      if (slice[j] !== slice[j + 1] + 1) { ok = false; break; }
    }
    if (ok) return slice[0];
  }
  return -1;
}

function compareRank(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const av = a[i] ?? -1;
    const bv = b[i] ?? -1;
    if (av !== bv) return av - bv;
  }
  return 0;
}

// игровые плюшки
const table = {
  id: 'table-1',
  seats: [null, null, null, null], 
  dealerPos: 0,
  deck: [],
  community: [],
  pot: 0,
  currentBet: 0,
  toAct: null, 
  phase: 'waiting', 
};

const users = new Map(); 

function seatOrderFrom(start) {
  return [start, (start + 1) % 4, (start + 2) % 4, (start + 3) % 4];
}

function activeSeats() {
  return table.seats.map((p, i) => (p && !p.folded ? i : null)).filter(i => i !== null);
}

let winnersOfLastHand = [];

function broadcastState() {
  const publicSeats = table.seats.map(p => p ? ({
    id: p.id,
    name: p.name,
    chips: p.chips,
    bet: p.bet || 0,
    isBot: !!p.isBot,
    folded: !!p.folded,
    cards: p.reveal ? p.cards : (p.isBot ? ['??','??'] : p.cards),
  }) : null);
  io.emit('state', {
    table: {
      dealerPos: table.dealerPos,
      community: table.community,
      pot: table.pot,
      currentBet: table.currentBet,
      phase: table.phase,
      toAct: table.toAct,
      seats: publicSeats,
      winners: winnersOfLastHand.slice()
    }
  });
}

//список ботов
const BOT_NAMES = ['Победитель', 'Олег', 'Чемпион', 'Мастер', 'Вайбмен', 'Женек', 'пират', 'ПРО100', 'Леха', 'Колян'];

function getRandomBotName() {
  //рандомизатрор имен ботов
  const taken = table.seats.filter(p => p && p.isBot).map(p => p.name);
  const available = BOT_NAMES.filter(n => !taken.includes(n));
  if (available.length === 0) return 'Бот';
  return available[Math.floor(Math.random() * available.length)];
}

function ensureBots() {
  for (let i = 1; i < 4; i++) {
    if (!table.seats[i]) {
      table.seats[i] = createPlayer(getRandomBotName(), true);
    }
  }
}

function createPlayer(name, isBot = false) {
  return {
    id: uuidv4(),
    name,
    chips: STARTING_CHIPS,
    isBot,
    cards: [],
    folded: false,
    bet: 0,
    reveal: false,
  };
}

function resetBetsAndFolds() {
  table.seats.forEach(p => { if (p) { p.bet = 0; p.folded = false; p.reveal = false; } });
  table.pot = 0;
  table.currentBet = 0;
}

function postBlinds() {
  const order = seatOrderFrom(table.dealerPos);
  const sbSeat = order[1];
  const bbSeat = order[2];
  const sb = table.seats[sbSeat];
  const bb = table.seats[bbSeat];
  if (sb && !sb.folded) {
    const amt = Math.min(SMALL_BLIND, sb.chips);
    sb.chips -= amt; sb.bet += amt; table.pot += amt;
  }
  if (bb && !bb.folded) {
    const amt = Math.min(BIG_BLIND, bb.chips);
    bb.chips -= amt; bb.bet += amt; table.pot += amt; table.currentBet = amt;
  }
}

function deal() {
  table.deck = createDeck();
  table.community = [];
  table.seats.forEach(p => { if (p) p.cards = []; });
  for (let r = 0; r < 2; r++) {
    for (let s = 0; s < 4; s++) {
      const p = table.seats[s];
      if (p) p.cards.push(table.deck.pop());
    }
  }
}

function nextToAct(startFrom) {
  const order = seatOrderFrom(startFrom);
  for (const s of order) {
    const p = table.seats[s];
    if (p && !p.folded && p.chips >= 0) return s;
  }
  return null;
}

function allBetsEqualOrFolded() {
  // Учитываем только ставки живых игроков с чипсами
  const bets = [];
  for (const p of table.seats)
    if (p && !p.folded && p.chips > 0) bets.push(p.bet);
  if (bets.length <= 1) return true;
  return bets.every(b => b === bets[0]);
}

function activeCount() {
  return table.seats.filter(p => p && !p.folded).length;
}

function proceedPhase() {
  if (activeCount() <= 1) { table.phase = 'showdown'; return showdown(); }

  if (table.phase === 'preflop') {
    table.deck.pop();
    table.community.push(table.deck.pop(), table.deck.pop(), table.deck.pop());
    table.phase = 'flop';
  } else if (table.phase === 'flop') {
    table.deck.pop();
    table.community.push(table.deck.pop());
    table.phase = 'turn';
  } else if (table.phase === 'turn') {
    table.deck.pop();
    table.community.push(table.deck.pop());
    table.phase = 'river';
  } else if (table.phase === 'river') {
    table.phase = 'showdown';
    return showdown();
  }

  //новый раунд
  table.seats.forEach(p => { if (p) p.bet = 0; });
  table.currentBet = 0;
  table.toAct = nextToAct((table.dealerPos + 1) % 4);
  broadcastState();
  maybeBotAct();
}

function showdown() {
  const contenders = table.seats.map((p, i) => (p && !p.folded ? { seat: i, p } : null)).filter(Boolean);
  contenders.forEach(({ p }) => p.reveal = true);
  let best = null;
  let winners = [];
  for (const { seat, p } of contenders) {
    const rank = evaluate7([...p.cards, ...table.community]);
    if (!best || compareRank(rank, best) > 0) {
      best = rank; winners = [{ seat, p }];
    } else if (compareRank(rank, best) === 0) {
      winners.push({ seat, p });
    }
  }
  const award = Math.floor(table.pot / winners.length);
  winners.forEach(({ p }) => p.chips += award);
  // save победители для состояния
  winnersOfLastHand = winners.map(({p}) => p.id);
  table.pot = 0;
  table.phase = 'waiting_next'; // ожидание ручного старта
  broadcastState();
  // раньше был setTimeout. Теперь запуск раздачи вручную
}

function startHand() {
  if (!table.seats[0]) return; 
  table.phase = 'preflop';
  resetBetsAndFolds();
  table.dealerPos = (table.dealerPos + 1) % 4;
  deal();
  postBlinds();
  table.toAct = nextToAct((table.dealerPos + 3) % 4); 
  broadcastState();
  maybeBotAct();
}

function canAct(seat) {
  return table.toAct === seat && table.phase !== 'waiting' && table.phase !== 'showdown';
}

function applyAction(seat, action, amount = 0) {
  const player = table.seats[seat];
  if (!player || player.folded) return;
  if (!canAct(seat)) return;

  if (action === 'fold') {
    player.folded = true;
  } else if (action === 'check') {
    if (player.bet !== table.currentBet) return; 
  } else if (action === 'call') {
    const toCall = Math.max(0, table.currentBet - player.bet);
    const pay = Math.min(toCall, player.chips);
    player.chips -= pay; player.bet += pay; table.pot += pay;
  } else if (action === 'bet') {
    const minBet = Math.max(BIG_BLIND, table.currentBet || BIG_BLIND);
    let betAmt = Number(amount) || minBet;
    betAmt = Math.max(minBet, betAmt);
    let maxPossible = player.chips + player.bet;
    let realBet = Math.min(betAmt, maxPossible);
    let toPut = realBet - player.bet;
    if (toPut <= 0) return;
    player.chips -= toPut;
    player.bet += toPut;
    table.pot += toPut;
    // только если ставка увеличила текущий уровень ставок - обновить currentBet
    if (player.bet > table.currentBet) {
      table.currentBet = player.bet;
    }
  }

  const order = seatOrderFrom((seat + 1) % 4);
  for (const s of order) {
    const p = table.seats[s];
    if (p && !p.folded) { table.toAct = s; break; }
  }

  if (allBetsEqualOrFolded()) {
    proceedPhase();
  } else {
    broadcastState();
    maybeBotAct();
  }
}

function maybeBotAct() {
  const s = table.toAct;
  const p = s !== null ? table.seats[s] : null;
  if (!p || !p.isBot) return;
  setTimeout(() => {
   
    const facing = table.currentBet - p.bet;
    const rnd = Math.random();
    let action = 'call';
    let amount = 0;

    if (table.phase === 'preflop') {
      const hv = Math.max(rankValue(p.cards[0][0]), rankValue(p.cards[1][0]));
      if (hv < 5 && rnd < 0.35 && facing > 0) action = 'fold';
      else if (rnd < 0.12 && facing === 0) { action = 'bet'; amount = BIG_BLIND * 2; }
    } else {
      if (facing === 0) {
        if (rnd < 0.15) { action = 'bet'; amount = BIG_BLIND * 2; }
        else action = 'check';
      } else {
        action = rnd < 0.2 ? 'fold' : 'call';
      }
    }

    applyAction(s, action, amount);
  }, 600 + Math.floor(Math.random() * 900));
}

io.on('connection', (socket) => {
  socket.on('register', ({ name }) => {
    const id = uuidv4();
    const user = { id, name: String(name || 'Player').slice(0, 20), chips: STARTING_CHIPS };
    users.set(id, user);
    table.seats[0] = { ...createPlayer(user.name, false), id: user.id, chips: user.chips };
    ensureBots();
    broadcastState();
    socket.emit('registered', { id: user.id, name: user.name, chips: user.chips });
    if (table.phase === 'waiting') startHand();
  });

  socket.on('action', ({ userId, action, amount }) => {
    const seat = table.seats.findIndex(p => p && p.id === userId);
    if (seat === -1) return;
    applyAction(seat, action, amount);
  });

  socket.on('nextHand', () => {
    // запуск новой сдачи разрешён только когда все ждут
    if (table.phase === 'waiting_next') {
      winnersOfLastHand = [];
      startHand();
    }
  });

  socket.on('disconnect', () => {
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Poker server running on http://localhost:${PORT}`);
});


