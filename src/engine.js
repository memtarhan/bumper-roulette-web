import { HAZARDS, getDistrict } from './catalogs.js';
import { RoadGenerator } from './roadGenerator.js';
import { audio } from './audio.js';

const RIDGE_SAFE_SPEED = 28;

export class DrivingEngine {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;

    this.rafId = null;
    this.lastTs = 0;
    this.width = 390;
    this.height = 844;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.keys = { left: false, right: false, brake: false };
    this.thumbSteer = 0;
    this.buttonBraking = false;
    this.pointerActive = false;
    this.lastPointerX = 0;

    this.bindInputs();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.round(rect.width * this.dpr);
    this.canvas.height = Math.round(rect.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.config) this.computeRoadGeometry();
  }

  computeRoadGeometry() {
    const lanes = this.config.district.laneCount;
    this.roadWidth = Math.max(240, Math.min(this.width - 36, lanes * 96));
    this.laneWidth = this.roadWidth / lanes;
    this.roadLeft = (this.width - this.roadWidth) / 2;
    this.roadRight = this.roadLeft + this.roadWidth;
  }

  start(config) {
    this.config = config;
    this.resize();
    this.computeRoadGeometry();

    const targetDist = config.isEndless
      ? 999999
      : config.district.stageDistances[Math.min(config.stageIndex, config.district.stageDistances.length - 1)];

    this.state = {
      hp: config.vehicle.maxHP,
      maxHP: config.vehicle.maxHP,
      speedMPH: 22,
      cruisingSpeedMPH: config.vehicle.cruisingSpeedMPH,
      distanceMeters: 0,
      targetDistanceMeters: targetDist,
      elapsedTime: 0,
      scrapEarned: 0,
      xpEarned: 0,
      comboCount: 0,
      nearMissCount: 0,
      sewageHits: 0,
      cleanSectorMeters: 0,
      isBraking: false,
      isPaused: false,
      isGameOver: false,
      isVictory: false,
      isEndless: config.isEndless,
      alignmentPull: 0,
      alignmentPullRemaining: 0,
      windshieldGrime: 0,
      tractionLossRemaining: 0,
      turboBoostRemaining: 0,
      repairBayProgress: 0,
      banner: null,
      bannerTimer: 0,
    };

    this.player = {
      x: this.width / 2,
      y: Math.max(this.height * 0.76, this.height - 170),
      targetX: this.width / 2,
      angle: 0,
      bounceTimer: 0,
    };

    this.roadGen = new RoadGenerator(
      config.district.laneCount,
      config.district.allowedHazards,
      config.district.baseDensity,
      config.roadSeed
    );

    this.dashOffset = 0;
    this.propOffset = 0;
    this.spawnAcc = 0;
    this.hitStop = 0;
    this.shakeTime = 0;
    this.shakeIntensity = 0;
    this.skidTimer = 0;

    this.hazards = [];
    this.pickups = [];
    this.repairBays = [];
    this.particles = [];
    this.skids = [];
    this.floaters = [];
    this.rain = Array.from({ length: 55 }, () => ({
      x: Math.random() * this.width,
      y: Math.random() * this.height,
      len: 12 + Math.random() * 14,
    }));

    this.lastTs = performance.now();
    this.stopLoop();
    this.loop(this.lastTs);
  }

  stopLoop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    audio.stopEngine();
  }

  setPaused(paused) {
    if (!this.state) return;
    this.state.isPaused = paused;
    if (paused) audio.stopEngine();
  }

  setBrake(active) {
    if (active && !this.buttonBraking && this.state && this.state.speedMPH > 35) {
      audio.playBrakeScreech();
    }
    this.buttonBraking = active;
  }

  setThumbSteer(dir) {
    this.thumbSteer = dir;
  }

  wipeWindshield() {
    if (!this.state || this.state.windshieldGrime <= 0) return;
    this.state.windshieldGrime = Math.max(0, this.state.windshieldGrime - 0.45);
    audio.playWiper();
  }

  bindInputs() {
    this.canvas.addEventListener('pointerdown', (e) => {
      audio.unlock();
      if (!this.config || this.config.controlMode !== 'slide') return;
      this.pointerActive = true;
      this.lastPointerX = e.clientX;
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.pointerActive || !this.state || this.state.isPaused || this.state.isGameOver || this.state.isVictory) return;
      const dx = (e.clientX - this.lastPointerX) * 1.25 * (this.state.tractionLossRemaining > 0 ? 0.55 : 1);
      this.lastPointerX = e.clientX;
      this.player.targetX = this.clampX(this.player.targetX + dx);
    });
    const endPointer = () => { this.pointerActive = false; };
    window.addEventListener('pointerup', endPointer);
    window.addEventListener('pointercancel', endPointer);

    window.addEventListener('keydown', (e) => {
      audio.unlock();
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') this.keys.left = true;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') this.keys.right = true;
      if (e.key === ' ' || e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') this.keys.brake = true;
    });
    window.addEventListener('keyup', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') this.keys.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') this.keys.right = false;
      if (e.key === ' ' || e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') this.keys.brake = false;
    });
  }

  clampX(x) {
    const half = this.config.vehicle.width / 2 + 4;
    return Math.max(this.roadLeft + half, Math.min(this.roadRight - half, x));
  }

  loop(ts) {
    const dt = Math.min((ts - this.lastTs) / 1000, 0.05);
    this.lastTs = ts;
    this.update(dt);
    this.render();
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  update(dt) {
    const s = this.state;
    if (!s || s.isPaused || s.isGameOver || s.isVictory) {
      audio.stopEngine();
      return;
    }

    if (this.hitStop > 0) {
      this.hitStop -= dt;
      return;
    }

    s.elapsedTime += dt;
    if (s.alignmentPullRemaining > 0) {
      s.alignmentPullRemaining = Math.max(0, s.alignmentPullRemaining - dt);
      if (s.alignmentPullRemaining === 0) s.alignmentPull = 0;
    }
    if (s.tractionLossRemaining > 0) s.tractionLossRemaining = Math.max(0, s.tractionLossRemaining - dt);
    if (s.turboBoostRemaining > 0) s.turboBoostRemaining = Math.max(0, s.turboBoostRemaining - dt);
    if (s.windshieldGrime > 0) {
      s.windshieldGrime = Math.max(0, s.windshieldGrime - 0.08 * this.config.mitigation.wiperMult * dt);
    }
    if (s.bannerTimer > 0) {
      s.bannerTimer -= dt;
      if (s.bannerTimer <= 0) s.banner = null;
    }
    if (this.shakeTime > 0) this.shakeTime -= dt;
    if (this.player.bounceTimer > 0) this.player.bounceTimer -= dt;

    const braking = this.buttonBraking || this.keys.brake;
    s.isBraking = braking;
    const targetSpeed = braking ? 16 : s.cruisingSpeedMPH + (s.turboBoostRemaining > 0 ? 18 : 0);
    const rate = braking ? 62 + this.config.brakeTier * 10 : 22;
    if (s.speedMPH < targetSpeed) s.speedMPH = Math.min(targetSpeed, s.speedMPH + rate * dt);
    else s.speedMPH = Math.max(targetSpeed, s.speedMPH - rate * dt);

    audio.updateEngine(s.speedMPH, true);

    const dy = s.speedMPH * 8.5 * dt;
    const metersDelta = dy * 0.08;
    s.distanceMeters += metersDelta;
    s.cleanSectorMeters += metersDelta;
    if (s.cleanSectorMeters >= 350) {
      s.cleanSectorMeters = 0;
      s.xpEarned += 35;
      this.showBanner('CLEAN SECTOR +35 XP');
    }

    // Steering
    const resp = this.config.vehicle.handling * (1 + this.config.brakeTier * 0.06);
    const keyDir = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
    const steerDir = keyDir || this.thumbSteer;
    if (steerDir !== 0) {
      const traction = s.tractionLossRemaining > 0 ? 0.55 : 1;
      this.player.targetX = this.clampX(this.player.targetX + steerDir * 290 * resp * traction * dt);
    }
    if (s.alignmentPullRemaining > 0) {
      this.player.targetX = this.clampX(this.player.targetX + s.alignmentPull * 55 * dt);
    }

    const prevX = this.player.x;
    const lerp = Math.min(1, dt * (s.tractionLossRemaining > 0 ? 5.5 : 13.5) * resp);
    this.player.x = this.clampX(prevX + (this.player.targetX - prevX) * lerp);
    const vx = (this.player.x - prevX) / Math.max(dt, 0.001);
    this.player.angle = Math.max(-0.24, Math.min(0.24, vx * 0.00055));

    // Scroll road & props
    this.dashOffset = (this.dashOffset + dy) % 74;
    this.propOffset = (this.propOffset + dy) % 115;

    // Skid marks
    if (braking && s.speedMPH > 26) {
      this.skidTimer += dt;
      if (this.skidTimer >= 0.04) {
        this.skidTimer = 0;
        const halfTrack = this.config.vehicle.width * 0.32;
        this.skids.push({ x: this.player.x - halfTrack, y: this.player.y + this.config.vehicle.height * 0.35, alpha: 0.35 });
        this.skids.push({ x: this.player.x + halfTrack, y: this.player.y + this.config.vehicle.height * 0.35, alpha: 0.35 });
      }
    }

    // Spawn chunks
    this.spawnAcc += dy;
    if (this.spawnAcc >= 195) {
      this.spawnAcc = 0;
      const chunk = this.roadGen.nextChunk(s.distanceMeters);
      for (const h of chunk.hazards) {
        const def = HAZARDS[h.kind];
        const laneX = this.roadLeft + (h.lane + 0.5) * this.laneWidth;
        this.hazards.push({
          ...h,
          x: laneX + h.xJitter,
          y: -60,
          w: h.kind === 'concreteRidge' ? this.laneWidth * 0.85 : def.w,
          h: def.h,
          hit: false,
          nearMissed: false,
        });
      }
      for (const p of chunk.pickups) {
        const laneX = this.roadLeft + (p.lane + 0.5) * this.laneWidth;
        this.pickups.push({ x: laneX, y: -60, kind: p.kind, r: 16 });
      }
      if (chunk.hasRepairBay) {
        this.repairBays.push({
          x: this.roadRight - this.laneWidth * 0.48,
          y: -90,
          w: this.laneWidth * 0.85,
          h: 110,
        });
      }
    }

    // Update hazards
    const pBox = this.box(this.player.x, this.player.y, this.config.vehicle.width - 12, this.config.vehicle.height - 16);
    const nmBox = this.box(this.player.x, this.player.y, this.config.vehicle.width + 44, this.config.vehicle.height + 12);

    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.y += dy + h.speedOffsetMPH * 8.5 * dt;
      if (h.kind === 'trafficScooter') {
        h.swervePhase += dt * 4;
        h.x = this.clampX(h.x + Math.sin(h.swervePhase) * 65 * dt);
      }

      const hBox = this.box(h.x, h.y, h.w - 10, h.h - 10);
      if (!h.hit && this.intersects(pBox, hBox)) {
        h.hit = true;
        this.handleImpact(h);
      } else if (!h.hit && !h.nearMissed && HAZARDS[h.kind].nearMiss && s.speedMPH >= 38 && h.y > this.player.y && this.intersects(nmBox, hBox)) {
        h.nearMissed = true;
        this.triggerNearMiss();
      }

      if (h.y > this.height + 100) this.hazards.splice(i, 1);
    }

    // Pickups
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.y += dy;
      if (Math.hypot(p.x - this.player.x, p.y - this.player.y) < 34) {
        this.collectPickup(p.kind);
        this.pickups.splice(i, 1);
        continue;
      }
      if (p.y > this.height + 60) this.pickups.splice(i, 1);
    }

    // Repair bays
    let inBay = false;
    for (let i = this.repairBays.length - 1; i >= 0; i--) {
      const b = this.repairBays[i];
      b.y += dy;
      if (this.intersects(pBox, this.box(b.x, b.y, b.w, b.h)) && s.speedMPH <= 24 && s.hp < s.maxHP) {
        inBay = true;
        s.repairBayProgress = Math.min(1, s.repairBayProgress + dt * 1.4);
        if (s.repairBayProgress >= 1) {
          s.repairBayProgress = 0;
          s.hp = Math.min(s.maxHP, s.hp + 25);
          s.scrapEarned = Math.max(0, s.scrapEarned - 35);
          audio.playPickup();
          this.showBanner('ROADSIDE PATCH +25 HP!');
          this.repairBays.splice(i, 1);
          continue;
        }
      }
      if (b.y > this.height + 120) this.repairBays.splice(i, 1);
    }
    if (!inBay) s.repairBayProgress = Math.max(0, s.repairBayProgress - dt * 2);

    // Particles, skids, floaters
    for (let i = this.skids.length - 1; i >= 0; i--) {
      this.skids[i].y += dy;
      this.skids[i].alpha -= dt * 0.9;
      if (this.skids[i].alpha <= 0) this.skids.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.y -= 55 * dt;
      f.life -= dt;
      if (f.life <= 0) this.floaters.splice(i, 1);
    }

    // Low HP hood smoke
    if (s.hp / s.maxHP < 0.3 && Math.random() < 0.35) {
      this.particles.push({
        x: this.player.x + (Math.random() * 14 - 7),
        y: this.player.y - this.config.vehicle.height * 0.35,
        vx: Math.random() * 20 - 10,
        vy: -35,
        r: 7,
        color: 'rgba(180,180,180,0.5)',
        life: 0.55,
      });
    }

    // Rain
    if (this.config.district.hasRain) {
      for (const r of this.rain) {
        r.y += 580 * dt;
        r.x -= 70 * dt;
        if (r.y > this.height) { r.y = -20; r.x = Math.random() * (this.width + 80); }
      }
    }

    // Victory check
    if (!s.isEndless && s.distanceMeters >= s.targetDistanceMeters) {
      s.isVictory = true;
      const bonus = Math.round(this.config.district.rewardBase * this.config.vehicle.scrapMultiplier * this.config.passiveScrapMult);
      s.scrapEarned += bonus;
      s.xpEarned += 140;
      audio.stopEngine();
      this.callbacks.onRunEnd(s);
    }

    this.callbacks.onHUDUpdate(s);
  }

  handleImpact(h) {
    const s = this.state;
    const m = this.config.mitigation;

    if (h.kind === 'crackedAsphalt' && this.config.vehicle.ignoresCracked) return;
    if (h.kind === 'floodedPothole' && !h.isHiddenCrater) {
      s.windshieldGrime = Math.min(1, s.windshieldGrime + 0.12);
      s.tractionLossRemaining = Math.max(s.tractionLossRemaining, 0.6);
      audio.playSplash();
      this.showBanner('SHALLOW SPLASH');
      return;
    }
    if (h.kind === 'concreteRidge' && s.speedMPH <= RIDGE_SAFE_SPEED) {
      this.showBanner('CLEAN CRAWL!');
      return;
    }

    const speedMult = Math.max(0.35, Math.min(1.85, s.speedMPH / 48));
    let mit = m.armor;
    if (['standardPothole', 'deepCrater', 'floodedPothole', 'crackedAsphalt'].includes(h.kind)) mit = m.suspension;
    else if (h.kind === 'sewageSlick') mit = m.tires * 0.5;

    const dmg = Math.max(1, HAZARDS[h.kind].baseDamage * speedMult * (1 - Math.min(0.75, mit)));
    s.hp = Math.max(0, s.hp - dmg);
    s.comboCount = 0;
    s.cleanSectorMeters = 0;
    this.player.bounceTimer = 0.18;

    if (!this.config.reduceMotion) {
      this.shakeTime = 0.16;
      this.shakeIntensity = Math.min(12, dmg * 0.5);
    }
    if (dmg >= 18) this.hitStop = 0.045;

    this.floaters.push({ text: `-${Math.round(dmg)} HP`, x: this.player.x, y: this.player.y - 36, color: '#ef4444', life: 0.6 });
    this.spawnBurst(h.x, h.y, h.kind === 'sewageSlick' ? '#4d7c0f' : '#9ca3af');

    if (h.kind === 'deepCrater' || h.kind === 'floodedPothole') {
      s.alignmentPull = Math.random() < 0.5 ? -1 : 1;
      s.alignmentPullRemaining = Math.max(1, 3.2 * (1 - m.suspension));
      s.speedMPH = Math.max(14, s.speedMPH - 8);
      this.showBanner('ALIGNMENT PULL!');
    } else if (h.kind === 'openManhole') {
      s.speedMPH = Math.max(14, s.speedMPH - 22);
      this.showBanner('OPEN MANHOLE!');
    } else if (h.kind === 'sewageSlick') {
      s.sewageHits += 1;
      s.windshieldGrime = Math.min(1, s.windshieldGrime + 0.65);
      s.tractionLossRemaining = Math.max(s.tractionLossRemaining, Math.max(0.8, 2.8 * (1 - m.tires)));
      this.showBanner('SEWAGE SLICK!');
      audio.playSplash();
    } else if (h.kind === 'concreteRidge') {
      s.speedMPH = Math.max(14, s.speedMPH - 12);
      this.showBanner('BUMPER CRUNCH!');
    }

    if (h.kind !== 'sewageSlick') audio.playImpact();

    if (s.hp <= 0) {
      s.isGameOver = true;
      s.speedMPH = 0;
      audio.stopEngine();
      this.callbacks.onRunEnd(s);
    }
  }

  triggerNearMiss() {
    const s = this.state;
    s.comboCount += 1;
    s.nearMissCount += 1;
    const mult = 1 + Math.min(s.comboCount, 10) * 0.25;
    s.scrapEarned += Math.round(10 * mult * this.config.vehicle.nearMissMultiplier);
    s.xpEarned += 15;
    audio.playNearMiss(s.comboCount);
    this.floaters.push({ text: `NEAR MISS! x${s.comboCount}`, x: this.player.x, y: this.player.y - 44, color: '#facc15', life: 0.65 });
  }

  collectPickup(kind) {
    const s = this.state;
    audio.playPickup();
    if (kind === 'scrap') {
      const gain = Math.round(25 * this.config.vehicle.scrapMultiplier * this.config.passiveScrapMult);
      s.scrapEarned += gain;
      this.showBanner(`+❖${gain} SCRAP`);
    } else if (kind === 'wrench') {
      s.hp = Math.min(s.maxHP, s.hp + 15);
      this.showBanner('WRENCH KIT +15 HP');
    } else {
      s.turboBoostRemaining = 4;
      this.showBanner('TURBO COFFEE!');
    }
  }

  spawnBurst(x, y, color) {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 80;
      this.particles.push({ x, y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, r: 4, color, life: 0.35 });
    }
  }

  showBanner(text) {
    this.state.banner = text;
    this.state.bannerTimer = 1.6;
  }

  box(x, y, w, h) { return { l: x - w / 2, r: x + w / 2, t: y - h / 2, b: y + h / 2 }; }
  intersects(a, b) { return a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t; }

  // MARK: - Render

  render() {
    const ctx = this.ctx;
    if (!this.config) return;
    const isNight = this.config.district.isNight;

    ctx.save();
    if (this.shakeTime > 0) {
      ctx.translate((Math.random() - 0.5) * this.shakeIntensity, (Math.random() - 0.5) * this.shakeIntensity);
    }

    // Background shoulder
    ctx.fillStyle = isNight ? '#0a0f1a' : '#243826';
    ctx.fillRect(0, 0, this.width, this.height);

    // Asphalt
    ctx.fillStyle = isNight ? '#1b1e26' : '#2e3036';
    ctx.fillRect(this.roadLeft, 0, this.roadWidth, this.height);

    // Curbs
    ctx.fillStyle = '#6b7280';
    ctx.fillRect(this.roadLeft - 8, 0, 8, this.height);
    ctx.fillRect(this.roadRight, 0, 8, this.height);

    // Roadside props
    for (let y = this.propOffset - 115; y < this.height + 60; y += 115) {
      this.drawProp(ctx, this.roadLeft - 24, y, this.config.district.id);
      this.drawProp(ctx, this.roadRight + 24, y + 40, this.config.district.id);
    }

    // Dashed lane lines
    ctx.fillStyle = isNight ? 'rgba(235,235,235,0.5)' : 'rgba(235,235,235,0.72)';
    for (let lane = 1; lane < this.config.district.laneCount; lane++) {
      const lx = this.roadLeft + lane * this.laneWidth;
      for (let y = this.dashOffset - 74; y < this.height + 40; y += 74) {
        ctx.fillRect(lx - 2, y, 4, 34);
      }
    }

    // Skid marks
    for (const sk of this.skids) {
      ctx.fillStyle = `rgba(0,0,0,${sk.alpha})`;
      ctx.fillRect(sk.x - 2, sk.y - 6, 4, 12);
    }

    // Repair bays
    for (const b of this.repairBays) {
      ctx.fillStyle = 'rgba(34,197,94,0.28)';
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 2.5;
      ctx.fillRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);
      ctx.strokeRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('REPAIR ❖35', b.x, b.y + 4);
    }

    // Hazards
    for (const h of this.hazards) this.drawHazard(ctx, h);

    // Pickups
    for (const p of this.pickups) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.kind === 'scrap' ? '#f97316' : p.kind === 'wrench' ? '#3b82f6' : '#eab308';
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(p.kind === 'scrap' ? '❖' : p.kind === 'wrench' ? '+' : '⚡', p.x, p.y + 5);
    }

    // Player car
    this.drawPlayer(ctx);

    // Particles
    for (const pt of this.particles) {
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Rain
    if (this.config.district.hasRain) {
      ctx.strokeStyle = 'rgba(180,220,255,0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const r of this.rain) {
        ctx.moveTo(r.x, r.y);
        ctx.lineTo(r.x - 4, r.y + r.len);
      }
      ctx.stroke();
    }

    // Floaters
    for (const f of this.floaters) {
      ctx.fillStyle = f.color;
      ctx.font = '900 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(f.text, f.x, f.y);
    }

    ctx.restore();
  }

  drawProp(ctx, x, y, districtID) {
    if (districtID === 1) {
      ctx.fillStyle = '#1f5c28';
      ctx.beginPath();
      ctx.arc(x, y, 16, 0, Math.PI * 2);
      ctx.fill();
    } else if (districtID === 4) {
      ctx.fillStyle = 'rgba(255,225,115,0.25)';
      ctx.beginPath();
      ctx.arc(x, y, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = districtID === 3 ? '#8c5a2b' : '#4b5563';
      ctx.fillRect(x - 13, y - 13, 26, 26);
    }
  }

  drawHazard(ctx, h) {
    ctx.save();
    ctx.translate(h.x, h.y);
    if (h.kind === 'standardPothole' || h.kind === 'deepCrater') {
      ctx.fillStyle = '#52525b';
      ctx.beginPath();
      ctx.ellipse(0, 0, h.w / 2, h.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = h.kind === 'deepCrater' ? '#0f0f12' : '#222';
      ctx.beginPath();
      ctx.ellipse(0, 0, h.w / 2 - 6, h.h / 2 - 5, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (h.kind === 'crackedAsphalt') {
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-20, -14); ctx.lineTo(0, 0); ctx.lineTo(22, -10);
      ctx.moveTo(0, 0); ctx.lineTo(-8, 22);
      ctx.moveTo(0, 0); ctx.lineTo(18, 18);
      ctx.stroke();
    } else if (h.kind === 'floodedPothole') {
      ctx.fillStyle = 'rgba(45,108,158,0.82)';
      ctx.beginPath();
      ctx.ellipse(0, 0, h.w / 2, h.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      if (h.isHiddenCrater && this.config.mitigation.hasRadar) {
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 32, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (h.kind === 'openManhole') {
      ctx.fillStyle = '#6b7280';
      ctx.beginPath();
      ctx.arc(0, 0, 23, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#09090b';
      ctx.beginPath();
      ctx.arc(0, 0, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, 23, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (h.kind === 'sewageSlick') {
      ctx.fillStyle = 'rgba(62,84,34,0.86)';
      ctx.beginPath();
      ctx.ellipse(0, 0, h.w / 2, h.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (h.kind === 'concreteRidge') {
      ctx.fillStyle = '#9ca3af';
      ctx.fillRect(-h.w / 2, -h.h / 2, h.w, h.h);
      ctx.fillStyle = '#facc15';
      for (let x = -h.w / 2 + 4; x < h.w / 2 - 8; x += 18) {
        ctx.fillRect(x, -h.h / 2 + 3, 9, h.h - 6);
      }
    } else if (h.kind === 'constructionCone') {
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(0, -14); ctx.lineTo(13, 12); ctx.lineTo(-13, 12);
      ctx.closePath();
      ctx.fill();
    } else {
      // Traffic vehicles
      const color = h.kind === 'trafficDeliveryVan' ? '#f8fafc' : h.kind === 'trafficScooter' ? '#14b8a6' : '#3b82f6';
      this.drawCarBody(ctx, h.w, h.h, color, '#f97316', false, false);
    }
    ctx.restore();
  }

  drawPlayer(ctx) {
    const v = this.config.vehicle;
    const cosmetic = this.config.cosmeticDistrictID ? getDistrict(this.config.cosmeticDistrictID).cosmeticColor : null;
    ctx.save();
    ctx.translate(this.player.x, this.player.y);
    ctx.rotate(this.player.angle);
    if (this.player.bounceTimer > 0) ctx.scale(1.12, 0.9);

    // Night headlight cone
    if (this.config.district.isNight) {
      ctx.fillStyle = 'rgba(255,248,190,0.16)';
      ctx.beginPath();
      ctx.moveTo(-14, -v.height / 2);
      ctx.lineTo(-75, -240);
      ctx.lineTo(75, -240);
      ctx.lineTo(14, -v.height / 2);
      ctx.closePath();
      ctx.fill();
    }

    this.drawCarBody(ctx, v.width, v.height, cosmetic || v.bodyColor, v.accentColor, v.isTaxi, v.isArmored);

    if (this.state.isBraking) {
      ctx.fillStyle = 'rgba(239,68,68,0.85)';
      ctx.shadowColor = '#ef4444';
      ctx.shadowBlur = 12;
      ctx.fillRect(-v.width * 0.38, v.height / 2 - 5, v.width * 0.76, 7);
      ctx.shadowBlur = 0;
    }
    ctx.restore();
  }

  drawCarBody(ctx, w, h, bodyColor, accentColor, isTaxi, isArmored) {
    // Tires
    ctx.fillStyle = '#18181b';
    ctx.fillRect(-w / 2 - 3, -h / 2 + 10, 6, 14);
    ctx.fillRect(w / 2 - 3, -h / 2 + 10, 6, 14);
    ctx.fillRect(-w / 2 - 3, h / 2 - 24, 6, 14);
    ctx.fillRect(w / 2 - 3, h / 2 - 24, 6, 14);

    // Body
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, isArmored ? 5 : 10);
    ctx.fill();

    // Racing stripe
    ctx.fillStyle = accentColor;
    ctx.fillRect(-3.5, -h / 2 + 2, 7, h - 4);

    // Cabin
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(-w / 2 + 5, -h * 0.24, w - 10, h * 0.48, 6);
    ctx.fill();

    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.roundRect(-w / 2 + 8, -h * 0.14, w - 16, h * 0.28, 4);
    ctx.fill();

    if (isTaxi) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(-7, -3, 14, 6);
    }

    // Headlights & Taillights
    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(-w / 2 + 4, -h / 2 + 1, 8, 4);
    ctx.fillRect(w / 2 - 12, -h / 2 + 1, 8, 4);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(-w / 2 + 4, h / 2 - 5, 8, 4);
    ctx.fillRect(w / 2 - 12, h / 2 - 5, 8, 4);
  }
}
