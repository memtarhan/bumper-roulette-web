const STORAGE_KEY = 'bumper_roulette_web_v1';

export function defaultProfile() {
  return {
    scrap: 250,
    xp: 0,
    selectedVehicleID: 'hatchback',
    unlockedVehicleIDs: ['hatchback'],
    upgradeTiers: {},
    stageStars: {},
    districtRepairLevels: {},
    equippedCosmeticDistrictID: null,
    endlessBestMeters: 0,
    dailyBestDateKey: '',
    dailyBestMeters: 0,
    controlMode: 'slide', // 'slide' | 'buttons'
    audioEnabled: true,
    reduceMotion: false,
    hasSeenTutorial: false,
  };
}

export function loadProfile() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultProfile();
    return { ...defaultProfile(), ...JSON.parse(raw) };
  } catch {
    return defaultProfile();
  }
}

export function saveProfile(profile) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

export function getDriverLevel(profile) {
  return Math.max(1, 1 + Math.floor(profile.xp / 350));
}

export function getDriverTitle(level) {
  if (level <= 2) return 'Rookie Commuter';
  if (level <= 4) return 'Pothole Dodger';
  if (level <= 7) return 'Suspension Whisperer';
  return 'Asphalt Legend';
}

export function getPassiveScrapMultiplier(profile) {
  const total = Object.values(profile.districtRepairLevels || {}).reduce((a, b) => a + b, 0);
  return 1 + total * 0.05;
}

export function getStars(profile, districtID, stageIdx) {
  return profile.stageStars[`d${districtID}_s${stageIdx + 1}`] || 0;
}

export function setStars(profile, districtID, stageIdx, stars) {
  const key = `d${districtID}_s${stageIdx + 1}`;
  profile.stageStars[key] = Math.max(profile.stageStars[key] || 0, stars);
}

export function isDistrictUnlocked(profile, districtID) {
  if (districtID <= 1) return true;
  return getStars(profile, districtID - 1, 3) > 0;
}

export function isEndlessUnlocked(profile) {
  return getStars(profile, 1, 0) > 0 || getStars(profile, 1, 3) > 0;
}

export function todayDateKey() {
  return new Date().toISOString().slice(0, 10);
}

export function todaySeed() {
  const key = todayDateKey();
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash || 1337;
}
