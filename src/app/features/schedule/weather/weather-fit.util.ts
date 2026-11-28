/**
 * Weather-aware placement: a run belongs in a dry hour, a report does not care.
 *
 * Two rules, both cheap and explainable:
 * - the task's title decides whether it is outdoor work (a keyword list, the
 *   same approach the duration estimate uses), and
 * - the hour's own forecast decides whether it is worth going outside
 *   (no precipitation, a comfortable temperature, no strong wind).
 *
 * Nothing here guesses: when the forecast is missing, outdoor tasks are placed
 * exactly as any other task would be.
 */

export interface HourWeather {
  /** WMO code. */
  code: number;
  temperature: number;
  /** km/h, optional — the API is asked for it, but a cached answer may lack it. */
  windSpeed?: number;
}

/** Words that make a task outdoor work. Matched case-insensitively on the title. */
const OUTDOOR_WORDS = [
  '跑',
  '跑步',
  '晨跑',
  '慢跑',
  '走',
  '散步',
  '徒步',
  '爬山',
  '登山',
  '骑行',
  '骑车',
  '单车',
  '游泳',
  '篮球',
  '足球',
  '羽毛球',
  '网球',
  '乒乓',
  '健身',
  '锻炼',
  '运动',
  '拉伸',
  '户外',
  '遛狗',
  '遛弯',
  '晒太阳',
  '买菜',
  '超市',
  '购物',
  '公园',
  '拍照',
  '写生',
  '露营',
  '钓鱼',
  'run',
  'jog',
  'walk',
  'hike',
  'bike',
  'cycle',
  'swim',
  'gym',
  'workout',
  'outdoor',
  'park',
];

/** Words that clearly belong indoors — they keep the hour the user picked. */
const INDOOR_WORDS = [
  '写',
  '报告',
  '文档',
  '会议',
  '开会',
  '阅读',
  '读',
  '复习',
  '学习',
  '整理',
  '做饭',
  '打扫',
  '编程',
  '代码',
  '复盘',
  'review',
  'write',
  'doc',
  'meeting',
  'read',
  'study',
  'code',
];

/** Comfortable enough to be outside. */
const MIN_COMFORT_CELSIUS = 8;
const MAX_COMFORT_CELSIUS = 30;
/** Above this the "good weather" claim stops being true. */
const MAX_WIND_KMH = 40;

const norm = (title: string): string => title.toLowerCase();

export const looksOutdoor = (title: string): boolean => {
  const text = norm(title);
  if (!text.trim()) return false;
  // An explicit indoor word wins: "写跑步计划" is desk work, not a run.
  if (INDOOR_WORDS.some((word) => text.includes(word))) {
    return false;
  }
  return OUTDOOR_WORDS.some((word) => text.includes(word));
};

/** WMO codes that mean something is falling out of the sky. */
const isWetCode = (code: number): boolean =>
  (code >= 51 && code <= 67) ||
  (code >= 71 && code <= 77) ||
  (code >= 80 && code <= 86) ||
  code >= 95;

/** Would a person be happy doing an outdoor task in this hour? */
export const isGoodWeather = (hour: HourWeather | undefined): boolean => {
  if (!hour) return false;
  if (isWetCode(hour.code)) return false;
  if (hour.temperature < MIN_COMFORT_CELSIUS) return false;
  if (hour.temperature > MAX_COMFORT_CELSIUS) return false;
  if (typeof hour.windSpeed === 'number' && hour.windSpeed > MAX_WIND_KMH) {
    return false;
  }
  // Fog is dry but not a good hour to run in.
  if (hour.code === 45 || hour.code === 48) return false;
  return true;
};
