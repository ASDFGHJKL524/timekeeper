/**
 * Which part of the day a task belongs in.
 *
 * The working window is for work. Chores that are not work — rest, and homework
 * that belongs to the evening — are placed outside it, before the day starts or
 * after it ends, so the working hours stay a work block instead of a mixed pile.
 *
 * The classification is a keyword rule, the same approach the duration estimate
 * and the outdoor rule use: no model, explainable, and it says "work" when it
 * does not recognise anything, because that is the safe default.
 */
export type TaskDomain = 'work' | 'homework' | 'rest' | 'outdoor';

const REST_WORDS = [
  '休息',
  '午休',
  '小憩',
  '吃饭',
  '午饭',
  '晚饭',
  '早餐',
  '喝茶',
  '咖啡',
  '放松',
  '躺',
  '娱乐',
  '游戏',
  '看剧',
  '追剧',
  '刷手机',
  'break',
  'lunch',
  'dinner',
  'rest',
  'relax',
];

const HOMEWORK_WORDS = [
  '作业',
  '板绘',
  '临摹',
  '练习',
  '课程',
  '网课',
  '上课',
  '复习',
  '预习',
  '背书',
  '刷题',
  '习题',
  'homework',
  'practice',
  'course',
  'study',
];

/**
 * `isOutdoor` is passed in rather than imported, so this rule stays a pure
 * function with no dependencies — the weather module owns what "outdoor" means,
 * and this file only decides the order the rules are tried in.
 */
export const classifyTask = (
  title: string,
  isOutdoor: (title: string) => boolean,
): TaskDomain => {
  const text = title.toLowerCase();
  if (!text.trim()) return 'work';
  if (REST_WORDS.some((word) => text.includes(word))) return 'rest';
  if (HOMEWORK_WORDS.some((word) => text.includes(word))) return 'homework';
  if (isOutdoor(title)) return 'outdoor';
  return 'work';
};
