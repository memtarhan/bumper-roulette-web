import {
  DISTRICTS,
  MAX_UPGRADE_TIER,
  UPGRADES,
  VEHICLES,
  generateContracts,
  getDistrict,
  getVehicle,
  upgradeCost,
} from './catalogs.js';
import {
  defaultProfile,
  getDriverLevel,
  getDriverTitle,
  getPassiveScrapMultiplier,
  getStars,
  isDistrictUnlocked,
  isEndlessUnlocked,
  loadProfile,
  saveProfile,
  setStars,
  todayDateKey,
  todaySeed,
} from './storage.js';
import { DrivingEngine } from './engine.js';
import { audio } from './audio.js';

let profile = loadProfile();
audio.enabled = profile.audioEnabled;

let activeRun = null;
let activeContracts = [];

const views = {
  menu: document.getElementById('view-menu'),
  districts: document.getElementById('view-districts'),
  garage: document.getElementById('view-garage'),
  settings: document.getElementById('view-settings'),
  game: document.getElementById('view-game'),
};

const engine = new DrivingEngine(document.getElementById('game-canvas'), {
  onHUDUpdate: updateHUD,
  onRunEnd: handleRunEnd,
});

function showView(name) {
  Object.entries(views).forEach(([k, el]) => el.classList.toggle('active', k === name));
  if (name === 'menu') renderMenu();
  if (name === 'districts') renderDistricts();
  if (name === 'garage') renderGarage();
  if (name === 'settings') renderSettings();
}

function persist() {
  saveProfile(profile);
  audio.enabled = profile.audioEnabled;
}

// MARK: - Main Menu

function renderMenu() {
  const level = getDriverLevel(profile);
  const title = getDriverTitle(level);
  document.getElementById('menu-level').textContent = `LV ${level} • ${title.toUpperCase()}`;
  document.getElementById('menu-xp-fill').style.width = `${((profile.xp % 350) / 350) * 100}%`;
  document.getElementById('menu-scrap').textContent = `❖ ${profile.scrap} Scrap`;
  document.getElementById('menu-equipped').textContent = `Equipped: ${getVehicle(profile.selectedVehicleID).name}`;
}

// MARK: - District Map

function renderDistricts() {
  document.getElementById('districts-scrap').textContent = `❖ ${profile.scrap}`;
  const container = document.getElementById('districts-list');
  container.innerHTML = '';

  // Daily Commute Card
  const today = todayDateKey();
  const dailyBest = profile.dailyBestDateKey === today ? Math.round(profile.dailyBestMeters) : 0;
  const dailyCard = document.createElement('div');
  dailyCard.className = 'card';
  dailyCard.innerHTML = `
    <div class="card-header">
      <strong style="color:var(--cyan)">📅 Daily Commute</strong>
      <span class="muted">Today: ${dailyBest}m</span>
    </div>
    <p class="muted">Same seeded road for everyone on ${today}.</p>
    <button class="btn btn-cyan">PLAY DAILY COMMUTE</button>
  `;
  dailyCard.querySelector('button').onclick = () => startRun(getDistrict(2), 0, true, true);
  container.appendChild(dailyCard);

  // Endless Commute Card
  const endlessOpen = isEndlessUnlocked(profile);
  const endlessCard = document.createElement('div');
  endlessCard.className = 'card';
  endlessCard.innerHTML = `
    <div class="card-header">
      <strong style="color:var(--yellow)">∞ Endless Commute</strong>
      <span class="muted">Best: ${Math.round(profile.endlessBestMeters)}m</span>
    </div>
    <p class="muted">${endlessOpen ? 'Infinite scaling gauntlet across all hazards.' : 'Complete District 1 Stage 1 to unlock.'}</p>
    <button class="btn btn-primary" ${endlessOpen ? '' : 'disabled'}>${endlessOpen ? 'START ENDLESS RUN' : 'LOCKED'}</button>
  `;
  endlessCard.querySelector('button').onclick = () => startRun(getDistrict(5), 0, true, false);
  container.appendChild(endlessCard);

  // 5 Campaign Districts
  for (const d of DISTRICTS) {
    const unlocked = isDistrictUnlocked(profile, d.id);
    const repairLv = profile.districtRepairLevels[d.id] || 0;
    const repairCost = d.repairCostPerLevel * (repairLv + 1);
    const canRepair = unlocked && repairLv < 3 && profile.scrap >= repairCost;

    const card = document.createElement('div');
    card.className = `card ${unlocked ? '' : 'locked'}`;
    card.innerHTML = `
      <div class="card-header">
        <div>
          <strong style="font-size:13px">DISTRICT ${d.id}: ${d.name.toUpperCase()}</strong>
          <p class="muted" style="margin-top:2px">${d.subtitle}</p>
        </div>
        ${repairLv === 3 ? '<span class="badge badge-green">RESTORED</span>' : ''}
      </div>
      <div class="stage-grid"></div>
      <div class="repair-bar">
        <div>
          <div style="font-size:12px;font-weight:800">Fix the City: Tier ${repairLv}/3</div>
          <div class="muted" style="font-size:11px">+5% passive Scrap/tier • ${d.cosmeticTitle}</div>
        </div>
        ${repairLv < 3 ? `<button class="btn btn-green btn-sm" ${canRepair ? '' : 'disabled'}>Fund ❖${repairCost}</button>` : ''}
      </div>
    `;

    const grid = card.querySelector('.stage-grid');
    for (let s = 0; s < 4; s++) {
      const stars = getStars(profile, d.id, s);
      const btn = document.createElement('button');
      btn.className = 'stage-btn';
      btn.disabled = !unlocked;
      btn.innerHTML = `<span>${s === 3 ? 'BOSS' : `S${s + 1}`}</span><span class="stars-mini">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>`;
      btn.onclick = () => startRun(d, s, false, false);
      grid.appendChild(btn);
    }

    const fundBtn = card.querySelector('.repair-bar button');
    if (fundBtn) {
      fundBtn.onclick = () => {
        profile.scrap -= repairCost;
        profile.districtRepairLevels[d.id] = repairLv + 1;
        persist();
        renderDistricts();
      };
    }

    container.appendChild(card);
  }
}

// MARK: - Garage

function renderGarage() {
  document.getElementById('garage-scrap').textContent = `❖ ${profile.scrap}`;
  const container = document.getElementById('garage-content');
  container.innerHTML = '';

  const level = getDriverLevel(profile);

  const fleetLabel = document.createElement('div');
  fleetLabel.className = 'section-label';
  fleetLabel.textContent = 'VEHICLE FLEET';
  container.appendChild(fleetLabel);

  for (const v of VEHICLES) {
    const unlocked = profile.unlockedVehicleIDs.includes(v.id);
    const selected = profile.selectedVehicleID === v.id;
    const meetsLv = level >= v.requiredLevel;
    const canBuy = !unlocked && meetsLv && profile.scrap >= v.cost;

    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <div class="card-header">
        <div style="display:flex;align-items:center;gap:8px">
          <span style="width:16px;height:16px;border-radius:50%;background:${v.bodyColor};display:inline-block"></span>
          <strong>${v.name}</strong>
        </div>
        ${selected
          ? '<span class="badge">EQUIPPED</span>'
          : unlocked
            ? '<button class="btn btn-secondary btn-sm">Select</button>'
            : `<button class="btn btn-green btn-sm" ${canBuy ? '' : 'disabled'}>${meetsLv ? `Buy ❖${v.cost}` : `Req Lv ${v.requiredLevel}`}</button>`}
      </div>
      <p class="muted">${v.tagline}</p>
      <div style="font-size:11px;font-weight:700;display:flex;gap:12px">
        <span>HP ${v.maxHP}</span>
        <span>Speed ${v.cruisingSpeedMPH} mph</span>
        ${v.scrapMultiplier > 1 ? `<span class="scrap-text">+${Math.round((v.scrapMultiplier - 1) * 100)}% Scrap</span>` : ''}
      </div>
    `;

    const actionBtn = card.querySelector('button');
    if (actionBtn) {
      actionBtn.onclick = () => {
        if (!unlocked) {
          profile.scrap -= v.cost;
          profile.unlockedVehicleIDs.push(v.id);
        }
        profile.selectedVehicleID = v.id;
        persist();
        renderGarage();
      };
    }
    container.appendChild(card);
  }

  const upgLabel = document.createElement('div');
  upgLabel.className = 'section-label';
  upgLabel.textContent = 'GARAGE UPGRADES (5 TIERS)';
  container.appendChild(upgLabel);

  for (const u of UPGRADES) {
    const tier = profile.upgradeTiers[u.id] || 0;
    const isMax = tier >= MAX_UPGRADE_TIER;
    const cost = upgradeCost(tier);
    const canBuy = !isMax && profile.scrap >= cost;

    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <div class="card-header">
        <div>
          <strong style="font-size:14px">${u.title} (Lv ${tier}/${MAX_UPGRADE_TIER})</strong>
          <p class="muted" style="margin-top:2px">${u.subtitle}</p>
        </div>
        ${isMax
          ? '<span class="badge badge-green">MAX</span>'
          : `<button class="btn btn-primary btn-sm" ${canBuy ? '' : 'disabled'}>❖${cost}</button>`}
      </div>
    `;
    const btn = card.querySelector('button');
    if (btn) {
      btn.onclick = () => {
        profile.scrap -= cost;
        profile.upgradeTiers[u.id] = tier + 1;
        persist();
        renderGarage();
      };
    }
    container.appendChild(card);
  }

  const cosLabel = document.createElement('div');
  cosLabel.className = 'section-label';
  cosLabel.textContent = 'EQUIPPABLE PAINT & COSMETICS';
  container.appendChild(cosLabel);

  const unlockedCosmetics = DISTRICTS.filter((d) => (profile.districtRepairLevels[d.id] || 0) >= 1);
  const stockCard = document.createElement('div');
  stockCard.className = 'card';
  stockCard.innerHTML = `
    <div class="card-header">
      <span>Factory Stock Paint</span>
      ${profile.equippedCosmeticDistrictID == null ? '<span class="badge">EQUIPPED</span>' : '<button class="btn btn-secondary btn-sm">Equip</button>'}
    </div>
  `;
  const stockBtn = stockCard.querySelector('button');
  if (stockBtn) {
    stockBtn.onclick = () => { profile.equippedCosmeticDistrictID = null; persist(); renderGarage(); };
  }
  container.appendChild(stockCard);

  for (const d of unlockedCosmetics) {
    const eq = profile.equippedCosmeticDistrictID === d.id;
    const cCard = document.createElement('div');
    cCard.className = 'card';
    cCard.innerHTML = `
      <div class="card-header">
        <div style="display:flex;align-items:center;gap:8px">
          <span style="width:14px;height:14px;border-radius:50%;background:${d.cosmeticColor};display:inline-block"></span>
          <strong>${d.cosmeticTitle}</strong>
        </div>
        ${eq ? '<span class="badge">EQUIPPED</span>' : '<button class="btn btn-secondary btn-sm">Equip</button>'}
      </div>
    `;
    const btn = cCard.querySelector('button');
    if (btn) {
      btn.onclick = () => { profile.equippedCosmeticDistrictID = d.id; persist(); renderGarage(); };
    }
    container.appendChild(cCard);
  }
}

// MARK: - Settings

function renderSettings() {
  const container = document.getElementById('settings-content');
  container.innerHTML = `
    <div class="section-label">DRIVING CONTROLS</div>
    <div class="card">
      <div class="card-header">
        <div>
          <strong>Slide-to-Steer (Default)</strong>
          <p class="muted">Drag on screen (or ←/→ keys on desktop).</p>
        </div>
        <button id="set-slide" class="btn ${profile.controlMode === 'slide' ? 'btn-primary' : 'btn-secondary'} btn-sm">
          ${profile.controlMode === 'slide' ? 'Active' : 'Use'}
        </button>
      </div>
      <div class="card-header">
        <div>
          <strong>Thumb Buttons</strong>
          <p class="muted">Left/Right steering pads on bottom-left.</p>
        </div>
        <button id="set-buttons" class="btn ${profile.controlMode === 'buttons' ? 'btn-primary' : 'btn-secondary'} btn-sm">
          ${profile.controlMode === 'buttons' ? 'Active' : 'Use'}
        </button>
      </div>
    </div>

    <div class="section-label">AUDIO &amp; ACCESSIBILITY</div>
    <div class="card">
      <div class="card-header">
        <strong>Synthesized Audio</strong>
        <button id="toggle-audio" class="btn ${profile.audioEnabled ? 'btn-green' : 'btn-secondary'} btn-sm">
          ${profile.audioEnabled ? 'ON' : 'OFF'}
        </button>
      </div>
      <div class="card-header">
        <strong>Reduce Motion (No Shake)</strong>
        <button id="toggle-motion" class="btn ${profile.reduceMotion ? 'btn-green' : 'btn-secondary'} btn-sm">
          ${profile.reduceMotion ? 'ON' : 'OFF'}
        </button>
      </div>
    </div>

    <button id="btn-reset-save" class="btn btn-danger" style="margin-top:12px">Reset All Progress</button>
  `;

  container.querySelector('#set-slide').onclick = () => { profile.controlMode = 'slide'; persist(); renderSettings(); };
  container.querySelector('#set-buttons').onclick = () => { profile.controlMode = 'buttons'; persist(); renderSettings(); };
  container.querySelector('#toggle-audio').onclick = () => { profile.audioEnabled = !profile.audioEnabled; persist(); renderSettings(); };
  container.querySelector('#toggle-motion').onclick = () => { profile.reduceMotion = !profile.reduceMotion; persist(); renderSettings(); };
  container.querySelector('#btn-reset-save').onclick = () => {
    if (confirm('Reset all Bumper Roulette progress?')) {
      profile = defaultProfile();
      persist();
      renderSettings();
    }
  };
}

// MARK: - Driving Session

function startRun(district, stageIndex, isEndless, isDaily) {
  audio.unlock();
  activeRun = { district, stageIndex, isEndless, isDaily };
  const vehicle = getVehicle(profile.selectedVehicleID);
  const targetDist = isEndless ? 999999 : district.stageDistances[Math.min(stageIndex, district.stageDistances.length - 1)];
  activeContracts = isEndless ? [] : generateContracts(targetDist);

  const suspTier = profile.upgradeTiers.suspension || 0;
  const armorTier = profile.upgradeTiers.armor || 0;
  const tireTier = profile.upgradeTiers.tires || 0;
  const sensorTier = profile.upgradeTiers.sensors || 0;

  showView('game');
  document.getElementById('modal-pause').classList.add('hidden');
  document.getElementById('modal-summary').classList.add('hidden');
  document.getElementById('thumb-steer-group').classList.toggle('hidden', profile.controlMode !== 'buttons');
  document.getElementById('hud-progress-wrap').classList.toggle('hidden', isEndless);
  document.getElementById('hud-endless-row').classList.toggle('hidden', !isEndless);
  document.getElementById('hud-mode-label').textContent = isDaily ? 'DAILY COMMUTE' : 'ENDLESS COMMUTE';

  engine.start({
    district,
    stageIndex,
    isEndless,
    vehicle,
    brakeTier: profile.upgradeTiers.brakes || 0,
    controlMode: profile.controlMode,
    passiveScrapMult: getPassiveScrapMultiplier(profile),
    reduceMotion: profile.reduceMotion,
    roadSeed: isDaily ? todaySeed() : null,
    cosmeticDistrictID: profile.equippedCosmeticDistrictID,
    mitigation: {
      suspension: Math.min(0.65, suspTier * 0.08 + vehicle.naturalMitigation),
      armor: Math.min(0.6, armorTier * 0.09),
      tires: Math.min(0.6, tireTier * 0.1),
      wiperMult: 1 + sensorTier * 0.3,
      hasRadar: sensorTier >= 3,
    },
  });

  if (!profile.hasSeenTutorial) {
    engine.setPaused(true);
    document.getElementById('modal-tutorial').classList.remove('hidden');
  }
}

function updateHUD(s) {
  const ratio = Math.max(0, Math.min(1, s.hp / s.maxHP));
  document.getElementById('hud-hp-text').textContent = `HP ${Math.round(s.hp)}/${Math.round(s.maxHP)}`;
  document.getElementById('hud-scrap-text').textContent = `❖${s.scrapEarned}`;
  const hpFill = document.getElementById('hud-hp-fill');
  hpFill.style.width = `${ratio * 100}%`;
  hpFill.style.background = ratio > 0.55 ? 'var(--green)' : ratio > 0.25 ? 'var(--yellow)' : 'var(--red)';

  const spdEl = document.getElementById('hud-speed');
  spdEl.textContent = `${Math.round(s.speedMPH)}`;
  spdEl.style.color = s.isBraking ? 'var(--orange)' : '#fff';

  if (s.isEndless) {
    document.getElementById('hud-distance').textContent = `${Math.round(s.distanceMeters)}m`;
  } else {
    const prog = Math.max(0, Math.min(1, s.distanceMeters / s.targetDistanceMeters));
    document.getElementById('hud-progress-fill').style.width = `${prog * 100}%`;
  }

  const banner = document.getElementById('hud-banner');
  if (s.banner) {
    banner.textContent = s.banner;
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }

  const grime = document.getElementById('grime-overlay');
  grime.classList.toggle('hidden', s.windshieldGrime <= 0.05);
  grime.style.opacity = `${s.windshieldGrime * 0.6}`;
  document.getElementById('btn-wipe').classList.toggle('hidden', s.windshieldGrime <= 0.15);

  const pills = [];
  if (s.comboCount > 0) pills.push(`<span class="pill" style="background:var(--yellow);color:#111">COMBO x${s.comboCount}</span>`);
  if (s.alignmentPullRemaining > 0) pills.push(`<span class="pill" style="background:var(--orange);color:#fff">ALIGNMENT PULL</span>`);
  if (s.tractionLossRemaining > 0) pills.push(`<span class="pill" style="background:var(--green);color:#fff">SLIPPERY!</span>`);
  if (s.repairBayProgress > 0) pills.push(`<span class="pill" style="background:#2563eb;color:#fff">REPAIRING ${Math.round(s.repairBayProgress * 100)}%</span>`);
  document.getElementById('hud-pills').innerHTML = pills.join('');
}

function handleRunEnd(s) {
  let contractScrap = 0;
  let contractXP = 0;
  for (const c of activeContracts) {
    if (c.check(s)) {
      contractScrap += c.rewardScrap;
      contractXP += c.rewardXP;
    }
  }

  profile.scrap += s.scrapEarned + contractScrap;
  profile.xp += s.xpEarned + contractXP + Math.floor(s.distanceMeters / 25);

  const stars = !s.isVictory ? 0 : s.hp / s.maxHP >= 0.75 ? 3 : s.hp / s.maxHP >= 0.4 ? 2 : 1;

  if (activeRun.isDaily) {
    const today = todayDateKey();
    if (profile.dailyBestDateKey !== today || s.distanceMeters > profile.dailyBestMeters) {
      profile.dailyBestDateKey = today;
      profile.dailyBestMeters = s.distanceMeters;
    }
  } else if (activeRun.isEndless) {
    profile.endlessBestMeters = Math.max(profile.endlessBestMeters, s.distanceMeters);
  } else if (s.isVictory) {
    setStars(profile, activeRun.district.id, activeRun.stageIndex, stars);
  }
  persist();

  document.getElementById('summary-icon').textContent = s.isVictory ? '🏁' : '🔧';
  document.getElementById('summary-title').textContent = s.isVictory
    ? 'COMMUTE COMPLETE!'
    : activeRun.isEndless
      ? 'RUN OVER'
      : 'VEHICLE BREAKDOWN';
  document.getElementById('summary-stars').textContent = !activeRun.isEndless && s.isVictory ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '';
  document.getElementById('summary-stats').textContent = `Distance: ${Math.round(s.distanceMeters)}m • Near Misses: ${s.nearMissCount}`;
  document.getElementById('summary-rewards').textContent = `Earned: ❖${s.scrapEarned + contractScrap} Scrap • +${s.xpEarned + contractXP} XP`;

  const box = document.getElementById('summary-contracts');
  box.classList.toggle('hidden', activeContracts.length === 0);
  box.innerHTML = activeContracts
    .map((c) => {
      const done = c.check(s);
      return `<div class="contract-row"><span>${done ? '✅' : '○'} ${c.title}</span><span class="scrap-text">+❖${c.rewardScrap}</span></div>`;
    })
    .join('');

  document.getElementById('modal-summary').classList.remove('hidden');
}

// MARK: - Global Event Listeners

document.getElementById('btn-quick-play').onclick = () => startRun(getDistrict(1), 0, false, false);
document.getElementById('btn-districts').onclick = () => showView('districts');
document.getElementById('btn-garage').onclick = () => showView('garage');
document.getElementById('btn-settings').onclick = () => showView('settings');
document.querySelectorAll('[data-back]').forEach((b) => { b.onclick = () => showView('menu'); });

document.getElementById('btn-tutorial-go').onclick = () => {
  profile.hasSeenTutorial = true;
  persist();
  document.getElementById('modal-tutorial').classList.add('hidden');
  engine.setPaused(false);
};

document.getElementById('btn-pause').onclick = () => {
  engine.setPaused(true);
  document.getElementById('modal-pause').classList.remove('hidden');
};
document.getElementById('btn-resume').onclick = () => {
  document.getElementById('modal-pause').classList.add('hidden');
  engine.setPaused(false);
};
document.getElementById('btn-restart').onclick = () => {
  document.getElementById('modal-pause').classList.add('hidden');
  if (activeRun) startRun(activeRun.district, activeRun.stageIndex, activeRun.isEndless, activeRun.isDaily);
};
document.getElementById('btn-exit-run').onclick = () => {
  engine.stopLoop();
  showView('menu');
};
document.getElementById('btn-summary-menu').onclick = () => {
  engine.stopLoop();
  showView('menu');
};
document.getElementById('btn-summary-again').onclick = () => {
  if (activeRun) startRun(activeRun.district, activeRun.stageIndex, activeRun.isEndless, activeRun.isDaily);
};

document.getElementById('btn-wipe').onclick = () => engine.wipeWindshield();

// Brake & Thumb Steer pointer events
const brakeBtn = document.getElementById('btn-brake');
const setBrakeUI = (on) => {
  brakeBtn.classList.toggle('active', on);
  brakeBtn.textContent = on ? 'BRAKING' : 'BRAKE';
  engine.setBrake(on);
};
brakeBtn.addEventListener('pointerdown', (e) => { e.stopPropagation(); audio.unlock(); setBrakeUI(true); });
window.addEventListener('pointerup', () => setBrakeUI(false));
window.addEventListener('pointercancel', () => setBrakeUI(false));

const bindSteer = (id, dir) => {
  const el = document.getElementById(id);
  el.addEventListener('pointerdown', (e) => { e.stopPropagation(); audio.unlock(); engine.setThumbSteer(dir); });
  el.addEventListener('pointerup', () => engine.setThumbSteer(0));
  el.addEventListener('pointerleave', () => engine.setThumbSteer(0));
  el.addEventListener('pointercancel', () => engine.setThumbSteer(0));
};
bindSteer('btn-left', -1);
bindSteer('btn-right', 1);

// Auto-pause when switching tabs / backgrounding mobile browser
document.addEventListener('visibilitychange', () => {
  if (document.hidden && views.game.classList.contains('active') && engine.state && !engine.state.isGameOver && !engine.state.isVictory) {
    engine.setPaused(true);
    document.getElementById('modal-pause').classList.remove('hidden');
  }
});

renderMenu();
