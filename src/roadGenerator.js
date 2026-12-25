function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class RoadGenerator {
  constructor(laneCount, allowedHazards, baseDensity, seed = null) {
    this.laneCount = Math.max(3, laneCount);
    this.allowedHazards = allowedHazards.length ? allowedHazards : ['crackedAsphalt', 'standardPothole', 'deepCrater'];
    this.baseDensity = baseDensity;
    this.chunksGenerated = 0;
    this.lastSafeLane = Math.floor(this.laneCount / 2);
    const actualSeed = seed != null ? seed : Math.floor(Math.random() * 0xffffffff);
    this.rand = mulberry32(actualSeed);
  }

  nextChunk(distanceMeters) {
    this.chunksGenerated += 1;
    const delta = Math.floor(this.rand() * 3) - 1; // -1, 0, +1
    const safeLane = Math.max(0, Math.min(this.laneCount - 1, this.lastSafeLane + delta));
    this.lastSafeLane = safeLane;

    const density = Math.min(0.85, this.baseDensity + Math.min(0.28, distanceMeters / 5000));
    const hazards = [];
    const pickups = [];

    for (let lane = 0; lane < this.laneCount; lane++) {
      if (lane === safeLane) {
        if (this.rand() < 0.22) {
          const r = this.rand();
          const kind = r < 0.65 ? 'scrap' : r < 0.88 ? 'wrench' : 'coffee';
          pickups.push({ lane, kind });
        }
        continue;
      }

      if (this.rand() >= density) continue;
      const kind = this.allowedHazards[Math.floor(this.rand() * this.allowedHazards.length)];
      const isHiddenCrater = kind === 'floodedPothole' ? this.rand() < 0.5 : true;
      let speedOffsetMPH = 0;
      if (kind === 'trafficCommuter') speedOffsetMPH = -18;
      else if (kind === 'trafficScooter') speedOffsetMPH = -12;

      hazards.push({
        lane,
        kind,
        xJitter: kind.startsWith('traffic') ? 0 : (this.rand() * 24 - 12),
        isHiddenCrater,
        speedOffsetMPH,
        swervePhase: this.rand() * Math.PI * 2,
      });
    }

    return {
      hazards,
      pickups,
      hasRepairBay: this.chunksGenerated % 14 === 0,
    };
  }
}
